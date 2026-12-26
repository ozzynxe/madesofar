import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { collaboration } from "./collaboration.mjs";
import { reviewTools } from "./reviews.mjs";
function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const sql = (q, ...a) => db.prepare(q).all(...a),
    run = (q, ...a) => db.prepare(q).run(...a);
  const social = {
    notify() {},
    access: { track() {}, allowed: () => true, response() {} },
    account: (handle) => ({ handle }),
  };
  db.exec(`create table projects(id text,owner text,data text);
insert into projects values('app','maker','{"title":"Test","visibility":"public","source":{"revision":"r","repository":"https://example.org/repo","openSource":true}}')`);
  const boards = collaboration({ db, sql, run, social }),
    reviews = reviewTools({ db, sql, run, origin: "https://example.org" });
  const submit = (op, data = {}, actor = "maker", agent = "") =>
    boards.mutate("app", actor, { task: "t", op, ...data }, false, true, agent);
  const task = {
    task: "t",
    status: "review",
    title: "Test",
    assignee: "author",
    applications: [{ owner: "author", state: "approved" }],
    versions: [{ version: "v", summary: "Initial", submitted: 1 }],
  };
  run(
    "insert into boards values('app',?)",
    JSON.stringify({ enabled: true, tasks: [task] }),
  );
  return { submit, reviews, boards };
}
const request = {
  decision: "changes",
  version: "v",
  note: "Please revise",
  findings: [
    {
      issue: "Contrast",
      criteria: "Check both themes",
      expected: ["dark", "light"],
    },
    { issue: "Labels", criteria: "Label the inputs" },
  ],
};
test("Unsaved feedback stays private and only the active recommendation can be approved", (t) => {
  const { submit, reviews, boards } = fixture(t);
  assert.throws(() => submit("recommend", request, "author", "assistant"), {
    collaborationError: 403,
  });
  assert.throws(() => submit("recommend", request), {
    collaborationError: 403,
  });
  const { stamp } = submit("recommend", request, "maker", "assistant");
  assert.equal(reviews.inbox("maker")[0].recommendation.stamp, stamp);
  assert.equal(reviews.revisions("author").length, 0);
  assert(!JSON.stringify(boards.view("app", "author")).includes(request.note));
  assert.throws(() => submit("review", { ...request, recommendation: "old" }), {
    collaborationError: 409,
  });
  submit("review", { ...request, note: "Updated", recommendation: stamp });
  assert.equal(reviews.revisions("author")[0].review.note, "Updated");
  assert.equal(reviews.revisions("other").length, 0);
  assert(!JSON.stringify(boards.view("app", "author")).includes(request.note));
  assert.throws(
    () =>
      submit(
        "submit",
        {
          previous: "old",
          summary: "Another",
          preview: "https://example.org/preview",
        },
        "author",
      ),
    { collaborationError: 409 },
  );
});
test("Re-review distinguishes missing text, carries open findings and records partial resolution", (t) => {
  const { submit, reviews } = fixture(t);
  submit("review", request);
  const patch =
    "diff --git a/file b/file\n--- a/file\n+++ b/file\n@@ -1 +1 @@\n-light\n+dark\n";
  const data = {
    summary: "Changed themes",
    tests: "Checked readability",
    revision: "r",
    patch,
  };
  const { version } = submit("submit", data, "author");
  assert.deepEqual(reviews.inbox("maker")[0].recheck.checks[0], {
    found: ["dark"],
    missing: ["light"],
  });
  assert.throws(() =>
    submit("review", {
      version,
      note: "updated",
      decision: "changes",
      resolved: [42],
    }),
  );
  submit("review", {
    version,
    note: "One remaining",
    decision: "changes",
    resolved: [1],
  });
  assert.equal(reviews.revisions("author")[0].review.findings.length, 1);
  submit("submit", { ...data, previous: version }, "author");
  const v = reviews.inbox("maker")[0];
  assert.equal(v.recheck.patch, "Identical patch");
  assert.equal(v.recheck.findings[0].issue, "Contrast");
  assert.deepEqual(v.timeline[1].review.resolved, [1]);
  assert.equal(v.timeline.length, 3);
});
