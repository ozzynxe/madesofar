import { randomBytes, createHash } from "node:crypto";
const day = 86400000;
const issue = () => randomBytes(24).toString("base64url");
const digest = (value) => createHash("sha256").update(value).digest("hex");
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { sourceStatus: status });
};
const guest = (owner) => /^[a-f0-9]{64}$/.test(owner);
const valid = (key) => typeof key === "string" && /^[\w-]{32}$/.test(key);
function website(url) {
  const site = new URL(url);
  if (site.protocol !== "https:" || site.username || site.password || site.port)
    fail("Use an HTTPS project URL on the standard port.");
  return site.origin;
}
export function marker(row) {
  const path = "/.well-known/madesofar-" + row.file + ".txt";
  return {
    url: website(row.url) + path,
    path,
    content: "madesofar-verification=" + row.challenge,
    challenge: row.challenge,
    expires: row.expires,
  };
}
export function ownership({
  db,
  sql,
  run,
  social,
  limited,
  read,
  now = Date.now,
}) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS guestRecovery(id TEXT PRIMARY KEY,hash TEXT UNIQUE,issued INTEGER);
 CREATE TABLE IF NOT EXISTS siteProof(id TEXT PRIMARY KEY,owner TEXT,url TEXT,file TEXT,challenge TEXT UNIQUE,expires INTEGER,verified INTEGER,nextCheck INTEGER);
 CREATE INDEX IF NOT EXISTS proofNext ON siteProof(nextCheck);
 CREATE TRIGGER IF NOT EXISTS clearOwnerProof AFTER UPDATE OF owner ON projects WHEN old.owner IS NOT new.owner BEGIN
 DELETE FROM guestRecovery WHERE id=old.id;
 DELETE FROM siteProof WHERE id=old.id;
 END;
 CREATE TRIGGER IF NOT EXISTS clearSiteProof AFTER UPDATE OF data ON projects WHEN json_extract(old.data,'$.url') IS NOT json_extract(new.data,'$.url') BEGIN
 DELETE FROM siteProof WHERE id=old.id;
 END;
 CREATE TRIGGER IF NOT EXISTS cleanupOwnership AFTER DELETE ON projects BEGIN
 DELETE FROM guestRecovery WHERE id=old.id;
 DELETE FROM siteProof WHERE id=old.id;
 END;`);
  function status(row, creator, mine) {
    if (!creator)
      return {
        level: "guest",
        recovery: mine
          ? !!sql(
              "SELECT 1 FROM guestRecovery WHERE id=? AND issued>?",
              row.id,
              now() - 365 * day,
            ).length
          : undefined,
      };
    const proof = sql(
      "SELECT url,verified,expires FROM siteProof WHERE id=? AND owner=? AND verified IS NOT NULL AND expires>?",
      row.id,
      row.owner,
      now(),
    )[0];
    return proof
      ? {
          level: "verified",
          host: new URL(proof.url).hostname,
          checked: proof.verified,
          expires: proof.expires,
        }
      : { level: "claimed" };
  }
  function redeem(owner, code) {
    const unavailable = () =>
      fail("This recovery code is invalid, expired or already used.", 404);
    if (!owner) fail("Sign in to recover a project.", 401);
    if (typeof code !== "string" || !/^msf-recover-[\w-]{32}$/.test(code))
      unavailable();
    return social.atomic(() => {
      const row = sql(
        "SELECT p.id,p.owner FROM projects p JOIN guestRecovery g ON g.id=p.id WHERE g.hash=? AND g.issued>?",
        digest(code),
        now() - 365 * day,
      )[0];
      if (!row || !guest(row.owner)) unavailable();
      if (
        run(
          "UPDATE projects SET owner=? WHERE id=? AND owner=?",
          owner,
          row.id,
          row.owner,
        ).changes !== 1
      )
        unavailable();
      run(
        "UPDATE notices SET recipient=? WHERE id=? AND recipient=?",
        owner,
        row.id,
        row.owner,
      );
      return { id: row.id };
    });
  }
  const checking = new Set();
  async function check(r, automatic = false) {
    if (!r || r.expires <= now())
      fail("Verification expired. Start a new check from your dashboard.", 404);
    if (checking.has(r.id) || checking.size >= 4)
      fail("A check is already running. Try again shortly.", 429);
    checking.add(r.id);
    try {
      const expected = marker(r);
      let matches = false;
      try {
        const response = await read(expected.url, AbortSignal.timeout(6000));
        matches =
          response.status === 200 &&
          /^text\/plain(?:;|$)/i.test(response.headers["content-type"] || "") &&
          response.body.length < 512 &&
          response.body.toString("utf8").trim() === expected.content;
      } catch {}
      if (!matches) {
        if (automatic)
          run(
            "DELETE FROM siteProof WHERE challenge=? AND verified=?",
            r.challenge,
            r.verified,
          );
        fail(
          "Couldn’t confirm the file. Check the exact HTTPS address, plain text content and deployment. Redirects aren’t accepted.",
          422,
        );
      }
      const checked = now(),
        expires = r.verified ? r.expires : checked + 90 * day;
      if (
        !run(
          "UPDATE siteProof SET verified=?,expires=?,nextCheck=? WHERE challenge=? AND expires>? AND verified IS ?",
          checked,
          expires,
          checked + day,
          r.challenge,
          checked,
          r.verified,
        ).changes
      )
        fail("Project or verification changed. Refresh your dashboard.", 409);
      return { verified: true, expires };
    } finally {
      checking.delete(r.id);
    }
  }
  async function handle({ body, owner, session, client }) {
    const { action, id } = body;
    if (action === "recoverProject") {
      if (limited("recover:" + client, 10, 3600000))
        fail("Please wait before retrying.", 429);
      return redeem(session?.owner, body.code);
    }
    if (action === "checkWebsite") {
      if (!valid(body.challenge)) fail("Invalid verification request.");
      if (limited("verify:" + client, 20, 3600000))
        fail("Check your verification request or retry later.", 429);
      const row = sql(
        "SELECT * FROM siteProof WHERE challenge=? AND verified IS NULL",
        body.challenge,
      )[0];
      if (!row)
        fail("Check your dashboard. This request is closed or unknown.", 404);
      if (limited("verify-site:" + row.id, 8, 3600000))
        fail("Try again later.", 429);
      return check(row);
    }
    const project =
      typeof id === "string" &&
      sql("SELECT data FROM projects WHERE id=? AND owner=?", id, owner)[0];
    if (!project || JSON.parse(project.data).sample)
      fail("Open this dashboard as its creator.", 403);
    if (action === "saveRecovery") {
      if (session || !guest(owner))
        fail("Only guest projects need recovery codes.", 403);
      const code = "msf-recover-" + issue();
      run(
        "INSERT OR REPLACE INTO guestRecovery VALUES(?,?,?)",
        id,
        digest(code),
        now(),
      );
      return { code };
    }
    if (!session || session.owner !== owner)
      fail("Sign in to verify your website.", 401);
    if (action === "removeProof") {
      run("DELETE FROM siteProof WHERE id=?", id);
      return { removed: true };
    }
    if (action !== "startProof") fail("Unknown action.");
    const { url } = JSON.parse(project.data);
    website(url);
    const current = sql(
      "SELECT * FROM siteProof WHERE id=? AND expires>?",
      id,
      now(),
    )[0];
    if (current) return marker(current);
    const row = {
      url,
      file: issue(),
      challenge: issue(),
      expires: now() + day,
    };
    run(
      "INSERT OR REPLACE INTO siteProof(id,owner,url,file,challenge,expires) VALUES(?,?,?,?,?,?)",
      id,
      owner,
      url,
      row.file,
      row.challenge,
      row.expires,
    );
    return marker(row);
  }
  async function maintain() {
    run("DELETE FROM guestRecovery WHERE issued<=?", now() - 365 * day);
    run("DELETE FROM siteProof WHERE expires<=?", now());
    const row = sql(
      "SELECT * FROM siteProof WHERE nextCheck<=? ORDER BY nextCheck LIMIT 1",
      now(),
    )[0];
    if (row) await check(row, true);
  }
  return { status, handle, maintain };
}
