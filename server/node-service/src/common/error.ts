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
