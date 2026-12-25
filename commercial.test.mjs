import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { commercial } from "./commercial.mjs";
const day = 86400000;
function setup(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(
    "CREATE TABLE creators(owner TEXT PRIMARY KEY);INSERT INTO creators VALUES('github:1');CREATE TABLE projects(owner TEXT,data TEXT)",
  );
  return db;
}
test("existing and new members keep free access and retain founding status", (t) => {
  const db = setup(t);
  let access = commercial(db, { ADMIN_OWNERS: "github:1" });
  assert.equal(access.membership("github:1").admin, true);
  assert.equal(access.membership("github:1").founding, true);
  access.register("member:2");
  assert.equal(access.membership("member:2").admin, false);
  assert.equal(access.allowed("member:2", "agents"), true);
  assert.equal(access.allowed("member:2", "imaginary"), false);
  access = commercial(db, { EARLY_ACCESS: "false" });
  access.register("member:2");
  access.register("member:3");
  assert.equal(access.membership("member:2").founding, true);
  assert.equal(access.membership("member:3").founding, false);
  assert.equal(access.membership("member:3").plan, "free");
  assert.equal(access.dashboard(30).members, 3);
  assert.equal(access.dashboard(30).totals.joined, 2);
});
test("service budgets persist through restart, roll over and price actual provider usage", (t) => {
  const db = setup(t);
  let time = 100 * day;
  const options = {
    IDEAS_PER_HOUR: 1,
    IDEAS_PER_DAY_TOTAL: 2,
    CAPTURES_PER_MINUTE: 0,
  };
  let a = commercial(db, options, () => time);
  assert.equal(a.reserve("ideas", "guest"), true);
  a = commercial(db, options, () => time);
  assert.equal(a.reserve("ideas", "guest"), false);
  assert.equal(a.reserve("capture", "guest"), false);
  assert.equal(a.reserve("ideas", "member:2"), true);
  time += 3600000;
  assert.equal(a.reserve("ideas", "member:2"), false);
  time += day;
  assert.equal(a.reserve("ideas", "member:2"), true);
  a.tokens("member:2", {
    input_tokens: 1000,
    input_tokens_details: { cached_tokens: 200 },
    output_tokens: 100,
  });
  a.success("email", "guest");
  const d = a.dashboard(7);
  assert.equal(d.totals.aiNanoUSD, 500000);
  assert.equal(d.totals.emailNanoUSD, 100000);
  assert.equal(d.totals.ideasBlocked, 2);
  assert.equal(d.active, 1);
  assert.ok(!JSON.stringify(d).includes("member:2"));
  assert.throws(() => a.dashboard(-1));
});
test("seven-day outcomes exclude owners, samples, duplicates and late responses", (t) => {
  const db = setup(t);
  let time = 100 * day;
  const a = commercial(db, {}, () => time);
  a.launch("sample", "seed", { sample: true });
  a.launch("one", "member:1", {});
  a.launch("two", "member:1", {});
  a.response("two", "member:1", "member:1", "reports");
  a.response("one", "member:1", "other", "reports");
  a.response("one", "member:1", "other", "comments");
  assert.deepEqual(a.dashboard(30).cohort, {
    launched: 2,
    mature: 0,
    reached: 0,
    responded: 1,
  });
  time += 7 * day;
  a.response("two", "member:1", "other", "comments");
  assert.deepEqual(a.dashboard(7).cohort, {
    launched: 2,
    mature: 2,
    reached: 1,
    responded: 1,
  });
  time += 91 * day;
  assert.equal(a.dashboard(90).cohort.launched, 0);
  assert.equal(a.dashboard(90).rows.length, 0);
});
test("follow-up counts projects once and only after outside feedback in the selected window", (t) => {
  const db = setup(t);
  let time = 100 * day;
  const a = commercial(db, {}, () => time);
  const stats = () => a.dashboard(7).followups;
  const empty = { received: 0, seen: 0, edited: 0, build: 0 };
  a.response("one", "member:1", "member:1", "comments");
  a.feedback("sample", "seed", "member:1");
  a.followUp("one", "visit");
  a.followUp("one", "build");
  assert.deepEqual(stats(), empty);
  a.response("one", "member:1", "guest", "reports");
  a.feedback("one", "member:1", "guest");
  a.followUp("one", "edit");
  assert.deepEqual(stats(), { ...empty, received: 1, edited: 1 });
  a.followUp("one", "visit");
  a.followUp("one", "build");
  time += day;
  a.feedback("one", "member:1", "guest");
  assert.deepEqual(stats(), { received: 1, seen: 1, edited: 1, build: 1 });
  time += 6 * day;
  assert.deepEqual(stats(), { ...empty, received: 1 });
  time += 90 * day;
  assert.deepEqual(a.dashboard(90).followups, empty);
  assert.equal(db.prepare("select count(*) n from followups").get().n, 0);
});
