import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { curation, generate, verifyRepository } from "./curation.mjs";
import { demoPrompt } from "./public/curation.mjs";
const repo = {
  id: 1234,
  private: false,
  full_name: "maker/timer",
  name: "timer",
  owner: { id: 42 },
  homepage: "https://timer.example.org",
  description: "A music timer",
  language: "TypeScript",
  license: { spdx_id: "MIT" },
};
const repository = "https://github.com/" + repo.full_name;
test("links are suggestions only, draft is useful without a demo", () => {
  const r = generate(
    repo,
    "[Live demo](https://demo.example.org/app)\nDemo https://127.0.0.1/x\nWebsite https://u:p@bad.example.org\n[![build](https://img.shields.io/x)]",
  );
  assert.equal(r.demo, "https://demo.example.org/app");
  assert.equal(r.candidates.length, 2);
  assert.equal(r.category, "Music");
  assert.equal(r.tasks.length, 3);
  assert.match(
    demoPrompt({ ...r, repository }, "https://madesofar.com"),
    /Do not deploy/,
  );
  assert.equal(generate({ ...repo, homepage: null }, "").url, "");
});
test("permissions require repository identity and owner, maintain or admin", async (t) => {
  let data = repo;
  t.mock.method(global, "fetch", async () => Response.json(data));
  const review = { repository, repoId: repo.id };
  assert.equal(await verifyRepository(review, 42, "test"), true);
  for (const permissions of [
    { maintain: true },
    { admin: true },
    { push: true },
  ]) {
    data = { ...repo, permissions };
    assert.equal(await verifyRepository(review, 19, "test"), !permissions.push);
  }
  data = { ...repo, id: 92 };
  assert.equal(await verifyRepository(review, 42, "test"), false);
  data = { ...repo, private: true };
  assert.equal(await verifyRepository(review, 42, "test"), false);
});
test("expired, revoked, declined and stale invitations cannot be redeemed", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const service = curation(db, () => false);
  t.mock.method(global, "fetch", async (u) =>
    u.endsWith("/readme")
      ? new Response(null, { status: 404 })
      : Response.json(repo),
  );
  const run = (op, fields = {}) =>
    service.handle({
      admin: true,
      owner: "github:42",
      body: { ...fields, op },
      authorize: (r) => {
        service.verify(r, "github:42");
        return "verified";
      },
    });
  const initial = await run("import", { repository });
  const first = await run("invite", initial);
  await assert.rejects(run("save", initial), /changed/);
  db.exec("UPDATE curation SET expires=0");
  await assert.rejects(run("review", first), /unavailable/);
  const second = await run("invite", await run("revoke", first));
  await run("verify", second);
  const third = await run("invite", await run("revoke", second));
  await assert.rejects(run("claim", second), /unavailable/);
  await assert.rejects(run("claim", third), /Verify/);
  await run("verify", third);
  await run("decline", third);
  await assert.rejects(run("review", third), /unavailable/);
  assert.equal((await run("list"))[0].state, "Declined");
});
test("admin import through GitHub verification, explicit claim and publishing", async (t) => {
  const base = "http://127.0.0.1:31774";
  Object.assign(process.env, {
    PORT: "31774",
    DB: ":memory:",
    ADMIN_OWNERS: "github:1",
    GITHUB_CLIENT_ID: "fixture",
    GITHUB_CLIENT_SECRET: "fixture",
  });
  const original = global.fetch;
  let user = { id: 1, login: "curator" };
  t.mock.method(global, "fetch", async (u, o) => {
    if (u === "https://github.com/login/oauth/access_token")
      return Response.json({ access_token: "token" });
    if (u === "https://api.github.com/user") return Response.json(user);
    if (u.endsWith("/commits/HEAD")) return new Response("a".repeat(40));
    if (u.includes("/license?ref="))
      return Response.json({ path: "LICENSE", license: repo.license });
    if (u.endsWith("/readme"))
      return new Response("Demo https://demo.example.org");
    assert.equal(u, "https://api.github.com/repos/maker/timer");
    if (user.id !== 1) assert.equal(o.headers.Authorization, "Bearer token");
    return Response.json(repo);
  });
  const { server } = await import("./server.mjs");
  t.after(() => server.close());
  if (!server.listening) await once(server, "listening");
  const req = (path, cookie = "", body) =>
    original(base + path, {
      method: body ? "POST" : "GET",
      headers: { cookie, origin: base, "content-type": "application/json" },
      redirect: "manual",
      body: body && JSON.stringify(body),
    });
  const call = (op, cookie, fields = {}) =>
    req("/api", cookie, { ...fields, action: "curation", op });
  const cookie = (r) => r.headers.get("set-cookie").split(";")[0];
  const auth = async (c, url) =>
    req(
      "/auth/callback?code=ok&state=" + new URL(url).searchParams.get("state"),
      c,
    );
  const guest = cookie(await req("/session"));
  assert.equal((await call("list", guest)).status, 403);
  const admin = cookie(
    await auth(
      guest,
      (await req("/auth/github", guest)).headers.get("location"),
    ),
  );
  const imported = await (await call("import", admin, { repository })).json();
  assert.equal(imported.demo, "https://demo.example.org/");
  assert.equal((await call("import", admin, { repository })).status, 409);
  const saved = await (
    await call("save", admin, {
      ...imported,
      notes: "private only",
      title: "Unpublished timer",
    })
  ).json();
  const invite = await (await call("invite", admin, saved)).json();
  assert.ok(invite.secret);
  assert.ok(!(await (await req("/api")).text()).includes(saved.title));
  const claimant = cookie(await req("/session"));
  const review = await (await call("review", claimant, invite)).json();
  assert.equal(review.notes, undefined);
  assert.equal(review.secret, undefined);
  assert.equal((await call("claim", claimant, invite)).status, 403);
  user = { id: 43, login: "other" };
  const verify = async (c) =>
    auth(c, (await (await call("verify", c, invite)).json()).url);
  assert.equal(
    (await verify(claimant)).headers.get("location"),
    "/invite?failed",
  );
  user = { id: 42, login: "maker" };
  const verified = await verify(claimant);
  assert.equal(verified.headers.get("location"), "/invite?verified");
  const maker = cookie(verified);
  assert.equal((await call("list", maker)).status, 403);
  assert.equal((await call("claim", admin, invite)).status, 403);
  assert.equal((await call("claim", maker, invite)).status, 200);
  assert.equal((await call("claim", maker, invite)).status, 404);
  assert.equal((await (await call("mine", maker)).json()).length, 1);
  assert.ok(!(await (await req("/api")).text()).includes(saved.title));
  const data = {
    action: "publish",
    curationId: invite.id,
    url: repo.homepage,
    category: "Music",
    title: saved.title,
    visibility: "public",
  };
  assert.equal((await req("/api", maker, data)).status, 409);
  const source = await (
    await req("/api", maker, { action: "inspectSource", repository })
  ).json();
  data.source = {
    repository,
    confirmed: true,
    remixable: false,
    revision: source.revision,
  };
  assert.equal((await req("/api", admin, data)).status, 409);
  assert.equal((await req("/api", maker, data)).status, 200);
  assert.equal(
    (await (await call("list", admin)).json())[0].state,
    "Published",
  );
  const feed = await (await req("/api")).text();
  assert.ok(feed.includes(saved.title));
  assert.ok(!feed.includes("private only"));
});
