import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { invitationTrial } from "./invitations.mjs";
const day = 86400000;
test("first exposure survives sign-in, even when a different invitation is chosen", () => {
  const db = new DatabaseSync(":memory:");
  let now = day;
  const t = invitationTrial(db, () => now),
    arm = t.arm("guest");
  t.show("guest", "invalid");
  t.complete("guest", "prototype", "none");
  assert.ok(t.report(0).every((r) => !r.shown));
  t.show("guest", arm, true);
  t.show("guest", arm);
  t.login("guest", "member", "creator");
  assert.equal(t.arm("member"), arm);
  t.complete("member", "improve", "one");
  t.complete("member", "improve", "one");
  const row = () => t.report(0).find((r) => r.variant === arm);
  assert.deepEqual(row(), {
    variant: arm,
    shown: 1,
    clicked: 1,
    completed: 1,
    improve: 1,
    remix: 0,
    prototype: 0,
    repeated: 0,
  });
  t.complete("member", "prototype", "two");
  assert.equal(row().repeated, 1);
  now += 31 * day;
  t.complete("member", "remix", "three");
  assert.equal(row().remix, 0);
  assert.ok(t.report(2 * day).every((r) => !r.shown));
  now += 60 * day;
  assert.ok(
    invitationTrial(db, () => now)
      .report(0)
      .every((r) => !r.shown),
  );
  assert.equal(
    db.prepare("select count(*) n from invitationResults").get().n,
    0,
  );
  db.close();
});
test("creator and returning signed-in visitor do not inflate first views", () => {
  const db = new DatabaseSync(":memory:"),
    t = invitationTrial(db);
  for (const who of ["visitor", "guest", "account"]) t.show(who, t.arm(who));
  t.login("visitor", "maker", "maker");
  t.login("guest", "account", "maker");
  assert.equal(
    t.report(0).reduce((n, r) => n + r.shown, 0),
    1,
  );
  db.close();
});
