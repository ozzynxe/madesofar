// Run from a tools directory outside the project. Nothing is sent by pack or check.
import {
  readFileSync,
  writeFileSync,
  lstatSync,
  readdirSync,
  mkdirSync,
  rmSync,
  mkdtempSync,
  realpathSync,
  existsSync,
} from "node:fs";
import { join, resolve, dirname, relative, isAbsolute } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { zipSync, unzipSync } from "fflate";
import { excluded, scan, identify, max } from "./source-check.mjs";
const {
  positionals: [action, file, ...paths],
  values: options,
} = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries(
    ["root", "handle", "title", "install", "test", "build", "cwd", "local"].map(
      (k) => [k, { type: "string" }],
    ),
  ),
});
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
function abort(message) {
  throw Error(message);
}
function safe(name) {
  if (
    !name ||
    name.length > 220 ||
    name.split("/").length > 18 ||
    name
      .split("/")
      .some(
        (part) =>
          !part || /[. ]$|[\\:\x00-\x1f<>|?*"]/.test(part) || excluded(part),
      )
  )
    abort("Check path " + name);
}
function report(data, meta) {
  writeFileSync(
    file + ".json",
    JSON.stringify({ ...meta, digest: sha(data), size: data.length }, null, 2),
    { mode: 0o600 },
  );
}
async function pack() {
  const root = realpathSync(options.root || ".");
  if (
    !paths.length ||
    !relative(root, resolve(file)).startsWith(
      ".." + (process.platform === "win32" ? "\\" : "/"),
    )
  )
    abort("Choose specific paths and a new ZIP outside the source folder.");
  const files = Object.create(null),
    skipped = [],
    warnings = new Set();
  let expanded = 0;
  async function visit(name) {
    const full = join(root, name);
    if (
      isAbsolute(name) ||
      name.split("/").some((n) => !n || n === "." || n === "..") ||
      name.includes("\\")
    )
      abort("Use relative paths.");
    const stat = lstatSync(full),
      leaf = name.split("/").at(-1);
    if (
      stat.isSymbolicLink() ||
      excluded(leaf) ||
      (/^\.|^(?:artifacts|out|output|build|dist|target|coverage|backups|state|tmp|uploads|logs|data-private|private|customer[s]?|drafts|\.cache)$|\.(?:tsbuildinfo|bak|dump|sqlitedb)$/i.test(
        leaf,
      ) &&
        ![".env.example", ".gitignore", ".dockerignore"].includes(leaf))
    ) {
      skipped.push(name);
      return;
    }
    safe(name);
    const actual = realpathSync(full);
    if (relative(root, actual).startsWith(".."))
      abort("Outside source folder.");
    if (stat.isDirectory()) {
      for (const child of readdirSync(full).sort())
        await visit(name + "/" + child);
      return;
    }
    if (
      !stat.isFile() ||
      stat.size > 15000000 ||
      (expanded += stat.size) > 100000000
    )
      abort("Check size or type of " + name);
    const bytes = readFileSync(full);
    expanded += await scan(name, bytes, warnings);
    if (expanded > 100000000) abort("Expanded package exceeds 100 MB.");
    files[name] = [bytes, { mtime: new Date(2020, 0, 1) }];
  }
  for (const p of paths) await visit(p);
  const names = Object.keys(files);
  if (!names.length || names.length > 5000) abort("Choose 1–5000 files.");
  const license = names.find((n) => /^license(?:\.md|\.txt)?$/i.test(n));
  const bytes = zipSync(files, { level: 3 });
  if (bytes.length > max) abort("Source exceeds 25 MB.");
  writeFileSync(file, bytes, { flag: "wx", mode: 0o600 });
  const summary = {
    files: names,
    skipped,
    expanded,
    warnings: [...warnings],
    license: license ? identify(files[license][0].toString()) : null,
    readiness: [],
  };
  report(bytes, summary);
  console.log(
    JSON.stringify({
      ...summary,
      files: names.length,
      size: bytes.length,
      review: file + ".json",
    }),
  );
}
async function run() {
  if (!file) abort("Use pack, check or send and a ZIP path.");
  if (action === "pack") return pack();
  const data = readFileSync(file),
    manifest = JSON.parse(readFileSync(file + ".json", "utf8"));
  if (sha(data) !== manifest.digest || data.length > max)
    abort("Package changed. Rebuild and review.");
  if (action === "check") {
    const temp = mkdtempSync(join(tmpdir(), "source-check-")),
      root = join(temp, "app");
    try {
      const home = join(temp, "home");
      mkdirSync(home);
      mkdirSync(root);
      let total = 0;
      const files = unzipSync(data, {
        filter: (f) => {
          safe(f.name);
          if ((total += f.originalSize) > 100000000) abort("Too large.");
          return true;
        },
      });
      for (const [name, bytes] of Object.entries(files)) {
        const path = join(root, name);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, bytes);
      }
      const cwd = resolve(root, options.cwd || ".");
      if (relative(root, cwd).startsWith("..") || !existsSync(cwd))
        abort("Choose a project directory inside the ZIP.");
      const scope = options.cwd || "project";
      if (!/^[a-zA-Z0-9._/-]{1,70}$/.test(scope))
        abort("Use a short check folder name.");
      const readiness = manifest.readiness.filter(
        (r) => r.scope && r.scope !== scope,
      );
      const current = { scope, passed: [], failed: [] };
      readiness.push(current);
      report(data, { ...manifest, readiness });
      for (const step of ["install", "build", "test"]) {
        if (!options[step]) continue;
        const argv = JSON.parse(options[step]);
        if (
          !Array.isArray(argv) ||
          !argv.length ||
          argv.some((x) => typeof x !== "string")
        )
          abort("Use a JSON command array.");
        const result = spawnSync(argv[0], argv.slice(1), {
          cwd,
          timeout: 300000,
          stdio: ["ignore", "inherit", "inherit"],
          env: {
            PATH: process.env.PATH,
            HOME: home,
            TMPDIR: temp,
            CI: "true",
            PYTHONPATH: join(root, "src"),
            VIRTUAL_ENV: join(temp, "env"),
          },
        });
        if (result.status !== 0) {
          current.failed.push(step);
          report(data, { ...manifest, readiness });
          abort(step + " failed. Review the report.");
        }
        current.passed.push(step);
      }
      if (!current.passed.length)
        abort("Specify the reviewed commands to check.");
      report(data, { ...manifest, readiness });
      console.log("Passed in a clean copy:", current.passed.join(", "));
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
    return;
  }
  if (action !== "send" || !options.handle || !options.title)
    abort("Use send with --handle and --title after file review.");
  if (options.local && !/^\d{1,5}$/.test(options.local))
    abort("Invalid local port");
  const base = options.local
    ? "http://127.0.0.1:" + options.local
    : "https://madesofar.com";
  async function post(body) {
    const r = await fetch(base + "/api", {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const value = await r.json();
    if (!r.ok) abort(value.error);
    return value;
  }
  const { url, id, key } = await post({
    action: "requestUpload",
    title: options.title,
    handle: options.handle.replace(/^@/, ""),
    size: data.length,
    digest: manifest.digest,
    readiness: manifest.readiness,
  });
  console.log(
    "Approve this private upload within 10 minutes:",
    url,
    "ZIP fingerprint:",
    manifest.digest.slice(0, 12),
  );
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const { state } = await post({ action: "pollUpload", id, key });
    if (state === "waiting") continue;
    if (state !== "approved") abort("Request closed.");
    const r = await fetch(base + "/api/v1/uploads/" + id, {
      method: "POST",
      redirect: "error",
      headers: {
        "content-type": "application/zip",
        authorization: "Bearer " + key,
      },
      body: data,
    });
    const result = await r.json();
    if (!r.ok) abort(result.error);
    console.log(
      "Private upload ready for review at",
      url,
      "One-hour review code:",
      result.upload,
    );
    return;
  }
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
