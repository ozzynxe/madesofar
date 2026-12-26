// Local only. The optional ZIP and its check report never leave this machine.
import { chromium } from "playwright-core";
import { DatabaseSync } from "node:sqlite";
import { once } from "node:events";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { execFileSync, spawn } from "node:child_process";
import assert from "node:assert/strict";
import { unzipSync } from "fflate";
const dir = mkdtempSync(join(tmpdir(), "msf-onboard-")),
  port = "31782",
  base = "http://127.0.0.1:" + port;
Object.assign(process.env, {
  PORT: port,
  DB: join(dir, "lab.sqlite"),
  PUBLIC_ORIGIN: "",
  LEGACY_ORIGIN: "",
  SOURCE_BUCKET: "",
});
const { server } = await import("../server.mjs");
let browser, db, agent;
try {
  if (!server.listening) await once(server, "listening");
  const id = randomUUID(),
    token = randomBytes(32).toString("hex"),
    external = process.argv[2],
    file = external || join(dir, "project.zip");
  const title = external ? "Vennick" : "Sample editor";
  if (!external) {
    const run = (...args) =>
      execFileSync(process.execPath, ["public/prepare.mjs", ...args]);
    run("pack", file, "LICENSE", "public/board.mjs");
    run(
      "check",
      file,
      "--test",
      JSON.stringify(["node", "--check", "public/board.mjs"]),
    );
  }
  const report = JSON.parse(readFileSync(file + ".json"));
  db = new DatabaseSync(process.env.DB);
  db.prepare("insert into creators(owner,handle) values(?,?)").run(
    "member:maker",
    "maker",
  );
  db.prepare("insert into sessions values(?,?,?,?)").run(
    token,
    "member:maker",
    "maker",
    Date.now() + 600000,
  );
  if (external)
    db.prepare("insert into projects values(?,?,?)").run(
      id,
      "member:maker",
      JSON.stringify({
        title,
        url: base + "/",
        description: "Negotiation workspace",
        category: "Productivity",
        visibility: "public",
        demoInfo: { mode: "external" },
      }),
    );
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(18000);
  page.on("pageerror", (err) => console.log(err.message));
  await page.route("**/*", (route) =>
    route
      .request()
      .url()
      .startsWith(base + "/")
      ? route.continue()
      : route.abort(),
  );
  await page.context().addCookies([{ url: base, name: "vr", value: token }]);
  agent = spawn(
    process.execPath,
    [
      "public/prepare.mjs",
      "send",
      file,
      "--local",
      port,
      "--handle",
      "maker",
      "--title",
      title,
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  const done = once(agent, "exit");
  const line = String(
    (await Promise.race([once(agent.stdout, "data"), done]))[0],
  );
  const link = line.match(
    /http:\/\/127\.0\.0\.1:\d+\/agents#upload=[a-f0-9-]+/,
  )[0];
  await page.goto(link);
  await page.locator(".approveUpload").waitFor();
  assert.ok(
    (await page.locator("main").innerText()).includes(
      report.digest.slice(0, 12),
    ),
  );
  await page.locator(".approveUpload").click();
  await page.locator(".openUpload").click();
  assert.equal((await done)[0], 0);
  const form = page.locator("#editor");
  if (!external) {
    await form.locator("[name=url]").fill("https://example.org/");
    await form.locator(".sharePage:visible .flowNext").click();
    await form.locator(".goalList input[value=remix]").check();
    await form.locator(".manual").click();
    await form.locator("[name=visibility]").selectOption("public");
  }
  await form.locator(".repoStatus > b").waitFor();
  const [item] = await Promise.all([
    page.waitForEvent("download"),
    form.locator(".previewSource").click(),
  ]);
  const bytes = readFileSync(await item.path());
  if (external) {
    assert.equal(await form.locator("[name=remixable]").count(), 0);
    assert.equal(await form.locator("[name=reviewedFixtures]").count(), 1);
    await form.locator("[name=reviewedFixtures]").check();
  } else await form.locator("[name=remixable]").check();
  await form.locator("[name=confirmed]").check();
  if (!external) await form.locator(".flowFooter .flowNext").click();
  const saved = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      r.request().postDataJSON().action === "publish",
  );
  await form.locator("button.primary").click();
  const res = await saved;
  assert.equal(res.status(), 200, await res.text());
  const project = (await res.json()).id;
  if (external) assert.equal(project, id);
  const source = await (
    await fetch(base + "/api/v1/projects/" + project + "/source")
  ).json();
  assert.equal(source.provider, "snapshot");
  assert.equal(source.openSource, !external);
  assert.deepEqual(source.readiness, report.readiness);
  assert.ok(source.archive.startsWith(base + "/"));
  const download = Buffer.from(
    await (await fetch(source.archive)).arrayBuffer(),
  );
  assert.ok(bytes.equals(download));
  const input = unzipSync(readFileSync(file)),
    received = unzipSync(download);
  assert.equal(Object.keys(received).length, report.files.length);
  for (const name of report.files)
    assert.ok(Buffer.from(input[name]).equals(received[name]));
  console.log(
    "One-time browser approval, private review, publication, anonymous file comparison passed",
    source.fileCount,
    report.readiness,
  );
  if (external)
    writeFileSync(join(dirname(file), "download.zip"), download, {
      mode: 0o600,
      flag: "wx",
    });
  const removed = await page.request.post(base + "/api", {
    headers: { origin: base },
    data: { action: "delete", id: project },
  });
  assert.ok(removed.ok());
  assert.equal((await fetch(source.archive)).status, 404);
  console.log("Withdrawal passed");
} finally {
  agent?.kill();
  await browser?.close();
  db?.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
