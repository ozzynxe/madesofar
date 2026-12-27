import { releaseTools } from "./releases.mjs";
import { teams } from "./team.mjs";
import { handoff } from "./handoff.mjs";
import { referrals } from "./referrals.mjs";
import { invitationTrial, pilot } from "./invitations.mjs";
import { creatorTools } from "./creator.mjs";
import { curation, verifyRepository } from "./curation.mjs";
import {
  accounts,
  challenges,
  addressOf,
  emailEnabled,
  googleId,
} from "./signin.mjs";
import { commercial } from "./commercial.mjs";
import { homePreview, isHome } from "./public/preview.mjs";
import { creations, ready } from "./creations.mjs";
import { uploadGrants } from "./upload-grants.mjs";
import { objectStore } from "./objects.mjs";
import { snapshots } from "./snapshots.mjs";
import { sources } from "./source.mjs";
import { collaboration } from "./collaboration.mjs";
import { reviewTools } from "./reviews.mjs";
import { agents } from "./agents.mjs";
import { community } from "./community.mjs";
import { impactTools } from "./impact.mjs";
import { ownership } from "./ownership.mjs";
import {
  asset,
  capture,
  landingPage,
  diagnose,
  frameAllowed,
} from "./capture.mjs";
import {
  authorize,
  identify,
  reviewing,
  github,
  ai,
  summarize,
  analyzeProject,
} from "./services.mjs";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { randomUUID, randomBytes } from "node:crypto";
const origin = process.env.PUBLIC_ORIGIN;
const hosts = new Map(
  [origin, process.env.LEGACY_ORIGIN].filter(Boolean).map((value) => {
    const site = new URL(value);
    if (site.protocol !== "https:" || site.origin !== value)
      throw Error("Invalid production origin");
    return [site.host, site.origin];
  }),
);
const quota = new Map();
function limited(key, max, interval = 60000) {
  const now = Date.now();
  if (quota.size > 5000)
    for (const [k, v] of quota) if (v.until <= now) quota.delete(k);
  let slot = quota.get(key);
  if (!slot || slot.until <= now) {
    slot = { count: 0, until: now + interval };
    quota.set(key, slot);
  }
  return ++slot.count > max;
}
const previewCache = new Map();
const captures = new Map();
const db = new DatabaseSync(process.env.DB || "vibe.sqlite");
if (origin) db.exec("PRAGMA max_page_count=65536");
db.exec(`CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, owner TEXT, login TEXT, expires INTEGER);
CREATE TABLE IF NOT EXISTS reports(report TEXT PRIMARY KEY,id TEXT NOT NULL,data TEXT NOT NULL,image TEXT);
CREATE INDEX IF NOT EXISTS reports_project ON reports(id);
CREATE TABLE IF NOT EXISTS demos(id TEXT PRIMARY KEY, html TEXT);
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, owner TEXT, data TEXT);
CREATE TABLE IF NOT EXISTS actions(id TEXT, owner TEXT, kind TEXT, PRIMARY KEY(id,owner,kind));
CREATE TABLE IF NOT EXISTS comments(id TEXT, owner TEXT, data TEXT);`);
const sql = (q, ...a) => db.prepare(q).all(...a);
const run = (q, ...a) => db.prepare(q).run(...a);
const trial = invitationTrial(db);
const buttons = referrals(db);
const social = community(db, sql, run);
const team = teams({ db, sql, run, social });
social.team = team;
const ownershipTools = ownership({
  db,
  sql,
  run,
  social,
  limited,
  read: asset,
});
if (origin)
  setInterval(
    () =>
      ownershipTools
        .maintain()
        .catch(() => console.warn("Website verification unavailable")),
    60000,
  ).unref();
const access = commercial(db);
const discovery = curation(db, limited);
social.access = access;

const member = accounts(db),
  challengesFor = challenges();
function save(key, owner, row, data, demoChanged = false, quiet = false) {
  uploads.attach(key, owner, data);
  if (data.remix && !access.allowed(owner, "remix")) throw Error();
  if (!row) access.launch(key, owner, data);
  const previous = row ? JSON.parse(row.data) : null;
  const firstRemix = creation.saved(key, owner, previous, data);
  if (firstRemix) {
    const parent = sql(
      "select owner,json_extract(data,'$.url') url from projects where id=?",
      data.remix.id,
    )[0];
    if (parent && parent.owner !== owner && parent.url !== data.url) {
      buttons.event(data.remix.id, owner, "remix", key);
      if (data.remix.id === pilot) trial.complete(owner, "remix", key);
    }
  }
  social.update(key, owner, previous, data, demoChanged, quiet);
  if (previous && !previous.sample) {
    const changed =
      demoChanged ||
      !!previous.demo !== !!data.demo ||
      previous.url !== data.url ||
      previous.demoInfo?.url !== data.demoInfo?.url ||
      previous.source?.revision !== data.source?.revision;
    if (changed || previous.updated !== data.updated)
      access.followUp(key, changed ? "build" : "edit");
  }
  run(
    "insert into projects values(?,?,?) on conflict(id) do update set data=excluded.data",
    key,
    owner,
    JSON.stringify(data),
  );
}
async function summary({ id, owner, client, send, structured = false }) {
  if (!ai) return send({ error: "AI summaries unavailable." }, 503);
  const messages = sql(
    "select data from comments where id=? order by rowid desc limit 50",
    id,
  ).map((c) => JSON.parse(c.data));
  if (!messages.length) return send({ error: "No feedback yet." }, 422);
  if (
    !access.reserve(
      "summary",
      owner,
      origin && limited("ai-client:" + client, 10, 3600000),
    )
  )
    return send(
      { error: "Summary limit reached. Please try again later." },
      429,
    );
  try {
    const text = await summarize(messages, (u) => access.tokens(owner, u));
    access.success("summary", owner);
    if (!structured) return send({ text });
    const items = text
      .split(/\n+/)
      .map((line) => line.replace(/^\s*[-•*]\s*/, "").trim())
      .filter(Boolean);
    return send({
      id,
      source: "public_comments",
      count: messages.length,
      items,
      text,
    });
  } catch {
    return send(
      { error: "Summary unavailable. Check the API key, model and quota." },
      503,
    );
  }
}

const reviews = reviewTools({
  team,
  db,
  sql,
  run,
  access,
  limited,
  origin: origin || "http://127.0.0.1:" + (process.env.PORT || 3000),
});
setInterval(
  () => reviews.tick().catch(() => console.warn("Review check deferred")),
  5000,
).unref();
const boards = collaboration({
  onReview: reviews.queue,
  db,
  sql,
  run,
  social,

  onSubmission: (id, actor, kind, task) => {
    buttons.event(id, actor, kind, task);
    if (id === pilot) trial.complete(actor, kind, task);
  },
});
const impact = impactTools({ db, sql, run, social, boards });
const studio = creatorTools({ db, sql, run, social, access, buttons, impact });
const drafts = handoff({ db, sql, run, boards, social, limited });
const creation = creations({ db, sql, run, social, landingPage });
if (origin)
  setInterval(
    () =>
      creation
        .checkNext()
        .catch(() => console.warn("Availability check skipped")),
    60000,
  ).unref();
const uploads = snapshots({
  objects: objectStore((process.env.DB || "vibe.sqlite") + ".objects"),
  db,
  sql,
  run,
  limited,
  origin: origin || "http://127.0.0.1:" + (process.env.PORT || 3000),
});
const grants = uploadGrants({ limited, sql, uploads });
const source = sources({ sql, limited, creation });
const releases = releaseTools({ db, sql, run, social, uploads, save });
const agent = agents({
  releases,
  reviews,
  uploads,
  source,
  boards,
  db,
  sql,
  run,
  social,
  limited,
  save,
  summary,
});
// A shared link must give crawlers the same public preview regardless of cookies.
const publicProject = db.prepare(
  "SELECT data FROM projects WHERE id=? AND json_extract(data,'$.visibility')='public'",
);
const escapeMeta = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const jpegPrefix = "data:image/jpeg;base64,";
function projectHead(project, url) {
  const title = escapeMeta(project.title);
  const description = escapeMeta(
    project.description ||
      project.question ||
      "Try this project on Made So Far.",
  );
  const image = project.cover?.startsWith(jpegPrefix) ? url + "/cover.jpg" : "";
  return `<title>${title} · Made So Far</title>
    <meta name="description" content="${description}">
    <link rel="canonical" href="${url}">
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="Made So Far">
    <meta property="og:url" content="${url}">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}">
    <meta name="twitter:title" content="${title}">
    <meta name="twitter:description" content="${description}">
    ${
      image
        ? `<meta property="og:image" content="${image}">
    <meta property="og:image:type" content="image/jpeg">
    <meta name="twitter:image" content="${image}">`
        : ""
    }`;
}
const types = {
  md: "text/plain; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  html: "text/html",
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  jpg: "image/jpeg",
  woff2: "font/woff2",
  svg: "image/svg+xml",
};
export const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost"),
    path = url.pathname;
  const send = (v, status = 200) => {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(v));
  };
  try {
    const port = process.env.PORT || 3000;
    const base = origin
      ? hosts.get(req.headers.host)
      : "http://" + req.headers.host;
    const client = req.headers["x-real-ip"] || req.socket.remoteAddress;
    if (origin) {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "no-referrer");
      if (!base) return send({}, 403);
      if (path === "/health") {
        sql("select 1");
        return send({ ok: true });
      }
      if (path === "/api" && limited(client, 120))
        return send({ error: "Please slow down and try again." }, 429);
    }
    if (
      !origin &&
      !["http://127.0.0.1:" + port, "http://localhost:" + port].includes(base)
    )
      return send({}, 403);
    if (path.startsWith("/snapshots/") && req.method === "GET")
      return await uploads.serve(path, res, client);
    if (path === "/api/v1/opportunities" && req.method === "GET") {
      if (limited("discover:" + client, 60))
        return send({ error: "Please retry in a minute." }, 429);
      const page = Number(url.searchParams.get("page") ?? 1);
      if (!Number.isSafeInteger(page) || page < 1 || page > 1000000)
        throw Error();
      return send(boards.opportunities(page));
    }
    const brief = path.match(
      /^\/briefs\/([a-f0-9-]{36})(?:\/([a-f0-9-]{36}))?$/,
    );
    if (brief && req.method === "GET") {
      if (limited("brief:" + client, 90))
        return send({ error: "Please retry in a minute." }, 429);
      const result = boards.view(brief[1], null, brief[2]);
      if (!brief[2] && !result?.enabled)
        return send({ error: "Board unavailable." }, 404);
      return result
        ? send({
            ...result,
            board: base + "/p/" + brief[1] + "#collaboration",
            agentGuide: base + "/agents.md",
          })
        : send({ error: "Brief unavailable." }, 404);
    }
    if (
      req.method === "GET" &&
      path.startsWith("/api/v1/") &&
      source.publicApi(path, url, base, send, client)
    )
      return;
    const draftPath = path.match(
      /^\/api\/v1\/contribution-drafts\/([a-f0-9-]{36})$/,
    );
    if (draftPath && req.method === "POST")
      return send(await drafts.receive(req, draftPath[1], client, base), 201);
    const oneTime = path.match(/^\/api\/v1\/uploads\/([a-f0-9-]{36})$/);
    if (
      oneTime &&
      req.method === "POST" &&
      req.headers["content-type"] === "application/zip"
    )
      return send(await grants.receive(req, oneTime[1]), 201);
    if (path.startsWith("/api/v1/"))
      return await agent.api({ req, path, url, send, base, client });
    if (path.startsWith("/demo/")) {
      if (origin) return send({}, 404);
      if (
        req.headers["sec-fetch-dest"] !== "iframe" ||
        req.headers["sec-fetch-site"] !== "same-origin"
      )
        return send({}, 403);
      const demo = sql("select html from demos where id=?", path.slice(6))[0];
      if (!demo) return send({}, 404);
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy":
          "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
      });
      return res.end(demo.html);
    }
    if (
      path != "/api/upload" &&
      path != "/api" &&
      path != "/api/admin" &&
      path != "/session" &&
      !path.startsWith("/auth/")
    ) {
      const projectLink = path.match(
        /^\/p\/([a-z0-9-]{1,64})(\/cover\.jpg)?\/?$/,
      );
      const projectData =
        projectLink && publicProject.get(projectLink[1])?.data;
      const project = projectData && JSON.parse(projectData);
      if (path.startsWith("/p/")) {
        res.setHeader("Cache-Control", "no-store");
        if (!project) res.setHeader("X-Robots-Tag", "noindex, nofollow");
      }
      if (projectLink?.[2]) {
        if (!project?.cover?.startsWith(jpegPrefix)) return send({}, 404);
        const bytes = Buffer.from(
          project.cover.slice(jpegPrefix.length),
          "base64",
        );
        res.writeHead(200, {
          "Content-Type": "image/jpeg",
          "Content-Length": bytes.length,
          "X-Content-Type-Options": "nosniff",
        });
        return res.end(bytes);
      }
      let file =
        path === "/privacy"
          ? "public/privacy.html"
          : path === "/signin"
            ? "public/signin.html"
            : path.startsWith("/p/") ||
                path.startsWith("/@") ||
                [
                  "/exchange",
                  "/impact",
                  "/explore",
                  "/reviews",
                  "/agents",
                  "/share",
                  "/my-projects",
                  "/admin",
                  "/curate",
                  "/invite",
                  "/saved",
                ].includes(path) ||
                path == "/"
              ? "public/index.html"
              : "public" + path;
      if (path == "/font.woff2")
        file =
          "node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2";
      if (/^\/icons\/[a-z0-9-]+\.svg$/.test(path))
        file = "node_modules/lucide-static" + path;
      const mime = types[file.split(".").pop()];
      if (!mime) return send({}, 404);
      let data = await readFile(file);
      if (project) {
        const canonical = (origin || base) + "/p/" + projectLink[1];
        data = data
          .toString()
          .replace(/<!-- preview:start -->[\s\S]*?<!-- preview:end -->/, () =>
            projectHead(project, canonical),
          );
      }
      const signPage = file === "public/signin.html";
      if (signPage)
        res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
      const ancestors = req.url === homePreview ? "'self'" : "'none'";
      res.writeHead(200, {
        "Content-Type": mime,
        "Content-Security-Policy": signPage
          ? "default-src 'self'; img-src 'self' data:; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; frame-src https://accounts.google.com/gsi/; connect-src 'self' https://accounts.google.com/gsi/; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
          : `default-src 'self'; img-src 'self' data: https://avatars.githubusercontent.com; style-src 'self' 'unsafe-inline'; frame-src 'self' https:; frame-ancestors ${ancestors}; base-uri 'none'`,
      });
      return res.end(data);
    }
    const rotate = () => {
      const value = randomBytes(32).toString("hex");
      res.setHeader(
        "Set-Cookie",
        (origin ? "__Host-vr=" : "vr=") +
          value +
          "; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000" +
          (origin ? "; Secure" : ""),
      );
      return value;
    };
    const token =
      req.headers.cookie?.match(
        origin
          ? /(?:^|; )__Host-vr=([a-f0-9]{64})\b/
          : /(?:^|; )vr=([a-f0-9]{64})\b/,
      )?.[1] || rotate();
    const session = sql(
      "select * from sessions where token=? and expires>?",
      token,
      Date.now(),
    )[0];
    const owner = session?.owner || token;
    if (path === "/api/upload") {
      if (
        !session ||
        req.method !== "POST" ||
        req.headers.origin !== base ||
        req.headers["content-type"] !== "application/zip"
      )
        return send({ error: "Sign in to upload a ZIP." }, 403);
      return send(await uploads.stage(owner, req), 201);
    }
    const redirect = (location) => {
      res.writeHead(302, {
        Location: location,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      });
      res.end();
    };
    if (
      path === "/api" &&
      req.method === "GET" &&
      url.searchParams.has("community")
    )
      return send({
        ...social.state(owner, url.searchParams.get("community")),
        recognition: impact.recognition(url.searchParams.get("community")),
        workDrafts: drafts.pending(owner),
      });
    if (path === "/api/admin") {
      if (
        req.method !== "GET" ||
        !session ||
        !access.membership(session.owner).admin
      )
        return send({ error: "Administrator access required." }, 403);
      const dashboard = access.dashboard(
        Number(url.searchParams.get("days") || 30),
      );
      return send({
        ...dashboard,
        invitations: trial.report(
          (Math.floor(Date.now() / 86400000) - dashboard.days + 1) * 86400000,
        ),
      });
    }
    if (path === "/session") {
      if (session && !limited("active:" + owner, 1, 600000))
        access.track("active", owner);
      return send({
        earlyAccess: access.early,
        membership: session ? access.membership(owner) : undefined,
        login: session?.login,
        hasReviewAgent:
          !!session &&
          !!sql(
            "SELECT 1 FROM agentKeys,json_each(agentKeys.permissions) p WHERE owner=? AND agentKeys.id NOT IN (SELECT keyId FROM teamKeys) AND expires>? AND p.value='collaboration:read' LIMIT 1",
            owner,
            Date.now(),
          ).length,
        email: emailEnabled,
        google: !!googleId && (!origin || origin === base),
        github: github && (!!origin || base.includes("127.0.0.1")),
        hosted: !!origin,
        ai,
      });
    }
    if (path.startsWith("/auth/")) {
      const reviewingInvite =
        path === "/auth/callback" && req.method === "GET" && reviewing(token);
      if (session && !reviewingInvite) return send({}, 403);
      if (limited("auth:" + client, 40))
        return send({ error: "Please retry in a minute." }, 429);
      const key = base + ":" + token;
      const googleAvailable = !!googleId && (!origin || origin === base);
      const get = req.method === "GET";
      const viaGithub = github && (origin || base.includes("127.0.0.1")) && get;
      if (path === "/auth/github" && viaGithub)
        return redirect(authorize(token, base));
      let body;
      if (!get) {
        if (
          req.method !== "POST" ||
          req.headers.origin !== base ||
          req.headers["content-type"] !== "application/json"
        )
          return send({}, 403);
        let text = "";
        for await (const chunk of req) {
          text += chunk;
          if (text.length > 12000) return send({}, 413);
        }
        body = JSON.parse(text);
      }
      if (!get && path === "/auth/email" && emailEnabled) {
        const address = addressOf(body.email);
        if (!address)
          return send({ error: "Enter a valid email address." }, 400);
        if (
          limited("mail-ip:" + client, 10, 3600000) ||
          limited("mail-address:" + address, 4, 3600000) ||
          limited("mail-wait:" + address, 1, 60000) ||
          !access.reserve("email", owner)
        )
          return send(
            {
              error: "Too many requests. Wait before requesting another email.",
            },
            429,
          );
        try {
          await challengesFor.request(key, base, address);
          access.success("email", owner);
          return send({ ok: true });
        } catch {
          return send(
            { error: "Email could not be sent. Please try again later." },
            503,
          );
        }
      }
      if (!get && path === "/auth/google/start" && googleAvailable)
        return send({ clientId: googleId, nonce: challengesFor.start(key) });
      try {
        let user, subject;
        if (path === "/auth/callback" && viaGithub)
          user = await identify(
            token,
            url.searchParams,
            base,
            verifyRepository,
          );
        else if (!get && path === "/auth/email/verify" && emailEnabled)
          subject = challengesFor.email(key, body.proof);
        else if (!get && path === "/auth/google" && googleAvailable)
          subject = await challengesFor.google(key, body.credential, googleId);
        else return send({}, 404);
        if (session) {
          if (!user?.review || session.owner !== user.owner) throw Error();
          discovery.verify(user.review, session.owner);
          return redirect("/invite?verified");
        }
        db.exec("BEGIN IMMEDIATE");
        if (subject) user = member(subject);
        run(
          "INSERT INTO creators(owner,handle) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET handle=excluded.handle",
          user.owner,
          user.login,
        );
        access.register(user.owner);
        if (!session) {
          buttons.login(owner, user.owner);
          drafts.login(owner, user.owner);
        }
        if (!session)
          trial.login(
            owner,
            user.owner,
            sql("SELECT owner FROM projects WHERE id=?", pilot)[0]?.owner,
          );
        run(
          "UPDATE notices SET recipient=? WHERE recipient=?",
          user.owner,
          owner,
        );
        run(
          "UPDATE OR REPLACE testUpdates SET tester=? WHERE tester=?",
          user.owner,
          owner,
        );
        run("update impact set tester=? where tester=?", user.owner, owner);
        for (const table of ["projects", "comments", "actions"])
          run(
            "update or replace " + table + " set owner=? where owner=?",
            user.owner,
            owner,
          );
        run(
          "insert into sessions values(?,?,?,?)",
          rotate(),
          user.owner,
          user.login,
          Date.now() + 30 * 86400000,
        );
        db.exec("COMMIT");
        if (user.review) {
          discovery.verify(user.review, user.owner);
          return redirect("/invite?verified");
        }
        return get ? redirect("/") : send({ ok: true });
      } catch {
        if (db.isTransaction) db.exec("ROLLBACK");
        if (reviewingInvite) return redirect("/invite?failed");
        return get
          ? redirect("/?signin=failed")
          : send(
              {
                error:
                  "Sign-in failed. Try again in the browser where you started.",
              },
              401,
            );
      }
    }
    const get = (id) => sql("select * from projects where id=?", id)[0];
    if (
      path === "/api" &&
      req.method === "GET" &&
      url.searchParams.has("board")
    ) {
      const board = url.searchParams.has("version")
        ? boards.download(
            url.searchParams.get("board"),
            session?.owner,
            url.searchParams.get("version"),
          )
        : boards.view(url.searchParams.get("board"), session?.owner);
      return board ? send(board) : send({ error: "Board unavailable." }, 404);
    }
    if (req.method == "GET") {
      const link = url.searchParams.get("id");
      return send(
        sql("select * from projects order by rowid desc").flatMap((row) => {
          const { id } = row,
            p = JSON.parse(row.data),
            mine = row.owner === owner;
          if (
            !mine &&
            p.visibility != "public" &&
            link !== id &&
            !sql(
              "select id from actions where owner=? and id=? and kind=?",
              owner,
              id,
              "saved",
            ).length
          )
            return [];
          const creator = social.account(row.owner);
          const actions = sql(
            "select kind,owner=? as mine from actions where id=?",
            owner,
            id,
          );
          return [
            {
              ...p,
              id,
              mine,
              ownership: p.sample
                ? undefined
                : ownershipTools.status(row, creator, mine),
              handle: creator?.handle,
              photo: creator?.owner.startsWith("github:")
                ? creator.owner.slice(7)
                : null,
              invitation:
                id === pilot &&
                !mine &&
                p.visibility === "public" &&
                p.source?.remixable
                  ? trial.arm(owner)
                  : undefined,
              agentReady: ready(p),
              availability: creation.status(id),
              remixes: creation.children(id),
              slots: social.slots(id),
              mission: impact.mission(id, owner),
              ...(creator && p.visibility === "public"
                ? team.info(id, owner)
                : {}),
              collaboration:
                creator && p.visibility === "public"
                  ? boards.summary(id, owner, p)
                  : undefined,
              tested: !!session && social.reviewed(id, owner),
              likes:
                (p.likes || 0) +
                actions.filter((a) => a.kind == "liked").length,
              ...Object.fromEntries(
                actions.filter((a) => a.mine).map((a) => [a.kind, true]),
              ),
              comments: sql(
                "select data from comments where id=? order by rowid desc",
                id,
              ).map((c) => JSON.parse(c.data)),
            },
          ];
        }),
      );
    }
    if (
      req.method != "POST" ||
      req.headers["content-type"] != "application/json" ||
      (req.headers.origin && req.headers.origin !== base) ||
      req.headers["sec-fetch-site"] === "cross-site"
    )
      return send({}, 403);
    let chunks = [],
      size = 0;
    for await (const c of req) {
      if ((size += c.length) > 2400000)
        return send({ error: "Image too large" }, 413);
      chunks.push(c);
    }
    const body = JSON.parse(Buffer.concat(chunks)),
      { action, id } = body;
    const field = (k, n, required = false) => {
      const s = String(body[k] ?? "").trim();
      if (s.length > n || (required && !s)) throw Error();
      return s;
    };
    if (
      ["requestUpload", "pollUpload", "decideUpload", "viewUpload"].includes(
        action,
      )
    )
      return send(grants.handle(body, session?.owner, client, base));
    if (["beginWork", "discardWork", "readWork", "sendWork"].includes(action)) {
      if (req.headers.origin !== base || path !== "/api") return send({}, 403);
      return send(drafts.browser({ body, owner, session, client }));
    }
    if (action === "button") {
      if (
        req.headers.origin !== base ||
        typeof id !== "string" ||
        limited("button:" + client, 90)
      )
        return send({}, 403);
      const row = get(id),
        p = row && JSON.parse(row.data);
      if (!p || p.sample || row.owner === owner) return send({}, 403);
      if (body.event === "visit") buttons.arrive(id, owner);
      else if (
        body.event === "start" &&
        p.source?.remixable &&
        p.visibility === "public"
      )
        buttons.event(id, owner, "start");
      else return send({}, 400);
      return send({ ok: true });
    }
    if (action === "invitation") {
      if (limited("invitation:" + client, 90)) return send({}, 429);
      const row = get(pilot),
        p = row && JSON.parse(row.data);
      if (
        req.headers.origin !== base ||
        id !== pilot ||
        !p?.source?.remixable ||
        p.visibility !== "public" ||
        row.owner === owner ||
        !boards.summary(id, owner, p).instant
      )
        return send({}, 403);
      trial.show(owner, body.variant, body.click === true);
      return send({ ok: true });
    }
    if (action === "activity") {
      if (
        req.headers.origin !== base ||
        ![
          "openShare",
          "goals",
          "details",
          "review",
          "testStarted",
          "appLaunch",
          "projectVisit",
          "creatorVisit",
        ].includes(body.event)
      )
        return send({}, 400);
      if (!limited("activity:" + client, 50)) {
        if (
          ["creatorVisit", "appLaunch", "projectVisit", "testStarted"].includes(
            body.event,
          )
        ) {
          const project = typeof id === "string" && get(id);
          if (
            project &&
            project.owner !== "seed" &&
            !JSON.parse(project.data).sample
          ) {
            if (body.event === "creatorVisit") {
              if (project.owner === owner) access.followUp(id, "visit");
            } else if (project.owner !== owner) {
              access.track(body.event, owner);
              if (["projectVisit", "appLaunch"].includes(body.event))
                studio.traffic(id, body.event);
            }
          }
        } else access.track(body.event, owner);
      }
      return send({ ok: true });
    }
    if (origin) {
      const limit =
        {
          capture: access.limits.capture[0],
          publish: 8,
          testReport: 8,
          comment: 15,
          preview: 30,
        }[action] || 40;
      if (limited(client + ":" + action, limit) || limited("posts", 300)) {
        if (action === "capture") access.track("captureBlocked", owner);
        return send({ error: "Please wait a minute and try again." }, 429);
      }
      if (
        action === "publish" &&
        (!body.url?.startsWith("https://") || body.demo)
      )
        return send(
          {
            error:
              "Use an HTTPS app link. Standalone HTML uploads are local-only.",
          },
          400,
        );
      if (
        ["testReport", "comment", "publish"].includes(action) &&
        !id &&
        db.prepare("pragma page_count").get().page_count > 65536
      )
        return send({ error: "Storage limit reached" }, 507);
    }
    if (
      [
        "follow",
        "requestTests",
        "cancelTests",
        "editProfile",
        "rate",
        "readNotices",
      ].includes(action)
    )
      return social.action({ body, field, owner, get, send });
    if (
      ["startAgent", "finishAgent", "viewAgent", "authorizeAgent"].includes(
        action,
      )
    ) {
      if (
        path !== "/api" ||
        (!["startAgent", "finishAgent"].includes(action) &&
          req.headers.origin !== base)
      )
        return send({}, 403);
      return agent.pair({
        owner: session?.owner,
        body,
        client,
        base: origin || base,
        send,
      });
    }
    if (
      ["listKeys", "createKey", "revokeKey", "enableRelease"].includes(action)
    ) {
      if (req.headers.origin !== base)
        return send({ error: "Use the Agent access page." }, 403);
      return agent.manage({ owner: session?.owner, body, send });
    }
    if (
      [
        "saveRecovery",
        "recoverProject",
        "startProof",
        "checkWebsite",
        "removeProof",
      ].includes(action)
    ) {
      if (
        path !== "/api" ||
        (action !== "checkWebsite" && req.headers.origin !== base)
      )
        return send({}, 403);
      return send(
        await ownershipTools.handle({ body, owner, session, client }),
      );
    }
    if (
      [
        "myImpact",
        "receiveBenefit",
        "deliverBenefit",
        "inviteTester",
        "shareImpact",
        "retest",
        "setMission",
      ].includes(action)
    ) {
      if (path !== "/api" || req.headers.origin !== base) return send({}, 403);
      return send(
        social.atomic(() => impact.handle({ body, owner, session, field })),
      );
    }
    if (action === "team") {
      if (path !== "/api" || req.headers.origin !== base || !session)
        return send({}, 403);
      if (body.op === "invite" && limited("team:" + owner, 30, 3600000))
        return send({ error: "Please retry later." }, 429);
      return send(social.atomic(() => team.handle({ body, owner })));
    }
    if (action === "release") {
      if (path !== "/api" || req.headers.origin !== base || !session?.owner)
        return send({}, 403);
      return send(social.atomic(() => releases.handle(session.owner, body)));
    }
    if (action === "creatorReviews") {
      if (path !== "/api" || req.headers.origin !== base || !session?.owner)
        return send({}, 403);
      return send(await reviews.browser(session.owner, body, client));
    }
    if (action === "collaboration")
      return send(social.atomic(() => boards.mutate(id, session?.owner, body)));
    if (action === "logout") {
      run("delete from sessions where token=?", token);
      rotate();
      return send({ ok: true });
    }
    if (action === "diagnose") {
      const url = field("url", 2048, true);
      if (isHome(url, base))
        return send({
          allowed: true,
          policy: "allowed",
          host: new URL(base).hostname,
        });
      if (origin && limited("diag:" + client, 15))
        return send({ error: "Please retry in a minute." }, 429);
      try {
        return send(await diagnose(url, base, body.discover === true));
      } catch {
        return send(
          {
            error:
              "Could not check the page. Verify the HTTPS address or use an external link.",
          },
          422,
        );
      }
    }
    if (action === "ideas") {
      const id = field("captureId", 60, true);
      const entry = captures.get(id);
      if (!entry || entry.owner !== owner || entry.expires < Date.now())
        return send(
          { error: "Generate a fresh preview to analyze this page." },
          409,
        );
      if (!ai)
        return send(
          { error: "AI is unavailable. You can edit the starter suggestions." },
          503,
        );
      if (
        !access.reserve(
          "ideas",
          owner,
          origin && limited("ideas:" + client, access.limits.ideas[0], 3600000),
        )
      )
        return send(
          {
            error:
              "AI limit reached. You can still edit the starter suggestions.",
          },
          429,
        );
      captures.delete(id);
      try {
        const result = await analyzeProject(entry.evidence, (u) =>
          access.tokens(owner, u),
        );
        access.success("ideas", owner);
        return send(result);
      } catch {
        return send(
          {
            error:
              "AI suggestions unavailable. Edit the starter suggestions or regenerate the preview to retry.",
          },
          502,
        );
      }
    }
    if (action === "capture") {
      if (!access.reserve("capture", owner))
        return send(
          {
            error:
              "Preview limit reached. Try again next minute or enter details manually.",
          },
          429,
        );
      try {
        const { evidence, ...info } = await capture(field("url", 2048, true));
        access.success("capture", owner);
        if (ai) {
          const now = Date.now();
          for (const [k, v] of captures)
            if (v.expires <= now) captures.delete(k);
          if (captures.size >= 100)
            captures.delete(captures.keys().next().value);
          info.captureId = randomUUID();
          captures.set(info.captureId, {
            owner,
            expires: now + 900000,
            evidence: {
              title: info.title,
              description: info.description,
              visibleText: evidence || "",
            },
          });
        }
        return send(info);
      } catch {
        return send(
          {
            error:
              "Could not capture this site. Use a public HTTPS page or add a cover manually.",
          },
          422,
        );
      }
    }
    if (action === "summary") {
      if (get(id)?.owner !== owner || !ai) return send({}, 403);
      return await summary({ id, owner, client, send });
    }
    if (action === "curation") {
      if (req.headers.origin !== base) return send({}, 403);
      if (
        body.op === "verify" &&
        (!github || (session && !owner.startsWith("github:")))
      )
        return send(
          {
            error:
              "Use GitHub to sign in. If using another account, sign out and reopen the invitation.",
          },
          403,
        );
      return send(
        await discovery.handle({
          body,
          owner: session?.owner,
          admin: !!session && access.membership(owner).admin,
          authorize: (review) => authorize(token, base, review),
        }),
      );
    }
    if (action === "previewSource" && session) {
      const bytes = await uploads.preview(owner, body.upload);
      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Cache-Control": "no-store",
        "Content-Disposition": "attachment; filename=review.zip",
      });
      if (bytes.pipe) {
        bytes.on("error", () => res.destroy());
        res.once("close", () => bytes.destroy());
        bytes.pipe(res);
        return;
      }
      return res.end(bytes);
    }
    if (action === "stageSource" || action === "reviewSource") {
      if (!session) return send({ error: "Sign in to share source." }, 401);
      return send(
        action === "stageSource"
          ? await uploads.stage(owner, body.archive)
          : uploads.review(owner, body.upload),
      );
    }
    if (action === "inspectSource") {
      if (!session)
        return send({ error: "Sign in to link a repository." }, 401);
      return send(await source.inspect(body.repository, owner));
    }
    if (action === "publish") {
      const link = new URL(field("url", 2048, true));
      if (
        !["http:", "https:"].includes(link.protocol) ||
        link.username ||
        link.password
      )
        throw Error();
      const cover = field("cover", 1500000);
      if (cover && !/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(cover))
        throw Error();
      const data = {
        url: link.href,
        title: field("title", 70, true),
        description: field("description", 220),
        name: field("name", 40) || "Guest",
        category: field("category", 30, true),
        question: field("question", 200),
        visibility: body.visibility === "public" ? "public" : "unlisted",
        cover,
      };
      if (id && get(id)?.owner !== owner) return send({}, 403);
      source.apply(
        data,
        body,
        id ? JSON.parse(get(id).data) : null,
        session?.owner,
      );
      const key = id || randomUUID();
      const html = field("demo", 400000);
      data.demo =
        !!html ||
        (!body.removeDemo &&
          !!sql("select id from demos where id=?", key).length);
      const opportunity = body.opportunity;
      if (
        opportunity !== undefined &&
        (id ||
          !session ||
          data.visibility !== "public" ||
          !opportunity ||
          typeof opportunity !== "object" ||
          Array.isArray(opportunity))
      )
        return send(
          { error: "Post a brief with a new public project while signed in." },
          400,
        );
      const testers = body.testers ?? 0;
      if (
        testers !== 0 &&
        (!session ||
          !Number.isInteger(testers) ||
          testers < 1 ||
          testers > 3 ||
          testers > social.account(owner).credits ||
          !data.question ||
          data.visibility !== "public")
      )
        return send(
          { error: "Choose a public task and an available number of credits." },
          400,
        );
      social.atomic(() => {
        if (body.curationId) {
          if (id || !session) throw Error();
          discovery.publish(
            body.curationId,
            owner,
            key,
            data.source?.repository,
          );
        }
        const changedHTML =
          !!html &&
          (!id ||
            sql("select html from demos where id=?", key)[0]?.html !== html);
        save(key, owner, id ? get(id) : null, data, changedHTML);
        if (html) run("insert or replace into demos values(?,?)", key, html);
        else if (!data.demo) run("delete from demos where id=?", key);
        if (testers) social.reserve(owner, key, testers);
        if (opportunity) {
          boards.mutate(key, owner, { op: "settings", enabled: true });
          boards.mutate(key, owner, { ...opportunity, op: "create" });
        }
      });
      return send({ id: key });
    }
    const row = get(id);
    if (!row) return send({}, 404);
    if (
      [
        "dashboard",
        "projectUpdate",
        "projectHistory",
        "feedbackState",
      ].includes(action)
    )
      return studio.handle({ action, id, row, owner, body, field, send });
    if (action === "preview") {
      const project = JSON.parse(row.data);
      if (project.demoInfo?.mode === "external")
        return send({ mode: "external" });
      project.url = project.demoInfo?.url || project.url;
      if (!project.url || project.demo) return send({}, 400);
      if (isHome(project.url, base)) return send({ mode: "live" });
      const key = JSON.stringify([base, project.url, !!project.cover]);
      const cached = previewCache.get(key);
      if (cached?.expires > Date.now()) return send(cached.result);
      try {
        const landing = await landingPage(project.url);
        creation.record(id, project.url, true);
        const result = {
          mode: frameAllowed(landing.file.headers, base) ? "live" : "external",
        };
        if (result.mode === "external" && !project.cover) {
          try {
            if (!access.reserve("capture", owner)) return send(result);
            result.image = (await capture(project.url, landing)).cover;
            access.success("capture", owner);
          } catch {
            return send(result);
          }
        }
        if (previewCache.size >= 64)
          previewCache.delete(previewCache.keys().next().value);
        previewCache.set(key, { result, expires: Date.now() + 300000 });
        return send(result);
      } catch {
        if (!creation.status(id)) creation.record(id, project.url, false);
        return send({ mode: "unknown" });
      }
    }
    if (action === "testReport") {
      const project = JSON.parse(row.data);
      if (project.sample) return send({}, 403);
      const outcome = field("outcome", 20, true);
      if (!["Completed", "Got stuck", "Stopped early"].includes(outcome))
        return send({}, 400);
      const notes = body.notes;
      if (!Array.isArray(notes) || !notes.length || notes.length > 20)
        return send({}, 400);
      const image = field("image", 900000);
      if (image && !/^data:image[\/]jpeg;base64,[a-zA-Z0-9+/=]+$/.test(image))
        return send({}, 400);
      const pin = body.pin;
      if (
        pin &&
        (!image ||
          !Array.isArray(pin) ||
          pin.length !== 2 ||
          !pin.every((v) => Number.isFinite(v) && v >= 0 && v <= 100))
      )
        return send({}, 400);
      const seconds = Number(body.seconds);
      if (!Number.isInteger(seconds) || seconds < 0 || seconds > 604800)
        return send({}, 400);
      const data = {
        task: field("task", 200, true),
        name: field("name", 40) || "Anonymous",
        outcome,
        seconds,
        submitted: Date.now(),
        pin,
        hasImage: !!image,
        notes: notes.map((n) => {
          if (
            !["Issue", "Suggestion", "Worked well", "Observation"].includes(
              n.kind,
            ) ||
            typeof n.text !== "string" ||
            !n.text.trim() ||
            n.text.length > 1000 ||
            !Number.isInteger(n.at) ||
            n.at < 0 ||
            n.at > seconds
          )
            throw Error();
          return { kind: n.kind, text: n.text.trim(), at: n.at };
        }),
      };
      const report = randomUUID();
      const accepted = social.atomic(() => {
        if (
          !social.submit(
            id,
            row.owner,
            owner,
            report,
            project,
            body.exchange === true,
          )
        )
          return false;
        impact.track(id, report, owner, "report", row.owner, body.offer);
        buttons.event(id, owner, "feedback", report);
        access.response(id, row.owner, owner, "reports");
        run(
          "insert into reports values(?,?,?,?)",
          report,
          id,
          JSON.stringify(data),
          image,
        );
        return true;
      });
      if (!accepted)
        return send(
          {
            error:
              "This exchange slot is no longer available. Uncheck the credit option to send as ordinary feedback.",
          },
          409,
        );
      return send({ ok: true });
    }
    if (action === "reports" || action === "evidence") {
      if (row.owner !== owner && !team.membership(id, owner)?.reports)
        return send({}, 403);
      if (action === "evidence") {
        const evidence = sql(
          "select image from reports where report=? and id=?",
          field("report", 36, true),
          id,
        )[0];
        return evidence ? send(evidence) : send({}, 404);
      }
      return send(
        sql(
          "select r.report,r.data,v.rating,v.report IS NOT NULL as exchange from reports r left join reviews v on v.report=r.report where r.id=? order by r.rowid desc",
          id,
        ).map((r) => ({
          report: r.report,
          exchange: r.exchange,
          rating: r.rating,
          ...JSON.parse(r.data),
        })),
      );
    }
    if (action === "delete" && row.owner === owner) {
      social.atomic(() => {
        social.remove(id, owner);
        reviews.remove(id);
        run("DELETE FROM boards WHERE id=?", id);
        for (const table of [
          "projects",
          "contributionPatches",
          "snapshots",
          "projectTraffic",
          "buttonEvents",
          "workDrafts",
          "projectUpdates",
          "comments",
          "actions",
          "availability",
          "remixPublished",
          "demos",
          "reports",
        ])
          run("delete from " + table + " where id=?", id);
      });
    } else if (["liked", "saved"].includes(action)) {
      if (
        !run(
          "delete from actions where id=? and owner=? and kind=?",
          id,
          owner,
          action,
        ).changes
      ) {
        run("insert into actions values(?,?,?)", id, owner, action);
        if (action === "saved")
          social.notify(
            row.owner,
            id,
            "Someone saved " + JSON.parse(row.data).title,
            owner,
          );
      }
    } else if (action === "comment") {
      const reference = randomUUID();
      social.atomic(() => {
        run(
          "insert into comments values(?,?,?)",
          id,
          owner,
          JSON.stringify({
            name: field("name", 40) || "Guest",
            reference,
            type: field("type", 30, true),
            message: field("message", 1200, true),
          }),
        );
        impact.track(id, reference, owner, "comment", row.owner);
      });
      if (row.owner !== owner) buttons.event(id, owner, "feedback", reference);
      if (String(body.message).trim().length >= 20)
        access.response(id, row.owner, owner, "comments");
      else if (row.owner !== owner && row.owner !== "seed") {
        access.track("shortComments", owner);
        access.feedback(id, row.owner, owner);
      }
      social.notify(
        row.owner,
        id,
        (body.type === "Bug" ? "New bug report on " : "New comment on ") +
          JSON.parse(row.data).title,
        owner,
      );
    } else return send({}, 403);
    send({ ok: true });
  } catch (e) {
    if (e.sourceStatus)
      return send({ error: e.message, field: e.field }, e.sourceStatus);
    if (e.collaborationError)
      return send({ error: e.message, field: e.field }, e.collaborationError);
    if (e.code == "ENOENT") return send({}, 404);
    send({ error: "Check the URL and form fields and try again." }, 400);
  }
}).listen(
  Number(process.env.PORT || 3000),
  origin ? "0.0.0.0" : "127.0.0.1",
  () => console.log("Made So Far ready"),
);
