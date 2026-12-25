import { randomUUID, createHash } from "node:crypto";
import { crc32 } from "node:zlib";
import { fromBufferPromise } from "yauzl";
import { zipSync } from "fflate";

function fail(message, sourceStatus = 400) {
  throw Object.assign(Error(message), { sourceStatus });
}
const normalize = (text) => text.trim().replace(/\s+/g, " ");
const mit =
  'Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.';
const max = 1500000;
export async function inspectZip(raw) {
  if (!Buffer.isBuffer(raw) || !raw.length || raw.length > max)
    fail("Choose a ZIP up to 1.5 MB.");
  try {
    const zip = await fromBufferPromise(raw, {
      lazyEntries: true,
      strictFileNames: true,
    });
    if (zip.entryCount > 600) fail("Include at most 600 files and folders.");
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
            /^(?:con|nul|prn|aux|com\d|lpt\d)(?:\.|$)|^(?:__proto__|constructor|\.git|\.svn|\.hg|\.ssh|\.aws|\.npmrc|\.netrc|\.env(?!\.example$).*|node_modules|credentials|id_rsa|id_ed25519|__MACOSX|\.DS_Store)$|\.(?:pem|pfx|p12|key|sqlite.*|db|zip|tar|gz|7z|exe)$/i.test(
              s,
            ),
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
        (total += entry.uncompressedSize) > 6000000 ||
        entry.uncompressedSize > 2000000
      )
        fail("Limit expanded source to 6 MB and each file to 2 MB.");
      const stream = await zip.openReadStreamPromise(entry),
        chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      const bytes = Buffer.concat(chunks);
      if (crc32(bytes) !== entry.crc32) fail("Corrupt ZIP entry.");
      if (
        /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-(?:proj-)?)[\w-]{25,}|AKIA[A-Z0-9]{16}|(?:api[_-]?key|password|secret|access_token)\s*[:=]\s*["']?[A-Za-z0-9+_/-]{16,}/i.test(
          bytes.toString("latin1"),
        )
      )
        fail(
          "Possible credential in " + name + ". Remove it before uploading.",
        );
      files.set(name, bytes);
    }
    if (!files.size) fail("The archive is empty.");
    const names = [...files.keys()].sort(),
      root = names[0].split("/")[0] + "/",
      prefix = names.every((n) => n.startsWith(root)) ? root : "";
    const clean = Object.create(null);
    let licenseText = "";
    for (const name of names) {
      const path = name.slice(prefix.length),
        bytes = files.get(name);
      clean[path] = [bytes, { mtime: new Date(2020, 0, 1) }];
      if (/^license(?:\.txt|\.md)?$/i.test(path))
        licenseText = bytes.toString("utf8");
    }
    const license =
      normalize(
        licenseText.replace(/^\s*MIT License\s+Copyright [^\n]{1,240}\n/i, ""),
      ) === mit
        ? "MIT"
        : null;
    const data = Buffer.from(zipSync(clean, { level: 3 }));
    if (data.length > max) fail("The repacked ZIP exceeds 1.5 MB.");
    return {
      data,
      files: Object.keys(clean),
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

export function snapshots({ db, sql, run, limited, origin }) {
  db.exec(`CREATE TABLE IF NOT EXISTS snapshots(token TEXT PRIMARY KEY,owner TEXT,id TEXT,revision TEXT,created INTEGER,files TEXT,license TEXT,notice TEXT,data BLOB, UNIQUE(id,revision));
 CREATE INDEX IF NOT EXISTS snapshotOwner ON snapshots(owner)`);
  const clean = () =>
    run(
      "DELETE FROM snapshots WHERE id IS NULL AND created<?",
      Date.now() - 3600000,
    );
  clean();
  setInterval(clean, 600000).unref();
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
      upload: token,
      revision: row.revision,
      files: JSON.parse(row.files),
      license: row.license,
      openSource: !!row.license,
    };
  }
  async function stage(owner, archive) {
    if (!owner) fail("Sign in to upload source.", 401);
    if (typeof archive !== "string" || archive.length > 2000000)
      fail("Choose a ZIP up to 1.5 MB.");
    if (
      busy ||
      limited("upload:" + owner, 12, 3600000) ||
      limited("upload:all", 90, 3600000)
    )
      fail("Upload busy or limit reached. Try later.", 429);
    busy = true;
    try {
      const z = await inspectZip(Buffer.from(archive, "base64"));
      clean();
      const used = (where, ...args) =>
        sql(
          "SELECT coalesce(sum(length(data)),0) n FROM snapshots " + where,
          ...args,
        )[0].n;
      if (
        used("") + z.data.length > 48000000 ||
        used("WHERE owner=?", owner) + z.data.length > 8000000
      )
        fail("Source storage full. Remove old source or use GitHub.", 409);
      const token = randomUUID();
      run(
        "INSERT INTO snapshots VALUES(?,?,NULL,?,?,?,?,?,?)",
        token,
        owner,
        z.revision,
        Date.now(),
        JSON.stringify(z.files),
        z.license,
        z.licenseText,
        z.data,
      );
      return review(owner, token);
    } finally {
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
      "SELECT s." +
        (zip ? "data" : "notice") +
        " payload FROM snapshots s JOIN projects p ON p.id=s.id WHERE s.id=? AND s.revision=? AND json_extract(p.data,'$.visibility')='public' AND json_extract(p.data,'$.source.provider')='snapshot'",
      m[1],
      revision,
    )[0];
    if (!row?.payload) fail("Snapshot unavailable.", 404);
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
    res.end(row.payload);
  }
  function preview(owner, token) {
    const { revision } = review(owner, token);
    const bytes = sql(
      "SELECT data FROM snapshots WHERE token=? AND owner=?",
      token,
      owner,
    )[0].data;
    return { revision, archive: Buffer.from(bytes).toString("base64") };
  }
  return { stage, review, attach, serve, preview };
}
