import http from "http";
import { constants as bufferConstants } from "node:buffer";
import "./common/logger";
import "express-async-errors";
import express, { Response, Request, NextFunction, RequestHandler } from "express";
import { ServiceError, UpstreamStatusError } from "./common/error";
import path from "node:path";
import morgan from "morgan";
import { collectDefaultMetrics } from "prom-client";
import apiRouter from "./routes/apiRouter";
import systemRouter from "./routes/systemRouter";
import cors, { CorsOptions } from "cors";
import bodyParser from "body-parser";
import contentType from "content-type";
import { createMarketplaceRenderHandler } from "./services/marketplacePreview";
collectDefaultMetrics();

const prefix = "/node-service";

const router = express();

router.get("/", (req, res) => {
  res.status(200).json({
    code: 1,
    message: "Lowcoder Node Service is up and running",
    success: true
  });
});

/** Static */
router.use(prefix, express.static(path.join(__dirname, "static")));

/** Logging */
router.use(morgan("dev"));

const MAX_REQUEST_SIZE_BYTES = parseRequestLimitNoLib(
  process.env.LOWCODER_MAX_REQUEST_SIZE,
  "50mb"
);

// the code of /runJs and /batchRunJs is held in memory while it waits for an evaluation slot, so these routes take far less than the global limit
const RUN_JS_MAX_REQUEST_SIZE_BYTES = 5 * 1024 * 1024;
const RUN_JS_ROUTES = [`${prefix}/api/runJs`, `${prefix}/api/batchRunJs`];

// an encrypted body is hex(IV || AES-CBC ciphertext): at most twice the plain bytes plus the hex of the IV and one block
const ENCRYPTED_HEX_FACTOR = 2;
const ENCRYPTED_OVERHEAD_BYTES = 64;

/** The largest encrypted body that holds `limit` bytes of plain text, so the limit means the same either way. */
function encryptedLimit(limit: number): number {
  return ENCRYPTED_HEX_FACTOR * limit + ENCRYPTED_OVERHEAD_BYTES;
}

// Every parser joins the body into one string as it arrives. A string longer than V8 allows throws inside a stream
// handler and ends the process, so no parser may take more bytes than one string can hold. That bounds the string only
// for charsets that never decode a byte to more than one UTF-16 unit: the JSON and urlencoded parsers accept only such
// charsets, and the encrypted text parser is held to UTF-8 below.
const MAX_TEXT_BODY_BYTES = bufferConstants.MAX_STRING_LENGTH;
// what bodyParser.text decodes with when a request names no charset (its defaultCharset)
const TEXT_DEFAULT_CHARSET = "utf-8";
// api-service sends `text/plain;charset=UTF-8`; only these spellings of UTF-8 are taken for an encrypted body
const ENCRYPTED_BODY_CHARSETS = new Set(["utf-8", "utf8"]);
const UNSUPPORTED_CHARSET_STATUS = 415;
// the largest JSON an encrypted request is certain to fit under the cap: the inverse of encryptedLimit's worst case
const ENCRYPTED_JSON_SAFE_BYTES = Math.floor((MAX_TEXT_BODY_BYTES - ENCRYPTED_OVERHEAD_BYTES) / ENCRYPTED_HEX_FACTOR);

/** `limit`, but never more than one string can hold. */
function textBodyLimit(limit: number): number {
  return Math.min(limit, MAX_TEXT_BODY_BYTES);
}

/**
 * The charset bodyParser.text decodes `req` with: body-parser's own rule (lib/types/text.js getCharset), the charset
 * parameter as content-type parses it, lower case, or the default when there is none or the header does not parse.
 */
function textBodyCharset(req: Request): string {
  try {
    return (contentType.parse(req).parameters.charset || "").toLowerCase() || TEXT_DEFAULT_CHARSET;
  } catch {
    return TEXT_DEFAULT_CHARSET;
  }
}

/** body-parser's own test for a request that has a body (type-is hasBody): it skips a request without one. */
function hasBody(req: Request): boolean {
  return req.headers["transfer-encoding"] !== undefined || !Number.isNaN(Number(req.headers["content-length"]));
}

function requestBodyParsers(limit: number): RequestHandler[] {
  return [
    express.urlencoded({ extended: false, limit: textBodyLimit(limit) }),
    /** Custom middleware: use raw body for encrypted requests */
    (req, res, next) => {
      if (req.headers["x-encrypted"]) {
        const charset = textBodyCharset(req);
        if (hasBody(req) && !ENCRYPTED_BODY_CHARSETS.has(charset)) {
          // the shape body-parser uses for its own 415, so exposedClientErrorStatus passes it through
          return next(
            Object.assign(new Error(`unsupported charset "${charset.toUpperCase()}"`), {
              status: UNSUPPORTED_CHARSET_STATUS,
              expose: true,
            })
          );
        }
        bodyParser.text({ type: "*/*", limit: textBodyLimit(encryptedLimit(limit)) })(req, res, next);
      } else {
        bodyParser.json({ limit: textBodyLimit(limit) })(req, res, next);
      }
    },
  ];
}

/** Parse the request: the evaluation routes first (a request already parsed is skipped by the parsers below), then everything else */
router.post(RUN_JS_ROUTES, ...requestBodyParsers(Math.min(RUN_JS_MAX_REQUEST_SIZE_BYTES, MAX_REQUEST_SIZE_BYTES)));
router.use(...requestBodyParsers(MAX_REQUEST_SIZE_BYTES));

/** Takes care of JSON data */
router.use(express.json({ limit: textBodyLimit(MAX_REQUEST_SIZE_BYTES) }));

/** RULES OF OUR API */

const corsOptions: CorsOptions = {
  origin: (origin: string | undefined, callback: any) => {
    callback(null, true);
  },
  credentials: true,
  allowedHeaders: [
    'origin',
    'X-Requested-With',
    'Lowcoder-Ce-Selfhost-Token',
    'Authorization',
    'Accept',
    'Content-Type'
  ],
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']
};

router.use(cors(corsOptions));

/** Routes */
router.post(`${prefix}/api/marketplace/render`, createMarketplaceRenderHandler());
router.use(`${prefix}/api`, apiRouter);
router.use(`${prefix}/system`, systemRouter);

// service err
router.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  let message = err.message || "";
  let status = 500;
  // the message of an upstream failure may hold the remote service's body, which stays out of the log
  console.error(err instanceof UpstreamStatusError ? err.logMessage : err);
  if (err instanceof ServiceError) {
    status = err.code;
    message = err.message;
  } else {
    status = exposedClientErrorStatus(err) ?? status;
  }
  res.status(status).json({
    message,
  });
});

const CLIENT_ERROR_MIN = 400;
const CLIENT_ERROR_MAX = 499;

/**
 * The status of an http-errors style client error (body-parser: malformed JSON 400, body too large 413,
 * unsupported encoding 415, ...), or undefined. Covers only errors that set `expose === true` with an integer
 * `status` in 400..499. Does NOT cover errors that carry a `status` without `expose` (an AxiosError, a supabase
 * StorageApiError, Express's URIError for a malformed route param): those stay 500, so an upstream service's
 * status is never passed through as this service's status.
 */
function exposedClientErrorStatus(err: any): number | undefined {
  const status = err?.status;
  if (err?.expose === true && Number.isInteger(status) && status >= CLIENT_ERROR_MIN && status <= CLIENT_ERROR_MAX) {
    return status;
  }
  return undefined;
}

/** Error handling */
router.use((req, res, next) => {
  const error = new Error("not found");
  return res.status(404).json({
    message: error.message,
  });
});

/** Server */
const httpServer = http.createServer(router);
const PORT = process.env.NODE_SERVICE_PORT ?? 6060;
if (encryptedLimit(MAX_REQUEST_SIZE_BYTES) > MAX_TEXT_BODY_BYTES) {
  logger.warn(
    `LOWCODER_MAX_REQUEST_SIZE allows an encrypted body above ${MAX_TEXT_BODY_BYTES} bytes, the longest string V8 holds: ` +
      `bodies are cut there and refused with 413. A query with at least ${ENCRYPTED_JSON_SAFE_BYTES.toLocaleString("en-US")} bytes ` +
      `of JSON is certain to fit.`
  );
}
httpServer.listen(PORT, () => logger.info(`The server is running on port: ${PORT}`));

/**
 * Parses request size strings into bytes.
 *
 * Accepts:
 *  - "52428800"                 => bytes
 *  - "50mb", "128kb", "1gb"     => bytes (binary base 1024)
 *  - "50m", "128k", "1g"        => Spring short units (treated as mb/kb/gb)
 *  - "1.5m", "0.25gb"           => decimals supported
 *  - "50 m"                     => whitespace tolerated
 *
 * Units are binary (KiB/MiB/GiB) using 1024 multipliers, which matches Node conventions well.
 * (If you want decimal SI units (1000), adjust multipliers accordingly.)
 */
function parseRequestLimitNoLib(input: unknown, fallback: string = "50mb"): number {
  const raw = input ?? fallback;

  // Direct number => bytes
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) throw new Error(`Invalid request size number: ${raw}`);
    return Math.floor(raw);
  }

  const s0 = String(raw).trim();
  if (!s0) return parseRequestLimitNoLib(fallback);

  // Remove whitespace and lowercase
  const s = s0.replace(/\s+/g, "").toLowerCase();

  // Pure integer bytes
  if (/^\d+$/u.test(s)) {
    const n = Number(s);
    if (!Number.isFinite(n) || n <= 0) throw new Error(`Invalid request size: ${s0}`);
    return n;
  }

  // Match: number + unit (unit may be k|kb|m|mb|g|gb|t|tb|p|pb|b)
  const m = s.match(/^(\d+(?:\.\d+)?)(b|kb|k|mb|m|gb|g|tb|t|pb|p)$/u);
  if (!m) {
    throw new Error(
      `Invalid LOWCODER_MAX_REQUEST_SIZE: "${s0}". ` +
      `Use bytes ("52428800"), long units ("50mb"), or Spring units ("50m").`
    );
  }

  const value = Number(m[1]);
  const unit = m[2];

  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Invalid LOWCODER_MAX_REQUEST_SIZE numeric value: "${m[1]}"`);
  }

  // Binary multipliers (base 1024)
  const KB = 1024;
  const MB = 1024 * KB;
  const GB = 1024 * MB;
  const TB = 1024 * GB;
  const PB = 1024 * TB;

  let bytes: number;

  switch (unit) {
    case "b":
      bytes = value;
      break;

    case "k":
    case "kb":
      bytes = value * KB;
      break;

    case "m":
    case "mb":
      bytes = value * MB;
      break;

    case "g":
    case "gb":
      bytes = value * GB;
      break;

    case "t":
    case "tb":
      bytes = value * TB;
      break;

    case "p":
    case "pb":
      bytes = value * PB;
      break;

    default:
      // Should be unreachable because of regex, but keep safe:
      throw new Error(`Unsupported unit: "${unit}"`);
  }

  // Guard: must fit into a safe integer
  if (!Number.isFinite(bytes) || bytes <= 0 || !Number.isSafeInteger(Math.floor(bytes))) {
    throw new Error(`LOWCODER_MAX_REQUEST_SIZE too large or invalid: "${s0}"`);
  }

  return Math.floor(bytes);
}