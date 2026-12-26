import { connect } from "../public/connect.mjs";
// Public metadata only. Every write and test account stays in a disposable local site.
import { chromium } from "playwright-core";
import { DatabaseSync } from "node:sqlite";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const skarp = "8721b5c9-54be-48e6-bc2b-5361ec8cd023",
  vennick = "5f7cebaa-a472-48fe-ae51-a6ab4faf63b6";
const projects = await (
  await fetch("https://madesofar.com/api?id=" + skarp)
).json();
const dir = mkdtempSync(join(tmpdir(), "team-test-"));
const base = "http://127.0.0.1:31799";
Object.assign(process.env, {
  PORT: "31799",
  DB: join(dir, "test.db"),
  PUBLIC_ORIGIN: "",
  LEGACY_ORIGIN: "",
  OPENAI_API_KEY: "",
  SOURCE_BUCKET: "",
  SIGNIN_FROM: "",
  RENDER_SOCKET: "",
});
const { server } = await import("../server.mjs");
let browser, db;
try {
  if (!server.listening) await once(server, "listening");
  db = new DatabaseSync(process.env.DB);
  browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  async function actor(name, width) {
    const page = await (
      await browser.newContext({ viewport: { width, height: 860 } })
    ).newPage();
    page.setDefaultTimeout(5000);
    page.on("pageerror", (err) => {
      errors.push(err.message);
      console.error(err.message);
    });
    await page.route("**/*", (route) =>
      route
        .request()
        .url()
        .startsWith(base + "/")
        ? route.continue()
        : route.abort(),
    );
    if (name) {
      const token = randomBytes(32).toString("hex");
      db.prepare("insert into creators(owner,handle) values(?,?)").run(
        "member:" + name,
        name,
      );
      db.prepare("insert into sessions values(?,?,?,?)").run(
        token,
        "member:" + name,
        name,
        Date.now() + 600000,
      );
      await page
        .context()
        .addCookies([{ url: base, name: "vr", value: token }]);
    }
    return page;
  }
  const creator = await actor("maker", 1200),
    tester = await actor("tester", 390),
    other = await actor("outsider", 390),
    guest = await actor(null, 390);
  const api = (page, action, data = {}) =>
    page.request.post(base + "/api", {
      headers: { origin: base },
      data: { action, ...data },
    });
  async function call(page, action, data) {
    const r = await api(page, action, data);
    assert.equal(r.status(), 200);
    return r.json();
  }

  const goto = async (p, path) => {
    await p.goto(base + path);
    await p.waitForSelector("nav .brand");
  };

  const id = vennick,
    path = "/p/" + id;
  const { title, url, category, source, development } = projects.find(
    (x) => x.id === id,
  );
  assert.equal(title, "Vennick");
  assert(source.openSource);
  db.prepare("insert into projects values(?,?,?)").run(
    id,
    "member:maker",
    JSON.stringify({
      title,
      url,
      category,
      source,
      development,
      visibility: "public",
      question: "Can you find the demo?",
      demoInfo: { mode: "external" },
    }),
  );
  const board = async (page) =>
    (await page.request.get(base + "/api?board=" + id)).json();
  const deny = async (page, action, data) => {
    const res = await api(page, action, { id, ...data });
    assert(
      [403, 404].includes(res.status()),
      action + " should be denied, got " + res.status(),
    );
  };
  const goBoard = (page) => goto(page, path + "#collaboration");
  const submit = async (page, fields) => {
    for (const [k, v] of Object.entries(fields))
      await page.fill('#workForm [name="' + k + '"]', v);
    await page.click("#workForm button.primary");
    await page.waitForSelector("#workForm", { state: "hidden" });
  };
  const teammate = tester,
    worker = other;
  const cli = (cmd, arg, data, identity = "tester:" + id, override) =>
    connect([cmd, identity, arg], {
      home: dir,
      request: (url, opts) => {
        const u = new URL(url);
        assert.equal(u.origin, "https://madesofar.com");
        return fetch(base + (override || u.pathname + u.search), opts);
      },
      input: [JSON.stringify(data)],
    });
  const pair = async (mode, identity) => {
    const start = await cli("start", "Review assistant", null, identity);
    await goto(
      teammate,
      new URL(start.url).pathname + new URL(start.url).search,
    );
    await teammate.waitForSelector("#approveAgent");
    if (!identity)
      assert((await teammate.innerText("legend")).includes("Vennick"));
    await teammate.fill(".pairCard input[inputmode]", start.code);
    await teammate.check('input[value="' + mode + '"]');
    await teammate.click("#approveAgent");
    await teammate.getByText("Approved for", { exact: false }).waitFor();
    await cli("finish", null, null, identity);
  };
  const team = (op, fields = {}) =>
    call(creator, "team", { id, op, handle: "tester", ...fields });
  const taskFields = {
    title: "Clarify approval",
    role: "Writer",
    objective: "Explain approval before signing",
    criteria: "Check the confirmation step",
  };
  await call(creator, "collaboration", {
    id,
    op: "settings",
    enabled: true,
    instant: false,
  });
  await call(worker, "testReport", {
    id,
    task: "Find the demo",
    seconds: 20,
    notes: [{ kind: "Observation", text: "Confidential observation", at: 12 }],
    outcome: "Got stuck",
  });
  await call(worker, "comment", {
    id,
    type: "Idea",
    message: "Show the approval step earlier",
  });
  await pair("manage", "tester");
  await goto(creator, path + "/manage");
  await creator.click("#teamPanel details:first-child summary");
  await creator.fill(".teamHandle", "@tester");
  await creator.click("[data-team=invite]");
  await creator.waitForSelector(".teamRow");
  await deny(teammate, "dashboard", {});
  assert.equal(
    (await api(worker, "team", { id, op: "accept", reports: false })).status(),
    409,
  );
  await goto(teammate, "/my-projects");
  await teammate.waitForSelector("[data-team=accept]");
  await teammate.screenshot({ path: "output/team-invitation.png" });
  await teammate.click("[data-team=accept]");
  await teammate.waitForURL(base + path + "/manage");
  await teammate.waitForSelector("#teamAgent");
  await teammate.click("#teamPanel details:first-child summary");
  await teammate.screenshot({ path: "output/team-dashboard.png" });
  assert(
    await teammate.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert(
    (await teammate.locator("#teamAgent details p").textContent()).includes(
      "tester:" + id,
    ),
  );
  assert.equal(
    await teammate.locator("#verifyWebsite,[data-a=edit],.teamHandle").count(),
    0,
  );
  assert((await teammate.innerText("#teamPanel")).includes("maintainer"));
  assert.equal((await call(teammate, "dashboard", { id })).reports.length, 0);
  assert.equal(
    (await call(teammate, "dashboard", { id })).stats.reportCount,
    0,
  );
  await deny(teammate, "reports", {});
  await deny(teammate, "team", { op: "invite", handle: "outsider" });
  await deny(teammate, "collaboration", { op: "settings", enabled: false });
  await deny(teammate, "delete", {});
  await deny(teammate, "publish", { title: "Changed", url, category });
  await deny(teammate, "creatorReviews", {
    op: "verify",
    address: "fake@example.org",
  });
  await deny(teammate, "startProof", {});
  await deny(teammate, "requestTests", { count: 1 });
  await deny(teammate, "setMission", {
    steps: "Try",
    minutes: 3,
    benefit: "Free pass",
  });
  await teammate.click(".missionEdit");
  await teammate.fill(".studioForm textarea", "Try the demo");
  await Promise.all([
    teammate.waitForEvent("load"),
    teammate.click(".saveMission"),
  ]);
  await teammate.click(".reviewDesk");
  assert(
    !(await teammate.innerText(".deskItems")).includes(
      "Confidential observation",
    ),
  );
  await teammate.click(".resolve");
  await teammate.getByText("Retest requested").waitFor();
  await teammate.click("dialog [data-a=close]");
  await teammate.click(".addUpdate");
  await teammate.fill(".studioForm textarea", "We clarified approval");
  await teammate.click(".publishUpdate");
  await teammate.getByText("We clarified approval").waitFor();
  creator.once("dialog", (d) => d.accept());
  await creator.click(".refreshTeam");
  await creator.click("[data-team=reports]");
  await creator.getByText("Remove report access").waitFor();
  await teammate.reload();
  await teammate.waitForSelector(".report");
  const report = (await call(teammate, "reports", { id }))[0];
  assert.equal(report.notes[0].text, "Confidential observation");
  await creator.click("[data-team=reports]");
  await creator.getByText("Allow private reports").waitFor();
  await deny(teammate, "evidence", { report: report.report });
  await deny(teammate, "feedbackState", {
    kind: "report",
    reference: report.report,
    addressed: true,
  });
  await goto(worker, "/@tester");
  await worker.locator(".activity").filter({ hasText: "Vennick" }).waitFor();
  await goBoard(teammate);
  await teammate.click("[data-op=create]");
  await submit(teammate, taskFields);
  await goBoard(worker);
  await worker.click("[data-op=apply]");
  await submit(worker, { message: "Private application" });
  await goBoard(teammate);
  teammate.once("dialog", (d) => d.accept());
  await teammate.click("[data-op=approve]");
  await teammate.waitForSelector("[data-op=approve]", { state: "detached" });
  await goBoard(worker);
  await worker.click("[data-op=submit]");
  const patch =
    "diff --git a/approval-example.txt b/approval-example.txt\nnew file mode 100644\n--- /dev/null\n+++ b/approval-example.txt\n@@ -0,0 +1 @@\n+You review the agreement before approval.\n";
  const sendPatch = async () => {
    await worker.locator("#patchFile").setInputFiles({
      name: "contribution.patch",
      mimeType: "text/plain",
      buffer: Buffer.from(patch),
    });
    await submit(worker, {
      summary: "Explain final approval",
      tests: "Checked text",
    });
  };
  await sendPatch();
  const job = (await board(teammate)).tasks[0];
  const task = job.task,
    version = job.versions[0].version;
  const decision = { op: "review", task, version, decision: "accepted" };
  await deny(worker, "collaboration", decision);
  await assert.rejects(cli("manage", id, decision, "tester"), { status: 403 });
  assert.equal((await cli("reviews", null, null, "tester")).reviews.length, 0);
  await pair("read");
  assert.equal((await cli("reviews")).reviews.length, 1);
  await assert.rejects(cli("manage", id, decision), { status: 403 });
  await pair("manage");
  for (const otherPath of [
    "/api/v1/projects/" + skarp + "/collaboration",
    "/api/v1/projects/" + id + "/feedback",
  ]) {
    await assert.rejects(cli("inbox", null, null, "tester:" + id, otherPath), {
      status: 403,
    });
  }
  assert.deepEqual(
    (await cli("inbox")).projects.map((x) => x.id),
    [id],
  );
  assert.equal((await cli("change", id, { version })).patch, patch);
  await assert.rejects(cli("manage", id, { op: "settings", enabled: false }), {
    status: 403,
  });
  await assert.rejects(
    cli("manage", id, { op: "create", ...taskFields }, "tester"),
    { status: 403 },
  );
  await goto(teammate, "/reviews");
  await teammate.click(".panel h2 a");
  await teammate.fill("#decision textarea", "Please include an example");
  await teammate.click('[data-choice="changes"]');
  await teammate.getByText("Decision recorded").waitFor();
  await goBoard(worker);
  await worker.click("[data-op=submit]");
  await sendPatch();
  const latest = (await cli("reviews")).reviews[0];
  await cli("manage", id, { ...decision, version: latest.version });
  assert.equal((await board(guest)).tasks[0].contributor, "outsider");
  console.log(
    "Vennick contributor approval, private review, requested revision, agent acceptance and credit passed",
  );
  const newTask = await call(creator, "collaboration", {
    id,
    op: "create",
    ...taskFields,
  });
  const ownTask = newTask.task;
  await call(teammate, "collaboration", {
    id,
    op: "apply",
    task: ownTask,
    message: "I can help",
  });
  const request = (await board(creator)).tasks[0].applications[0].request;
  const approve = { id, op: "approve", task: ownTask, request };
  await deny(teammate, "collaboration", approve);
  await call(creator, "collaboration", approve);
  await call(teammate, "collaboration", {
    id,
    op: "submit",
    task: ownTask,
    summary: "Self test",
    preview: "https://example.org/preview",
  });
  const self = (await board(creator)).tasks[0].versions[0].version;
  await assert.rejects(
    cli("manage", id, { ...decision, task: ownTask, version: self }),
    { status: 403 },
  );
  await deny(teammate, "collaboration", {
    ...decision,
    task: ownTask,
    version: self,
  });
  assert.equal((await cli("reviews")).reviews.length, 0);
  const log = (await team("view")).events;
  assert(
    log.some(
      (x) =>
        x.agent === "Review assistant" &&
        x.handle === "tester" &&
        x.event.includes("accepted"),
    ),
  );
  assert(!JSON.stringify(log).includes("Confidential observation"));
  const pending = await cli("start", "Pending");
  await call(teammate, "authorizeAgent", {
    id: new URL(pending.url).searchParams.get("connect"),
    mode: "manage",
    code: pending.code,
  });
  creator.once("dialog", (d) => d.accept());
  await creator.click("[data-team=remove]");
  await creator.waitForSelector(".teamRow", { state: "detached" });
  await deny(teammate, "dashboard", {});
  await deny(teammate, "collaboration", { op: "create", ...taskFields });
  await assert.rejects(cli("inbox"), { status: 401 });
  await team("invite");
  await call(teammate, "team", { id, op: "accept", reports: false });
  await assert.rejects(cli("finish"), { status: 403 });
  await call(teammate, "team", { id, op: "leave" });
  assert.equal((await team("view")).members.length, 0);
  await team("invite");
  await call(teammate, "team", { id, op: "decline" });
  await team("invite");
  await team("remove");
  await team("invite");
  await call(teammate, "team", { id, op: "accept", reports: false });
  await pair("read");
  db.prepare(
    "UPDATE projects SET data=json_set(data,'$.visibility','unlisted') WHERE id=?",
  ).run(id);
  await assert.rejects(cli("inbox"), { status: 401 });
  await deny(teammate, "dashboard", {});
  db.prepare(
    "UPDATE projects SET data=json_set(data,'$.visibility','public') WHERE id=?",
  ).run(id);
  await deny(teammate, "dashboard", {});
  assert.deepEqual(errors, []);
  console.log(
    "Team consent, public recognition, mission, feedback permissions, self-review protection, activity, revocation and leaving passed",
  );
} finally {
  await browser?.close();
  db?.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
