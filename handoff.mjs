import { randomUUID, randomBytes, createHash } from "node:crypto";
import { inspectPatch } from "./collaboration.mjs";
import { fail } from "./public/source-check.mjs";
const hash = (s) => createHash("sha256").update(s).digest("hex");
function field(s, n, optional = false) {
  if (typeof s !== "string" || s.length > n || (!optional && !s.trim()))
    fail("Check your idea, description and test results.");
  return s.trim();
}
export function handoff({
  db,
  sql,
  run,
  boards,
  social,
  limited,
  now = Date.now,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS workDrafts(draft TEXT PRIMARY KEY,id TEXT NOT NULL,actor TEXT NOT NULL,idea TEXT,revision TEXT,secret TEXT,expires INTEGER,result TEXT);
 CREATE INDEX IF NOT EXISTS workOwner ON workDrafts(actor,id)`);
  if (!sql("pragma table_info(workDrafts)").some((c) => c.name === "previous"))
    db.exec("alter table workDrafts add column previous TEXT");
  function pendingRevision(id, actor, previous, revision) {
    const t = boards
      .view(id, actor)
      ?.tasks.find(
        (x) =>
          x.status === "changes" && x.versions?.at(-1)?.version === previous,
      );
    if (
      !t ||
      !t.applications.some(
        (a) =>
          a.state === "approved" && a.handle === social.account(actor)?.handle,
      ) ||
      (t.base?.revision || "") !== revision
    )
      fail("This request changed. Open the latest feedback.", 409);
    return t.task;
  }
  const clean = () => run("DELETE FROM workDrafts WHERE expires<=?", now());
  clean();
  setInterval(clean, 600000).unref();
  const get = (draft) =>
    sql(
      "SELECT * FROM workDrafts WHERE draft=? AND expires>?",
      draft,
      now(),
    )[0];
  const login = (guest, member) =>
    run(
      "UPDATE workDrafts SET actor=? WHERE actor=?",
      hash(member),
      hash(guest),
    );
  function eligible(id, actor, revision) {
    const b = boards.view(id, null);
    const project = sql("SELECT owner FROM projects WHERE id=?", id)[0];
    if (
      !b?.enabled ||
      hash(project.owner) === actor ||
      !(revision ? b.instant && b.base?.revision === revision : b.prototypes)
    )
      fail(
        "This project or its permissions changed. Check the current invitation before starting again.",
        409,
      );
  }
  function browser({ body, owner, session, client }) {
    const { id, action, draft } = body,
      actor = hash(owner);
    if (typeof id !== "string" || limited("work:" + client, 90))
      fail("Please wait and try again.", 429);
    if (action === "beginWork") {
      if (limited("begin:" + client, 20, 3600000))
        fail("Too many drafts. Try again later.", 429);
      const idea = field(body.idea, 1000),
        revision = field(body.revision ?? "", 80, true);
      const previous = body.previous ?? null;
      if (previous !== null) {
        if (
          !session ||
          session.owner !== owner ||
          typeof previous !== "string" ||
          !previous
        )
          fail("Sign in as the contributor.", 403);
        pendingRevision(id, owner, previous, revision);
      } else eligible(id, actor, revision);
      clean();
      if (
        sql("SELECT count(*) n FROM workDrafts")[0].n >= 400 ||
        sql("SELECT count(*) n FROM workDrafts WHERE actor=?", actor)[0].n >= 10
      )
        fail(
          "Too many active drafts. Discard an earlier draft or try later.",
          429,
        );
      const key = randomBytes(32).toString("hex"),
        draft = randomUUID(),
        expires = now() + 86400000;
      run(
        "INSERT INTO workDrafts VALUES(?,?,?,?,?,?,?,NULL,?)",
        draft,
        id,
        actor,
        idea,
        revision,
        hash(key),
        expires,
        previous,
      );
      return { draft, key, expires };
    }
    const row = typeof draft === "string" && get(draft);
    if (!row || row.actor !== actor || row.id !== id)
      fail(
        "This draft is unavailable or expired. Use the original browser or start again.",
        404,
      );
    const drop = () => run("DELETE FROM workDrafts WHERE draft=?", draft);
    if (action === "discardWork") {
      drop();
      return { ok: true };
    }
    const result = JSON.parse(row.result);
    if (action === "readWork")
      return { idea: row.idea, expires: row.expires, result };
    if (!session || session.owner !== owner)
      fail("Sign in to send this contribution.", 401);
    if (!result || action !== "sendWork")
      fail("No draft is ready to send.", 409);
    return social.atomic(() => {
      if (row.previous) {
        const task = pendingRevision(id, owner, row.previous, row.revision);
        const { version } = boards.mutate(id, owner, {
          ...result,
          op: "submit",
          task,
          previous: row.previous,
        });
        drop();
        return { task, version };
      }
      eligible(id, actor, row.revision);
      const brief = {
        title: row.idea.length > 90 ? row.idea.slice(0, 87) + "…" : row.idea,
        objective: row.idea,
        criteria: result.tests,
      };
      let task;
      if (row.revision) {
        ({ task } = boards.mutate(
          id,
          owner,
          { ...brief, op: "propose" },
          true,
        ));
        boards.mutate(id, owner, { ...result, op: "submit", task });
      } else
        ({ task } = boards.mutate(id, owner, {
          ...brief,
          ...result,
          op: "prototype",
        }));
      drop();
      return { task };
    });
  }
  function pending(owner) {
    return sql(
      "SELECT id,draft,expires,result IS NOT NULL AS ready FROM workDrafts WHERE actor=? AND expires>? ORDER BY ready DESC,expires DESC",
      hash(owner),
      now(),
    );
  }
  async function receive(req, draft, client, base) {
    if (limited("stage:" + client, 40)) fail("Try again later.", 429);
    const key = req.headers.authorization?.match(
      /^Bearer ([0-9a-f]{64})$/,
    )?.[1];
    if (
      !key ||
      req.headers.cookie ||
      req.headers.origin ||
      req.headers["content-type"]?.split(";")[0] !== "application/json"
    )
      fail(
        "Use the one-time authorization from the instructions without cookies.",
        403,
      );
    const digest = hash(key);
    if (get(draft)?.secret !== digest)
      fail("Permission expired, invalid or already used.", 403);
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 1600000) fail("Draft too large.", 413);
      chunks.push(chunk);
    }
    const row = get(draft);
    if (row?.secret !== digest)
      fail("Permission expired, invalid or already used.", 403);
    if (!row.previous) eligible(row.id, row.actor, row.revision);
    const input = JSON.parse(Buffer.concat(chunks));
    const result = {
      summary: field(input.summary, 1200),
      tests: field(input.tests, 1000),
      dependencies: field(input.dependencies ?? "", 600, true),
    };
    if (input.preview) {
      const url = new URL(field(input.preview, 2048));
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.href.length > 2048 ||
        url.href === new URL(boards.view(row.id, null).url).href
      )
        fail("Provide a distinct HTTPS preview without credentials.");
      result.preview = url.href;
    }
    if (row.revision) {
      if (input.revision !== row.revision)
        fail("Use the exact source version in the instructions.", 409);
      result.revision = row.revision;
      if (input.patch) {
        result.files = inspectPatch(input.patch).files;
        result.patch = input.patch;
      }
    } else if (input.patch) fail("Only a preview is authorized for this idea.");
    if (JSON.stringify(result).includes(key))
      fail("Remove the private return permission from the draft.");
    if (!result.preview && !result.patch)
      fail("Include tested changes or a working preview.");
    if (
      !run(
        "UPDATE workDrafts SET secret=NULL,result=? WHERE draft=? AND secret=?",
        JSON.stringify(result),
        draft,
        digest,
      ).changes
    )
      fail("Permission used.", 409);
    return {
      state: "private",
      reviewUrl: base + "/p/" + row.id + "/review/" + draft,
      message:
        "Give the contributor the reviewUrl as a clickable link in chat. Ask them to open it in the browser where they started or sign in with the same account. Do not open it on their behalf. Nothing has been sent to the creator.",
    };
  }
  return { browser, receive, login, pending };
}
