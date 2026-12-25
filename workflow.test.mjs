import test from "node:test";
import assert from "node:assert/strict";
import { fillMetadata, homePreview, isHome } from "./public/preview.mjs";
import { publicAddress } from "./capture.mjs";
import { once } from "node:events";
test("capture rejects private and non-HTTPS destinations", async () => {
  for (const url of [
    "http://example.org",
    "https://127.0.0.1",
    "https://192.168.10.5",
    "https://[::1]",
    "https://169.254.169.254",
    "https://example.org:9000",
  ])
    await assert.rejects(publicAddress(url));
});
test("unlisted sharing, owner-only summary and account migration", async (t) => {
  Object.assign(process.env, {
    PORT: "31769",
    ADMIN_OWNERS: "github:42",
    DB: ":memory:",
    GITHUB_CLIENT_ID: "test",
    GITHUB_CLIENT_SECRET: "fixture",
    OPENAI_API_KEY: "fixture",
  });
  const original = global.fetch;
  let payload,
    identity = { id: 42, login: "alice" };
  t.mock.method(global, "fetch", async (url, options) => {
    if (url === "https://github.com/login/oauth/access_token") {
      assert.ok(options.body.get("code_verifier"));
      return Response.json({ access_token: "test" });
    }
    if (url.startsWith("https://api.github.com/repos/alice/")) {
      assert.equal(options.headers.Authorization, undefined);
      if (url.includes("/private/")) return new Response(null, { status: 404 });
      if (url.endsWith("/commits/HEAD")) return new Response("a".repeat(40));
      assert.ok(url.endsWith("/license?ref=" + "a".repeat(40)));
      if (url.includes("/unlicensed/"))
        return new Response(null, { status: 404 });
      return Response.json({ path: "LICENSE", license: { spdx_id: "MIT" } });
    }
    if (url === "https://api.github.com/user") return Response.json(identity);
    if (url === "https://api.openai.com/v1/responses") {
      payload = JSON.parse(options.body);
      return Response.json({
        output: [{ content: [{ type: "output_text", text: "Fix timer" }] }],
      });
    }
    throw Error("unexpected upstream");
  });
  const { server } = await import("./server.mjs");
  t.after(() => server.close());
  if (!server.listening) await once(server, "listening");
  const request = (path, cookie = "", data) =>
    original("http://127.0.0.1:31769" + path, {
      redirect: "manual",
      headers: { cookie, "content-type": "application/json" },
      method: data ? "POST" : "GET",
      body: JSON.stringify(data),
    });
  for (const path of ["/", "/share", "/?preview=home&extra=1", homePreview]) {
    const res = await request(path);
    assert.equal(res.status, 200);
    assert.ok(
      res.headers
        .get("content-security-policy")
        .includes(
          path === homePreview
            ? "frame-ancestors 'self'"
            : "frame-ancestors 'none'",
        ),
    );
  }
  const session = (r) => r.headers.get("set-cookie").split(";")[0];
  const guest = session(await request("/session"));
  assert.deepEqual(
    await (await request("/api", guest)).json(),
    [],
    "a new site starts without fictional projects",
  );
  const publish = {
    action: "publish",
    title: "Timer",
    url: "https://example.org",
    category: "Productivity",
    demo: "<p>Ready</p>",
  };
  const { id } = await (await request("/api", guest, publish)).json();
  assert.ok(id);
  assert.ok(!(await (await request("/api")).json()).some((p) => p.id === id));
  const project = async (cookie) =>
    (await (await request("/api?id=" + id, cookie)).json()).find(
      (p) => p.id === id,
    );
  assert.equal((await project("")).demo, true);
  assert.equal((await request("/demo/" + id)).status, 403);
  assert.equal((await request("/api", "", { ...publish, id })).status, 403);
  await request("/api", "", {
    id,
    action: "comment",
    type: "Bug",
    message: "Timer broken",
    name: "Bob",
  });
  assert.equal(
    (await request("/api", "", { action: "summary", id })).status,
    403,
  );
  const auth = await request("/auth/github", guest);
  const state = new URL(auth.headers.get("location")).searchParams.get("state");
  assert.equal(
    (await request("/auth/callback?code=abc&state=bad", guest)).headers.get(
      "location",
    ),
    "/?signin=failed",
  );
  const user = session(
    await request("/auth/callback?code=abc&state=" + state, guest),
  );
  assert.equal((await project(guest)).mine, false);
  assert.equal((await project(user)).mine, true);
  assert.equal((await request("/api/admin", guest)).status, 403);
  const adminSession = await (await request("/session", user)).json();
  assert.equal(adminSession.membership.admin, true);
  assert.equal(adminSession.membership.plan, "free");
  assert.equal(adminSession.membership.founding, true);
  assert.equal((await request("/api/admin?days=999", user)).status, 400);
  assert.deepEqual(
    await (await request("/api", user, { action: "summary", id })).json(),
    { text: "Fix timer" },
  );
  assert.deepEqual(JSON.parse(payload.input), [
    { message: "Timer broken", type: "Bug" },
  ]);
  const report = {
    id,
    action: "testReport",
    task: "Try a task",
    outcome: "Got stuck",
    seconds: 10,
    notes: [{ kind: "Issue", text: "private note", at: 4 }],
    image: "data:image/jpeg;base64,QQ==",
    pin: [20, 40],
  };
  assert.equal(
    (await request("/api", guest, { ...report, pin: [0, 125] })).status,
    400,
  );
  assert.equal((await request("/api", guest, report)).status, 200);
  assert.equal(
    (await request("/api", guest, { id, action: "reports" })).status,
    403,
  );
  assert.ok(!JSON.stringify(await project(guest)).includes("private note"));
  const reports = await (
    await request("/api", user, { id, action: "reports" })
  ).json();
  assert.equal(reports.length, 1);
  assert.equal(reports[0].notes[0].text, "private note");
  const evidence = { id, action: "evidence", report: reports[0].report };
  assert.equal((await request("/api", guest, evidence)).status, 403);
  assert.equal(
    (await (await request("/api", user, evidence)).json()).image,
    report.image,
  );
  await t.test(
    "exchange, privacy, notifications, follows and profiles",
    async (t) => {
      const post = async (cookie, action, data = {}, expected = 200) => {
        const r = await request("/api", cookie, { action, ...data });
        assert.equal(r.status, expected, action);
        return r.json();
      };
      const stateFor = async (cookie, handle = "") =>
        (await request("/api?community=" + handle, cookie)).json();
      assert.equal((await stateFor(user)).credits, 3);
      const b = session(await request("/session"));
      const login = await request("/auth/github", b);
      identity = { id: 58, login: "bob" };
      const tester = session(
        await request(
          "/auth/callback?code=abc&state=" +
            new URL(login.headers.get("location")).searchParams.get("state"),
          b,
        ),
      );
      assert.equal((await request("/api/admin", tester)).status, 403);
      assert.equal(
        (await request("/api/admin", tester, { admin: true })).status,
        403,
      );
      await t.test(
        "agent permissions, owner isolation, retries and refunds",
        async (t) => {
          const base = "http://127.0.0.1:31769";
          const manage = (cookie, action, data = {}) =>
            original(base + "/api", {
              method: "POST",
              headers: {
                cookie,
                origin: base,
                "content-type": "application/json",
              },
              body: JSON.stringify({ action, ...data }),
            });
          const make = async (cookie, permissions, budget = 0) => {
            const r = await manage(cookie, "createKey", {
              permissions,
              label: "fixture",
              budget,
            });
            assert.equal(r.status, 201);
            return r.json();
          };
          const call = (key, path, method = "GET", body, ref) =>
            original(base + "/api/v1/projects" + path, {
              method,
              headers: {
                "content-type": "application/json",
                authorization: "Bearer " + key.secret,
                ...(ref ? { "idempotency-key": ref } : {}),
              },
              body: JSON.stringify(body),
            });
          assert.equal((await manage(guest, "createKey")).status, 401);
          const key = await make(
            user,
            [
              "projects:write",
              "tests:request",
              "feedback:read",
              "summary:read",
            ],
            1,
          );
          const other = await make(tester, ["feedback:read", "projects:write"]);
          const read = await make(user, ["feedback:read"]);
          assert.ok(
            !(await (await manage(user, "listKeys")).text()).includes(
              key.secret,
            ),
          );
          const path = "/" + id;
          assert.equal((await call(other, path + "/feedback")).status, 404);
          assert.equal(
            (await call(other, path, "PATCH", { title: "wrong" })).status,
            404,
          );
          assert.equal((await call(read, "", "POST", {})).status, 403);
          assert.equal((await call(read, path + "/summary")).status, 403);
          const feedback = await (await call(read, path + "/feedback")).json();
          assert.ok(
            feedback.reports.some((r) => r.notes[0].text === "private note"),
          );
          assert.ok(!JSON.stringify(feedback).includes("base64"));
          assert.equal(feedback.comments[0].message, "Timer broken");
          const data = await (await call(key, path + "/summary")).json();
          assert.deepEqual(data.items, ["Fix timer"]);
          assert.ok(!payload.input.includes("private note"));
          await t.test(
            "pinned public source, licenses, privacy and agent retrieval",
            async (t) => {
              const repository = "https://github.com/alice/demo",
                revision = "a".repeat(40);
              const inspect = (repository, token = key) =>
                original(base + "/api/v1/repositories/inspect", {
                  method: "POST",
                  headers: {
                    "content-type": "application/json",
                    authorization: "Bearer " + token.secret,
                  },
                  body: JSON.stringify({ repository }),
                });
              assert.equal((await inspect(repository, read)).status, 403);
              assert.equal(
                (await inspect("https://github.com/owner/..")).status,
                400,
              );
              assert.equal(
                (await inspect("https://github.com.invalid/owner/demo")).status,
                400,
              );
              assert.equal(
                (await inspect("https://github.com/alice/private")).status,
                422,
              );
              const checked = await (await inspect(repository + ".git")).json();
              assert.equal(checked.repository, repository);
              assert.equal(checked.revision, revision);
              assert.equal(checked.openSource, true);
              assert.equal(checked.license, "MIT");
              const source = {
                repository,
                revision,
                remixable: true,
                confirmed: true,
              };
              const baseProject = {
                title: "Demo template",
                url: "https://example.org",
                kind: "Template",
                source,
              };
              const browser = (data, cookie = user) =>
                request("/api", cookie, {
                  action: "publish",
                  category: "Other",
                  ...baseProject,
                  ...data,
                });
              assert.equal((await browser({}, guest)).status, 400);
              assert.equal(
                (await browser({ source: { ...source, confirmed: false } }))
                  .status,
                400,
              );
              assert.equal(
                (
                  await browser({
                    source: { ...source, revision: "b".repeat(40) },
                  })
                ).status,
                409,
              );
              assert.equal((await browser({ kind: "Bogus" })).status, 400);
              const listing = await (
                await call(key, "", "POST", baseProject, "source-publish")
              ).json();
              assert.ok(listing.id);
              const endpoint = "/" + listing.id;
              const get = (path) =>
                request("/api/v1/projects" + endpoint + "/" + path);
              assert.equal((await get("source")).status, 404);
              assert.equal((await get("manifest")).status, 404);
              assert.equal(
                (await call(key, endpoint, "PATCH", { visibility: "public" }))
                  .status,
                200,
              );
              const manifest = await (await get("manifest")).json();
              assert.equal(manifest.kind, "Template");
              assert.equal(manifest.creator, "alice");
              assert.equal(manifest.source.remixable, true);
              assert.equal(
                manifest.source.archive,
                repository + "/archive/" + revision + ".zip",
              );
              assert.deepEqual(
                await (await get("source")).json(),
                manifest.source,
              );
              const discover = async () =>
                (
                  await (
                    await request(
                      "/api/v1/creations?kind=Template&source=remixable",
                    )
                  ).json()
                ).creations;
              assert.equal((await discover()).length, 1);
              await t.test(
                "agent remix, lineage, public discovery and notifications",
                async () => {
                  const remix = {
                    id: listing.id,
                    revision,
                    changes: "Added billing reminders",
                    creator: "forged",
                  };
                  const development = {
                    stack: "Node 22",
                    install: "npm ci",
                    start: "npm start",
                    test: "npm test",
                    environment: "API_URL, SECRET_KEY",
                  };
                  const demoInfo = {
                    url: "https://example.org/demo",
                    access: "guest",
                    sampleData: true,
                    instructions: "Try an invoice",
                  };
                  const data = {
                    ...baseProject,
                    title: "Payment calendar",
                    kind: "Component",
                    development,
                    demoInfo,
                    remix,
                  };
                  const publish = (fields) =>
                    browser({ ...data, ...fields }, tester);
                  assert.equal(
                    (
                      await publish({
                        remix: { ...remix, revision: "c".repeat(40) },
                      })
                    ).status,
                    409,
                  );
                  assert.equal(
                    (
                      await publish({
                        development: { environment: "key=value" },
                      })
                    ).status,
                    400,
                  );
                  assert.equal(
                    (await publish({ demoInfo: { url: "http://unsafe" } }))
                      .status,
                    400,
                  );
                  const child = await (
                    await call(other, "", "POST", data)
                  ).json();
                  assert.ok(child.id);
                  const getChildren = async () =>
                    (await (await get("manifest")).json()).remixes;
                  assert.equal((await getChildren()).length, 0);
                  const notifyCount = async () =>
                    (await stateFor(user)).notices.filter(
                      (n) => n.id === child.id && n.message.includes("remixed"),
                    ).length;
                  assert.equal(await notifyCount(), 0);
                  const patch = (body) =>
                    call(other, "/" + child.id, "PATCH", body);
                  assert.equal(
                    (await patch({ visibility: "public" })).status,
                    200,
                  );
                  assert.equal(await notifyCount(), 1);
                  assert.equal((await getChildren())[0].id, child.id);
                  const readManifest = async (id) =>
                    await (
                      await request("/api/v1/projects/" + id + "/manifest")
                    ).json();
                  const m = await readManifest(child.id);
                  assert.equal(m.remix.creator, "alice");
                  assert.equal(m.remix.revision, revision);
                  assert.equal(m.agentReady, true);
                  assert.equal(m.demo, demoInfo.url);
                  assert.equal(m.development.test, development.test);
                  const results = await (
                    await request(
                      "/api/v1/creations?q=" +
                        encodeURIComponent(
                          "I need an agent ready starter for recurring payments",
                        ),
                    )
                  ).json();
                  assert.equal(results.creations[0].id, child.id);
                  assert.equal((await patch({ remix: null })).status, 409);
                  const next = await (
                    await browser({
                      visibility: "public",
                      kind: "Application",
                      remix: {
                        id: child.id,
                        revision,
                        changes: "Calendar view",
                      },
                      components: [{ id: child.id, revision }],
                    })
                  ).json();
                  const nested = await readManifest(next.id);
                  assert.equal(nested.remix.ancestors[0].id, listing.id);
                  assert.equal(nested.components[0].creator, "bob");
                  await request("/api", user, {
                    action: "delete",
                    id: next.id,
                  });
                  await publish({ id: child.id, visibility: "unlisted" });
                  assert.equal((await getChildren()).length, 0);
                  await publish({ id: child.id, visibility: "public" });
                  assert.equal(await notifyCount(), 1);
                  await request("/api", tester, {
                    action: "delete",
                    id: child.id,
                  });
                  assert.equal((await getChildren()).length, 0);
                },
              );
              const unknown = await (
                await inspect("https://github.com/alice/unlicensed")
              ).json();
              assert.equal(unknown.openSource, false);
              assert.equal(unknown.license, null);
              const input = {
                ...unknown,
                license: "MIT",
                openSource: true,
                confirmed: true,
                remixable: true,
              };
              assert.equal(
                (await browser({ id: listing.id, source: input })).status,
                422,
              );
              assert.equal(
                (
                  await browser({
                    id: listing.id,
                    visibility: "public",
                    source: { ...input, remixable: false },
                  })
                ).status,
                200,
              );
              const unlicensed = await (await get("source")).json();
              assert.equal(unlicensed.openSource, false);
              assert.equal(unlicensed.license, null);
              assert.equal((await discover()).length, 0);
              assert.equal(
                (
                  await browser({
                    id: listing.id,
                    visibility: "public",
                    source: null,
                  })
                ).status,
                200,
              );
              assert.equal((await get("source")).status, 404);
              assert.equal((await (await get("manifest")).json()).source, null);
              await request("/api", user, { action: "delete", id: listing.id });
              assert.equal((await get("manifest")).status, 404);
            },
          );
          const draft = {
            title: "Agent test",
            url: "https://example.org",
            question: "Try this",
          };
          assert.equal(
            (await call(key, "", "POST", { ...draft, owner: "fake" })).status,
            400,
          );
          const publish = () => call(key, "", "POST", draft, "retry");
          const created = await (await publish()).json();
          assert.equal(created.visibility, "unlisted");
          assert.equal((await (await publish()).json()).id, created.id);
          const projectPath = "/" + created.id;
          assert.equal(
            (await call(key, projectPath, "PATCH", { visibility: "public" }))
              .status,
            200,
          );
          await t.test(
            "collaboration API, private revisions and credit",
            async () => {
              const manager = await make(user, [
                "collaboration:read",
                "collaboration:manage",
              ]);
              const worker = await make(tester, [
                "collaboration:read",
                "collaboration:contribute",
              ]);
              const path = projectPath + "/collaboration";
              const action = async (k, body, expected = 200, ref) => {
                const r = await call(k, path, "POST", body, ref);
                assert.equal(r.status, expected, body.op);
                return r.json();
              };
              const board = async (k) => (await call(k, path)).json();
              const publicBoard = async () =>
                (await request("/api?board=" + created.id)).json();
              const browser = async (op, body = {}, expected = 200) => {
                const r = await request("/api", user, {
                  action: "collaboration",
                  id: created.id,
                  op,
                  ...body,
                });
                assert.equal(r.status, expected, op);
                return r.json();
              };
              await action(key, { op: "settings", enabled: true }, 403);
              await action(worker, { op: "settings", enabled: true }, 403);
              await action(manager, { op: "settings", enabled: true });
              const spec = {
                op: "create",
                title: "Mobile layout",
                role: "Design",
                objective: "Improve the form",
                criteria: "Works on phones",
              };
              const { task } = await action(manager, spec, 200, "create1");
              assert.equal(
                (await action(manager, spec, 200, "create1")).task,
                task,
              );
              const brief = "/briefs/" + created.id + "/" + task;
              assert.equal(
                (await (await request(brief)).json()).tasks[0].role,
                "Design",
              );
              assert.ok(
                (
                  await (await request("/api/v1/opportunities")).json()
                ).opportunities.some((t) => t.task === task),
              );
              const application = {
                op: "apply",
                task,
                message: "Private application",
              };
              await action(worker, application);
              await action(worker, application, 409);
              await browser("apply", application, 403);
              assert.equal(
                (await publicBoard()).tasks[0].applications.length,
                0,
              );
              const req = (await board(manager)).tasks[0].applications[0]
                .request;
              const submission = {
                op: "submit",
                task,
                summary: "Private preview",
                preview: "https://example.org/preview",
              };
              await action(worker, submission, 403);
              await browser("approve", { task, request: req });
              await browser("approve", { task, request: req }, 409);
              await action(
                worker,
                { ...submission, preview: "javascript:alert(1)" },
                400,
              );
              const v = await action(worker, submission);
              const review = {
                task,
                version: v.version,
                decision: "changes",
                note: "Private review",
              };
              await action(worker, { ...review, op: "review" }, 403);
              await browser("review", review);
              assert.equal(
                (await board(worker)).tasks[0].versions[0].review.note,
                review.note,
              );
              const second = await action(worker, submission);
              await browser(
                "review",
                { task, version: v.version, decision: "accepted" },
                409,
              );
              await action(manager, {
                op: "review",
                task,
                version: second.version,
                decision: "accepted",
              });
              await browser(
                "review",
                { task, version: second.version, decision: "accepted" },
                409,
              );
              const visible = await publicBoard();
              assert.equal(visible.tasks[0].contributor, "bob");
              assert.ok(!JSON.stringify(visible).includes("Private"));
              assert.ok(
                !(await (await request(brief)).text()).includes("Private"),
              );
              const list = await (await request("/api")).json();
              assert.equal(
                list.find((x) => x.id === created.id).collaboration.credits[0]
                  .handle,
                "bob",
              );
              assert.ok(!JSON.stringify(list).includes("Private preview"));
              const extra = await browser("create", spec);
              await action(worker, { ...application, task: extra.task });
              await action(worker, { op: "withdraw", task: extra.task });
              await browser("close", extra);
              const update = {
                action: "publish",
                ...draft,
                id: created.id,
                category: "Other",
                visibility: "unlisted",
              };
              assert.equal((await request("/api", user, update)).status, 200);
              assert.equal((await request(brief)).status, 404);
              assert.equal((await call(worker, path)).status, 404);
              await request("/api", user, { ...update, visibility: "public" });
            },
          );
          const fund = () =>
            call(key, projectPath + "/tests", "POST", { count: 1 }, "testers");
          const before = (await stateFor(user)).credits;
          await Promise.all([fund(), fund()]).then((rs) =>
            rs.forEach((r) => assert.equal(r.status, 200)),
          );
          assert.equal((await stateFor(user)).credits, before - 1);
          assert.equal(
            (await call(key, projectPath + "/tests", "POST", { count: 1 }))
              .status,
            409,
          );
          assert.equal(
            (await call(key, projectPath, "PATCH", { question: "" })).status,
            200,
          );
          assert.equal((await stateFor(user)).credits, before);
          assert.equal(
            (await manage(tester, "revokeKey", { keyId: key.id })).status,
            404,
          );
          assert.equal(
            (await manage(user, "revokeKey", { keyId: key.id })).status,
            200,
          );
          assert.equal((await call(key, path + "/feedback")).status, 401);
        },
      );
      await post(user, "editProfile", {
        name: "Alice Brown",
        bio: "Building timers",
        website: "https://example.org",
      });
      await post(tester, "follow", { handle: "alice", enabled: true });
      const alice = (await stateFor(tester, "alice")).profile;
      assert.equal(alice.followers, 1);
      assert.equal(alice.following, true);
      assert.equal(alice.name, "Alice Brown");
      assert.ok(!("owner" in alice) && !("credits" in alice));
      assert.ok(
        !(await (await request("/api", tester)).json()).some(
          (p) => p.id === id,
        ),
      );
      await post(user, "requestTests", { id, count: 1 }, 400);
      const app = {
        ...publish,
        id,
        question: "Start a timer",
        visibility: "public",
      };
      await post(user, "publish", app);
      await post(guest, "requestTests", { id, count: 1 }, 403);
      await post(user, "requestTests", { id, count: 2 });
      await post(user, "requestTests", { id, count: 2 }, 400);
      assert.equal((await stateFor(user)).credits, 1);
      const test = { ...report, exchange: true };
      await post(user, "testReport", test, 409);
      await post(tester, "testReport", test);
      await post(tester, "testReport", test, 409);
      assert.equal((await project(tester)).slots, 1);
      const rating = {
        id,
        report: (await post(user, "reports", { id })).find((r) => r.exchange)
          .report,
        rating: "helpful",
      };
      await post(tester, "rate", rating, 403);
      await post(user, "rate", rating);
      await post(user, "rate", rating, 409);
      assert.equal((await stateFor(tester)).credits, 4);
      assert.equal((await stateFor(user, "bob")).profile.helpful, 1);
      await post(user, "cancelTests", { id });
      await post(user, "cancelTests", { id });
      assert.equal((await stateFor(user)).credits, 2);
      await post(user, "publish", { ...app, description: "Updated" });
      assert.ok((await project(tester)).updated);
      const notes = (await stateFor(tester)).notices;
      assert.ok(notes.some((n) => n.message.includes("updated")));
      assert.ok(notes.some((n) => n.message.includes("earned")));
      assert.ok(!JSON.stringify(notes).includes("private note"));
      await post(tester, "readNotices", { through: notes[0].seq });
      assert.ok((await stateFor(tester)).notices.every((n) => n.seen));
      assert.ok((await stateFor(user)).notices.some((n) => !n.seen));
      await post(tester, "follow", { handle: "alice", enabled: false });
      assert.equal((await stateFor(tester, "alice")).profile.following, false);
      await post(user, "requestTests", { id, count: 2 });
      await post(user, "publish", { ...app, visibility: "unlisted" });
      assert.equal((await stateFor(user)).credits, 2);
      assert.equal((await project(user)).slots, 0);
    },
  );
  await t.test(
    "publish a brief and request testers together or roll back both",
    async () => {
      const post = (who, data) =>
        request("/api", who, { action: "publish", ...data });
      const body = {
        url: "https://example.org",
        title: "Sprint launch",
        category: "Design",
        visibility: "public",
        testers: 1,
        question: "Try the editor",
        opportunity: {
          title: "Improve the editor",
          role: "Designer",
          objective: "Simplify navigation",
          criteria: "One click to save",
        },
      };
      const credits = async () =>
        (await (await request("/api?community=", user)).json()).credits;
      const before = await credits();
      assert.equal((await post(guest, body)).status, 400);
      assert.equal(
        (await post(user, { ...body, visibility: "unlisted" })).status,
        400,
      );
      assert.equal((await post(user, { ...body, id })).status, 400);
      assert.equal(
        (
          await post(user, {
            ...body,
            opportunity: { ...body.opportunity, criteria: "" },
          })
        ).status,
        400,
      );
      assert.equal(await credits(), before);
      const list = async () =>
        (await (await request("/api")).json()).filter(
          (x) => x.title === body.title,
        );
      assert.equal((await list()).length, 0);
      const saved = await post(user, body);
      assert.equal(saved.status, 200);
      const key = (await saved.json()).id;
      const [item] = await list();
      assert.equal(item.id, key);
      assert.equal(item.slots, 1);
      assert.equal(item.collaboration.open, 1);
      assert.equal(await credits(), before - 1);
      const board = await (await request("/api?board=" + key)).json();
      assert.equal(board.tasks[0].title, body.opportunity.title);
      assert.equal(board.tasks[0].criteria, body.opportunity.criteria);
    },
  );
  const stats = await (await request("/api/admin?days=30", user)).json();
  assert.ok(stats.totals.agentCalls > 0);
  assert.ok(stats.totals.summary > 0);
  assert.ok(stats.totals.slots > 0);
  assert.ok(stats.totals.accepted > 0);
  assert.ok(stats.totals.reports > 0);
  assert.ok(stats.cohort.responded > 0);
  assert.ok(!JSON.stringify(stats).includes("private note"));
  assert.ok(!JSON.stringify(stats).includes("github:42"));
  await request("/api", user, { action: "logout" });
  assert.equal((await request("/api/admin", user)).status, 403);
  assert.equal((await project(user)).mine, false);
});

import { frameAllowed, landingPage } from "./capture.mjs";
test("preview respects final framing policy after redirects", async () => {
  const origin = "http://127.0.0.1:3000";
  const seen = [];
  const page = await landingPage(
    "https://www.example.org/",
    undefined,
    async (url) => {
      seen.push(url);
      return seen.length === 1
        ? { status: 301, headers: { location: "https://example.org/" } }
        : {
            status: 200,
            headers: {
              "content-type": "text/html",
              "content-security-policy":
                "default-src 'self'; frame-ancestors 'none'",
              "x-frame-options": "DENY",
            },
          };
    },
  );
  assert.equal(page.url, "https://example.org/");
  assert.equal(frameAllowed(page.file.headers, origin), false);
  assert.equal(
    frameAllowed({ "x-frame-options": "SAMEORIGIN" }, origin),
    false,
  );
  assert.equal(
    frameAllowed(
      { "content-security-policy": "frame-ancestors 'self'" },
      origin,
    ),
    false,
  );
  assert.equal(
    frameAllowed(
      { "content-security-policy": "frame-ancestors " + origin },
      origin,
    ),
    true,
  );
  assert.equal(
    frameAllowed({ "content-security-policy": "frame-src 'none'" }, origin),
    true,
  );
});

import { DatabaseSync } from "node:sqlite";
import { creations } from "./creations.mjs";
import { ranker } from "./public/discovery.mjs";
test("scheduled availability rechecks alert once, recover and respect visibility", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("create table projects(id text primary key,owner text,data text)");
  const run = (q, ...args) => db.prepare(q).run(...args),
    sql = (q, ...args) => db.prepare(q).all(...args);
  const notices = [],
    calls = [];
  let reachable = false;
  const check = creations({
    db,
    run,
    sql,
    social: { notify: (...args) => notices.push(args) },
    landingPage: async (url) => {
      calls.push(url);
      if (!reachable) throw Error();
    },
  });
  const data = {
    url: "https://example.org",
    demoInfo: { url: "https://example.org/demo" },
    visibility: "public",
    title: "Test",
  };
  for (const [id, p] of [
    ["p", data],
    ["u", { ...data, visibility: "unlisted" }],
  ])
    run("insert into projects values(?,?,?)", id, "owner", JSON.stringify(p));
  await check.checkNext();
  assert.equal(check.status("p").reachable, false);
  assert.equal(check.status("u"), null);
  await check.checkNext();
  assert.deepEqual(calls, ["https://example.org/demo"]);
  for (let n = 0; n < 2; n++) {
    run("update availability set checked=0");
    await check.checkNext();
  }
  assert.equal(notices.length, 1);
  reachable = true;
  run("update availability set checked=0");
  await check.checkNext();
  assert.equal(check.status("p").reachable, true);
  check.record("p", "https://stale.example.org", false);
  assert.equal(check.status("p").reachable, true);
});
test("natural-language search combines readiness, licensing and related terms", () => {
  const rank = ranker(
    "I want an open source agent ready tool for reservations",
  );
  const match = {
    source: { openSource: true },
    agentReady: true,
    title: "Appointment scheduler",
  };
  assert.ok(rank(match) > 0);
  assert.equal(rank({ ...match, source: null }), 0);
  assert.equal(rank({ ...match, title: "Photo editing" }), 0);
});

test("only the exact homepage gets the first-party preview", () => {
  const origin = "https://example.org";
  assert.ok(isHome(origin + "/", origin));
  for (const suffix of [
    ".invalid/",
    "@other.org/",
    "/share",
    "/?next=x",
    "/#share",
  ]) {
    assert.equal(isHome(origin + suffix, origin), false);
  }
});

test("capture fills blanks and respects the latest title and description", () => {
  const fields = {
    title: { value: "Made So Far" },
    description: { value: "" },
  };
  fillMetadata(fields, {
    title: "Explore · Made So Far",
    description: "First",
  });
  assert.equal(fields.title.value, "Made So Far");
  assert.equal(fields.description.value, "First");
  fields.title.value = "";
  fillMetadata(fields, { title: "New title", description: "Second" });
  assert.equal(fields.title.value, "New title");
  assert.equal(fields.description.value, "First");
});

import {
  suggestCategory,
  suggestions,
  agentPrompt,
} from "./public/share-flow.mjs";
import { suggestedRepository } from "./capture.mjs";
test("sharing suggestions are editable, bounded and category-specific", () => {
  assert.equal(suggestCategory("a puzzle game"), "Games");
  assert.equal(suggestCategory("a coding tool"), "Developer tools");
  assert.equal(suggestCategory("unknown"), "Other");
  const task = suggestions("x".repeat(70), "Games");
  assert.match(task.question, /round/);
  assert.ok(task.jobTitle.length <= 90 && task.criteria && task.role);
  const prompt = agentPrompt("https://example.org", "https://example.org/app", [
    "feedback",
    "collaborate",
  ]);
  assert.match(prompt, /feedback, collaborate/);
  assert.match(prompt, /Do not publish/);
});
test("source hints accept only direct public GitHub repository links", () => {
  assert.equal(
    suggestedRepository("https://github.com/alice/demo/"),
    "https://github.com/alice/demo",
  );
  for (const v of [
    "https://github.com.invalid/alice/demo",
    "https://github.com/alice/demo?secret=x",
    "https://github.com/alice/demo/issues",
    undefined,
  ])
    assert.equal(suggestedRepository(v), "");
});

import { diagnose } from "./capture.mjs";
import { embeddingInstructions, resumeData } from "./public/creator-tools.mjs";
test("discover only marked demos which permit this origin, after redirects", async () => {
  const base = "https://show.example.org",
    root = "https://app.example.org",
    candidate = root + "/demo/madesofar";
  const load = async (url) =>
    url === candidate
      ? {
          url,
          file: {
            headers: {
              "madesofar-demo": "1",
              "content-security-policy": "frame-ancestors " + base,
            },
          },
        }
      : { url: root + "/", file: { headers: { "x-frame-options": "DENY" } } };
  const blocked = await diagnose("https://www.example.org", base, true, load);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.policy, "X-Frame-Options");
  assert.equal(blocked.demo, candidate);
  const legacy = await diagnose(root, base, true, async (url) => ({
    url,
    file: { headers: { "viberepo-demo": "1" } },
  }));
  assert.equal(legacy.demo, root + "/demo/viberepo");
  assert.ok((await diagnose(candidate, base, false, load)).allowed);
  assert.equal(
    (await diagnose(root, "https://other.example.org", true, load)).demo,
    undefined,
  );
  assert.equal(
    (
      await diagnose(root, base, true, async (url) => ({
        url,
        file: { headers: {} },
      }))
    ).demo,
    undefined,
  );
  assert.equal(
    (
      await diagnose(root, base, true, async (url) => ({
        url: root + "/elsewhere",
        file: { headers: { "madesofar-demo": "1" } },
      }))
    ).demo,
    undefined,
  );
});
test("testing modes validate the dedicated URL and preserve the choice on edit", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("create table projects(id text,data text)");
  const creator = creations({ db });
  const app = {};
  creator.apply(
    app,
    { demoInfo: { mode: "demo", url: "https://example.org/demo/madesofar" } },
    null,
    null,
  );
  assert.equal(app.demoInfo.mode, "demo");
  const next = {};
  creator.apply(next, {}, app, null);
  assert.deepEqual(next.demoInfo, app.demoInfo);
  for (const demoInfo of [
    { mode: "demo" },
    { mode: "other" },
    { mode: "live", url: "https://example.org/" },
    { mode: "demo", url: "https://user:pass@example.org/" },
  ])
    assert.throws(() => creator.apply({}, { demoInfo }, null, null));
  db.close();
});
test("agent setup omits query values and keeps framing limited to the exact origin", () => {
  const prompt = embeddingInstructions(
    "https://show.example.org",
    "https://app.example.org/a?private=foo#key",
    "demo",
  );
  assert.match(prompt, /app.example.org\/demo\/madesofar/);
  assert.match(
    prompt,
    /frame-ancestors directive to https:\/\/show.example.org/,
  );
  assert.doesNotMatch(prompt, /private=foo|#key/);
});
test("local resume keeps attribution but never auto-publishes, spends or confirms", () => {
  const p = resumeData({
    key: "local",
    from: "original",
    revision: "abc",
    goals: "collaborate",
    fields: {
      title: "Title",
      url: "https://example.org/",
      visibility: "public",
      testers: 3,
      confirmed: true,
    },
  });
  assert.equal(p.visibility, "unlisted");
  assert.equal(p.from, "original");
  assert.equal(p.title, "Title");
  assert.equal(p.testers, undefined);
  assert.equal(p.confirmed, undefined);
});
test("AI project suggestions use a bounded schema and fail cleanly on malformed responses", async (t) => {
  const { analyzeProject } = await import("./services.mjs");
  const evidence = {
    visibleText: "public",
    description: "invented",
    title: "Example",
  };
  const brief = {
    title: "Clarify setup",
    role: "Designer",
    objective: "Prototype",
    criteria: "Try on mobile",
  };
  let data = {
    overview: "For builders",
    category: "Productivity",
    questions: [
      { quote: "public", question: "What looks confusing?" },
      { quote: "invented", question: "How do I upload a contract?" },
      { quote: "public", question: "Enter a password." },
    ],
    briefs: [brief, brief, brief],
  };
  t.mock.method(global, "fetch", async (url, opts) => {
    const payload = JSON.parse(opts.body);
    assert.equal(payload.store, false);
    assert.equal(payload.text.format.strict, true);
    assert.equal(payload.input, JSON.stringify({ publicPage: evidence }));
    return Response.json({
      output: [
        { content: [{ type: "output_text", text: JSON.stringify(data) }] },
      ],
    });
  });
  const ideas = await analyzeProject(evidence);
  assert.equal(ideas.briefs[0].jobTitle, brief.title);
  assert.equal(ideas.questions[0], "Find “public”. What looks confusing?");
  assert.doesNotMatch(ideas.questions.join(" "), /invented|upload|password/);
  assert.match(ideas.questions[1], /^Read the public page/);
  data = {};
  await assert.rejects(analyzeProject(evidence));
});

test("GitHub return URLs stay bound to the initiating site", async () => {
  const { authorize, identify } = await import("./services.mjs");
  const base = "https://madesofar.com";
  const request = new URL(authorize("site-check", base));
  assert.equal(
    request.searchParams.get("redirect_uri"),
    base + "/auth/callback",
  );
  const callback = new URLSearchParams({
    state: request.searchParams.get("state"),
    code: "example",
  });
  await assert.rejects(
    identify("site-check", callback, "https://other.example"),
  );
});
