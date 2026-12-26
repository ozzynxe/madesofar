// Run with Node 22+. Credentials never appear in output or command arguments.
import {
  mkdirSync,
  lstatSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  renameSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
const site = "https://madesofar.com";
export async function connect(
  [cmd, handle, arg],
  { home = homedir(), request = fetch, input = process.stdin } = {},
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
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    if (token && body) headers["Idempotency-Key"] = randomUUID();
    const r = await request(site + route, {
      method: body ? "POST" : "GET",
      headers,
      redirect: "error",
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    const result = await r.json();
    if (!r.ok)
      throw Object.assign(
        Error(result.error || "Request failed (" + r.status + ")"),
        { status: r.status },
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
  if (cmd === "reviews") return call(api + "reviews", null, key.secret);
  if (!/^[a-f0-9-]{36}$/.test(arg)) throw Error("Provide a project ID.");
  if (project && project !== arg)
    throw Error("Wrong project for this connection.");
  const board = api + "projects/" + arg + "/collaboration";
  if (cmd === "board") return call(board, null, key.secret);
  if (cmd === "change" || cmd === "manage") {
    let text = "";
    for await (const chunk of input) text += chunk;
    const body = JSON.parse(text);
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
