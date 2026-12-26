import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
export function objectStore(root, env = process.env) {
  const Bucket = env.SOURCE_BUCKET;
  if (Bucket) {
    const client = new S3Client({
      region: "eu-north-1",
      credentials: {
        accessKeyId: env.SOURCE_ACCESS_ID,
        secretAccessKey: env.SOURCE_ACCESS_SECRET,
      },
    });
    const params = (token) => ({ Bucket, Key: "source/" + token + ".zip" });
    return {
      put: (key, Body) =>
        client.send(
          new PutObjectCommand({
            ...params(key),
            Body,
            ContentType: "application/zip",
            ServerSideEncryption: "AES256",
          }),
        ),
      get: async (key) =>
        (await client.send(new GetObjectCommand(params(key)))).Body,
      remove: (key) => client.send(new DeleteObjectCommand(params(key))),
    };
  }
  if (env.PUBLIC_ORIGIN) throw Error("Configure private source storage.");
  if (!root) {
    const map = new Map();
    return {
      put: (k, b) => map.set(k, b),
      get: (k) => map.get(k),
      remove: (k) => map.delete(k),
    };
  }
  const path = (k) => join(root, k + ".zip");
  return {
    async put(k, b) {
      await mkdir(root, { mode: 0o700, recursive: true });
      await writeFile(path(k), b, { mode: 0o600, flag: "wx" });
    },
    get: (k) => readFile(path(k)),
    remove: (k) => rm(path(k), { force: true }),
  };
}
