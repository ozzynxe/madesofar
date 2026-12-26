import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { community } from "./community.mjs";
import { teams } from "./team.mjs";

function setup(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE projects(id TEXT PRIMARY KEY,owner TEXT,data TEXT);
CREATE TABLE sessions(owner TEXT,login TEXT,expires INTEGER);
INSERT INTO projects VALUES('p','creator','{"title":"App","visibility":"public"}');`);
  const run = (q, ...args) => db.prepare(q).run(...args);
  const sql = (q, ...args) => db.prepare(q).all(...args);
  const social = community(db, sql, run);
  for (const name of ["creator", "member", "other"])
    run("INSERT INTO creators(owner,handle) VALUES(?,?)", name, name);
  const team = teams({ db, sql, run, social });
  const call = (owner, op, data = {}) =>
    social.atomic(() =>
      team.handle({
        owner,
        body: { op, id: "p", handle: "member", reports: false, ...data },
      }),
    );
  return { call, team, run };
}
test("a team invitation is private, requires the right account and matching report permission", (t) => {
  const { call, team } = setup(t);
  call("creator", "invite", { reports: true });
  assert.equal(team.info("p", "member").invited, true);
  assert.equal(team.membership("p", "member"), undefined);
  assert.deepEqual(team.info("p", "other").maintainers, []);
  assert.throws(() => call("other", "accept", { reports: true }));
  assert.throws(() => call("member", "accept"));
  call("member", "accept", { reports: true });
  assert.deepEqual(team.info("p", "other").maintainers, ["member"]);
  assert.throws(() => call("member", "invite", { handle: "other" }));
  assert.throws(() => call("member", "remove"));
  assert.throws(() => call("other", "view"));
  call("creator", "reports");
  assert.equal(team.membership("p", "member").reports, 0);
  const old = team.membership("p", "member").grantId;
  call("creator", "remove");
  assert.throws(() => call("member", "view"));
  call("creator", "invite");
  call("member", "accept");
  assert.notEqual(team.membership("p", "member").grantId, old);
  assert.deepEqual(
    call("creator", "view").events.map((x) => x.event),
    [
      "Joined the team",
      "Invited as maintainer",
      "Removed as maintainer",
      "Removed private report access",
      "Joined the team",
      "Invited as maintainer with private reports",
    ],
  );
});
test("owner changes and unlisting invalidate pending and active membership", (t) => {
  const { call, team, run } = setup(t);
  call("creator", "invite");
  run("update projects set data=json_set(data,'$.visibility','unlisted')");
  run("update projects set data=json_set(data,'$.visibility','public')");
  assert.throws(() => call("member", "accept"));
  call("creator", "invite");
  call("member", "accept");
  run("update projects set owner='other'");
  assert.equal(team.list("member").length, 0);
  assert.throws(() => call("creator", "view"));
  assert.throws(() => call("member", "view"));
});
