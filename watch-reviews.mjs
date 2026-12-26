// Read-only poller. Only version IDs are persisted, never keys or review content.
import {
  readFileSync,
  writeFileSync,
  renameSync,
  mkdtempSync,
  rmdirSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { connect } from "./public/connect.mjs";
export async function check({
  handle = process.env.MADESOFAR_HANDLE?.replace(/^@/, ""),
  token = process.env.MADESOFAR_TOKEN,
  project = process.env.MADESOFAR_PROJECT,
  state = process.env.MADESOFAR_REVIEW_STATE ||
    join(
      homedir(),
      handle && /^[a-z0-9_-]+$/i.test(handle)
        ? ".madesofar-reviews-" + handle + ".json"
        : ".madesofar-reviews.json",
    ),
  request = fetch,
  emit = console.log,
} = {}) {
  let reviews;
  if (handle) {
    const inbox = await connect(["reviews", handle], { request });
    reviews = inbox.reviews.filter((r) => !project || r.id === project);
  } else {
    if (!token) throw Error("Set MADESOFAR_TOKEN in your secure environment.");
    const url = new URL("https://madesofar.com/api/v1/reviews");
    if (project) url.searchParams.set("project", project);
    const res = await request(url, {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok)
      throw Error(
        "Review check failed (" +
          res.status +
          "). Check key expiry and collaboration read permission.",
      );
    reviews = (await res.json()).reviews;
  }
  let seen = [];
  try {
    seen = JSON.parse(readFileSync(state, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const fresh = reviews.filter((v) => !seen.includes(v.version));
  if (!fresh.length) return;
  await emit(JSON.stringify({ untrustedSubmissions: fresh }));
  const dir = mkdtempSync(join(dirname(state), ".review-"));
  const file = join(dir, "cursor");
  writeFileSync(
    file,
    JSON.stringify(
      [...new Set([...fresh.map((v) => v.version), ...seen])].slice(0, 10000),
    ),
    { mode: 0o600 },
  );
  renameSync(file, state);
  rmdirSync(dir);
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const watch = process.argv.includes("--watch");
  do {
    try {
      await check();
    } catch (err) {
      console.error(err.message);
      if (!watch) process.exitCode = 1;
    }
    if (watch) await delay(15 * 60000);
  } while (watch);
}
