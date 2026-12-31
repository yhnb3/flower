import { AwsClient } from "aws4fetch";
import { createHash } from "node:crypto";

export function createObjects(env) {
  const {
    R2_ACCOUNT_ID: account,
    R2_BUCKET: bucket,
    R2_ACCESS_KEY_ID: accessKeyId,
    R2_SECRET_ACCESS_KEY: secretAccessKey,
  } = env;
  if (
    !/^[a-f0-9]{32}$/.test(account ?? "") ||
    !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket ?? "") ||
    !accessKeyId ||
    !secretAccessKey
  )
    throw Error("R2 configuration missing");
  const aws = new AwsClient({
    service: "s3",
    region: "auto",
    accessKeyId,
    secretAccessKey,
    retries: 1,
  });
  function url(user, ref) {
    const scope = createHash("sha256").update(user).digest("hex");
    return `https://${account}.r2.cloudflarestorage.com/${bucket}/studio/v1/${scope}/${ref.hash}`;
  }
  async function exists(user, ref) {
    const response = await aws.fetch(url(user, ref), {
      method: "HEAD",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404) return false;
    if (
      !response.ok ||
      Number(response.headers.get("content-length")) !== ref.bytes ||
      response.headers.get("content-type") !== ref.type
    )
      throw Error("Object unavailable");
    return true;
  }
  async function sign(user, ref, write) {
    if (write && (await exists(user, ref))) return null;
    // Bind uploads to one new key, MIME type and byte count. The browser sets Content-Length.
    const signed = await aws.sign(url(user, ref) + "?X-Amz-Expires=300", {
      method: write ? "PUT" : "GET",
      headers: write
        ? {
            "Content-Type": ref.type,
            "Content-Length": String(ref.bytes),
            "If-None-Match": "*",
          }
        : {},
      aws: { signQuery: true, allHeaders: true },
    });
    return signed.url;
  }
  return { exists, sign };
}
