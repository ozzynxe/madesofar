import { createHash, randomBytes, randomUUID } from "node:crypto";
import { normalizeRepo } from "./source.mjs";
import { suggestCategory, suggestions } from "./public/share-flow.mjs";

const digest = (value) => createHash("sha256").update(value).digest("hex");
function fail(message, sourceStatus = 400) {
  throw Object.assign(Error(message), { sourceStatus });
}
function clean(value, n) {
  return String(value ?? "")
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .trim()
    .slice(0, n);
}
function https(value) {
  try {
    const u = new URL(value);
    if (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      u.href.length <= 2048 &&
      u.hostname.includes(".") &&
      !u.hostname.endsWith(".local") &&
      !/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)
    )
      return u.href;
  } catch {}
  return "";
}
async function request(path, raw = false, token) {
  const headers = {
    "User-Agent": "MadeSoFar-discovery",
    Accept: raw
      ? "application/vnd.github.raw+json"
      : "application/vnd.github+json",
  };
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetch("https://api.github.com/repos/" + path, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(9000),
  }).catch(() => fail("GitHub is unavailable. Try again later.", 503));
  if (raw && response.status === 404) return "";
  if ([403, 429].includes(response.status))
    fail("GitHub denied access or reached its request limit. Try later.", 429);
  if (!response.ok)
    fail(
      "Check the URL. Only public GitHub repositories can be imported.",
      422,
    );
  if (!raw) return response.json();
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    chunks.push(chunk);
    size += chunk.length;
    if (size >= 131072) break;
  }
  return Buffer.concat(chunks).subarray(0, 131072).toString();
}
function repoPath(repository) {
  return normalizeRepo(repository).slice("https://github.com/".length);
}
function matches(meta, path) {
  return (
    meta.private === false &&
    Number.isSafeInteger(meta.id) &&
    meta.full_name?.toLowerCase() === path.toLowerCase()
  );
}
export async function verifyRepository(review, userId, accessToken) {
  const path = repoPath(review.repository);
  const r = await request(path, false, accessToken);
  return (
    matches(r, path) &&
    r.id === review.repoId &&
    (r.owner?.id === userId ||
      r.permissions?.admin === true ||
      r.permissions?.maintain === true)
  );
}
export function generate(repo, readme) {
  const candidates = [];
  function add(raw, from, demo) {
    const url = https(raw);
    if (!url || candidates.some((c) => c.url === url) || candidates.length >= 8)
      return;
    candidates.push({ url, from, demo });
  }
  add(
    repo.homepage,
    "GitHub homepage",
    /demo|playground/i.test(repo.homepage || ""),
  );
  for (const line of readme.split(/\r?\n/)) {
    if (line.length > 2000) continue;
    for (const match of line.matchAll(/https:\/\/[^\s<>"'\])]+/gi)) {
      const label = line.slice(Math.max(0, match.index - 65), match.index);
      const demo = /\b(demo|playground|try it|live app|try online)\b/i.test(
        label,
      );
      if (
        !demo &&
        !/\b(website|homepage|web app|live site|visit)\b/i.test(label)
      )
        continue;
      const url = match[0].replace(/[.,;:]+$/, "");
      if (
        /\.(svg|png|jpe?g|gif|webp|mp4)(\?|$)|^https:\/\/(github\.com|img\.shields\.io)\//i.test(
          url,
        )
      )
        continue;
      add(url, "README", demo);
    }
  }
  const heading = readme.match(/^# +([A-Za-z0-9 ._-]{2,70}) *$/m)?.[1]?.trim();
  const compact = (v) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
  const title = clean(
    heading && compact(heading) === compact(repo.name)
      ? heading
      : repo.name.replace(/[-_]+/g, " "),
    70,
  );
  const first = readme
    .split(/\r?\n/)
    .find((s) => /^[A-Za-z].{28,}/.test(s) && !s.includes("http"));
  const description = clean(repo.description || first || "", 220);
  const category = suggestCategory(
    [title, description, ...(repo.topics || [])].join(" "),
  );
  const demo = candidates.find((c) => c.demo)?.url || "";
  const url = candidates.find((c) => !c.demo)?.url || demo;
  const text = [title, description, ...(repo.topics || [])].join(" ");
  const focused = [
    [
      /feedback|remix|collaborat/i,
      "Find a project you would like to try. Where would you leave feedback for its maker?",
    ],
    [
      /habit|streak/i,
      "Add a habit, mark it complete, then undo it. Which step was hardest to find?",
    ],
    [
      /contract|negotiat/i,
      "Try a sample agreement. When did you feel you needed to step in?",
    ],
    [
      /timer|pomodoro/i,
      "Start a short timer, pause it and resume. Was the remaining time clear?",
    ],
    [
      /calendar|schedul/i,
      "Schedule a sample event and move it to tomorrow. Was the change clear?",
    ],
    [
      /note.?taking|markdown/i,
      "Write a short note, leave the editor and find it again. Did it save as expected?",
    ],
    [
      /dashboard|analytic/i,
      "Find the latest trend in the sample data. Which filter or label was confusing?",
    ],
    [
      /photo|image editor/i,
      "Edit a sample image and export a copy. Was the original preserved?",
    ],
    [
      /task|kanban|todo/i,
      "Create a sample task and mark it complete. How easy was it to find again?",
    ],
  ].find(([pattern]) => pattern.test(text))?.[1];
  const tasks = [
    focused || suggestions(title, category).question,
    `Open ${title} for the first time. What would you click first, and why?`,
    `Try ${title} on your phone. What is the first step you cannot complete comfortably?`,
  ];
  return {
    title,
    description,
    category,
    url,
    demo: demo === url ? "" : demo,
    question: tasks[0],
    tasks,
    candidates,
    license: clean(repo.license?.spdx_id, 60),
    language: clean(repo.language, 40),
    archived: !!repo.archived,
  };
}
export function curation(db, limited) {
  db.exec(`CREATE TABLE IF NOT EXISTS curation (
 id TEXT PRIMARY KEY,repoId INTEGER UNIQUE,repository TEXT UNIQUE COLLATE NOCASE,
 data TEXT NOT NULL,state TEXT DEFAULT 'Draft',updated INTEGER,invite TEXT UNIQUE,
 expires INTEGER,claimant TEXT,project TEXT,notes TEXT DEFAULT '')`);
  const get = (id) => db.prepare("SELECT * FROM curation WHERE id=?").get(id);
  const active = (hash) =>
    db
      .prepare(
        "SELECT * FROM curation WHERE invite=? AND state='Invited' AND expires>?",
      )
      .get(hash, Date.now());
  const proofs = new Map();
  function verify(review, owner) {
    for (const [k, v] of proofs) if (v < Date.now()) proofs.delete(k);
    if (active(review.hash))
      proofs.set(review.hash + owner, Date.now() + 600000);
  }
  function present(r, admin = false) {
    return {
      ...JSON.parse(r.data),
      ...(!admin ? { candidates: undefined, tasks: undefined } : {}),
      id: r.id,
      repository: r.repository,
      state:
        r.state === "Invited" && r.expires <= Date.now() ? "Expired" : r.state,
      expires: r.expires,
      updated: r.updated,
      ...(admin ? { notes: r.notes } : {}),
    };
  }
  async function handle({ body, owner, admin, authorize }) {
    const { op, id } = body;
    if (op === "mine") {
      if (!owner) return [];
      return db
        .prepare("SELECT * FROM curation WHERE claimant=? AND state='Claimed'")
        .all(owner)
        .map((r) => present(r));
    }
    if (["review", "verify", "claim", "decline"].includes(op)) {
      const secret = body.secret;
      if (typeof secret !== "string" || !/^\w{64}$/.test(secret))
        fail("This invitation is unavailable.", 404);
      const hash = digest(secret),
        r = active(hash);
      if (!r) fail("This invitation is unavailable or has expired.", 404);
      const verified = !!owner && proofs.get(hash + owner) > Date.now();
      if (op === "review") return { ...present(r), verified };
      if (op === "verify")
        return {
          url: authorize({ hash, repoId: r.repoId, repository: r.repository }),
        };
      if (!verified) fail("Verify repository control with GitHub first.", 403);
      const state = op === "claim" ? "Claimed" : "Declined";
      const result = db
        .prepare(
          "UPDATE curation SET state=?,claimant=?,invite=NULL,expires=NULL,updated=? WHERE invite=? AND state='Invited' AND expires>?",
        )
        .run(
          state,
          state === "Claimed" ? owner : null,
          Date.now(),
          hash,
          Date.now(),
        );
      if (!result.changes) fail("Invitation no longer valid.", 409);
      proofs.delete(hash + owner);
      return present(get(r.id));
    }
    if (!admin) fail("Administrator access required.", 403);
    if (op === "list")
      return db
        .prepare("SELECT * FROM curation ORDER BY updated DESC")
        .all()
        .map((r) => present(r, true));
    if (op === "import") {
      const repository = normalizeRepo(body.repository),
        path = repoPath(repository);
      if (
        db.prepare("SELECT 1 FROM curation WHERE repository=?").get(repository)
      )
        fail("Already in your queue.", 409);
      if (limited("curation:github", 20, 3600000))
        fail("Please wait before importing more repositories.", 429);
      const repo = await request(path);
      if (!matches(repo, path))
        fail("The public repository could not be verified.", 422);
      const readme = await request(path + "/readme", true).catch(() => null);
      const data = generate(repo, readme || "");
      if (readme === null) data.readmeUnavailable = true;
      const key = randomUUID();
      const saved = db
        .prepare(
          "INSERT OR IGNORE INTO curation(id,repoId,repository,data,updated) VALUES(?,?,?,?,?)",
        )
        .run(
          key,
          repo.id,
          normalizeRepo("https://github.com/" + repo.full_name),
          JSON.stringify(data),
          Date.now(),
        );
      if (!saved.changes) fail("Already in your queue.", 409);
      return present(get(key), true);
    }
    const r = get(id);
    if (!r) fail("Draft unavailable.", 404);
    if (r.updated !== body.updated)
      fail("This draft changed. Refresh before continuing.", 409);
    const now = Math.max(Date.now(), r.updated + 1);
    if (op === "revoke" && r.state === "Invited") {
      db.prepare(
        "UPDATE curation SET state='Draft',invite=NULL,expires=NULL,updated=? WHERE id=?",
      ).run(now, id);
    } else if (op === "remove" && r.state === "Draft") {
      db.prepare("DELETE FROM curation WHERE id=?").run(id);
      return { ok: true };
    } else if (op === "save" && r.state === "Draft") {
      const data = JSON.parse(r.data);
      for (const [key, n] of Object.entries({
        title: 70,
        description: 220,
        question: 200,
        category: 30,
      }))
        data[key] = clean(body[key], n);
      for (const key of ["url", "demo"]) {
        data[key] = https(body[key]);
        if (body[key] && !data[key])
          fail("Use an HTTPS website or demo URL without credentials.");
      }
      if (
        !data.title ||
        ![
          "Productivity",
          "Music",
          "Games",
          "Design",
          "Developer tools",
          "Other",
        ].includes(data.category)
      )
        fail("Choose a title and category.");
      db.prepare("UPDATE curation SET data=?,notes=?,updated=? WHERE id=?").run(
        JSON.stringify(data),
        clean(body.notes, 1200),
        now,
        id,
      );
    } else if (op === "invite" && r.state === "Draft") {
      const secret = randomBytes(32).toString("hex");
      db.prepare(
        "UPDATE curation SET state='Invited',invite=?,expires=?,updated=? WHERE id=?",
      ).run(digest(secret), now + 14 * 86400000, now, id);
      return { ...present(get(id), true), secret };
    } else
      fail(
        "Revoke the invitation before editing. Claimed and declined drafts are closed.",
        409,
      );
    return present(get(id), true);
  }
  function publish(id, owner, key, repo) {
    if (
      !db
        .prepare(
          "UPDATE curation SET state='Published',project=?,updated=? WHERE id=? AND claimant=? AND state='Claimed' AND repository=?",
        )
        .run(key, Date.now(), id, owner, repo || "").changes
    )
      fail(
        "Reopen the claimed draft and confirm its original GitHub repository.",
        409,
      );
  }
  return { handle, verify, publish };
}
