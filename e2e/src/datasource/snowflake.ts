import { generateKeyPairSync } from "node:crypto";
import { SNOWFLAKE_DATASOURCE_TYPE, type SnowflakeAuthTypeName } from "../constants";

/**
 * Helpers of the Snowflake key-pair tests. A key pair is generated for each test and thrown away with it: no key is committed,
 * and no Snowflake account exists (the checks the server makes on save and test do not contact Snowflake; a connection would
 * fail at login, so no test asks for one).
 */

/** RSA modulus length of a generated key: the smallest the JDK and Snowflake accept (2048), so generation stays fast. */
const RSA_MODULUS_BITS = 2048;
/** Cipher of an encrypted PKCS#8 key: PBES2 with PBKDF2, which the server's JDK decrypts (`SnowflakePrivateKeys`, "PBES2 with PBKDF2"). */
const ENCRYPTION_CIPHER = "aes-256-cbc";
/** Width of a PEM line. */
const PEM_LINE_WIDTH = 64;

const PEM_HEADER = "-----BEGIN PRIVATE KEY-----";
const ENCRYPTED_PEM_HEADER = "-----BEGIN ENCRYPTED PRIVATE KEY-----";

/** A new RSA key as an unencrypted PKCS#8 PEM (`-----BEGIN PRIVATE KEY-----`, multi-line). */
export function generateRsaPrivateKeyPem(): string {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: RSA_MODULUS_BITS,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return privateKey;
}

/** A new RSA key as an encrypted PKCS#8 PEM (`-----BEGIN ENCRYPTED PRIVATE KEY-----`) that `passphrase` decrypts. */
export function generateEncryptedRsaPrivateKeyPem(passphrase: string): string {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: RSA_MODULUS_BITS,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem", cipher: ENCRYPTION_CIPHER, passphrase },
  });
  return privateKey;
}

/** Whether the text is a PEM of a (possibly encrypted) PKCS#8 key with its header, footer and at least one body line. */
export function isPkcs8Pem(text: string): boolean {
  const lines = text.trim().split("\n");
  const first = lines[0] ?? "";
  const last = lines[lines.length - 1] ?? "";
  const headerName = first.replace(/^-----BEGIN /, "").replace(/-----$/, "");
  return (first === PEM_HEADER || first === ENCRYPTED_PEM_HEADER) && last === `-----END ${headerName}-----` && lines.length > 2 && lines.every((line) => line.length <= PEM_LINE_WIDTH);
}

/**
 * A line of the key's base64 body that is long enough to be found nowhere by accident: the text to look for in an answer, a notification
 * or a log when the question is whether the key leaked. The second body line (the first one of an RSA PKCS#8 key starts with the shared
 * `MII` prefix of the DER header).
 */
export function pemBodyProbe(pem: string): string {
  const body = pem.trim().split("\n").slice(1, -1);
  const line = body[1] ?? body[0];
  if (line === undefined || line.length < PEM_LINE_WIDTH / 2) {
    throw new Error("the PEM has no body line long enough to search for");
  }
  return line;
}

/** The fields of the Snowflake form the tests fill. */
export interface SnowflakeConfigParams {
  host: string;
  database: string;
  username: string;
  authType: SnowflakeAuthTypeName;
  password?: string;
  privateKey?: string;
  privateKeyPassphrase?: string;
  extParams?: Record<string, string>;
}

/** The `POST /api/datasources` body of a Snowflake data source, as the form sends it (the keys of `getSnowflakeFormParams`). */
export function snowflakeDatasourceBody(params: { orgId: string; name: string; config: SnowflakeConfigParams }): object {
  const { config } = params;
  return {
    name: params.name,
    type: SNOWFLAKE_DATASOURCE_TYPE,
    organizationId: params.orgId,
    datasourceConfig: {
      host: config.host,
      database: config.database,
      username: config.username,
      authType: config.authType,
      ...(config.password === undefined ? {} : { password: config.password }),
      ...(config.privateKey === undefined ? {} : { privateKey: config.privateKey }),
      ...(config.privateKeyPassphrase === undefined ? {} : { privateKeyPassphrase: config.privateKeyPassphrase }),
      extParams: config.extParams ?? {},
    },
  };
}

/** The options of the form's authentication select, as `snowflakeDatasourceForm.tsx` labels them in English. */
export const SNOWFLAKE_FORM_LABELS = {
  AUTH_TYPE: "Authentication",
  KEY_PAIR: "Key pair",
  PASSWORD: "Password",
  PRIVATE_KEY_REQUIRED: "Please Enter the Private Key",
  USER_NAME_REQUIRED: "Please Enter a User Name",
} as const;

/**
 * The server's texts of the refusals the tests read (`locale_en.properties` and `locale_zh.properties` of the SDK, keys
 * `SNOWFLAKE_PRIVATE_KEY_*`); the answer wraps them as `Invalid data source configuration: <text>, please check again.`.
 */
export const SNOWFLAKE_KEY_MESSAGES = {
  NOT_PEM: { en: "Private key is not in PEM format. Paste the whole key, including the BEGIN and END lines.", zh: "私钥不是 PEM 格式，请粘贴完整的密钥，包括 BEGIN 和 END 行。" },
  PASSPHRASE_REQUIRED: { en: "Private key is encrypted, enter its passphrase." },
  WRONG_PASSPHRASE: { en: "Private key passphrase is wrong." },
  EMPTY: { en: "Private key cannot be empty for key-pair authentication." },
  USERNAME_EMPTY: { en: "Username cannot be empty for key-pair authentication." },
} as const;

/** A text that is no key, no PEM and no base64 (the `!` is not a base64 character), so the server answers `NOT_PEM`. */
export const NOT_A_KEY_TEXT = "this is not a private key!";

/** The value of the `lang` query parameter the Chinese messages are asked with (the server ignores `Accept-Language` for a 4xx answer). */
export const CHINESE_LANGUAGE = "zh";
