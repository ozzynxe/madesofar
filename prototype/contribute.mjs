// Local integration test. Isolated databases, browser accounts and working copies.
import { chromium } from "playwright-core";
import { DatabaseSync } from "node:sqlite";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import {
  mkdtempSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const dir = mkdtempSync(join(tmpdir(), "msf-collaboration-"));
const base = "http://127.0.0.1:31779";
const id = "f29e8560-4c16-4a2d-be28-afdd35bdb227",
  projectURL = base + "/p/" + id;
const file = "public/board.mjs";
const snapshot = process.argv[2];
const manifest = snapshot
  ? JSON.parse(readFileSync(join(snapshot, "manifest.json")))
  : null;
const revision =
  manifest?.source.revision ||
  execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
assert.match(revision, /^[0-9a-f]{40}$/);
const original = execFileSync("git", ["show", revision + ":" + file], {
  encoding: "utf8",
});
if (snapshot)
  assert.equal(
    readFileSync(
      join(snapshot, "source", "madesofar-" + revision, file),
      "utf8",
    ),
    original,
  );
const source = manifest?.source || {
  repository: "https://github.com/ozzynxe/madesofar",
  revision,
  license: "MIT",
  openSource: true,
  remixable: true,
};
const development = manifest?.development || {
  install: "npm ci",
  start: "npm start",
  test: "npm test",
};
Object.assign(process.env, {
  PORT: "31779",
  DB: join(dir, "test.sqlite"),
  PUBLIC_ORIGIN: "",
  LEGACY_ORIGIN: "",
});
const { server } = await import("../server.mjs");
let browser, db;
const errors = [];
try {
  if (!server.listening) await once(server, "listening");
  db = new DatabaseSync(process.env.DB);
  db.prepare("insert into projects values(?,?,?)").run(
    id,
    "member:maker",
    JSON.stringify({
      title: "Made So Far",
      category: "Developer tools",
      description: manifest?.description || "Collect feedback",
      url: base + "/",
      visibility: "public",
      demoInfo: { mode: "external" },
      source,
      development,
    }),
  );
  browser = await chromium.launch({
    channel:
      process.env.CHROME_CHANNEL ||
      (existsSync(chromium.executablePath()) ? "chromium" : "chrome"),
  });
  async function tab(name, width) {
    const page = await browser.newPage({ viewport: { width, height: 855 } });
    page.setDefaultTimeout(4500);
    page.on("pageerror", (err) => errors.push(err.message));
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
  const owner = await tab("maker", 1240),
    worker = await tab("builder", 390),
    other = await tab("other", 375),
    visitor = await tab(null, 390);
  const op = (page, action) =>
    page
      .locator('[data-op="' + action + '"]')
      .first()
      .click();
  const close = (page) => page.locator('dialog [data-a="close"]').click();
  const api = (page, body) =>
    page.request.post(base + "/api", {
      headers: { origin: base },
      data: { action: "collaboration", id, ...body },
    });
  const board = async (page) =>
    (await page.request.get(base + "/api?board=" + id)).json();
  async function form(page, fields) {
    for (const [k, v] of Object.entries(fields))
      await page.locator('#workForm [name="' + k + '"]').fill(v);
    await page.locator("#workForm button.primary").click();
    await page.locator("#workForm").waitFor({ state: "hidden" });
  }
  async function download(page) {
    const [item] = await Promise.all([
      page.waitForEvent("download"),
      page.locator(".packageDownload").click(),
    ]);
    const value = JSON.parse(readFileSync(await item.path(), "utf8"));
    await close(page);
    return value;
  }
  const spec = {
    title: "Clarify the homepage link",
    objective: "Help a new visitor discover other projects",
    criteria: "Keep the button accessible on phones",
  };
  await owner.goto(projectURL + "#collaboration");
  await op(owner, "settings");
  await owner.locator('[data-op="create"]').waitFor();
  assert.equal((await api(visitor, { op: "propose", ...spec })).status(), 401);
  const proposal = await (await api(other, { op: "propose", ...spec })).json();
  assert.ok(proposal.task);
  assert.equal((await board(visitor)).tasks.length, 0);
  const waiting = (await board(owner)).tasks[0];
  assert.equal(waiting.status, "proposed");
  assert.equal(
    (
      await api(owner, {
        op: "decline",
        task: proposal.task,
        request: waiting.applications[0].request,
      })
    ).status(),
    200,
  );
  owner.once("dialog", (d) => d.accept());
  await op(owner, "instant");
  await owner.getByText("Require approval", { exact: true }).waitFor();
  await op(owner, "create");
  await form(owner, { ...spec, role: "UX" });
  await owner.locator(".shareBuild").click();
  const share = await owner.locator(".projectShare .copyText").inputValue();
  assert.ok(share.includes("#collaboration") && share.includes(spec.title));
  await close(owner);
  await visitor.goto(projectURL + "#collaboration");
  await visitor.locator(".joinLogin").first().waitFor();
  await op(visitor, "starter");
  assert.equal((await download(visitor)).base.revision, revision);
  assert.equal(
    (await (await visitor.request.get(base + "/briefs/" + id)).json()).instant,
    true,
  );
  await worker.goto(projectURL);
  await worker.getByText("Build with me", { exact: true }).click();
  if (snapshot) await worker.screenshot({ path: join(snapshot, "start.png") });
  await op(worker, "start");
  await worker.locator(".packageDownload").waitFor();
  if (snapshot) await worker.screenshot({ path: join(snapshot, "guide.png") });
  const pack = await download(worker);
  assert.equal(pack.base.revision, revision);
  assert.ok(pack.base.archive.endsWith(revision + ".zip"));
  assert.equal(pack.base.development.test, "npm test");
  assert.equal(
    (await api(other, { op: "start", task: pack.task })).status(),
    409,
  );
  const publicBrief = await (
    await visitor.request.get(base + "/briefs/" + id + "/" + pack.task)
  ).json();
  assert.equal(publicBrief.tasks[0].base.revision, revision);
  assert.ok(!JSON.stringify(publicBrief).includes("builder"));
  assert.equal(
    await worker.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  console.log(
    "Public task, private proposal, assignment and source package passed",
    revision,
  );
  const git = (cwd, ...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8" });
  const work = join(dir, "author"),
    review = join(dir, "review");
  for (const folder of [work, review]) {
    mkdirSync(join(folder, "public"), { recursive: true });
    writeFileSync(join(folder, file), original);
    git(folder, "init", "-q");
    git(folder, "add", file);
  }
  let first;
  for (const [index, caption] of [
    "Browse the board",
    "Browse projects",
  ].entries()) {
    const updated = original.replace("Explore projects ↓", caption + " ↓");
    assert.notEqual(updated, original);
    writeFileSync(join(work, file), updated);
    const patch = git(
      work,
      "diff",
      "--no-color",
      "--no-ext-diff",
      "--no-renames",
    );
    const payload = {
      task: pack.task,
      op: "submit",
      revision,
      summary: "Updated navigation",
      tests: "Checked the label",
      patch,
    };
    if (index === 0) {
      assert.equal((await api(other, payload)).status(), 403);
      assert.equal(
        (await api(worker, { ...payload, revision: "0".repeat(40) })).status(),
        409,
      );
      assert.equal(
        (await api(worker, { ...payload, patch: "invalid" })).status(),
        400,
      );
    }
    await op(worker, "submit");
    await worker
      .locator("#patchFile")
      .setInputFiles({
        name: "contribution.patch",
        mimeType: "text/plain",
        buffer: Buffer.from(patch),
      });
    await form(worker, {
      tests: "Checked the label",
      summary: "Updated navigation",
      dependencies: "None",
    });
    const version = (await board(worker)).tasks[0].versions.at(-1);
    const privateURL =
      base + "/api?board=" + id + "&version=" + version.version;
    for (const bystander of [visitor, other]) {
      assert.equal((await bystander.request.get(privateURL)).status(), 404);
      assert.doesNotMatch(
        JSON.stringify(await board(bystander)),
        /Updated navigation|Checked the label/,
      );
    }
    await op(owner, "refresh");
    await owner.getByText("In review", { exact: true }).waitFor();
    if (snapshot && !index)
      await owner.screenshot({ path: join(snapshot, "review.png") });
    await op(owner, "agentReview");
    const reviewed = await download(owner);
    assert.equal(reviewed.submission.patch, patch);
    assert.equal(reviewed.submission.change.revision, revision);
    const patchPath = join(dir, "review.patch");
    writeFileSync(patchPath, reviewed.submission.patch);
    git(review, "apply", "--check", patchPath);
    if (!index) {
      first = version.version;
      await op(owner, "changes");
      await form(owner, { note: "Use the word projects" });
      await op(worker, "refresh");
      await worker.getByText("Use the word projects").waitFor();
    } else {
      git(review, "apply", patchPath);
      assert.equal(readFileSync(join(review, file), "utf8"), updated);
      execFileSync(process.execPath, ["--check", join(review, file)]);
      assert.equal(
        (
          await api(owner, {
            op: "review",
            task: pack.task,
            version: first,
            decision: "accepted",
          })
        ).status(),
        409,
      );
      await op(owner, "accepted");
      await form(owner, {});
      if (snapshot) writeFileSync(join(snapshot, "reviewed.patch"), patch);
    }
  }
  const publicResult = await board(visitor);
  assert.equal(publicResult.tasks[0].contributor, "builder");
  assert.equal(publicResult.tasks[0].versions, undefined);
  await op(worker, "refresh");
  await op(worker, "propose");
  await form(worker, { ...spec, title: "Private idea" });
  const idea = await download(worker);
  assert.equal(idea.title, "Private idea");
  assert.equal(
    (
      await visitor.request.get(base + "/briefs/" + id + "/" + idea.task)
    ).status(),
    404,
  );
  assert.doesNotMatch(JSON.stringify(await board(other)), /Private idea/);
  assert.doesNotMatch(
    await (await visitor.request.get(base + "/briefs/" + id)).text(),
    /Private idea/,
  );
  assert.equal(
    (await api(owner, { op: "settings", enabled: false })).status(),
    200,
  );
  assert.equal((await api(other, { op: "propose", ...spec })).status(), 409);
  assert.equal(
    (await visitor.request.get(base + "/briefs/" + id)).status(),
    404,
  );
  // Exercise scoped agent paths with local accounts and no external credentials.
  const createKey = async (page, permissions) => {
    const res = await page.request.post(base + "/api", {
      headers: { origin: base },
      data: { action: "createKey", label: "test", permissions, budget: 0 },
    });
    assert.equal(res.status(), 201);
    return (await res.json()).secret;
  };
  const agent = async (key, body, expected = 200, query = "", ref = "") => {
    const r = await fetch(
      base + "/api/v1/projects/" + id + "/collaboration" + query,
      {
        method: body ? "POST" : "GET",
        headers: {
          authorization: "Bearer " + key,
          "content-type": "application/json",
          ...(ref ? { "idempotency-key": ref } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      },
    );
    assert.equal(r.status, expected, body?.op || "agent read");
    return r.json();
  };
  const manager = await createKey(owner, [
    "collaboration:read",
    "collaboration:manage",
  ]);
  const contributor = await createKey(other, [
    "collaboration:read",
    "collaboration:contribute",
  ]);
  const spectator = await createKey(worker, ["collaboration:read"]);
  await agent(contributor, { op: "settings", enabled: true }, 403);
  await agent(manager, { op: "settings", enabled: true, instant: true });
  const job = await agent(manager, { op: "create", role: "Testing", ...spec });
  await agent(spectator, { op: "start", task: job.task }, 403);
  await agent(contributor, { op: "start", task: job.task });
  const agentSubmit = {
    op: "submit",
    task: job.task,
    revision,
    summary: "Text contribution",
    tests: "Checked lines",
    patch:
      "diff --git a/notes.txt b/notes.txt\nnew file mode 100644\n--- /dev/null\n+++ b/notes.txt\n@@ -0,0 +1 @@\n+" +
      "a".repeat(16500) +
      "\n",
  };
  const receipt = await agent(contributor, agentSubmit, 200, "", "retry");
  assert.equal(
    (await agent(contributor, agentSubmit, 200, "", "retry")).version,
    receipt.version,
  );
  const versionQuery = "?version=" + receipt.version;
  await agent(spectator, null, 404, versionQuery);
  const artifact = await agent(manager, null, 200, versionQuery);
  assert.equal(artifact.patch, agentSubmit.patch);
  assert.ok(!JSON.stringify(await agent(contributor)).includes("aaaaaaa"));
  await agent(manager, {
    op: "review",
    task: job.task,
    version: receipt.version,
    decision: "accepted",
  });
  await agent(manager, { op: "settings", enabled: true, instant: false });
  const proposal2 = await agent(contributor, { op: "propose", ...spec });
  const request = (await agent(manager)).tasks.find(
    (t) => t.task === proposal2.task,
  ).applications[0].request;
  await agent(manager, { op: "approve", task: proposal2.task, request });
  assert.equal(
    (await agent(contributor)).tasks.find((t) => t.task === proposal2.task)
      .status,
    "working",
  );
  const updated = (await owner.request.get(base + "/api")).ok();
  assert.ok(updated);
  db.prepare(
    "UPDATE projects SET data=json_set(data,'$.visibility','unlisted') WHERE id=?",
  ).run(id);
  await agent(manager, null, 404, versionQuery);
  assert.equal(
    (await worker.request.get(base + "/api?board=" + id)).status(),
    404,
  );
  console.log(
    "Agent permissions, approval, version downloads, retries and unlisting passed",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Two patch submissions, owner review, clean application, revisions, credit, proposal privacy and pause passed",
  );
} finally {
  await browser?.close();
  db?.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
