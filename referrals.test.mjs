import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { referrals } from "./referrals.mjs";
import { embed, invitations } from "./public/embed.mjs";

test("button referrals are scoped, merged across sign-in and expire", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "create table projects(id text primary key,owner text);insert into projects values ('a','maker'),('b','other')",
  );
  let now = 86400000;
  const b = referrals(db, () => now);
  b.event("a", "guest", "feedback", "prior");
  b.arrive("a", "guest");
  b.arrive("a", "guest");
  b.event("a", "guest", "start");
  b.arrive("a", "member");
  b.login("guest", "member");
  b.event("b", "member", "improve", "different");
  b.event("a", "member", "improve", "task");
  b.event("a", "member", "improve", "task");
  assert.equal(b.stats("b").visitors, 0);
  assert.equal(b.stats("a").returningPeople, 0);
  now += 86400000;
  b.event("a", "member", "remix", "version");
  b.arrive("a", "visitor");
  b.login("visitor", "maker");
  assert.deepEqual(
    { ...b.stats("a") },
    {
      visitors: 1,
      starts: 1,
      feedback: 0,
      improvements: 1,
      prototypes: 0,
      remixes: 1,
      returningPeople: 1,
    },
  );
  now += 31 * 86400000;
  b.event("a", "member", "feedback", "late");
  assert.equal(b.stats("a").visitors, 0);
  assert.equal(b.stats("a").feedback, 0);
  db.close();
});
test("invitation eligibility and portable HTML", () => {
  const p = {
    visibility: "public",
    collaboration: { enabled: true, prototypes: true },
  };
  assert.deepEqual(invitations(p), [
    "improve",
    "team",
    "feedback",
    "prototype",
  ]);
  p.source = { remixable: true };
  assert.ok(invitations(p).includes("remix"));
  p.visibility = "unlisted";
  assert.deepEqual(invitations(p), ["feedback"]);
  for (const kind of ["improve", "team", "prototype", "feedback", "remix"])
    for (const style of ["text", "mascot", "badge"])
      for (const theme of ["light", "dark", "transparent"]) {
        const { html, url, svg } = embed(
          "abc",
          kind,
          style,
          theme,
          "https://madesofar.com",
        );
        assert.equal(url, "https://madesofar.com/p/abc?button=" + kind);
        assert.doesNotMatch(html, /<script|<iframe|<img|<image|onload=/i);
        assert.match(svg, /^<svg/);
        assert.ok(html.includes('rel="noopener noreferrer"'));
      }
});
