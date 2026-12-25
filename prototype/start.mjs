import { seedSamples } from "./samples.mjs";
// Local-only design lab. Never load the production environment or database.
import { DatabaseSync } from "node:sqlite";
import {
  readFileSync,
  existsSync,
  mkdirSync,
  symlinkSync,
  readdirSync,
  writeFileSync,
  mkdtempSync,
} from "node:fs";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const file = (path) => resolve(root, path);
const port = process.env.PORT || "4177";
process.env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  PORT: port,
  DB: file("output/noticeboard/lab.sqlite"),
};
mkdirSync(file("output/noticeboard"), { recursive: true });
const db = new DatabaseSync(process.env.DB);
db.exec(
  "CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, owner TEXT, data TEXT)",
);
function seed(id, data) {
  db.prepare("INSERT OR IGNORE INTO projects VALUES (?, 'prototype', ?)").run(
    id,
    JSON.stringify(data),
  );
}
const screenshot = file("output/playwright/vennick.jpg");
const vennick = "b315e800-2387-4e13-8bad-bb7592a58bd2";
const demo = file("output/vennick/viberepo.html");
if (existsSync(demo)) {
  db.exec("CREATE TABLE IF NOT EXISTS demos(id TEXT PRIMARY KEY, html TEXT)");
  db.prepare("INSERT OR IGNORE INTO demos VALUES (?,?)").run(
    vennick,
    readFileSync(demo, "utf8"),
  );
}
seed(vennick, {
  title: "Vennick",
  name: "Ossi",
  url: "https://www.vennick.app/",
  category: "Productivity",
  description:
    "Let your agent negotiate contracts while you make the decisions.",
  question: "Try negotiating an NDA. Is it clear when you need to step in?",
  visibility: "public",
  demo: existsSync(demo),
  demoInfo: { mode: "demo", url: "https://vennick.app/demo/viberepo" },
  cover: existsSync(screenshot)
    ? "data:image/jpeg;base64," + readFileSync(screenshot).toString("base64")
    : "",
});
const catalog = file("output/noticeboard/catalog.json");
if (existsSync(catalog)) {
  const p = JSON.parse(readFileSync(catalog)).find(
    (p) => p.url === "https://madesofar.com/",
  );
  if (p) {
    const {
      title,
      description,
      question,
      name,
      cover,
      source,
      category,
      visibility,
      kind,
      id,
      development,
    } = p;
    seed(id, {
      development,
      title,
      description,
      question,
      name,
      cover,
      source,
      category,
      visibility,
      kind,
      url: "http://127.0.0.1:" + port + "/",
    });
  }
}
db.close();
// The normal server reads static files relative to the working directory.
process.chdir(mkdtempSync(resolve(tmpdir(), "msf-lab-")));
mkdirSync("public");
symlinkSync(file("node_modules"), "node_modules");
for (const name of readdirSync(file("public")))
  if (name !== "index.html")
    symlinkSync(file("public/" + name), "public/" + name);
writeFileSync(
  "public/index.html",
  readFileSync(file("public/index.html"), "utf8").replace(
    "<footer>",
    "<footer><b>Local design preview</b>",
  ),
);
const { server } = await import("../server.mjs");
server.prependListener("request", (req) => {
  if (req.url.split("?")[0] === "/noticeboard")
    req.url = req.url.replace("/noticeboard", "/");
});
// Show an explicitly labelled example of a collaboration brief, only in the lab.
const fixtures = new DatabaseSync(process.env.DB);
const msf = fixtures
  .prepare(
    "select id from projects where owner='prototype' and json_extract(data,'$.title')='Made So Far'",
  )
  .get();
if (msf) {
  fixtures
    .prepare(
      "INSERT OR IGNORE INTO creators (owner,handle,name) VALUES ('lab-maker','madesofar','Made So Far')",
    )
    .run();
  fixtures
    .prepare("UPDATE projects SET owner='lab-maker' WHERE id=?")
    .run(msf.id);
  fixtures.prepare("INSERT OR IGNORE INTO boards VALUES (?,?)").run(
    msf.id,
    JSON.stringify({
      enabled: true,
      tasks: [
        {
          task: "acac5a76-e0f1-4807-b962-0bd60b2e947b",
          title: "Sample · Make sharing easier on mobile",
          role: "Designer",
          status: "open",
          objective: "Help a creator share their first project from a phone.",
          criteria: "Try the form on a small screen and propose one change.",
          constraints: "Local example only.",
          applications: [],
          versions: [],
        },
      ],
    }),
  );
}
seedSamples(fixtures);
fixtures.close();
console.log("Local design preview http://127.0.0.1:" + port + "/noticeboard");
