import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { releaseTools } from "./releases.mjs";
function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`create table projects(id text,owner text,data text);
create table boards(id text,data text);
create table projectUpdates(id,entry,created,message);
create table impact(id,task,tester);
insert into impact values('app','task','tester'),('app','task','author'),('app','other','unrelated');`);
  const run = (q, ...args) => db.prepare(q).run(...args),
    sql = (q, ...args) => db.prepare(q).all(...args);
  run(
    "insert into projects values('app','creator',?)",
    JSON.stringify({
      title: "Example",
      visibility: "public",
      source: { provider: "snapshot", license: "MIT", revision: "original" },
    }),
  );
  run(
    "insert into boards values('app',?)",
    JSON.stringify({
      tasks: [
        {
          task: "task",
          title: "Preview",
          assignee: "author",
          status: "accepted",
          versions: [{ version: "v", review: { decision: "accepted" } }],
        },
      ],
    }),
  );
  const notices = [],
    saved = [];
  const { handle } = releaseTools({
    db,
    run,
    sql,
    social: {
      account: () => ({ handle: "user" }),
      team: { record: () => {} },
      notify: (to) => notices.push(to),
    },
    uploads: {
      review: (owner, upload) => ({
        revision: upload,
        license: upload === "other" ? "ISC" : "MIT",
        files: [],
      }),
    },
    save: (...args) => saved.push(args),
  });
  function submit(op, fields = {}, owner = "creator", agent = "") {
    db.exec("begin");
    try {
      const result = handle(
        owner,
        { id: "app", base: "original", op, ...fields },
        agent,
      );
      db.exec("commit");
      return result;
    } catch (e) {
      db.exec("rollback");
      throw e;
    }
  }
  const integrate = (stamp = "", state = "integrated") =>
    submit("integration", {
      version: "v",
      state,
      stamp,
      notes: "Local implementation and test record",
    });
  const draft = (stamp, extra = []) =>
    submit("draft", {
      title: "Demo",
      notes: "Updated demo",
      items: [{ version: "v", stamp }, ...extra],
    });
  return { submit, run, sql, notices, saved, integrate, draft };
}
test("Creator-only queue, failed integration, stale writes and draft rollback", (t) => {
  const { submit, integrate, draft, run, sql } = fixture(t);
  assert.throws(() => submit("view", {}, "maintainer"), { sourceStatus: 403 });
  assert.equal(submit("view").items[0].patch, false);
  const failed = integrate("", "failed");
  assert.throws(() => draft(failed.stamp));
  assert.throws(() => integrate());
  const { stamp } = integrate(failed.stamp);
  assert.throws(() => draft(stamp, [{ version: "missing", stamp }]));
  assert.equal(sql("select * from releaseItems").length, 0);
  const { release } = draft(stamp);
  assert.throws(() => integrate(stamp));
  run("update projects set data=json_set(data,'$.source.revision','updated')");
  assert.equal(submit("view").items[0].state, "stale");
  assert.throws(() =>
    submit("live", {
      base: "updated",
      release,
      evidence: "demo",
      confirm: true,
    }),
  );
  submit("discard", { base: "updated", release });
  assert.throws(() => draft(stamp));
  run("delete from projects");
  assert.equal(sql("select * from integrations").length, 0);
});
test("Live confirmation is separate from agents, ZIP approval and notifications", (t) => {
  const { submit, integrate, draft, notices, saved, sql } = fixture(t);
  const { release } = draft(integrate().stamp);
  const candidate = { release, upload: "zip", revision: "zip", confirm: true };
  assert.throws(() =>
    submit("stage", { ...candidate, upload: "other", revision: "other" }),
  );
  submit("stage", candidate, "creator", "Agent");
  assert.throws(() => submit("publishSource", candidate));
  const live = { release, evidence: "private reference", confirm: true };
  assert.throws(() => submit("live", live, "creator", "Agent"), {
    sourceStatus: 403,
  });
  assert.throws(() => submit("live", { ...live, confirm: false }));
  assert.deepEqual(notices, []);
  submit("live", live);
  assert.throws(() => submit("live", live));
  assert.deepEqual(notices.sort(), ["author", "tester"]);
  assert.equal(
    sql("select * from projectUpdates")[0].message,
    "Demo\nUpdated demo",
  );
  assert.throws(() => submit("publishSource", candidate, "creator", "Agent"));
  assert.throws(() =>
    submit("publishSource", { ...candidate, upload: "changed" }),
  );
  assert.throws(() =>
    submit("publishSource", { ...candidate, confirm: false }),
  );
  assert.equal(saved.length, 0);
  submit("publishSource", candidate);
  assert.equal(saved[0][3].source.revision, "zip");
  assert.equal(saved[0][5], true);
  assert.throws(() => submit("publishSource", candidate));
});
