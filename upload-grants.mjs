import { randomUUID, randomBytes } from "node:crypto";
import { fail, max } from "./public/source-check.mjs";
export function uploadGrants({ limited, sql, uploads }) {
  const requests = new Map();
  function handle(body, owner, client, base) {
    const { action, id } = body,
      now = Date.now();
    for (const [k, v] of requests) if (v.expires < now) requests.delete(k);
    if (action === "requestUpload") {
      if (requests.size >= 400 || limited("grant:" + client, 15, 3600000))
        fail("Try again later.", 429);
      const { digest, size, title, handle, readiness } = body;
      if (
        typeof title !== "string" ||
        !title.trim() ||
        title.length > 90 ||
        typeof handle !== "string" ||
        handle.length > 70 ||
        typeof digest !== "string" ||
        !/^[a-f0-9]{64}$/.test(digest) ||
        !Number.isInteger(size) ||
        size <= 0 ||
        size > max
      )
        fail("Check your title, handle and ZIP.");
      const account = sql(
        "SELECT owner FROM creators WHERE handle=? COLLATE NOCASE",
        handle,
      )[0];
      if (!account) fail("Check your public Made So Far handle.");
      const id = randomUUID(),
        key = randomBytes(32).toString("hex");
      const valid = (values) =>
        ["install", "build", "test"].filter(
          (k) => Array.isArray(values) && values.includes(k),
        );
      const checks = Array.isArray(readiness)
        ? readiness
            .slice(0, 12)
            .filter(
              (r) =>
                typeof r?.scope === "string" &&
                /^[a-zA-Z0-9._/-]{1,70}$/.test(r.scope),
            )
            .map((r) => ({
              scope: r.scope,
              passed: valid(r.passed),
              failed: valid(r.failed),
            }))
        : [];
      requests.set(id, {
        key,
        owner: account.owner,
        title,
        digest,
        size,
        readiness: checks,
        state: "waiting",
        expires: now + 600000,
      });
      return { id, key, url: base + "/agents#upload=" + id };
    }
    const r = requests.get(id);
    if (!r) fail("Upload request unavailable or expired.", 404);
    if (action === "pollUpload") {
      if (!r.key || body.key !== r.key) fail("Invalid request.", 403);
      return { state: r.state };
    }
    if (!owner || r.owner !== owner)
      fail("Sign in with the account that requested this upload.", 403);
    if (action === "decideUpload") {
      if (r.state !== "waiting" || typeof body.allow !== "boolean")
        fail("This request is already closed.", 409);
      r.state = body.allow ? "approved" : "declined";
    }
    return {
      state: r.state,
      title: r.title,
      size: r.size,
      digest: r.digest,
      readiness: r.readiness,
      expires: r.expires,
      upload: r.upload,
    };
  }
  async function receive(req, id) {
    const r = requests.get(id);
    if (
      !r ||
      !r.key ||
      r.state !== "approved" ||
      r.expires < Date.now() ||
      req.headers.authorization !== "Bearer " + r.key
    )
      fail("One-time permission missing or expired.", 403);
    r.state = "receiving";
    delete r.key;
    try {
      if (Number(req.headers["content-length"]) !== r.size)
        fail("File size changed.");
      const z = await uploads.stage(r.owner, req, r);
      r.upload = z.upload;
      r.state = "ready";
      r.expires = Date.now() + 3600000;
      return z;
    } catch (e) {
      r.state = "failed";
      throw e;
    }
  }
  return { handle, receive };
}
