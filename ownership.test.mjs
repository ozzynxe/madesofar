import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ownership } from "./ownership.mjs";
const guest = "a".repeat(64),
  member = "member:one",
  day = 86400000;
function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE projects(id TEXT PRIMARY KEY,owner TEXT,data TEXT); CREATE TABLE notices(id TEXT,recipient TEXT)",
  );
  const run = (q, ...args) => db.prepare(q).run(...args);
  const sql = (q, ...args) => db.prepare(q).all(...args);
  for (const id of ["one", "two"]) {
    run(
      "insert into projects values(?,?,?)",
      id,
      guest,
      JSON.stringify({ url: "https://www.skarp.app/path" }),
    );
    run("insert into notices values(?,?)", id, guest);
  }
  let clock = day;
  const site = {
    status: 200,
    headers: { "content-type": "text/plain; charset=utf-8" },
    body: Buffer.from(""),
  };
  const tools = ownership({
    db,
    run,
    sql,
    now: () => clock,
    limited: () => false,
    read: async (url) => {
      assert.equal(url, site.url);
      return site;
    },
    social: {
      atomic: (fn) => {
        db.exec("BEGIN");
        try {
          const result = fn();
          db.exec("COMMIT");
          return result;
        } catch (err) {
          db.exec("ROLLBACK");
          throw err;
        }
      },
    },
  });
  const request = (action, owner = member, fields = {}) =>
    tools.handle({
      body: { action, id: "one", ...fields },
      owner,
      session: owner === guest ? null : { owner },
    });
  const claim = () => run("update projects set owner=? where id='one'", member);
  const status = () => {
    const row = sql("select * from projects where id='one'")[0];
    return tools.status(row, row.owner === member, false);
  };
  return {
    request,
    claim,
    status,
    site,
    run,
    sql,
    advance: (days) => (clock += days * day),
    maintain: tools.maintain,
  };
}
test("a saved code is hashed, rotated and consumed for just one project", async () => {
  const { request, sql, status } = setup();
  const issue = async () => (await request("saveRecovery", guest)).code;
  const first = await issue(),
    code = await issue();
  assert(!JSON.stringify(sql("select * from guestRecovery")).includes(code));
  assert.equal(status().recovery, undefined);
  await assert.rejects(request("recoverProject", guest, { code }), {
    sourceStatus: 401,
  });
  await assert.rejects(request("recoverProject", member, { code: first }), {
    sourceStatus: 404,
  });
  assert.deepEqual(await request("recoverProject", member, { code }), {
    id: "one",
  });
  assert.equal(status().level, "claimed");
  assert.deepEqual(
    sql("select recipient from notices order by id").map((x) => x.recipient),
    [member, guest],
  );
  assert.equal(
    sql("select owner from projects where id='two'")[0].owner,
    guest,
  );
  await assert.rejects(request("saveRecovery", guest));
  await assert.rejects(request("recoverProject", "member:other", { code }));
});
test("expired and normally claimed codes cannot transfer ownership", async () => {
  const { request, claim, advance, sql } = setup();
  const { code } = await request("saveRecovery", guest);
  advance(365);
  await assert.rejects(request("recoverProject", member, { code }));
  await request("saveRecovery", guest);
  claim();
  assert.equal(sql("select * from guestRecovery").length, 0);
});
test("only the signed-in owner can start a check and only exact plain text verifies", async () => {
  const { request, claim, status, site, advance, maintain } = setup();
  await assert.rejects(request("startProof", guest));
  claim();
  await assert.rejects(request("startProof", "member:other"));
  const proof = await request("startProof");
  site.url = proof.url;
  assert(site.url.startsWith("https://www.skarp.app/.well-known/madesofar-"));
  const check = () =>
    request("checkWebsite", guest, { challenge: proof.challenge });
  await assert.rejects(check());
  site.body = Buffer.from(proof.content);
  site.status = 302;
  await assert.rejects(check());
  site.status = 200;
  site.headers["content-type"] = "text/html";
  await assert.rejects(check());
  site.headers["content-type"] = "text/plain";
  await check();
  assert.deepEqual(status(), {
    level: "verified",
    host: "www.skarp.app",
    checked: day,
    expires: 91 * day,
  });
  await assert.rejects(check());
  advance(1);
  await maintain();
  assert.equal(status().checked, 2 * day);
  advance(1);
  site.status = 404;
  await assert.rejects(maintain());
  assert.equal(status().level, "claimed");
});
test("pending, stale and expired proofs cannot grant a badge", async () => {
  const { request, claim, advance, run, site, status } = setup();
  claim();
  const check = async () => {
    const proof = await request("startProof");
    site.url = proof.url;
    site.body = Buffer.from(proof.content);
    return () => request("checkWebsite", guest, { challenge: proof.challenge });
  };
  const expired = await check();
  advance(1);
  await assert.rejects(expired());
  const stale = (await check())();
  run(
    "update projects set data=? where id='one'",
    JSON.stringify({ url: "https://example.org" }),
  );
  await assert.rejects(stale, { sourceStatus: 409 });
  await (
    await check()
  )();
  advance(90);
  assert.equal(status().level, "claimed");
});
