// content-type 1.0.5 ships no types; only the part server.ts uses is declared.
declare module "content-type" {
  import type { IncomingMessage } from "http";

  interface ParsedMediaType {
    type: string;
    parameters: Record<string, string>;
  }

  /** Parses the Content-Type header of a request (or a header string); throws a TypeError when it is not valid. */
  function parse(source: string | IncomingMessage): ParsedMediaType;

  const contentType: { parse: typeof parse };
  export default contentType;
}
