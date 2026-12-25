import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { creatorTools } from "./creator.mjs";
import { commercial } from "./commercial.mjs";
import { community } from "./community.mjs";
import { agentBrief, invitations } from "./public/studio.mjs";

test("existing comments retain a stable reference, thanks are idempotent and reports stay private", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE comments(id TEXT,owner TEXT,data TEXT);
 CREATE TABLE sessions(owner TEXT,login TEXT, expires INTEGER);
 CREATE TABLE reports(id TEXT,report TEXT,data TEXT);
 CREATE TABLE projects(id TEXT,owner TEXT,data TEXT);
 INSERT INTO comments VALUES('p','user','{"message":"Old comment"}');
 INSERT INTO reports VALUES('p','report1','{"notes":[{"text":"private"}],"name":"Confidential name","pin":[0,0]}');`);
  const sql = (q, ...args) => db.prepare(q).all(...args);
  const run = (q, ...args) => db.prepare(q).run(...args);
  const social = community(db, sql, run);
  const access = commercial(db);
  const init = () => creatorTools({ db, sql, run, social, access });
  init();
  const comment = () => JSON.parse(sql("SELECT data FROM comments")[0].data);
  const ref = comment().reference;
  const tools = init();
  assert.ok(ref);
  assert.equal(ref, comment().reference);
  const call = (action, body = {}) =>
    tools.handle({
      action,
      id: "p",
      row: {
        owner: "creator",
        data: '{"title":"Project","visibility":"unlisted"}',
      },
      owner: "creator",
      body,
      field: (k) => body[k],
      send: (value, status) => status || value,
    });
  for (let i = 0; i < 2; i++)
    call("feedbackState", { kind: "comment", reference: ref, thank: true });
  assert.equal(sql("SELECT * FROM notices").length, 1);
  assert.equal(comment().message, "Old comment");
  assert.equal(comment().thanked, true);
  assert.equal(
    call("feedbackState", {
      kind: "report",
      reference: "report1",
      thank: true,
    }),
    400,
  );
  assert.equal(
    call("feedbackState", {
      kind: "report",
      reference: "report1",
      addressed: true,
    }).stats.addressed,
    1,
  );
  assert.equal(call("dashboard").stats.reportCount, 1);
  assert.doesNotMatch(
    JSON.stringify(call("dashboard")),
    /Confidential name|pin/,
  );
  assert.equal(call("dashboard", { statsOnly: true }).reports, undefined);
  assert.deepEqual(call("projectHistory"), []);
  call("projectUpdate", { message: "Feedback addressed" });
  assert.equal(call("projectHistory").length, 1);
  assert.equal(sql("SELECT * FROM notices").length, 1);
  assert.doesNotMatch(
    JSON.stringify(call("projectHistory")),
    /private|Confidential/,
  );
});
test("daily traffic expires and contains no visitor identifiers", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(
    "CREATE TABLE creators(owner TEXT);CREATE TABLE projects(owner TEXT,data TEXT)",
  );
  const day = 86400000;
  let now = 100 * day;
  const access = commercial(db, {}, () => now);
  db.exec("INSERT INTO projectTraffic VALUES('a',100,2,1)");
  const count = () =>
    db.prepare("SELECT count(*) n FROM projectTraffic").get().n;
  now += 29 * day;
  access.dashboard(30);
  assert.equal(count(), 1);
  now += day;
  access.dashboard(30);
  assert.equal(count(), 0);
  assert.deepEqual(
    db
      .prepare("pragma table_info(projectTraffic)")
      .all()
      .map((row) => row.name),
    ["id", "day", "visits", "opens"],
  );
});
test("agent handoff strips identity fields and invites preserve the feedback link", () => {
  const p = { title: "Builder", question: "How was it?" };
  const text = agentBrief(p, [
    { kind: "comment", name: "Guest name", message: "Unclear" },
    {
      kind: "report",
      name: "Hidden name",
      notes: [{ text: "Button" }],
      image: "private image",
    },
  ]);
  assert.match(text, /Unclear/);
  assert.match(text, /Button/);
  assert.doesNotMatch(text, /Hidden name|Guest name|private image/);
  for (const draft of Object.values(
    invitations(p, "https://example.org/p/123"),
  ))
    assert.ok(draft.includes("https://example.org/p/123"));
});
