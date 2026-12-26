import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { handoff } from "./handoff.mjs";
function setup(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(
    "create table projects(id text,owner text);insert into projects values ('project','maker')",
  );
  let time = 0;
  const board = {
    enabled: true,
    instant: true,
    prototypes: true,
    base: { revision: "v1" },
    url: "https://example.org",
  };
  const sent = [];
  const h = handoff({
    db,
    sql: (q, ...a) => db.prepare(q).all(...a),
    run: (q, ...a) => db.prepare(q).run(...a),
    limited: () => false,
    now: () => time,
    boards: {
      view: () => board,
      mutate: (id, owner, body) => {
        sent.push({ id, owner, body });
        return { task: "task" };
      },
    },
    social: { atomic: (fn) => fn() },
  });
  const browser = (action, data = {}, owner = "guest", signed = false) =>
    h.browser({
      owner,
      session: signed ? { owner } : null,
      body: { id: "project", idea: "Compare proposals", action, ...data },
    });
  const send = (grant, fields = {}, headers = {}) => {
    const req = Readable.from([
      Buffer.from(
        JSON.stringify({
          summary: "Works",
          tests: "Tried both",
          preview: "https://example.net",
          ...fields,
        }),
      ),
    ]);
    req.headers = {
      authorization: "Bearer " + grant.key,
      "content-type": "application/json",
      ...headers,
    };
    return h.receive(req, grant.draft, "client", "https://madesofar.com");
  };
  return {
    browser,
    board,
    send,
    sent,
    login: h.login,
    pending: h.pending,
    expire: () => (time += 86400000),
  };
}
test("a private return cannot approve, rewrite, switch projects or expose work to another account", async (t) => {
  const { browser, send, sent, login } = setup(t);
  const grant = browser("beginWork");
  const data = { draft: grant.draft };
  await assert.rejects(send(grant, { patch: "unexpected" }));
  await assert.rejects(send(grant, { preview: "javascript:alert(1)" }));
  await assert.rejects(send(grant, { summary: grant.key }));
  await assert.rejects(send(grant, {}, { cookie: "session=1" }));
  await send(grant, { op: "submit", id: "other", owner: "maker" });
  await assert.rejects(send(grant));
  assert.throws(() => browser("sendWork", data));
  assert.throws(() => browser("readWork", { ...data, id: "other" }));
  assert.throws(() => browser("readWork", data, "maker", true));
  login("guest", "member");
  assert.throws(() => browser("readWork", data));
  assert.equal(sent.length, 0);
  browser("sendWork", data, "member", true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.op, "prototype");
  assert.equal(sent[0].owner, "member");
  assert.equal(sent[0].id, "project");
  assert.throws(() => browser("sendWork", data, "member", true));
});
test("cancellation, expiry, revoked access and version changes prevent delivery", async (t) => {
  const { browser, board, send, sent, expire } = setup(t);
  const start = () => browser("beginWork", { revision: "v1" }, "member", true);
  const a = start();
  browser("discardWork", { draft: a.draft }, "member", true);
  await assert.rejects(send(a, { revision: "v1" }));
  const b = start();
  expire();
  await assert.rejects(send(b, { revision: "v1" }));
  const c = start();
  await send(c, { revision: "v1" });
  board.enabled = false;
  assert.throws(() => browser("sendWork", { draft: c.draft }, "member", true));
  board.enabled = true;
  board.base.revision = "v2";
  assert.throws(() => browser("sendWork", { draft: c.draft }, "member", true));
  assert.equal(sent.length, 0);
});

test("draft recovery is scoped to the guest or signed-in contributor", async (t) => {
  const { pending, login, browser, send, expire } = setup(t);
  const grant = browser("beginWork");
  const data = { draft: grant.draft };
  assert.deepEqual(
    pending("guest").map((r) => r.ready),
    [0],
  );
  assert.deepEqual(pending("maker"), []);
  const result = await send(grant);
  assert.equal(
    result.reviewUrl,
    "https://madesofar.com/p/project/review/" + grant.draft,
  );
  assert.ok(!JSON.stringify(result).includes(grant.key));
  login("guest", "member");
  assert.deepEqual(pending("guest"), []);
  assert.deepEqual(
    pending("member").map((r) => Object.keys(r).sort()),
    [["draft", "expires", "id", "ready"]],
  );
  assert.equal(pending("member")[0].ready, 1);
  browser("sendWork", data, "member", true);
  assert.deepEqual(pending("member"), []);
  browser("beginWork");
  expire();
  assert.deepEqual(pending("guest"), []);
});
