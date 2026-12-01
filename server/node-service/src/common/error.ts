export const STATUS_BAD_REQUEST = 400;

export class ServiceError extends Error {
  code: number;
  constructor(message: string, code: number = 500) {
    super(message);
    this.code = code;
  }
}

/**
 * A remote service answered a plugin's request with a status outside 200-299. `message` goes to the user and may hold
 * the answer's body; `logMessage` is what the service log gets, without it.
 */
export class UpstreamStatusError extends ServiceError {
  constructor(message: string, readonly upstreamStatus: number, readonly logMessage: string) {
    super(message, STATUS_BAD_REQUEST);
  }
}

export function badRequest(message: string) {
  return new ServiceError(message, STATUS_BAD_REQUEST);
}

/** Data meant as base64 is not. The message never quotes the data. */
export class InvalidBase64Error extends ServiceError {
  constructor(label: string, readonly reason: string) {
    super(`${label} is not valid base64: ${reason}. Choose the Text data type for plain text.`, STATUS_BAD_REQUEST);
  }
}

/** A DynamoDB typed value such as `{"SS": [...]}` whose content does not fit its type. */
export class InvalidTypedValueError extends ServiceError {
  constructor(path: string, problem: string) {
    super(`${path} is not a valid typed value: ${problem}.`, STATUS_BAD_REQUEST);
  }
}
