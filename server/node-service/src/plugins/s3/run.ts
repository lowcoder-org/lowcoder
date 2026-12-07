import {
  S3Client,
  GetObjectCommand,
  ListBucketsCommand,
  ListObjectsCommand,
  PutObjectCommand,
  DeleteObjectCommand,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { withOutboundHeaders } from "../../common/awsOutbound";
import { badRequest } from "../../common/error";
import { DataSourceDataType } from "./dataSourceConfig";
import { S3I18nTranslator } from "./i18n";
import { ActionDataType } from "./queryConfig";
import { uploadBytes } from "../../common/base64";

/**
 * Since the AWS SDK 3.729 the default is to add a CRC32 checksum to every upload and to ask for one on every download
 * (`x-amz-checksum-crc32`, `x-amz-checksum-mode`), and to send `Expect: 100-continue` no more. S3-compatible servers that predate
 * those headers (older MinIO, Ceph, some gateways) reject such requests. The data source keeps the requests it sent before the
 * SDK upgrade: a checksum only where the service requires one.
 */
const CHECKSUM_POLICY_WHEN_REQUIRED = "WHEN_REQUIRED";

function getClient(params: DataSourceDataType) {
  return new S3Client({
    region: params.region,
    endpoint: params.endpointUrl || undefined,
    requestChecksumCalculation: CHECKSUM_POLICY_WHEN_REQUIRED,
    responseChecksumValidation: CHECKSUM_POLICY_WHEN_REQUIRED,
    credentials: {
      accessKeyId: params.accessKey,
      secretAccessKey: params.secretKey,
    },
  });
}

function getBucket(actionConfig: ActionDataType, dataSourceConfig: DataSourceDataType) {
  if ("bucket" in actionConfig) {
    return actionConfig.bucket;
  }
  return "";
}

/** What `encodeURIComponent` leaves as it is and the SDK still escapes in the path of a request. */
const AWS_EXTRA_ESCAPES = /[!'()*]/g;

/** The name as the SDK writes it in the path of a request: every `/`-separated segment percent-encoded, the `/` kept. */
function encodeKeyPath(name: string): string {
  return name
    .split("/")
    .map((segment) => encodeURIComponent(segment).replace(AWS_EXTRA_ESCAPES, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`))
    .join("/");
}

function getFileUrl(dataSourceConfig: DataSourceDataType, bucket: string, fileKey?: string) {
  if (!fileKey) {
    return "";
  }
  const path = `${encodeKeyPath(bucket)}/${encodeKeyPath(fileKey)}`;
  if (dataSourceConfig.endpointUrl) {
    return `${dataSourceConfig.endpointUrl}/${path}`;
  }
  return `https://s3.${dataSourceConfig.region}.amazonaws.com/${path}`;
}

function requireBucket(bucket: string, i18n: S3I18nTranslator): void {
  if (!bucket) {
    throw badRequest(i18n.trans("messages.bucketRequired"));
  }
}

/** `client` must not add the user's headers: the browser fetches the URL and cannot send them. */
async function getFileSignedUrl(bucket: string, fileName: string, client: S3Client) {
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: fileName,
  });
  return getSignedUrl(client, command, { expiresIn: 60 * 5 });
}

export async function validateDataSourceConfig(dataSourceConfig: DataSourceDataType) {
  try {
    const client = withOutboundHeaders(getClient(dataSourceConfig));
    await client.send(new ListBucketsCommand({}));
    return {
      success: true,
    };
  } catch (e) {
    if (e instanceof S3ServiceException) {
      return {
        success: false,
        message: e.message,
      };
    }
    throw e;
  }
}

export default async function run(
  action: ActionDataType,
  dataSourceConfig: DataSourceDataType,
  i18n: S3I18nTranslator
) {
  const client = withOutboundHeaders(getClient(dataSourceConfig));
  const presignClient = getClient(dataSourceConfig);
  const bucket = getBucket(action, dataSourceConfig);

  // list buckets
  if (action.actionName === "listBuckets") {
    const res = await client.send(new ListBucketsCommand({}));
    return res.Buckets?.map((i) => ({
      name: i.Name,
    }));
  }

  // list
  if (action.actionName === "listObjects") {
    requireBucket(bucket, i18n);
    const res = await client.send(
      new ListObjectsCommand({
        Prefix: action.prefix,
        Bucket: bucket,
        Delimiter: action.delimiter,
        MaxKeys: action.limit,
      })
    );
    const files = [];
    for (const i of res.Contents || []) {
      let signedUrl: string = "";
      if (action.returnSignedUrl && i.Key) {
        signedUrl = await getFileSignedUrl(bucket, i.Key, presignClient);
      }
      files.push({
        name: i.Key || "",
        size: i.Size,
        lastModified: i.LastModified,
        signedUrl,
        url: getFileUrl(dataSourceConfig, bucket, i.Key),
      });
    }
    for (const { Prefix } of res.CommonPrefixes || []) {
      if (Prefix) {
        files.push({ name: Prefix, isFolder: true });
      }
    }
    return files;
  }

  // read
  if (action.actionName === "readFile") {
    requireBucket(bucket, i18n);
    const res = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: action.fileName,
      })
    );
    const data = (await res.Body?.transformToString(action.encoding || "base64")) || "";
    return {
      contentType: res.ContentType,
      length: res.ContentLength,
      lastModified: res.LastModified,
      data,
    };
  }

  // upload
  if (action.actionName === "uploadData") {
    requireBucket(bucket, i18n);
    await client.send(
      new PutObjectCommand({
        Body: uploadBytes(action.data, action.encoding),
        Bucket: bucket,
        Key: action.fileName,
        ContentType: action.contentType,
      })
    );

    let signedUrl: string = "";
    if (action.returnSignedUrl) {
      signedUrl = await getFileSignedUrl(bucket, action.fileName, presignClient);
    }
    return {
      fileName: action.fileName,
      signedUrl,
      url: getFileUrl(dataSourceConfig, bucket, action.fileName),
    };
  }

  if (action.actionName === "deleteFile") {
    requireBucket(bucket, i18n);
    await client.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: action.fileName,
      })
    );
    return {
      success: true,
    };
  }
}
