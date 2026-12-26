import { createRequire } from "node:module";
import { createGunzip } from "node:zlib";
import { Readable } from "node:stream";
const require = createRequire(import.meta.url);
export const max = 25000000;
export function fail(message, sourceStatus = 400) {
  throw Object.assign(Error(message), { sourceStatus });
}
const normalize = (text) =>
  text.trim().replace(/\s+/g, " ").replace(/[“”]/g, '"');
const licenses = [
  "MIT",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
].map((id) => [
  id,
  require("spdx-license-list/licenses/" + id + ".json").licenseText,
]);
function terms(text) {
  return normalize(
    text.replace(
      /^\s*(?:(?:MIT|ISC|BSD [23]-Clause) License:?\s+)?(?:Copyright [^\n]{1,240}\n)+/i,
      "",
    ),
  );
}
export function identify(text) {
  if (!text) return null;
  for (const [id, reference] of licenses) {
    if (
      id === "Apache-2.0"
        ? normalize(text) === normalize(reference)
        : /^\s*(?:(?:MIT|ISC|BSD [23]-Clause) License:?\s+)?Copyright /i.test(
            text,
          ) && terms(text) === terms(reference)
    )
      return id;
  }
  return null;
}
export function excluded(s) {
  return (
    /^(?:__proto__|constructor|\.git|\.svn|\.hg|\.ssh|\.aws|\.npmrc|\.pypirc|\.netrc|\.env(?!\.example$).*|node_modules|credentials(?:\.json)?|id_rsa|id_ed25519|__MACOSX|\.DS_Store|\.venv|venv|\.pytest_cache|__pycache__|\.next|\.cache|\.idea|\.vscode|\.playwright-cli|\.terraform|\.codex|\.local|\.kube|\.gnupg|\.docker|\.config|\.history|\.yarnrc(?:\.yml)?|\.git-credentials|secrets?(?:\..*)?|service[-_]?account.*\.json)$|\.(?:pem|pfx|p12|key|sqlite.*|db|zip|tar|7z|rar|exe|log|pyc|tfstate)$/i.test(
      s,
    ) ||
    (/\.gz$/i.test(s) && !s.endsWith(".json.gz"))
  );
}
export function credentials(name, text, warnings) {
  const reject = () =>
    fail(
      "Possible credential in " +
        name +
        ". Review and remove it before sharing.",
    );
  if (
    /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-(?:proj-)?|sk_live_|xox[baprs]-)[\w-]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16}|(?:postgres(?:ql)?|mysql|mongodb):\/\/[^\s/:]+:[^\s@]+@/i.test(
      text,
    )
  )
    reject();
  const pattern =
    /(?:api[_-]?key|password|secret|access_token|auth_token)["']?[ \t]*[:=][ \t]*(["'`]?)([A-Za-z0-9+_/=.~-]{16,})/gi;
  for (const m of text.matchAll(pattern)) {
    const [, quote, value] = m;
    if (
      !quote &&
      /^[a-zA-Z_]\w*(?:\.\w+)*$/.test(value) &&
      /^\s*(?:\?\.\w+)?\(/.test(
        text.slice(m.index + m[0].length, m.index + m[0].length + 16),
      )
    )
      continue;
    if (
      /(^|\/)(?:tests?\/|[^/]+\.test\.)/.test(name) &&
      /(?:^|[-_])(?:test|dummy|fixture|fake|example|canary|sentinel|redact(?:ed)?|notreal|placeholder|confidential|private|do.?not.?log)(?:[-_]|$)/i.test(
        value,
      )
    ) {
      warnings.add(name);
      continue;
    }
    reject();
  }
}
export async function scan(name, bytes, warnings) {
  if (!name.endsWith(".json.gz")) {
    credentials(name, bytes.toString("latin1"), warnings);
    return 0;
  }
  const stream = Readable.from([bytes]).pipe(createGunzip());
  let n = 0,
    tail = "";
  for await (const chunk of stream) {
    n += chunk.length;
    if (n > 32000000) fail("Compressed JSON exceeds 32 MB when expanded.");
    const text = tail + chunk.toString("latin1");
    credentials(name, text, warnings);
    tail = text.slice(-512);
  }
  return n;
}
