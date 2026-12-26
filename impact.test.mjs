import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { community } from "./community.mjs";
import { impactTools } from "./impact.mjs";
function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE projects(id TEXT PRIMARY KEY,owner TEXT,data TEXT);
 CREATE TABLE sessions(owner TEXT,login TEXT,expires INTEGER);
 CREATE TABLE reports(id TEXT,report TEXT,data TEXT);
 CREATE TABLE comments(id TEXT,data TEXT);
 INSERT INTO projects VALUES('p','creator','{"title":"Skarp","visibility":"public"}');
 INSERT INTO reports VALUES('p','ref','{"addressed":true,"notes":[{"text":"private"}]}');`);
  const sql = (q, ...args) => db.prepare(q).all(...args);
  const run = (q, ...args) => db.prepare(q).run(...args);
  const social = community(db, sql, run);
  const tools = impactTools({ db, sql, run, social });
  for (const name of ["creator", "tester", "other"])
    run("INSERT INTO creators(owner,handle) VALUES(?,?)", name, name);
  const call = (owner, action, data = {}) => {
    const body = { action, id: "p", reference: "ref", ...data };
    return social.atomic(() =>
      tools.handle({
        body,
        owner,
        session: social.account(owner),
        field: (k) => body[k] || "",
      }),
    );
  };
  const project = sql("select * from projects")[0];
  const mark = (yes) => tools.addressed("p", "ref", yes, "Try again", project);
  const read = () => call("tester", "myImpact")[0];
  return { sql, run, tools, call, mark, read };
}
test("a retest belongs to its author and one update, and reopening clears public credit", (t) => {
  const { tools, call, read, mark, sql, run } = fixture(t);
  tools.track("p", "ref", "tester", "report", "creator");
  mark(true);
  mark(true);
  assert.equal(
    sql("select feedbackRef from notices where recipient='tester'").length,
    1,
  );
  const { cycle } = read();
  assert.deepEqual(call("other", "myImpact"), []);
  assert.deepEqual(tools.recognition("tester"), []);
  assert.throws(() => call("other", "retest", { cycle, verdict: "fixed" }));
  call("tester", "shareImpact", { cycle, shared: true });
  assert.deepEqual(
    tools.recognition("tester").map((x) => ({ ...x })),
    [{ id: "p", title: "Skarp" }],
  );
  call("tester", "retest", { cycle, verdict: "blocked" });
  assert.equal(
    JSON.parse(sql("select data from reports")[0].data).addressed,
    false,
  );
  assert.deepEqual(tools.recognition("tester"), []);
  mark(true);
  assert.throws(() => call("tester", "retest", { cycle, verdict: "fixed" }));
  const next = read().cycle;
  call("tester", "retest", { cycle: next, verdict: "fixed" });
  assert.throws(() =>
    call("tester", "retest", { cycle: next, verdict: "blocked" }),
  );
  call("tester", "shareImpact", { cycle: next, shared: true });
  run("update projects set data=json_set(data,'$.visibility','unlisted')");
  assert.deepEqual(tools.recognition("tester"), []);
  assert.throws(() =>
    call("tester", "shareImpact", { cycle: next, shared: true }),
  );
  run("delete from projects");
  assert.deepEqual(call("tester", "myImpact"), []);
});
test("mission changes preserve outstanding benefits, reject stale offers and prevent duplicate or unauthorized delivery", (t) => {
  const { tools, call, read } = fixture(t);
  const data = { steps: "Find the demo", benefit: "Access", minutes: 3 };
  assert.throws(() => call("tester", "setMission", data));
  assert.throws(() => call("creator", "setMission", { ...data, minutes: 0 }));
  const { version } = call("creator", "setMission", data);
  const track = (ref, owner = "tester") =>
    tools.track("p", ref, owner, "report", "creator", version);
  assert.throws(() => track("anon", "guest"));
  track("ref");
  assert.throws(() => track("again"));
  call("creator", "setMission", { remove: true });
  assert.throws(() => track("late", "other"));
  assert.equal(read().benefit, "Access");
  const send = () =>
    call("creator", "deliverBenefit", { delivery: "private voucher" });
  assert.throws(() => call("tester", "receiveBenefit"));
  send();
  assert.throws(send);
  assert.equal(read().delivery, "private voucher");
  assert.throws(() => call("other", "receiveBenefit"));
  call("tester", "receiveBenefit");
  assert.equal(tools.detail("p", "ref").received, 1);
  assert.throws(() => call("tester", "receiveBenefit"));
});
