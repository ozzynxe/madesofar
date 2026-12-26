// Exercise a real, pinned Vennick source release. All changes and mail stay local.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { SESv2Client } from "@aws-sdk/client-sesv2";
import { chromium } from "playwright-core";
import { once } from "node:events";
import { createHash, randomBytes } from "node:crypto";
import {
  realpathSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { pilot as id } from "../invitations.mjs";
const originalDir = process.cwd();
const dir = mkdtempSync(join(realpathSync(tmpdir()), "msf-idea-")),
  out = process.cwd() + "/output/agent-check/",
  base = "http://127.0.0.1:31792",
  url = base + "/p/" + id;
mkdirSync(out, { recursive: true });
const p = (await (await fetch("https://madesofar.com/api")).json()).find(
  (p) => p.id === id,
);
const revision =
  "b4ca5c7e58d51c429e1ce6b4ac802feb53779bccecce8c9ea34e7648ec173886";
assert.equal(p.source.revision, revision);
const { title, description, source, development, category } = p;
let code;
SESv2Client.prototype.send = async (command) => {
  code = command.input.Content.Simple.Body.Text.Data.match(
    /original tab: (\d{8})/,
  )[1];
};
Object.assign(process.env, {
  PORT: "31792",
  DB: join(dir, "test.sqlite"),
  PUBLIC_ORIGIN: "",
  LEGACY_ORIGIN: "",
  SOURCE_BUCKET: "",
  SIGNIN_FROM: "test@example.org",
  AWS_REGION: "eu-north-1",
  GOOGLE_CLIENT_ID: "",
});
const { server } = await import("../server.mjs");
let browser, db, lab;
try {
  if (!server.listening) await once(server, "listening");
  db = new DatabaseSync(process.env.DB);
  const maker = "member:maker",
    token = randomBytes(32).toString("hex");
  db.prepare("insert into creators(owner,handle) values(?,?)").run(
    maker,
    "maker",
  );
  db.prepare("insert into sessions values(?,?,?,?)").run(
    token,
    maker,
    "maker",
    Date.now() + 600000,
  );
  db.prepare("insert into projects values(?,?,?)").run(
    id,
    maker,
    JSON.stringify({
      title,
      description,
      source,
      development,
      category,
      url: p.url,
      visibility: "public",
    }),
  );
  db.prepare("insert into boards values(?,?)").run(
    id,
    JSON.stringify({
      enabled: true,
      instantRepository: source.repository,
      tasks: [],
    }),
  );
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
  });
  const errors = [];
  const tab = async (width) => {
    const page = await (
      await browser.newContext({ viewport: { width, height: 890 } })
    ).newPage();
    page.setDefaultTimeout(6500);
    page.on("pageerror", (err) => errors.push(err.message));
    return page;
  };
  let visitor = await tab(390);
  const creator = await tab(1280),
    other = await tab(1240);
  await creator.context().addCookies([{ url: base, name: "vr", value: token }]);
  await creator.goto(url + "#collaboration");
  await creator.click(".boardSettings > summary");
  await creator.click("[data-op=starters]");
  const idea =
    "When I compare drafts, show both parties’ names above their terms.";
  await creator.locator("#starterForm textarea").first().fill(idea);
  await creator.click("#starterForm button");
  await creator.waitForSelector("#starterForm", { state: "hidden" });
  const board = async (page) =>
    (await page.request.get(base + "/api?board=" + id)).json();
  assert.equal((await board(other)).starters[0], idea);
  await visitor.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => {
          window.copied = text;
        },
        readText: async () => window.copied,
      },
    });
  });
  await visitor.goto(url + "?button=improve");
  await visitor.click("[data-index='0']");
  assert.equal(await visitor.inputValue("#changeIdea"), idea);
  await visitor.screenshot({ path: out + "idea.png" });
  assert.ok(
    await visitor.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await visitor.click("#ideaForm .primary");
  await visitor.waitForSelector(".copyState");
  const prompt = await visitor.evaluate(() => navigator.clipboard.readText());
  assert.ok(
    prompt.includes(idea) &&
      prompt.includes(revision) &&
      prompt.includes(source.archive),
  );
  const endpoint = prompt.match(/POST to (\S+) using/)[1],
    key = prompt.match(/Authorization: Bearer (\w+)/)[1],
    draft = endpoint.split("/").pop();
  assert.equal(endpoint, base + "/api/v1/contribution-drafts/" + draft);
  const reviewUrl = url + "/review/" + draft;
  assert.equal(visitor.url(), reviewUrl);
  assert.ok(prompt.includes(reviewUrl));
  await visitor.click(".copyReview");
  assert.equal(await visitor.evaluate(() => window.copied), reviewUrl);
  const initialTab = visitor;
  visitor = await initialTab.context().newPage();
  visitor.setDefaultTimeout(6000);
  await initialTab.close();
  await visitor.goto(base);
  await visitor.waitForSelector(".resumeWork a");
  assert.equal(
    await visitor.getAttribute(".resumeWork a", "href"),
    new URL(reviewUrl).pathname,
  );
  await visitor.evaluate(() => localStorage.clear());
  await visitor.click(".resumeWork a");
  await visitor.waitForSelector(".checkWork");
  assert.equal(visitor.url(), reviewUrl);
  console.log(
    "Closed original tab, cleared local storage and resumed from homepage",
  );
  assert.ok(!visitor.url().includes(key));
  const call = (page, action) =>
    page.request.post(base + "/api", {
      headers: { origin: base },
      data: { action, id, draft },
    });
  assert.equal((await call(other, "readWork")).status(), 404);
  assert.equal((await call(creator, "readWork")).status(), 404);
  const send = async (body, k = key) =>
    fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + k,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  assert.equal((await send({}, "0".repeat(64))).status, 403);
  console.log("Guest handoff and private permission passed");
  // Act as the contributor's agent using only the supplied public source and lab.
  const zip = Buffer.from(
    await (
      await fetch(
        "https://madesofar.com/snapshots/" +
          id +
          "/archive/" +
          revision +
          ".zip",
      )
    ).arrayBuffer(),
  );
  assert.equal(createHash("sha256").update(zip).digest("hex"), revision);
  writeFileSync(join(dir, "source.zip"), zip);
  const cmd = (name, args, cwd = dir) =>
    execFileSync(name, args, { cwd, encoding: "utf8" });
  cmd("unzip", ["-q", "source.zip", "web/*"]);
  cmd("git", ["init", "-q"]);
  const file = "web/src/pages/NegotiationRounds.tsx",
    web = join(dir, "web");
  cmd("git", ["add", "-f", file]);
  cmd("git", [
    "-c",
    "user.name=Example",
    "-c",
    "user.email=example@example.org",
    "commit",
    "-qm",
    "Baseline",
  ]);
  const labCode = await (await fetch(base + "/vennick-lab.html.txt")).text();
  assert.equal(labCode, readFileSync("public/vennick-lab.html.txt", "utf8"));
  writeFileSync(join(web, "vennick-lab.html"), labCode);
  cmd("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], web);
  const original = readFileSync(join(dir, file), "utf8");
  const change = original
    .replace(
      "  const proposed=full(offer);",
      `  const proposed=full(offer);
  const from = compare === 'starting' ? undefined : compare === 'previous' ? previous : proposals[compare];
  const baselineLabel = from ? (partyNames[from.party] || from.party) + ' draft' : 'starting contract';
  const proposedLabel = (partyNames[offer.party] || offer.party) + ' draft';`,
    )
    .replace(
      `baselineLabel={compare==='starting'?'starting contract':'comparison draft'} currentLabel="selected proposed draft"`,
      "baselineLabel={baselineLabel} currentLabel={proposedLabel}",
    );
  assert.notEqual(original, change);
  writeFileSync(join(dir, file), change);
  process.chdir(web);
  const vite = await import(join(web, "node_modules/vite/dist/node/index.js"));
  lab = await vite.createServer({
    root: web,
    configFile: join(web, "vite.config.ts"),
    server: { host: "127.0.0.1", port: 31795, strictPort: true },
    logLevel: "error",
  });
  await lab.listen();
  const preview = await tab(1050);
  await preview.goto("http://127.0.0.1:31795/vennick-lab.html");
  await preview.getByText("Side by side", { exact: true }).click();
  await preview.getByText("Juniper Works draft", { exact: true }).waitFor();
  await preview.getByText("Northwind Studio draft", { exact: true }).waitFor();
  await preview.screenshot({ path: out + "comparison.png" });
  await preview.selectOption("#scenario", "same");
  await preview.getByText(/No changes yet/).waitFor();
  await preview.selectOption("#scenario", "legacy");
  await preview.getByText(/This older round/).waitFor();
  await preview.click("#reset");
  await preview.getByText(/2 of 3 clauses changed/).waitFor();
  await lab.close();
  lab = undefined;
  process.chdir(originalDir);
  cmd("git", ["add", file]);
  const patch = cmd("git", [
    "diff",
    "--cached",
    "--no-renames",
    "--no-color",
    "--no-ext-diff",
  ]);
  assert.ok(patch.includes("proposedLabel"));
  assert.ok(!patch.includes(key));
  const payload = {
    revision,
    patch,
    summary: "Label the drafts with each party’s name in the comparison.",
    tests:
      "Verified both party labels, matching drafts, older drafts and reset in Chrome.",
    dependencies: "No new dependencies.",
  };
  assert.equal((await send({ ...payload, revision: "stale" })).status, 409);
  const returned = await send(payload);
  assert.equal(returned.status, 201);
  assert.equal((await returned.json()).reviewUrl, reviewUrl);
  await other.goto(reviewUrl);
  await other.waitForSelector(".signReview");
  assert.equal(other.url(), reviewUrl);
  assert.ok(!(await other.innerText("body")).includes(idea));
  await creator.goto(reviewUrl);
  await creator.waitForSelector(".retryWork");
  assert.ok(!(await creator.innerText("body")).includes(idea));
  await creator.goto(url + "#collaboration");
  await visitor.goto(url);
  await visitor.waitForSelector(".resumeWork a");
  await visitor.goto(url + "#work=" + draft);
  await visitor.waitForSelector(".approveWork");
  assert.equal(visitor.url(), reviewUrl);
  await visitor.goto(base);
  await visitor.click(".resumeWork a");
  await visitor.waitForSelector(".approveWork");
  await visitor.evaluate(() => {
    localStorage.clear();
    sessionStorage.setItem(
      "joinProject",
      "00000000-0000-0000-0000-000000000000",
    );
    sessionStorage.setItem("agentReturn", "/agents");
  });
  assert.equal((await send(payload)).status, 403);
  console.log("Real comparison, fictional offers and one-use return passed");
  assert.equal((await board(creator)).tasks.length, 0);
  assert.equal((await call(visitor, "sendWork")).status(), 401);
  if (!(await visitor.locator(".approveWork").count()))
    await visitor.click(".checkWork");
  await visitor.waitForSelector(".approveWork");
  await visitor.click(".approveWork");
  await visitor.fill("#address", "contributor@example.org");
  await visitor.click("#request button");
  await visitor.waitForSelector("#code");
  await visitor.fill("#code", code);
  await visitor.click("#verify button");
  await visitor.waitForSelector(".approveWork");
  assert.equal(visitor.url(), reviewUrl);
  assert.match(await visitor.innerText(".approveWork"), /Approve/);
  await other.click(".signReview");
  await other.waitForSelector("#address");
  // Model a second authenticated browser without sending a second sign-in email.
  const account = db
    .prepare("SELECT owner,handle FROM creators WHERE owner<>?")
    .get(maker);
  const secondToken = randomBytes(32).toString("hex");
  db.prepare("insert into sessions values(?,?,?,?)").run(
    secondToken,
    account.owner,
    account.handle,
    Date.now() + 600000,
  );
  await other
    .context()
    .addCookies([{ url: base, name: "vr", value: secondToken }]);
  await other.goto(base);
  await other.waitForSelector(".approveWork");
  assert.equal(other.url(), reviewUrl);
  assert.ok((await other.innerText("body")).includes(idea));
  console.log(
    "Separate browser and creator isolation, old links, exact return after account sign-in passed",
  );
  await other.context().clearCookies();
  await other.goto(base);
  await other.waitForSelector(".pitch");
  assert.equal(await other.locator(".resumeWork").count(), 0);
  assert.equal((await board(creator)).tasks.length, 0);
  await visitor.screenshot({ path: out + "approval.png" });
  await visitor.click(".approveWork");
  await visitor.waitForSelector("text=Sent for review");
  assert.equal((await call(visitor, "sendWork")).status(), 404);
  assert.equal((await board(other)).tasks.length, 0);
  const submitted = (await board(creator)).tasks[0];
  assert.equal(submitted.status, "review");
  await creator.reload();
  await creator.click(".submissionDetails > summary");
  await creator.click("[data-op=agentReview]");
  const [download] = await Promise.all([
    creator.waitForEvent("download"),
    creator.click(".packageDownload"),
  ]);
  const review = JSON.parse(readFileSync(await download.path(), "utf8"));
  assert.equal(review.submission.patch, patch);
  cmd("git", ["restore", "--staged", "--worktree", file]);
  writeFileSync(join(dir, "review.patch"), review.submission.patch);
  writeFileSync(join(out, "vennick-comparison.patch"), review.submission.patch);
  cmd("git", ["apply", "--check", "review.patch"]);
  cmd("git", ["apply", "review.patch"]);
  assert.equal(readFileSync(join(dir, file), "utf8"), change);
  await creator.click("dialog [data-a=close]");
  await creator.click("[data-op=accepted]");
  await creator.click("#workForm button.primary");
  await creator.waitForSelector("#workForm", { state: "hidden" });
  const credit = (await board(other)).tasks[0];
  assert.ok(credit.contributor);
  assert.equal(credit.versions, undefined);
  assert.deepEqual(errors, []);
  console.log(
    "Guest sign-in, approval, private review, clean application and public credit passed",
  );
} finally {
  await lab?.close();
  process.chdir(originalDir);
  await browser?.close();
  db?.close();
  server.close();
  server.closeAllConnections();
  rmSync(dir, { recursive: true, force: true });
}
