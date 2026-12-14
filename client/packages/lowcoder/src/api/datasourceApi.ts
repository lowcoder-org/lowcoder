import { AxiosPromise } from "axios";
import Api from "./api";
import { GenericApiResponse } from "./apiResponses";
import { DEFAULT_TEST_DATA_SOURCE_TIMEOUT_MS } from "constants/apiConstants";
import { Datasource as CEDatasource } from "../constants/datasourceConstants";
import { DatasourceType } from "@lowcoder-ee/constants/queryConstants";
import { JSONArray } from "util/jsonTypes";
import { AuthType, HttpOAuthGrantType } from "pages/datasource/form/httpDatasourceForm";
import { Datasource, DatasourceRequest } from "@lowcoder-ee/constants/datasourceConstants";
import { DataSourcePluginMeta } from "lowcoder-sdk/dataSource";
import {
  fetchDataSourcePaginationRequestType,
  fetchDBRequestType,
  GenericApiPaginationResponse
} from "@lowcoder-ee/util/pagination/type";

export interface PreparedStatementConfig {
  enableTurnOffPreparedStatement: boolean;
}

export interface SQLConfig extends PreparedStatementConfig {
  host: string;
  port: string;
  database: string;
  username: string;
  /** A written config never carries `null` (see `ListedConfig`); the form builds its request untyped and leaves an unchanged password out, which keeps the stored one. */
  password: string;
  usingSsl: boolean;
}

/** The values of the SMTP data source's `tlsMode` (the server's `SmtpTlsMode`). */
export type SmtpTlsMode = "STARTTLS" | "STARTTLS_REQUIRED" | "SSL_TLS";

export interface SmtpConfig {
  host: string;
  port: string;
  username: string;
  password: string;
  tlsMode?: SmtpTlsMode;
  /** The server's `trustAllCertificates`: accept any server certificate; absent means off. */
  trustAllCertificates?: boolean;
}

export interface MongoConfig extends SQLConfig {
  uri: string;
  usingUri: boolean;
}

export interface OracleConfig extends SQLConfig {
  serviceName: string;
  sid: string;
  usingSid: boolean;
}

/** The values of the Snowflake data source's `authType` (the server's `SnowflakeAuthType`). */
export type SnowflakeAuthType = "PASSWORD" | "KEY_PAIR";

/** The server returns the effective `authType`; it never returns the private key or its passphrase. */
export interface SnowflakeConfig extends Omit<SQLConfig, "port"> {
  schema: string;
  extParams: Record<string, any>;
  authType?: SnowflakeAuthType;
  privateKey?: string;
  privateKeyPassphrase?: string;
}

export interface EsConfig {
  connectionString: string;
  username: string;
  password: string;
  skipTls: boolean;
}

export interface GoogleSheetsConfig {
  serviceAccount: string;
}

type KeyValue = {
  key: string;
  value: string;
}[];

// oAuth-like authorization basic config
export interface OAuthBasicConfig {
  grantType: HttpOAuthGrantType;
  clientId: string; // app_id | app_key | suite_key
  clientSecret: string; // app_secret | suite_secret
}

export interface OAuthConfig extends OAuthBasicConfig {
  scopeString: string;
  authorizationUrl: string;
  accessTokenUrl: string;

  // FIXME(zhangqinyao): oauth custom config
  isAuthorizationHeader: true;
  isTokenHeader: true; // set access token insertion position
  refreshTokenClientCredentialsLocation: "BODY"; // set refresh token insertion position
  sendScopeWithRefreshToken: false; // whether sending scope when refreshing token
  customAuthenticationParameters: KeyValue;

  // headerPrefix: "Bearer";

  // audience: "f";
  // resource: "ff";
  // isAuthorized: false;
}

export enum SSLCertVerificationEnum {
  VERIFY_CA_CERT = "VERIFY_CA_CERT",
  VERIFY_SELF_SIGNED_CERT = "VERIFY_SELF_SIGNED_CERT",
  DISABLED = "DISABLED",
}

export interface SSLConfig {
  sslCertVerificationType: SSLCertVerificationEnum;
  selfSignedCert?: string;
}

export interface HttpConfig {
  url: string;
  headers: KeyValue;
  params: KeyValue;
  // body: string;
  bodyFormData: KeyValue;
  forwardCookies: string[];
  forwardAllCookies: boolean;

  authConfig: {
    type: AuthType;
    authId?: string;
  } & (
    | {
        username: string; // basic auth
        password: string;
      }
    | OAuthConfig
  );

  sslConfig: SSLConfig;
}

/**
 * A config as a datasource list answers it for a user who cannot manage the datasource: the withheld `password` and
 * `connectionString` read as `null`. The config types above are what create, test and update accept, and they do not take `null`.
 */
export type ListedConfig<T> = { [K in keyof T]: K extends "password" | "connectionString" ? T[K] | null : T[K] };

/** The configs that create, test and update accept. */
export type DatasourceConfigType =
  | SQLConfig
  | SmtpConfig
  | HttpConfig
  | MongoConfig
  | OAuthBasicConfig
  | EsConfig
  | OracleConfig
  | GoogleSheetsConfig
  | SnowflakeConfig;

/** The configs of a datasource list. */
export type ListedDatasourceConfigType = DatasourceConfigType extends infer C ? (C extends unknown ? ListedConfig<C> : never) : never;

export interface DatasourceInfo {
  datasource: Datasource;
  edit: boolean;
  creatorName?: string;
}

export interface NodePluginDatasourceInfo extends Omit<CEDatasource, "datasourceConfig"> {
  pluginDefinition: DataSourcePluginMeta;
}

export interface DatasourceStructure {
  columns: {
    name: string;
    type: string;
    defaultValue: string;
    isAutogenerated: boolean;
  }[];
  keys: JSONArray;
  name: string;
  type: "TABLE" | "VIEW" | "ALIAS" | "COLLECTION";
}

export interface DataSourceTypeInfo {
  id: DatasourceType;
  name: string;
  version: string;
  hasStructureInfo: boolean;
  definition?: DataSourcePluginMeta;
}

export class DatasourceApi extends Api {
  static url = "datasources";

  // this api can be accessed by anonymous users when app is public.
  static fetchJsDatasourceByApp(
    appId: string
  ): AxiosPromise<GenericApiResponse<NodePluginDatasourceInfo[]>> {
    return Api.get(DatasourceApi.url + `/jsDatasourcePlugins?appId=${appId}`);
  }

  static fetchJsDatasourcePaginationByApp( request: fetchDataSourcePaginationRequestType ): AxiosPromise<GenericApiPaginationResponse<NodePluginDatasourceInfo[]>> {
    const {appId, ...res} = request
    return Api.get(DatasourceApi.url + `/jsDatasourcePlugins?appId=${appId}` ,{...res});
  }

  static fetchDatasourceByApp(appId: string): AxiosPromise<GenericApiResponse<DatasourceInfo[]>> {
    return Api.get(DatasourceApi.url + `/listByApp?appId=${appId}`);
  }

  static fetchDatasourceByOrg(orgId: string): AxiosPromise<GenericApiResponse<DatasourceInfo[]>> {
    return Api.get(DatasourceApi.url + `/listByOrg?orgId=${orgId}`);
  }

  static fetchDatasourcePaginationByOrg(request: fetchDBRequestType): AxiosPromise<GenericApiPaginationResponse<DatasourceInfo[]>> {
    const {orgId, ...res} = request;
    return Api.get(DatasourceApi.url + `/listByOrg?orgId=${orgId}`, {...res});
  }

  static getDatasourceById(id: string): AxiosPromise<GenericApiResponse<Datasource>> {
    return Api.get(`${DatasourceApi.url}/${id}`);
  }

  static createDatasource(
    datasourceConfig: DatasourceRequest
  ): AxiosPromise<GenericApiResponse<Datasource>> {
    return Api.post(DatasourceApi.url, datasourceConfig);
  }

  static testDatasource(
    datasourceConfig: DatasourceRequest
  ): AxiosPromise<GenericApiResponse<Datasource>> {
    return Api.post(`${DatasourceApi.url}/test`, datasourceConfig, undefined, {
      timeout: DEFAULT_TEST_DATA_SOURCE_TIMEOUT_MS,
    });
  }

  static updateDatasource(
    datasourceConfig: DatasourceRequest,
    id: string
  ): AxiosPromise<GenericApiResponse<Datasource>> {
    return Api.put(DatasourceApi.url + `/${id}`, datasourceConfig);
  }

  static deleteDatasource(id: string): AxiosPromise<GenericApiResponse<Datasource>> {
    return Api.delete(DatasourceApi.url + `/${id}`);
  }

  static fetchDatasourceStructure(
    id: string,
    ignoreCache = false
  ): AxiosPromise<GenericApiResponse<{ tables: DatasourceStructure[] }>> {
    return Api.get(DatasourceApi.url + `/${id}/structure?ignoreCache=${ignoreCache}`);
  }

  static fetchDatasourceType(
    orgId: string
  ): AxiosPromise<GenericApiResponse<DataSourceTypeInfo[]>> {
    return Api.get(`/organizations/${orgId}/datasourceTypes`);
  }

  static fetchDynamicPluginConfig<T = any>(
    pluginName: string,
    path: string,
    dataSourceConfig: any,
    dataSourceId?: string
  ): AxiosPromise<GenericApiResponse<T[]>> {
    return Api.post(DatasourceApi.url + `/getPluginDynamicConfig`, [
      { pluginName, path, dataSourceConfig, dataSourceId },
    ]);
  }
}
