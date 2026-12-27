import { unzipSync, zipSync } from "fflate";
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { connect } from "../public/connect.mjs";
// Public metadata and source only. Every write and test account stays in a disposable local site.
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
const dir = mkdtempSync(join(tmpdir(), "release-test-"));
const base = "http://127.0.0.1:31800";
Object.assign(process.env, {
  PORT: "31800",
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

  const deny = async (page, action, data) => {
    const res = await api(page, action, { id, ...data });
    assert(
      [403, 404].includes(res.status()),
      action + " should be denied, got " + res.status(),
    );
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
  const sha = (x) => createHash("sha256").update(x).digest("hex");
  assert.equal(new URL(source.archive).origin, "https://madesofar.com");
  const archive = Buffer.from(
    await (await fetch(source.archive)).arrayBuffer(),
  );
  assert.equal(sha(archive), source.revision);
  const files = unzipSync(archive),
    demo = "web/public/demo/negotiation.html",
    root = join(dir, "work");
  mkdirSync(root);
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q");
  const unrelated = await actor("unrelated", 390);
  await call(creator, "collaboration", {
    id,
    op: "settings",
    enabled: true,
    instant: true,
  });
  await call(creator, "team", { id, op: "invite", handle: "tester" });
  await call(teammate, "team", { id, op: "accept", reports: false });
  await call(unrelated, "testReport", {
    id,
    task: "Find the demo",
    seconds: 20,
    notes: [{ kind: "Observation", text: "Unrelated", at: 12 }],
    outcome: "Got stuck",
  });
  await call(guest, "comment", {
    id,
    type: "Idea",
    message: "Explain the demo title",
  });
  const { reference } = (await call(creator, "dashboard", { id })).comments[0];
  const versions = [];
  for (const file of [demo, "README.md"]) {
    const target = join(root, file);
    mkdirSync(dirname(target), { recursive: true });
    const old = Buffer.from(files[file]).toString();
    writeFileSync(target, old);
    git("add", "-f", "--", file);
    writeFileSync(
      target,
      file === demo
        ? old.replace("Interactive negotiation demo", "Negotiation walkthrough")
        : old + "\nTry the negotiation walkthrough.\n",
    );
    const patch = git("diff", "--", file);
    assert(patch);
    writeFileSync(target, old);
    const { task } = await call(
      creator,
      file === demo ? "inviteTester" : "collaboration",
      {
        id,
        op: "create",
        reference,
        role: "Writer",
        title:
          file === demo ? "Clarify the demo title" : "Add a walkthrough note",
        objective: "Help new testers find the walkthrough",
        criteria: "Check the title and note",
      },
    );
    await call(worker, "collaboration", { id, op: "start", task });
    const { version } = await call(worker, "collaboration", {
      id,
      op: "submit",
      task,
      summary: "Clarify the negotiation walkthrough",
      patch,
      revision: source.revision,
      tests: "Reviewed the text",
    });
    assert(version);
    await call(teammate, "collaboration", {
      id,
      op: "review",
      task,
      version,
      decision: "accepted",
    });
    versions.push(version);
  }
  await deny(teammate, "release", { op: "view" });
  await deny(worker, "release", { op: "view" });
  const agent = (cmd, data) => cli(cmd, id, data, "maker");
  for (const prepare of [false, true]) {
    const start = await cli("start", "Release helper", null, "maker");
    await goto(
      creator,
      new URL(start.url).pathname + new URL(start.url).search,
    );
    await creator.fill(".pairCard input[inputmode]", start.code);
    if (prepare) await creator.check("#prepareReleases");
    await creator.click("#approveAgent");
    await creator.getByText("Approved for", { exact: false }).waitFor();
    await cli("finish", null, null, "maker");
    if (!prepare) {
      await assert.rejects(agent("releases"), { status: 403 });
      const pre = await agent("preflight");
      assert.equal(pre.ready, false);
      const target = new URL(pre.upgradeUrl);
      await deny(teammate, "enableRelease", {
        keyId: target.hash.slice(9),
        confirm: true,
      });
      await goto(creator, target.pathname + target.hash);
      creator.once("dialog", (d) => d.accept());
      await creator.click("[data-upgrade]");
      await creator.waitForSelector("[data-upgrade]", { state: "detached" });
      assert((await agent("preflight")).ready);
    }
  }
  await goto(creator, "/");
  await creator.click(".bell");
  await creator
    .locator(".notice")
    .filter({ hasText: "Ready to integrate" })
    .first()
    .click();
  await creator.waitForSelector(".releaseItem");
  const inbox = await agent("releases");
  assert.equal(inbox.items.length, 2);
  const version = versions[0],
    args = { version, root, base: source.revision };
  writeFileSync(join(root, demo), "conflicting title\n");
  assert.equal((await agent("check-patch", args)).clean, false);
  const result = {
    op: "integration",
    version,
    stamp: "",
    base: source.revision,
    notes: "Local title changed",
    state: "conflict",
  };
  const { stamp } = await agent("release", result);
  await assert.rejects(agent("release", result), { status: 409 });
  await assert.rejects(
    agent("release", {
      op: "draft",
      items: [{ version, stamp }],
      base: source.revision,
      title: "Too soon",
      notes: "Conflict",
    }),
    { status: 409 },
  );
  writeFileSync(join(root, demo), files[demo]);
  for (const v of versions) {
    assert((await agent("check-patch", { ...args, version: v })).clean);
    const { patch } = await agent("change", { version: v });
    execFileSync("git", ["apply", "-"], { input: patch, cwd: root });
  }
  const check = async (contents) => {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.route("**/*", (route) => route.abort());
    await page.setContent(Buffer.from(contents[demo]).toString());
    assert.match(await page.title(), /Negotiation walkthrough/);
    assert.match(
      Buffer.from(contents["README.md"]).toString(),
      /Try the negotiation walkthrough/,
    );
    await page.close();
  };
  for (const file of [demo, "README.md"])
    files[file] = readFileSync(join(root, file));
  await check(files);
  for (const v of versions)
    await agent("release", {
      ...result,
      version: v,
      stamp: v === version ? stamp : "",
      state: "integrated",
      notes: "Combined demo title and README passed locally",
    });
  await creator.setViewportSize({ width: 390, height: 844 });
  const click = (op) => creator.click("[data-release=" + op + "]");
  await click("refresh");
  await creator.waitForSelector(".newRelease");
  for (const el of await creator
    .locator(".newRelease input[type=checkbox]")
    .all())
    await el.check();
  await creator.fill(".newRelease input[maxlength]", "A clearer walkthrough");
  await creator.fill(
    ".newRelease textarea",
    "The demo title and guide now match.",
  );
  await click("draft");
  await creator.waitForSelector(".releaseGroup");
  const release = await creator.getAttribute(".releaseGroup", "data-id"),
    zip = join(dir, "review.zip");
  const bytes = Buffer.from(zipSync(files, { level: 3 }));
  writeFileSync(zip, bytes);
  const live = {
    op: "live",
    release,
    base: source.revision,
    confirm: true,
    evidence: "Isolated deployment check",
  };
  await assert.rejects(agent("release", live), { status: 403 });
  await deny(teammate, "release", live);
  const report = {
    op: "report",
    base: source.revision,
    release,
    workingRevision: source.revision,
    deployedRevision: "isolated build",
    adjustments: "Reviewed the title and note together.",
    tests: "Verified title in a browser",
    build: "passed",
    styles: "not-applicable",
    evidence: "Local browser check. ".repeat(20).trim(),
  };
  const { reportStamp } = await agent("release", report);
  assert(reportStamp);
  await assert.rejects(agent("release", report), { status: 409 });
  const { revision } = await agent("stage-release", {
    release,
    zip,
    sha256: sha(bytes),
    base: source.revision,
  });
  await click("refresh");
  await creator.waitForSelector(".staged");
  assert(!("upload" in (await agent("releases")).releases[0]));
  await assert.rejects(
    agent("release", {
      op: "publishSource",
      release,
      revision,
      confirm: true,
      base: source.revision,
    }),
    { status: 403 },
  );
  assert(
    await creator.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const [download] = await Promise.all([
    creator.waitForEvent("download"),
    click("preview"),
  ]);
  const candidate = readFileSync(await download.path());
  assert.equal(sha(candidate), revision);
  await check(unzipSync(candidate));
  const notices = async (p) =>
    (await (await p.request.get(base + "/api?community=")).json()).notices;
  const released = async (p) =>
    (await notices(p)).filter((n) => n.message.includes("is live on")).length;
  assert.equal(await released(worker), 0);
  const current = async () =>
    (await (await fetch(base + "/api?id=" + id)).json()).find(
      (x) => x.id === id,
    ).source;
  assert.equal((await current()).revision, source.revision);
  assert.equal(
    await creator.inputValue(".releaseGroup [name=evidence]"),
    report.evidence,
  );
  await creator.fill(".releaseGroup [name=evidence]", " ");
  await click("live");
  assert(
    await creator.locator("[name=evidence][aria-invalid=true]").isVisible(),
  );
  await creator.fill(".releaseGroup [name=evidence]", live.evidence);
  await creator.check(".confirmLive");
  await click("live");
  await creator.waitForSelector(".approveSource");
  assert.equal((await api(creator, "release", { id, ...live })).status(), 409);
  assert.equal((await current()).revision, source.revision);
  const before = (await notices(unrelated)).length;
  await creator.check(".approveSource");
  await click("publishSource");
  await creator
    .getByText("Shared source updated ·", { exact: false })
    .waitFor();
  assert.equal(await released(worker), 1);
  assert.equal(await released(guest), 1);
  assert.equal((await notices(unrelated)).length, before);
  assert.equal(await released(unrelated), 0);
  const updated = await current();
  assert.equal(updated.revision, revision);
  const shared = Buffer.from(
    await (
      await fetch(base + new URL(updated.archive, base).pathname)
    ).arrayBuffer(),
  );
  assert.equal(sha(shared), revision);
  await check(unzipSync(shared));
  assert.deepEqual(errors, []);
  console.log(
    "Isolated Vennick release passed",
    Object.keys(files).length,
    "files, 2 accepted patches, conflict, private staging, simulated deployment, targeted notices, approved download",
  );
} finally {
  await browser?.close();
  db?.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
