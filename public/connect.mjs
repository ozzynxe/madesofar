// Run with Node 22+. Credentials never appear in output or command arguments.
import {
  existsSync,
  mkdirSync,
  lstatSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  renameSync,
} from "node:fs";
import { join, resolve, isAbsolute } from "node:path";
import { homedir } from "node:os";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
const site = "https://madesofar.com";
export async function connect(
  [cmd, handle, arg],
  {
    home = homedir(),
    request = fetch,
    input = process.stdin,
    emit = console.log,
    onRecheck,
  } = {},
) {
  handle = handle?.replace(/^@/, "").toLowerCase();
  const identity = handle;
  const [name, project, ...extra] = (identity || "").split(":");
  if (
    extra.length ||
    (project !== undefined && !/^[a-f0-9-]{36}$/.test(project))
  )
    throw Error("Use HANDLE or HANDLE:PROJECT_ID.");
  handle = name;
  if (!handle || !/^[-a-z0-9_.]{1,70}$/.test(handle) || handle.startsWith("."))
    throw Error("Use a Made So Far handle.");
  const dir = join(home, ".madesofar");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = lstatSync(dir);
  if (
    !stat.isDirectory() ||
    process.platform === "win32" ||
    stat.mode & 0o077 ||
    stat.uid !== process.getuid()
  )
    throw Error(
      "Use a private Mac or Linux home directory with owner-only access to ~/.madesofar.",
    );
  const path = join(
      dir,
      project ? handle + ":" + project + ".json" : handle + ".json",
    ),
    pending = path + ".pending";
  const save = (file, data) => {
    const tmp = join(dir, randomUUID());
    writeFileSync(tmp, JSON.stringify(data), { mode: 0o600, flag: "wx" });
    renameSync(tmp, file);
  };
  function read(file) {
    try {
      const stat = lstatSync(file);
      if (!stat.isFile() || stat.uid !== process.getuid() || stat.mode & 0o077)
        throw Error();
      return JSON.parse(readFileSync(file, "utf8"));
    } catch {
      throw Error("No private connection found. Start a connection first.");
    }
  }
  async function call(route, body, token) {
    const binary = Buffer.isBuffer(body);
    const headers = {
      "Content-Type": binary ? "application/zip" : "application/json",
    };
    if (token) headers.Authorization = "Bearer " + token;
    if (token && body) headers["Idempotency-Key"] = randomUUID();
    const r = await request(site + route, {
      method: body ? "POST" : "GET",
      headers,
      redirect: "error",
      body: binary ? body : body && JSON.stringify(body),
      signal: AbortSignal.timeout(binary ? 120000 : 30000),
    });
    const result = await r.json();
    if (!r.ok)
      throw Object.assign(
        Error(result.error || "Request failed (" + r.status + ")"),
        { status: r.status, field: result.field },
      );
    return result;
  }
  if (cmd === "start") {
    const { id, ticket, url, code } = await call("/api", {
      action: "startAgent",
      project,
      handle,
      label: arg || "My coding agent",
    });
    save(pending, { id, ticket });
    return { url, code, expiresInMinutes: 10 };
  }
  if (cmd === "wait") {
    for (let i = 0; i < 120; i++) {
      try {
        return await connect(["finish", identity], { home, request });
      } catch (err) {
        if (err.status !== 409 || !err.message.startsWith("Waiting")) throw err;
      }
      await delay(5000);
    }
    throw Error("Approval expired. Start a new connection.");
  }
  if (cmd === "finish") {
    const { id, ticket } = read(pending);
    const result = await call("/api", { action: "finishAgent", id, ticket });
    save(path, result);
    unlinkSync(pending);
    return { connected: true, expires: result.expires };
  }
  const key = read(path);
  if (key.expires < Date.now())
    throw Error("Connection expired. Reconnect in Made So Far.");
  const api = "/api/v1/";
  if (cmd === "inbox") return call(api + "collaboration", null, key.secret);
  if (cmd === "revisions") return call(api + "revisions", null, key.secret);
  if (cmd === "watch-revisions" || cmd === "watch-reviews") {
    const contributor = cmd === "watch-revisions";
    const cursor = path + "." + cmd;
    const seen = new Set(existsSync(cursor) ? read(cursor) : []);
    do {
      const data = await call(
        api + (contributor ? "revisions" : "reviews"),
        null,
        key.secret,
      );
      let checked = 0;
      for (const row of data.revisions || data.reviews) {
        if (seen.has(row.version)) continue;
        const event = contributor
          ? "revision-request"
          : row.recheck
            ? "re-review"
            : "review";
        if (event === "re-review" && onRecheck && !row.recommendation) {
          const route = api + "projects/" + row.id + "/collaboration";
          const get = async (version) => {
            const x = await call(
              route + "?version=" + encodeURIComponent(version),
              null,
              key.secret,
            );
            if (
              x.project !== row.id ||
              x.task !== row.task ||
              x.version !== version
            )
              throw Error("Submission changed.");
            return x;
          };
          const previous = await get(row.recheck.previous).catch((err) => {
            if (err.status !== 404) throw err;
          });
          const current = row.change ? await get(row.version) : undefined;
          const draft = await onRecheck({ review: row, previous, current });
          if (draft)
            await call(
              route,
              {
                op: "recommend",
                task: row.task,
                version: row.version,
                decision: draft.decision,
                note: draft.note,
                assessments: draft.assessments,
                resolved: draft.resolved,
                findings: draft.findings,
              },
              key.secret,
            );
        }
        await emit(JSON.stringify({ event, untrusted: row }));
        seen.add(row.version);
        save(cursor, [...seen].slice(-10000));
        checked++;
      }
      if (arg === "--once") return { checked };
      await delay(15 * 60000);
    } while (true);
  }
  if (cmd === "reviews") return call(api + "reviews", null, key.secret);
  if (!/^[a-f0-9-]{36}$/.test(arg)) throw Error("Provide a project ID.");
  if (project && project !== arg)
    throw Error("Wrong project for this connection.");
  const board = api + "projects/" + arg + "/collaboration";
  const releases = api + "projects/" + arg + "/releases";
  if (cmd === "preflight")
    return call(releases + "?preflight=1", null, key.secret);
  if (["compare-source", "verify-build"].includes(cmd)) {
    let raw = "";
    for await (const part of input) raw += part;
    const { root, baseline, files } = JSON.parse(raw);
    if (
      !Array.isArray(files) ||
      !files.length ||
      files.length > 10000 ||
      !root ||
      !baseline ||
      resolve(root) === resolve(baseline)
    )
      throw Error(
        "Provide two separate local directories and a list of relative files.",
      );
    const current = await call(releases + "?preflight=1", null, key.secret);
    const fingerprint = (dir, file) => {
      if (
        !lstatSync(dir).isDirectory() ||
        typeof file !== "string" ||
        !file ||
        isAbsolute(file) ||
        file.includes("\\") ||
        file
          .split("/")
          .some(
            (part) =>
              !part ||
              part === "." ||
              part === ".." ||
              part.startsWith(".env") ||
              part === ".git",
          )
      )
        throw Error(
          "Use relative source or artifact paths in a clean workspace.",
        );
      let path = dir;
      for (const part of file.split("/")) {
        path = join(path, part);
        const stat = lstatSync(path, { throwIfNoEntry: false });
        if (!stat) return null;
        if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile()))
          throw Error("Use regular files only.");
      }
      return createHash("sha256").update(readFileSync(path)).digest("hex");
    };
    const changed = [],
      missing = [],
      manifest = [];
    for (const file of [...new Set(files)].sort()) {
      const a = fingerprint(baseline, file),
        b = fingerprint(root, file);
      if (!a || !b) missing.push(file);
      else if (a !== b) changed.push(file);
      manifest.push([file, a, b]);
    }
    const matches = !changed.length && !missing.length;
    const digest = (i) =>
      createHash("sha256")
        .update(JSON.stringify(manifest.map((x) => [x[0], x[i]])))
        .digest("hex");
    const result = {
      base: current.base,
      matches,
      compared: manifest.length,
      changed,
      missing,
      baselineDigest: digest(1),
      workingDigest: digest(2),
    };
    if (cmd === "verify-build")
      result.evidence = matches
        ? "Matched " +
          manifest.length +
          " supplied deployment files to the production build. SHA-256 manifest " +
          result.workingDigest
        : "Deployment files differ or are missing. Investigate before confirming.";
    else
      result.warning = matches
        ? null
        : "Working source differs from the baseline. Preserve changes and retest before integrating.";
    return result;
  }
  if (cmd === "releases") return call(releases, null, key.secret);
  if (["release", "check-patch", "stage-release"].includes(cmd)) {
    let text = "";
    for await (const chunk of input) text += chunk;
    const data = JSON.parse(text);
    if (cmd === "release") return call(releases, data, key.secret);
    const inbox = await call(releases, null, key.secret);
    if (data.base !== inbox.base)
      throw Error("Source changed. Refresh releases and check the new base.");
    if (cmd === "stage-release") {
      if (
        !data.release ||
        inbox.releases[0]?.release !== data.release ||
        inbox.source?.provider !== "snapshot"
      )
        throw Error("Choose the latest snapshot release.");
      const stat = lstatSync(data.zip);
      if (!stat.isFile() || stat.size > 25000000)
        throw Error("Use a reviewed ZIP file up to 25 MB.");
      const bytes = readFileSync(data.zip);
      if (createHash("sha256").update(bytes).digest("hex") !== data.sha256)
        throw Error("The reviewed ZIP digest changed. Check the file first.");
      const { upload, revision } = await call(
        api + "snapshots",
        bytes,
        key.secret,
      );
      return call(
        releases,
        {
          op: "stage",
          release: data.release,
          base: inbox.base,
          upload,
          revision,
        },
        key.secret,
      );
    }
    const item = inbox.items.find((x) => x.version === data.version);
    if (!item?.patch || item.release)
      throw Error("Choose an accepted change file outside a release.");
    const result = await call(
      board + "?version=" + encodeURIComponent(item.version),
      null,
      key.secret,
    );
    if (
      result.version !== item.version ||
      result.project !== arg ||
      result.change.revision !== item.originalBase
    )
      throw Error("Unexpected patch version.");
    if (!data.root || !lstatSync(data.root).isDirectory())
      throw Error("Provide an isolated workspace root.");
    const check = spawnSync("git", ["apply", "--no-index", "--check", "-"], {
      cwd: data.root,
      input: result.patch,
      encoding: "utf8",
      timeout: 30000,
    });
    if (check.error || check.signal || ![0, 1].includes(check.status))
      throw Error("Could not check the patch. Inspect it manually.");
    return {
      version: item.version,
      clean: check.status === 0,
      baseChanged: item.originalBase !== inbox.base,
      warnings: inbox.drift.warnings,
      lastDeployed: inbox.drift.lastDeployed,
      workingRevision: data.workingRevision,
      workingCopyChanged: data.workingRevision
        ? data.workingRevision !== (data.baselineDigest || inbox.base)
        : null,
      files: item.files,
      diagnostic: check.stderr.slice(0, 1000),
    };
  }
  if (cmd === "board") return call(board, null, key.secret);
  if (cmd === "change" || cmd === "manage" || cmd === "recommend") {
    let text = "";
    for await (const chunk of input) text += chunk;
    const body = JSON.parse(text);
    if (cmd === "recommend")
      return call(board, { ...body, op: "recommend" }, key.secret);
    if (cmd === "change")
      return call(
        board + "?version=" + encodeURIComponent(body.version),
        null,
        key.secret,
      );
    return call(board, body, key.secret);
  }
  throw Error("Unknown command.");
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    console.log(JSON.stringify(await connect(process.argv.slice(2))));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
