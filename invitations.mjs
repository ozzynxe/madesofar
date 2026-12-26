import { createHmac, randomBytes } from "node:crypto";

export const pilot = "5f7cebaa-a472-48fe-ae51-a6ab4faf63b6";
const arms = ["remix", "improve", "prototype"];
export function invitationTrial(db, now = Date.now) {
  db.exec(`CREATE TABLE IF NOT EXISTS invitationSalt(value TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS invitationVisitors(visitor TEXT PRIMARY KEY, arm TEXT NOT NULL, shown INTEGER NOT NULL, clicked INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS invitationResults(visitor TEXT,kind TEXT,ref TEXT,created INTEGER,PRIMARY KEY(visitor,kind,ref));
 CREATE INDEX IF NOT EXISTS invitationTime ON invitationVisitors(shown);`);
  const run = (q, ...a) => db.prepare(q).run(...a);
  if (!db.prepare("SELECT 1 FROM invitationSalt").get())
    run(
      "INSERT INTO invitationSalt VALUES(?)",
      randomBytes(32).toString("hex"),
    );
  const salt = db.prepare("SELECT value FROM invitationSalt").get().value;
  const key = (owner) => createHmac("sha256", salt).update(owner).digest("hex");
  const find = (owner) =>
    db
      .prepare("SELECT arm,shown FROM invitationVisitors WHERE visitor=?")
      .get(key(owner));
  function arm(owner) {
    return (
      find(owner)?.arm ||
      arms[parseInt(key(owner).slice(0, 8), 16) % arms.length]
    );
  }
  function show(owner, variant, click = false) {
    if (variant !== arm(owner)) return;
    run(
      "INSERT INTO invitationVisitors VALUES(?,?,?,?) ON CONFLICT(visitor) DO UPDATE SET clicked=max(clicked,excluded.clicked)",
      key(owner),
      variant,
      now(),
      Number(click),
    );
  }
  function login(guest, member, creator) {
    const row = find(guest);
    if (!row) return;
    if (member !== creator && !find(member))
      run(
        "UPDATE invitationVisitors SET visitor=? WHERE visitor=?",
        key(member),
        key(guest),
      );
    else run("DELETE FROM invitationVisitors WHERE visitor=?", key(guest));
  }
  function complete(owner, kind, ref) {
    const row = find(owner);
    if (!row || now() - row.shown > 30 * 86400000) return;
    run(
      "INSERT OR IGNORE INTO invitationResults VALUES(?,?,?,?)",
      key(owner),
      kind,
      key(ref),
      now(),
    );
  }
  function clean() {
    run("DELETE FROM invitationVisitors WHERE shown<?", now() - 90 * 86400000);
    run(
      "DELETE FROM invitationResults WHERE visitor NOT IN (SELECT visitor FROM invitationVisitors)",
    );
  }
  clean();
  setInterval(clean, 3600000).unref();
  function report(since) {
    return arms.map((variant) => ({
      variant,
      ...db
        .prepare(
          `WITH totals AS (
 SELECT v.visitor,v.clicked,count(r.kind) actions,max(r.kind='remix') remix,max(r.kind='improve') improve,max(r.kind='prototype') prototype
 FROM invitationVisitors v LEFT JOIN invitationResults r USING(visitor)
 WHERE v.arm=? AND v.shown>=? GROUP BY v.visitor)
 SELECT count(*) shown,coalesce(sum(clicked),0) clicked,count(*) FILTER(WHERE actions>0) completed,
 count(*) FILTER(WHERE actions>1) repeated,coalesce(sum(remix),0) remix,coalesce(sum(improve),0) improve,coalesce(sum(prototype),0) prototype FROM totals`,
        )
        .get(variant, since),
    }));
  }
  return { arm, show, complete, login, report };
}
