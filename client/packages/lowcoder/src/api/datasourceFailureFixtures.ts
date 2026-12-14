import { AxiosError, AxiosHeaders, AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { DatasourceRequest } from "constants/datasourceConstants";
import { DatasourceConfigType } from "api/datasourceApi";
import { API_STATUS_CODES } from "constants/apiConstants";
import { apiFailureResponseInterceptor, axiosConnectionAbortedCode } from "api/apiUtils";

/** Planted in every place of a datasource request that may hold a secret; no code under test may let it out. */
export const SECRET_MARKER = "SECRET-MARKER-7f3a";
export const DATASOURCE_TEST_PATH = "datasources/test";
export const DATASOURCE_TEST_URL = `${DATASOURCE_TEST_PATH}?x=1`;
export const LITERAL_SERVER_ERROR_STATUS = 500;
export const NETWORK_ERROR_MESSAGE = "Network Error";
export const BAD_RESPONSE_CODE = "ERR_BAD_RESPONSE";
export const NETWORK_ERROR_CODE = "ERR_NETWORK";

export const DATASOURCE_ID = "ds-1";
export const DATASOURCE_ORGANIZATION_ID = "org";
export const SECRET_CONFIG = {
  password: SECRET_MARKER,
  privateKey: SECRET_MARKER,
  privateKeyPassphrase: SECRET_MARKER,
};

/** The request of the datasource form; the config is synthetic, the code under test never looks at its keys. */
export function datasourceRequest(datasourceConfig: object = SECRET_CONFIG): DatasourceRequest {
  return {
    id: DATASOURCE_ID,
    name: "ds",
    type: "restApi",
    organizationId: DATASOURCE_ORGANIZATION_ID,
    datasourceConfig: datasourceConfig as unknown as DatasourceConfigType,
  };
}

type TimedRequestConfig = InternalAxiosRequestConfig & { timer: number };

/** The datasource request as the form builds it: secrets in the JSON body, and a bearer header. */
export function datasourceRequestConfig(): TimedRequestConfig {
  return {
    method: "post",
    url: DATASOURCE_TEST_URL,
    headers: new AxiosHeaders({ Authorization: `Bearer ${SECRET_MARKER}` }),
    data: JSON.stringify({
      datasourceConfig: {
        password: SECRET_MARKER,
        privateKey: SECRET_MARKER,
        privateKeyPassphrase: SECRET_MARKER,
      },
    }),
    timer: 1,
  };
}

/** A request that may be marked as the failed one by the XHR layer; its body is where the secret sits as well. */
function failedRequest() {
  return { responseURL: DATASOURCE_TEST_URL, body: SECRET_MARKER };
}

function responseOf(status: number, data?: unknown): AxiosResponse {
  const config = datasourceRequestConfig();
  return { status, statusText: "", headers: new AxiosHeaders(), config, data };
}

export function timeoutAxiosError(): AxiosError {
  return new AxiosError(
    "timeout of 30000ms exceeded",
    axiosConnectionAbortedCode,
    datasourceRequestConfig(),
    failedRequest()
  );
}

export function badGatewayAxiosError(): AxiosError {
  return new AxiosError(
    "Request failed with status code 502",
    BAD_RESPONSE_CODE,
    datasourceRequestConfig(),
    failedRequest(),
    responseOf(API_STATUS_CODES.SERVER_ERROR, { success: false, message: SECRET_MARKER })
  );
}

/** A status other than 502 with a body: the interceptor resolves it with the response. */
export function literalServerErrorAxiosError(message: string): AxiosError {
  return new AxiosError(
    "Request failed with status code 500",
    BAD_RESPONSE_CODE,
    datasourceRequestConfig(),
    failedRequest(),
    responseOf(LITERAL_SERVER_ERROR_STATUS, { success: false, message })
  );
}

/** Online, a request without a response: the interceptor resolves with the error itself. */
export function noResponseAxiosError(): AxiosError {
  return new AxiosError(NETWORK_ERROR_MESSAGE, NETWORK_ERROR_CODE, datasourceRequestConfig(), failedRequest());
}

/** What the caller of the API gets: the rejection reason, or the resolved value, of the real failure interceptor. */
export async function outcomeOfInterceptor(
  error: AxiosError
): Promise<{ rejected: boolean; value: unknown }> {
  try {
    return { rejected: false, value: await apiFailureResponseInterceptor(error) };
  } catch (rejection) {
    return { rejected: true, value: rejection };
  }
}

/** Runs `run` with the browser reporting that it is offline. */
export async function whileOffline<T>(run: () => Promise<T>): Promise<T> {
  const online = window.navigator.onLine;
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value: false });
  try {
    return await run();
  } finally {
    Object.defineProperty(window.navigator, "onLine", { configurable: true, value: online });
  }
}
