#!/usr/bin/env node
import { parseArgs } from "node:util";
import { spawnSync } from "node:child_process";
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    ...Object.fromEntries(
      [
        "title",
        "description",
        "question",
        "category",
        "kind",
        "repository",
        "from",
        "revision",
        "changes",
        "goals",
        "mode",
        "demoUrl",
        "instructions",
        "jobTitle",
        "role",
        "objective",
        "criteria",
        "constraints",
        "dev_stack",
        "dev_install",
        "dev_start",
        "dev_test",
      ].map((k) => [k, { type: "string" }]),
    ),
    local: { type: "boolean" },
    print: { type: "boolean" },
    help: { type: "boolean" },
  },
});
if (values.help || !positionals.length) {
  console.log(
    "Usage: madesofar-share https://example.com [--title Name] [--description Text] [--question Text] [--category Design] [--goals feedback,testers,collaborate,remix,showcase] [--mode live|demo|external] [--demoUrl https://example.com/demo/madesofar] [--kind Component] [--repository https://github.com/owner/project] [--from project-id --revision commit --changes text] [--print] [--local]",
  );
  process.exit(values.help ? 0 : 1);
}
const url = new URL(positionals[0]);
if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
  throw Error("Provide a web URL without credentials");
const { print, help, local, ...fields } = values;
if (!local && url.protocol !== "https:")
  throw Error("Production requires a public HTTPS URL.");
for (const [k, max] of Object.entries({
  title: 70,
  description: 220,
  question: 200,
  url: 2048,
  demoUrl: 2048,
  instructions: 500,
  jobTitle: 90,
  role: 50,
  objective: 1000,
  criteria: 1000,
  constraints: 600,
  dev_stack: 160,
  dev_install: 500,
  dev_start: 500,
  dev_test: 500,
}))
  if ((k === "url" ? url.href : fields[k] || "").length > max)
    throw Error(k + " exceeds " + max + " characters");
if (
  fields.category &&
  ![
    "Productivity",
    "Design",
    "Developer tools",
    "Music",
    "Games",
    "Other",
  ].includes(fields.category)
)
  throw Error("Invalid category");
if (
  fields.goals &&
  fields.goals
    .split(",")
    .some(
      (key) =>
        !["feedback", "testers", "collaborate", "remix", "showcase"].includes(
          key,
        ),
    )
)
  throw Error("Invalid sharing goal");
if (fields.demoUrl && !fields.mode) fields.mode = "demo";
if (fields.mode && !["demo", "live", "external"].includes(fields.mode))
  throw Error("Invalid testing mode");
if (fields.mode === "demo" || fields.demoUrl) {
  const d = new URL(fields.demoUrl);
  if (
    fields.mode !== "demo" ||
    d.protocol !== "https:" ||
    d.username ||
    d.password ||
    d.port
  )
    throw Error("Use demo mode with a public HTTPS URL.");
}
if (fields.kind || fields.repository) {
  const { kinds, normalizeRepo } = await import("./source.mjs");
  if (fields.kind && !kinds.includes(fields.kind))
    throw Error("Invalid creation type");
  if (fields.repository) fields.repository = normalizeRepo(fields.repository);
}
if (fields.from || fields.revision || fields.changes) {
  if (
    !/^[a-f0-9-]{36}$/.test(fields.from || "") ||
    !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(fields.revision || "") ||
    (fields.changes || "").length > 600
  )
    throw Error(
      "Supply the original project ID, pinned revision and up to 600 characters of changes.",
    );
}
const port = Number(process.env.PORT || 3000);
const link =
  (local ? "http://127.0.0.1:" + port : "https://madesofar.com") +
  "/share#share?" +
  new URLSearchParams({ url: url.href, ...fields });
if (print || process.platform === "win32") console.log(link);
else {
  const result = spawnSync(
    process.platform === "darwin" ? "open" : "xdg-open",
    [link],
  );
  if (result.status !== 0) console.log(link);
}
