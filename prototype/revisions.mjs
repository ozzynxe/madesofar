import { readFileSync } from "node:fs";
import { connect } from "../public/connect.mjs";
// Optional private fixture stays outside the repository. All writes are local.
import { chromium } from "playwright-core";
import { DatabaseSync } from "node:sqlite";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const vennick = "5f7cebaa-a472-48fe-ae51-a6ab4faf63b6";
const projects = await (
  await fetch("https://madesofar.com/api?id=" + vennick)
).json();
const dir = mkdtempSync(join(tmpdir(), "revision-test-"));
const base = "http://127.0.0.1:31801";
Object.assign(process.env, {
  PORT: "31801",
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
    other = await actor("outsider", 390),
    guest = await actor(null, 390);
  const api = (page, action, data = {}) =>
    page.request.post(base + "/api", {
      headers: { origin: base },
      data: { action, ...data },
    });
  async function call(page, action, data) {
    const r = await api(page, action, data);
    assert.equal(
      r.status(),
      200,
      action + " " + data.op + " " + (r.ok() ? "" : await r.text()),
    );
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

  const worker = other;
  const cli = (cmd, arg, data, identity, options = {}) =>
    connect([cmd, identity, arg], {
      home: dir,
      ...options,
      request: (url, opts) => {
        const u = new URL(url);
        assert.equal(u.origin, "https://madesofar.com");
        return fetch(base + u.pathname + u.search, opts);
      },
      input: [JSON.stringify(data)],
    });
  const input = process.env.MSF_REVIEW_FIXTURE;
  const sample = (labels) =>
    "diff --git a/example.txt b/example.txt\n--- a/example.txt\n+++ b/example.txt\n@@ -1 +1 @@\n-Title\n+" +
    labels +
    "\n";
  const original = input
    ? JSON.parse(readFileSync(join(input, "case.json")))
    : {
        version: randomBytes(16).toString("hex") + "1234",
        change: { revision: source.revision, tests: "Visual inspection" },
        patch: sample("Supplier"),
        summary: "Clarify the comparison",
      };
  const revised = input
    ? readFileSync(join(input, "revised.patch"), "utf8")
    : sample("Earlier draft · Selected draft");
  assert.equal(original.change.revision, source.revision);
  await call(creator, "collaboration", {
    id,
    op: "settings",
    enabled: true,
    instant: true,
  });
  const { task } = await call(creator, "collaboration", {
    id,
    op: "create",
    role: "Contributor",
    title: "Mobile comparison",
    objective: "Improve readability",
    criteria: "Distinguish both drafts",
  });
  await call(worker, "collaboration", { id, op: "start", task });
  const { version: temp } = await call(worker, "collaboration", {
    id,
    op: "submit",
    task,
    summary: original.summary,
    revision: source.revision,
    patch: original.patch,
    tests: original.change.tests,
    dependencies: original.change.dependencies,
  });
  const version = original.version;
  db.prepare("update boards set data=replace(data,?,?)").run(temp, version);
  db.prepare("update contributionPatches set version=?").run(version);
  const pair = async (page, identity, recommend = false) => {
    const a = await cli("start", "Review assistant", null, identity);
    await goto(page, new URL(a.url).pathname + new URL(a.url).search);
    await page.fill(".pairCard input[inputmode]", a.code);
    if (recommend) await page.check("#recommendReviews");
    await page.click("#approveAgent");
    await page.getByText("Approved for", { exact: false }).waitFor();
    await cli("finish", null, null, identity);
  };
  await pair(creator, "maker", true);
  await pair(worker, "outsider");
  const maker = (cmd, data) => cli(cmd, id, data, "maker");
  const contributor = () => cli("revisions", null, null, "outsider");
  const board = async (page) =>
    (await page.request.get(base + "/api?board=" + id)).json();
  const request = {
    task,
    version,
    decision: "changes",
    note: "Please clarify the draft labels.",
    findings: [
      {
        issue: "Both headings say Supplier",
        criteria: "Show a role, party and date for each draft.",
        expected: ["Earlier draft", "Selected draft"],
      },
    ],
  };
  await assert.rejects(maker("manage", { ...request, op: "review" }), {
    status: 403,
  });
  await assert.rejects(cli("recommend", id, request, "outsider"), {
    status: 403,
  });
  await maker("recommend", request);
  await assert.rejects(maker("recommend", request), { status: 409 });
  assert.equal((await contributor()).revisions.length, 0);
  assert(!JSON.stringify(await board(worker)).includes(request.note));
  await creator.setViewportSize({ width: 375, height: 844 });
  await goto(creator, path + "/reviews/" + version);
  await creator.waitForSelector("#reviewNote");
  assert(
    await creator.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert((await creator.locator("#decision").boundingBox()).y < 640);
  assert.equal(await creator.inputValue("#reviewNote"), request.note);
  const note = "Thanks! Please clarify the labels and recheck narrow screens.";
  await creator.fill("#reviewNote", note);
  await creator.click("#decision button.primary");
  await creator.getByText("Decision recorded").waitFor();
  const events = [];
  const capture = { emit: (line) => events.push(JSON.parse(line)) };
  const watch = () =>
    cli("watch-revisions", "--once", null, "outsider", capture);
  assert.equal((await watch()).checked, 1);
  assert.equal((await watch()).checked, 0);
  assert.equal(events[0].event, "revision-request");
  const [item] = (await contributor()).revisions;
  assert.equal(item.review.note, note);
  assert.deepEqual(item.review.findings, request.findings);
  assert(!JSON.stringify(await board(guest)).includes(note));
  await goto(worker, "/");
  await worker.click(".bell");
  await worker
    .locator(".notice")
    .filter({ hasText: "Changes requested" })
    .first()
    .click();
  await worker.waitForSelector("#revise");
  assert.equal(worker.url(), base + path + "/revisions/" + version);
  assert(
    await worker.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await worker.click("#revise");
  const prompt = await worker.locator("#handoff textarea").inputValue();
  assert(prompt.includes(JSON.stringify(original.patch)));
  const [, key] = prompt.match(/Authorization: Bearer (\w+)/);
  const [, endpoint] = prompt.match(/HTTP POST to (http:\S+)/);
  assert(endpoint.startsWith(base + "/api/v1/contribution-drafts/"));
  const upload = () =>
    fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        revision: source.revision,
        patch: revised,
        summary: "Distinguish drafts and retain party names",
        tests: "Compared same-party drafts at four widths.",
      }),
    });
  const response = await upload();
  assert.equal(response.status, 201);
  assert.equal((await upload()).status, 403);
  assert.equal((await maker("reviews")).reviews.length, 0);
  const { reviewUrl } = await response.json();
  await goto(worker, new URL(reviewUrl).pathname);
  await worker.click(".approveWork");
  await worker.getByText("Revision sent").waitFor();
  assert.equal((await contributor()).revisions.length, 0);
  const [next] = (await maker("reviews")).reviews;
  assert.equal(next.task, task);
  assert.equal(next.recheck.previous, version);
  assert.equal(next.recheck.patch, "Patch changed");
  assert.deepEqual(next.recheck.checks[0].missing, []);
  assert.deepEqual(next.recheck.checks[0].found, request.findings[0].expected);
  assert.equal(
    (await maker("change", { version: next.version })).patch,
    revised,
  );
  await assert.rejects(maker("recommend", request), { status: 409 });
  await cli("watch-reviews", "--once", null, "maker", {
    ...capture,
    onRecheck: async ({ previous, current, review }) => {
      assert.equal(previous.patch, original.patch);
      assert.equal(current.patch, revised);
      assert.equal(review.recheck.request, note);
      return {
        assessments: [
          {
            index: 0,
            result: "met",
            evidence: "Verified that both roles remain distinct when reversed.",
          },
        ],
        decision: "accepted",
        note: "Both drafts are now distinct. Thank you!",
      };
    },
  });
  assert.equal(events.at(-1).event, "re-review");
  await goto(creator, path + "/reviews/" + next.version);
  await creator.waitForSelector(".recheck");
  assert.match(await creator.innerText(".recheck"), /Optional text comparison/);
  assert.match(await creator.innerText(".recheck"), /Agent assessment · met/);
  await creator.click("#decision button.primary");
  await creator.getByText("Decision recorded").waitFor();
  await goto(worker, path + "/revisions/" + version);
  await worker.getByText("Resolved by acceptance").waitFor();
  assert.equal(await worker.locator(".conversation article").count(), 2);
  assert.equal((await board(worker)).tasks[0].status, "accepted");
  assert.deepEqual(errors, []);
  console.log(
    "Passed private recommendation, edited approval, isolated contributor inbox and agent return, automatic recheck, stale protection, final decision and timeline",
  );
} finally {
  await browser?.close();
  db?.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
