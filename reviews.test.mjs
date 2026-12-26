import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { reviewTools } from "./reviews.mjs";
import { check } from "./watch-reviews.mjs";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(
    `CREATE TABLE projects(id TEXT,owner TEXT,data TEXT);CREATE TABLE boards(id TEXT,data TEXT);INSERT INTO projects VALUES('p','creator','{"title":"Test","visibility":"public"}');INSERT INTO boards VALUES('p','{}')`,
  );
  const messages = [],
    inputs = [];
  const run = (q, ...a) => db.prepare(q).run(...a);
  const tools = reviewTools({
    db,
    run,
    sql: (q, ...a) => db.prepare(q).all(...a),
    access: { reserve: () => true, success: () => {} },
    limited: () => false,
    origin: "https://example.org",
    hasMail: true,
    hasAI: true,
    mail: async (...a) => messages.push(a),
    summarize: async (input) => {
      inputs.push(input);
      return "Risk";
    },
  });
  const versions = [];
  function submit(version) {
    versions.push({
      version,
      summary: "Change @user test@example.org https://example.org",
      preview: "https://private.example",
      change: { files: ["file.js"], tests: "Checked", dependencies: "Other" },
    });
    run(
      "UPDATE boards SET data=?",
      JSON.stringify({
        tasks: [{ task: "t", assignee: "private", status: "review", versions }],
      }),
    );
    tools.queue("p", "creator", version);
  }
  return { tools, submit, inputs, messages, run };
}
test("owner verifies destination, each pending version gets one alert and a limited summary", async (t) => {
  const { tools, submit, inputs, messages } = fixture(t);
  submit("a");
  await tools.tick();
  assert.equal(messages.length + inputs.length, 0);
  const address = "creator@example.org";
  const save = { id: "p", address, op: "save", analyze: true };
  await assert.rejects(tools.browser("visitor", save, "a"));
  await assert.rejects(tools.browser("creator", save, "a"));
  await tools.browser("creator", { ...save, op: "verify" }, "a");
  const code = messages.pop()[2].match(/\d{8}/)[0];
  await assert.rejects(tools.browser("creator", { ...save, code }, "b"));
  await tools.browser("creator", { ...save, code }, "a");
  tools.queue("p", "creator", "a");
  await tools.tick();
  await tools.tick();
  await tools.tick();
  assert.equal(messages.length, 1);
  assert.equal(messages[0][0], address);
  assert.match(messages[0][2], /https:\/\/example.org\/p\/p\/reviews\/a/);
  assert.deepEqual(inputs, [
    {
      description: "Change [removed] [removed] [removed]",
      tests: "Checked",
      files: ["file.js"],
    },
  ]);
  assert.equal(tools.inbox("creator")[0].assessment, "Risk");
  assert.deepEqual(tools.inbox("visitor"), []);
  submit("b");
  submit("c");
  for (let i = 0; i < 5; i++) await tools.tick();
  assert.equal(messages.length, 2);
  assert.match(messages[1][2], /reviews\/c/);
  assert.equal(tools.inbox("creator", "p", "b")[0].latest, "c");
  submit("d");
  await tools.browser("creator", { ...save, address: "", analyze: false }, "a");
  await tools.tick();
  await tools.tick();
  assert.equal(messages.length, 2);
  assert.equal(inputs.length, 2);
});
test("withdrawn projects cannot trigger queued reviews", async (t) => {
  const { tools, submit, inputs, messages, run } = fixture(t);
  tools.configure("creator", "p", "creator@example.org", true);
  submit("a");
  run("UPDATE projects SET owner='other'");
  await tools.tick();
  await tools.tick();
  assert.equal(messages.length + inputs.length, 0);
  assert.deepEqual(tools.inbox("creator"), []);
});
test("agent only reports new versions and stores no submission contents", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "review-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const state = join(dir, "cursor"),
    emitted = [],
    reviews = [{ version: "a", summary: "private" }];
  const once = () =>
    check({
      token: "secret",
      state,
      request: async (url, options) => {
        assert.equal(options.redirect, "error");
        assert.equal(url.origin, "https://madesofar.com");
        return Response.json({ reviews });
      },
      emit: (s) =>
        emitted.push(JSON.parse(s).untrustedSubmissions.map((v) => v.version)),
    });
  await once();
  await once();
  reviews.push({ version: "b" });
  await once();
  assert.deepEqual(emitted, [["a"], ["b"]]);
  assert.deepEqual(JSON.parse(readFileSync(state)), ["b", "a"]);
});

test("existing alerts link only to an exact submission for that creator", async (t) => {
  const { community } = await import("./community.mjs");
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE projects(id TEXT,owner TEXT,data TEXT);
 CREATE TABLE sessions(owner TEXT,login TEXT,expires INT);
 CREATE TABLE boards(id TEXT,data TEXT);
 CREATE TABLE notices(seq INTEGER PRIMARY KEY,recipient TEXT,id TEXT,message TEXT,created INTEGER,seen INTEGER DEFAULT 0);
 INSERT INTO projects VALUES('p','creator','{"title":"Test"}');
 INSERT INTO boards VALUES('p','{"tasks":[{"title":"Change","versions":[{"version":"first","submitted":10},{"version":"later","submitted":30}]}]}');
 INSERT INTO notices VALUES(1,'creator','p','Collaboration · Contribution ready for review · Change · Test',10,1);
 INSERT INTO notices VALUES(2,'other','p','Collaboration · Contribution ready for review · Change · Test',10,0);
 INSERT INTO notices VALUES(3,'creator','p','Collaboration · Contribution ready for review · Change · Test',12,0);`);
  const sql = (q, ...args) => db.prepare(q).all(...args);
  community(db, sql, (q, ...args) => db.prepare(q).run(...args));
  assert.deepEqual(
    sql("select reviewVersion,seen from notices order by seq").map((r) => [
      r.reviewVersion,
      r.seen,
    ]),
    [
      ["first", 1],
      [null, 0],
      [null, 0],
    ],
  );
});
