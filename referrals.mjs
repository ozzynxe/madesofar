import { createHmac, randomBytes } from "node:crypto";

// No tracking on the embedding site. Each project gets unrelated visitor keys.
export function referrals(db, now = Date.now) {
  db.exec(`CREATE TABLE IF NOT EXISTS buttonSalt (salt TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS buttonEvents(id TEXT,visitor TEXT,kind TEXT,ref TEXT,at INTEGER,PRIMARY KEY(id,visitor,kind,ref));
 CREATE INDEX IF NOT EXISTS buttonTime ON buttonEvents(at)`);
  const run = (q, ...args) => db.prepare(q).run(...args);
  if (!db.prepare("SELECT 1 FROM buttonSalt").get())
    run("INSERT INTO buttonSalt VALUES(?)", randomBytes(32).toString("hex"));
  const salt = db.prepare("SELECT salt FROM buttonSalt").get().salt;
  const hash = (id, value) =>
    createHmac("sha256", salt)
      .update(id + "|" + value)
      .digest("hex");
  const cutoff = () => now() - 30 * 86400000;
  const clean = () => run("DELETE FROM buttonEvents WHERE at<?", cutoff());
  clean();
  setInterval(clean, 3600000).unref();
  function arrive(id, owner) {
    run(
      "INSERT INTO buttonEvents VALUES(?,?,'visit','',?) ON CONFLICT DO UPDATE SET at=excluded.at",
      id,
      hash(id, owner),
      now(),
    );
  }
  function event(id, owner, kind, ref = "") {
    const visitor = hash(id, owner);
    run(
      `INSERT OR IGNORE INTO buttonEvents SELECT id,visitor,?,?,? FROM buttonEvents WHERE id=? AND visitor=? AND kind='visit' AND at>=?`,
      kind,
      hash(id, ref),
      now(),
      id,
      visitor,
      cutoff(),
    );
  }
  function login(guest, member) {
    for (const { id, owner } of db
      .prepare(
        "SELECT DISTINCT p.id,p.owner FROM projects p JOIN buttonEvents b ON p.id=b.id WHERE b.kind='visit'",
      )
      .all()) {
      const old = hash(id, guest);
      if (owner !== member)
        run(
          `INSERT INTO buttonEvents SELECT id,?,kind,ref,at FROM buttonEvents WHERE id=? AND visitor=? ON CONFLICT DO UPDATE SET at=max(at,excluded.at)`,
          hash(id, member),
          id,
          old,
        );
      run("DELETE FROM buttonEvents WHERE id=? AND visitor=?", id, old);
    }
  }
  function stats(id) {
    return db
      .prepare(
        `WITH people AS (SELECT visitor,max(kind='visit') seen,max(kind='start') started,
 count(*) FILTER(WHERE kind='feedback') feedback,count(*) FILTER(WHERE kind='remix') remixes,
 count(*) FILTER(WHERE kind='prototype') prototypes,count(*) FILTER(WHERE kind='improve') improvements,
 count(distinct CAST(at/86400000 AS INTEGER)) FILTER(WHERE kind IN ('remix','prototype','improve','feedback')) days
 FROM buttonEvents WHERE id=? AND at>=? GROUP BY visitor)
 SELECT count(*) visitors,coalesce(sum(started),0) starts,coalesce(sum(remixes),0) remixes,
 coalesce(sum(prototypes),0) prototypes,coalesce(sum(improvements),0) improvements,coalesce(sum(feedback),0) feedback,count(*) FILTER(WHERE days>1) returningPeople FROM people WHERE seen`,
      )
      .get(id, cutoff());
  }
  return { arrive, event, login, stats };
}
