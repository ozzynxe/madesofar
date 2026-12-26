import { randomUUID, createHash } from "node:crypto";
import { crc32 } from "node:zlib";
import { fromBufferPromise } from "yauzl";
import { Zip, ZipDeflate } from "fflate";
import { objectStore } from "./objects.mjs";
import { scan, excluded, identify, fail, max } from "./public/source-check.mjs";

export async function inspectZip(raw) {
  if (!Buffer.isBuffer(raw) || !raw.length || raw.length > max)
    fail("Choose a ZIP up to 25 MB.");
  try {
    const zip = await fromBufferPromise(raw, {
      lazyEntries: true,
      strictFileNames: true,
    });
    if (zip.entryCount > 5000) fail("Include at most 5,000 files and folders.");
    let total = 0;
    const files = new Map(),
      seen = new Set(),
      dirs = new Set();
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName.normalize("NFC"),
        dir = name.endsWith("/"),
        parts = (dir ? name.slice(0, -1) : name).split("/");
      const mode = (entry.externalFileAttributes >>> 16) & 0xf000;
      if (
        (mode && mode !== (dir ? 0x4000 : 0x8000)) ||
        entry.isEncrypted() ||
        name.length > 220 ||
        parts.length > 18 ||
        parts.some(
          (s) =>
            !s ||
            /[. ]$|[\\:\x00-\x1f\x7f<>|?*"\u202a-\u202e\u2066-\u2069]/.test(
              s,
            ) ||
            /^(?:con|nul|prn|aux|com\d|lpt\d)(?:\.|$)/i.test(s) ||
            excluded(s),
        )
      )
        fail(
          "Remove private files, dependencies, links, nested archives and unsafe paths. Check " +
            name.slice(0, 100),
        );
      const key = parts.join("/").toLowerCase();
      if (seen.has(key) || (!dir && dirs.has(key)))
        fail("Remove conflicting file names.");
      for (let i = 1; i < parts.length; i++) {
        const parent = parts.slice(0, i).join("/").toLowerCase();
        if (seen.has(parent) && !dirs.has(parent))
          fail("Remove conflicting paths.");
        dirs.add(parent);
      }
      seen.add(key);
      if (dir) {
        dirs.add(key);
        continue;
      }
      if (
        (total += entry.uncompressedSize) > 100000000 ||
        entry.uncompressedSize > 15000000
      )
        fail("Limit expanded source to 100 MB and each file to 15 MB.");
      files.set(name, entry);
    }
    if (!files.size) fail("The archive is empty.");
    const names = [...files.keys()].sort(),
      root = names[0].split("/")[0] + "/",
      prefix = names.every((n) => n.startsWith(root)) ? root : "";
    const warnings = new Set(),
      parts = [],
      paths = [];
    let licenseText = "",
      count = 0,
      size = 0;
    const writer = new Zip((err, chunk) => {
      if (err) throw err;
      if ((size += chunk.length) > max) fail("The repacked ZIP exceeds 25 MB.");
      parts.push(chunk);
    });
    for (const name of names) {
      const entry = files.get(name),
        path = name.slice(prefix.length);
      const stream = await zip.openReadStreamPromise(entry),
        bytes = Buffer.alloc(entry.uncompressedSize);
      let offset = 0;
      for await (const c of stream) {
        bytes.set(c, offset);
        offset += c.length;
      }
      if (offset !== bytes.length || crc32(bytes) !== entry.crc32)
        fail("Corrupt ZIP entry.");
      total += await scan(path, bytes, warnings);
      if (total > 100000000) fail("Expanded source exceeds 100 MB.");
      if (/^license(?:\.txt|\.md)?$/i.test(path)) {
        if (++count > 1 || bytes.length > 64000)
          fail("Use one top-level license file up to 64 KB.");
        licenseText = bytes.toString("utf8");
      }
      paths.push(path);
      const file = new ZipDeflate(path, { level: 3 });
      file.mtime = new Date(2020, 0, 1);
      writer.add(file);
      for (let i = 0; i < bytes.length; i += 65536)
        file.push(bytes.subarray(i, i + 65536), i + 65536 >= bytes.length);
      if (!bytes.length) file.push(bytes, true);
    }
    writer.end();
    const license = identify(licenseText),
      data = Buffer.concat(parts, size);
    return {
      data,
      files: paths,
      warnings: [...warnings],
      expanded: total,
      license,
      licenseText: license ? licenseText : null,
      revision: createHash("sha256").update(data).digest("hex"),
    };
  } catch (e) {
    if (e.sourceStatus) throw e;
    fail(
      "Invalid or unsupported ZIP. Choose a standard unencrypted source archive.",
    );
  }
}

export function snapshots({
  db,
  sql,
  run,
  limited,
  origin,
  objects = objectStore(),
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS snapshots(token TEXT PRIMARY KEY,owner TEXT,id TEXT,revision TEXT,created INTEGER,files TEXT,license TEXT,notice TEXT,data BLOB, UNIQUE(id,revision));
 CREATE INDEX IF NOT EXISTS snapshotOwner ON snapshots(owner)`);
  db.exec(`CREATE TABLE IF NOT EXISTS sourceObjects(token TEXT PRIMARY KEY,bytes INTEGER,details TEXT);
 CREATE TABLE IF NOT EXISTS sourceTrash(token TEXT PRIMARY KEY);
 CREATE TRIGGER IF NOT EXISTS dropSource AFTER DELETE ON snapshots BEGIN
 INSERT OR IGNORE INTO sourceTrash SELECT token FROM sourceObjects WHERE token=old.token;
 DELETE FROM sourceObjects WHERE token=old.token;
 END;`);
  const clean = () =>
    run(
      "DELETE FROM snapshots WHERE id IS NULL AND created<?",
      Date.now() - 3600000,
    );
  async function collect() {
    clean();
    for (const { token } of sql("SELECT token FROM sourceTrash LIMIT 100")) {
      if (token === pending) continue;
      await objects.remove(token);
      run("DELETE FROM sourceTrash WHERE token=?", token);
    }
  }
  let pending;
  const sweep = () =>
    collect().catch(() => console.warn("Source cleanup will retry."));
  sweep();
  setInterval(sweep, 60000).unref();
  let busy = false;
  function review(owner, token) {
    const row = sql(
      "SELECT token,revision,license,files FROM snapshots WHERE owner=? AND token=? AND id IS NULL AND created>?",
      owner,
      token,
      Date.now() - 3600000,
    )[0];
    if (!row) fail("Upload unavailable or expired. Upload again.", 409);
    return {
      ...JSON.parse(
        sql("SELECT details FROM sourceObjects WHERE token=?", token)[0]
          ?.details || "{}",
      ),
      upload: token,
      revision: row.revision,
      files: JSON.parse(row.files),
      license: row.license,
      openSource: !!row.license,
    };
  }
  async function stage(owner, archive, grant) {
    if (!owner) fail("Sign in to upload source.", 401);
    if (typeof archive === "string" && archive.length > 2000000)
      fail("Use application/zip for archives over 1.5 MB.");
    if (
      busy ||
      limited("upload:" + owner, 12, 3600000) ||
      limited("upload:all", 90, 3600000)
    )
      fail("Upload busy or limit reached. Try later.", 429);
    busy = true;
    try {
      let raw;
      if (typeof archive === "string") raw = Buffer.from(archive, "base64");
      else if (Buffer.isBuffer(archive)) raw = archive;
      else {
        const size = Number(archive?.headers?.["content-length"]);
        if (!Number.isInteger(size) || size <= 0 || size > max)
          fail("Use a ZIP up to 25 MB with Content-Length.", 413);
        raw = Buffer.alloc(size);
        let offset = 0;
        for await (const c of archive) {
          raw.set(c, offset);
          offset += c.length;
        }
        if (offset !== size) fail("Incomplete upload.");
      }
      if (
        grant &&
        createHash("sha256").update(raw).digest("hex") !== grant.digest
      )
        fail("The ZIP changed after approval.", 409);
      const z = await inspectZip(raw);
      clean();
      const used = (where, ...args) =>
        sql(
          "SELECT coalesce(sum(coalesce(bytes,length(data))),0) n FROM snapshots LEFT JOIN sourceObjects USING(token) " +
            where,
          ...args,
        )[0].n;
      if (
        used("") + z.data.length > 5000000000 ||
        used("WHERE owner=?", owner) + z.data.length > 250000000
      )
        fail("Source storage full. Remove old source or use GitHub.", 409);
      const token = randomUUID();
      pending = token;
      run("INSERT INTO sourceTrash VALUES(?)", token);
      await objects.put(token, z.data);
      db.exec("BEGIN IMMEDIATE");
      try {
        run("DELETE FROM sourceTrash WHERE token=?", token);
        run(
          "INSERT INTO sourceObjects VALUES(?,?,?)",
          token,
          z.data.length,
          JSON.stringify({
            size: z.data.length,
            expanded: z.expanded,
            warnings: z.warnings,
            readiness: grant?.readiness || null,
          }),
        );
        run(
          "INSERT INTO snapshots VALUES(?,?,NULL,?,?,?,?,?,?)",
          token,
          owner,
          z.revision,
          Date.now(),
          JSON.stringify(z.files),
          z.license,
          z.licenseText,
          Buffer.alloc(0),
        );
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      return review(owner, token);
    } finally {
      pending = undefined;
      busy = false;
    }
  }
  function attach(id, owner, p) {
    const s = p.source;
    if (!s?.upload) {
      if (s?.provider !== "snapshot")
        run("DELETE FROM snapshots WHERE id=?", id);
      return;
    }
    if (p.visibility !== "public")
      fail("Choose Public to publish a new source snapshot.");
    const z = review(owner, s.upload);
    if (z.warnings?.length && !s.reviewedFixtures)
      fail("Review the flagged test files before sharing.");
    if (z.revision !== s.revision || (s.remixable && !z.openSource))
      fail("Check the revision and license.");
    const repository = origin + "/snapshots/" + id,
      archive = repository + "/archive/" + z.revision + ".zip";
    if (
      sql("SELECT 1 FROM snapshots WHERE id=? AND revision=?", id, z.revision)
        .length
    )
      run("DELETE FROM snapshots WHERE token=?", s.upload);
    else run("UPDATE snapshots SET id=? WHERE token=?", id, s.upload);
    p.source = {
      provider: "snapshot",
      repository,
      revision: z.revision,
      archive,
      license: z.license,
      licenseUrl: z.license ? repository + "/license/" + z.revision : null,
      openSource: z.openSource,
      remixable: s.remixable,
      fileCount: z.files.length,
      readiness: z.readiness || null,
      checkedAt: Date.now(),
    };
  }
  function serve(path, res, client) {
    const m = path.match(
      /^\/snapshots\/([a-f0-9-]{36})\/(?:(archive)\/([a-f0-9]{64})\.zip|license\/([a-f0-9]{64}))$/,
    );
    if (!m) fail("Snapshot unavailable.", 404);
    if (limited("snapshot:" + client, 30)) fail("Try again later.", 429);
    const zip = !!m[2],
      revision = m[3] || m[4];
    const row = sql(
      "SELECT s.token,s." +
        (zip ? "data" : "notice") +
        " payload FROM snapshots s JOIN projects p ON p.id=s.id WHERE s.id=? AND s.revision=? AND json_extract(p.data,'$.visibility')='public' AND json_extract(p.data,'$.source.provider')='snapshot'",
      m[1],
      revision,
    )[0];
    if (!row?.payload) fail("Snapshot unavailable.", 404);
    const deliver = (payload) => {
      res.writeHead(200, {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Content-Type": zip ? "application/zip" : "text/plain; charset=utf-8",
        ...(zip
          ? {
              "Content-Disposition":
                "attachment; filename=source-" + revision.slice(0, 10) + ".zip",
            }
          : {}),
      });
      if (payload.pipe) {
        payload.on("error", () => res.destroy());
        res.once("close", () => payload.destroy());
        payload.pipe(res);
      } else res.end(payload);
    };
    if (zip && !row.payload.length)
      return Promise.resolve(objects.get(row.token)).then(deliver);
    deliver(row.payload);
  }
  function preview(owner, token) {
    review(owner, token);
    const bytes = sql(
      "SELECT data FROM snapshots WHERE token=? AND owner=?",
      token,
      owner,
    )[0].data;
    return bytes.length ? bytes : objects.get(token);
  }
  return { stage, review, attach, serve, preview };
}
