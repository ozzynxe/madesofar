import { ai, reviewSummary } from "./services.mjs";
import { addressOf, challenges, emailEnabled, sendText } from "./signin.mjs";

function fail(message, status = 400) {
  throw Object.assign(Error(message), { collaborationError: status });
}
const scrub = (s) =>
  s?.replace(
    /https?:\/\/\S+|\S*@\S+|\b[\w-]{32,}\b|\b(?:password|token|key|secret)\s*[:=]\s*\S+/gi,
    "[removed]",
  );

export function reviewTools({
  team,
  db,
  sql,
  run,
  access,
  limited,
  origin,
  mail = sendText,
  summarize = reviewSummary,
  hasMail = emailEnabled,
  hasAI = ai,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS reviewPrefs(id TEXT PRIMARY KEY,owner TEXT,address TEXT,analyze INTEGER);
 CREATE TABLE IF NOT EXISTS reviewJobs(id TEXT,owner TEXT,version TEXT,kind TEXT,due INTEGER,attempts INTEGER DEFAULT 0,result TEXT,PRIMARY KEY(version,kind));
 CREATE INDEX IF NOT EXISTS reviewDue ON reviewJobs(due);`);
  const verify = challenges((address, _, code) =>
    mail(
      address,
      "Confirm Made So Far review alerts",
      "Your review alert code is " +
        code +
        ". Enter it in your original tab within 10 minutes. Ignore this if you didn’t request alerts.",
    ),
  );
  const projects = (owner, id = null) =>
    sql(
      `SELECT p.id,json_extract(p.data,'$.title') project,r.address,r.analyze FROM projects p LEFT JOIN reviewPrefs r ON r.id=p.id AND r.owner=p.owner WHERE p.owner=? AND (? IS NULL OR p.id=?) AND json_extract(p.data,'$.visibility')='public' AND NOT coalesce(json_extract(p.data,'$.sample'),0)`,
      owner,
      id,
      id,
    );
  function inbox(owner, id = null, version = null, exclude = null) {
    if (!owner) return [];
    return sql(
      `SELECT p.id,json_extract(p.data,'$.title') project,t.value task,v.value entry,j.result assessment,m.result delivery FROM projects p JOIN boards b ON b.id=p.id,
 json_each(b.data,'$.tasks') t,json_each(t.value,'$.versions') v
 LEFT JOIN reviewJobs j ON j.version=json_extract(v.value,'$.version') AND j.owner=p.owner AND j.kind='summary'
 LEFT JOIN reviewJobs m ON m.version=json_extract(v.value,'$.version') AND m.owner=p.owner AND m.kind='email'
 WHERE p.owner=? AND (? IS NULL OR p.id=?) AND json_extract(p.data,'$.visibility')='public'
 AND ((? IS NULL AND json_extract(t.value,'$.status')='review' AND v.key=json_array_length(t.value,'$.versions')-1) OR json_extract(v.value,'$.version')=?)
 AND (? IS NULL OR json_extract(t.value,'$.assignee') IS NOT ?)
 ORDER BY json_extract(v.value,'$.submitted') DESC`,
      owner,
      id,
      id,
      version,
      version,
      exclude,
      exclude,
    ).map(({ id, project, task, entry, assessment, delivery }) => {
      const {
          task: key,
          title,
          criteria,
          objective,
          status,
          versions,
        } = JSON.parse(task),
        v = JSON.parse(entry);
      return {
        id,
        project,
        task: key,
        title,
        criteria,
        objective,
        ...v,
        timeline: versions.map(
          ({ version, summary, submitted, review, recheck }) => ({
            version,
            summary,
            submitted,
            review,
            recheck,
          }),
        ),
        latest: versions.at(-1).version,
        status,
        assessment,
        delivery,
        url: origin + "/p/" + id + "/reviews/" + v.version,
      };
    });
  }
  function revisions(owner) {
    return sql(
      `select b.id,json_extract(p.data,'$.title') project,t.value task from boards b join projects p on b.id=p.id,json_each(b.data,'$.tasks') t where json_extract(p.data,'$.visibility')='public' and json_extract(t.value,'$.assignee')=? and json_extract(t.value,'$.status')='changes'`,
      owner,
    ).map((row) => {
      const { task, title, base, versions } = JSON.parse(row.task);
      const { version, review, change, summary } = versions.at(-1);
      return {
        id: row.id,
        project: row.project,
        task,
        title,
        base,
        version,
        review,
        change,
        summary,
        url: origin + "/p/" + row.id + "/revisions/" + version,
      };
    });
  }
  function delegated(owner, id, version) {
    return (team?.list(owner) || [])
      .filter((m) => !id || id === m.id)
      .flatMap((m) =>
        inbox(m.creator, m.id, version, owner).map(({ delivery, ...v }) => v),
      );
  }
  function queue(id, owner, version) {
    const r = projects(owner, id)[0];
    for (const kind of ["summary", "email"])
      if (kind === "summary" ? r?.analyze : r?.address)
        run(
          "INSERT OR IGNORE INTO reviewJobs(id,owner,version,kind,due) VALUES(?,?,?,?,?)",
          id,
          owner,
          version,
          kind,
          Date.now(),
        );
  }
  function configure(owner, id, address, analyze) {
    run(
      "INSERT OR REPLACE INTO reviewPrefs VALUES(?,?,?,?)",
      id,
      owner,
      address,
      Number(analyze),
    );
    for (const kind of ["summary", "email"])
      if (kind === "summary" ? !analyze : !address)
        run(
          "DELETE FROM reviewJobs WHERE id=? AND kind=? AND due IS NOT NULL",
          id,
          kind,
        );
    for (const v of inbox(owner, id)) queue(id, owner, v.version);
  }
  async function browser(
    owner,
    { id = null, version = null, op, address, code, analyze },
    client,
  ) {
    const settings = projects(owner, id);
    if (id && !settings.length && (op || !team?.membership(id, owner)))
      fail("Open this link with the account that owns this project.", 403);
    if (!op)
      return {
        settings,
        hasMail,
        hasAI,
        reviews: [
          ...inbox(owner, id, version),
          ...delegated(owner, id, version),
        ],
      };
    if (typeof id !== "string" || !id || !settings.length)
      fail("Choose a project.");
    const key = JSON.stringify([owner, id, client]);
    if (op === "verify") {
      address = addressOf(address);
      if (!address || !hasMail) fail("Check your email address.");
      if (
        limited("mail-ip:" + client, 10, 3600000) ||
        limited("mail-address:" + address, 4, 3600000) ||
        limited("mail-wait:" + address, 1, 60000) ||
        !access.reserve("email", owner)
      )
        fail("Please wait before requesting another code.", 429);
      await verify.request(key, origin, address);
      access.success("email", owner);
      return { sent: true };
    }
    if (op !== "save" || typeof analyze !== "boolean" || (analyze && !hasAI))
      fail("Check your settings.");
    if (address && addressOf(address) !== address)
      fail("Check your email address.");
    if (address && address !== settings[0].address) {
      let proof;
      try {
        proof = verify.email(key, code);
      } catch {}
      if (!hasMail || proof !== "email:" + address)
        fail("Enter the code sent to this address or request another.");
    }
    configure(owner, id, address || null, analyze);
    return { saved: true };
  }
  let busy = false;
  async function tick() {
    if (busy) return;
    const job = sql(
      "SELECT * FROM reviewJobs WHERE due<=? ORDER BY due,rowid LIMIT 1",
      Date.now(),
    )[0];
    if (!job) return;
    const { id, owner, version, kind, attempts } = job;
    const finish = (result) =>
      run(
        "UPDATE reviewJobs SET result=?,due=NULL WHERE version=? AND kind=?",
        result,
        version,
        kind,
      );
    const v = inbox(owner, id, version)[0],
      r = projects(owner, id)[0],
      email = kind === "email";
    if (
      !r ||
      v?.status !== "review" ||
      v.latest !== version ||
      !(email ? r.address : r.analyze)
    )
      return finish("Skipped");
    if (
      !run(
        "UPDATE reviewJobs SET due=?,attempts=attempts+1 WHERE version=? AND kind=? AND due=?",
        Date.now() + 90000,
        version,
        kind,
        job.due,
      ).changes
    )
      return;
    busy = true;
    try {
      if (!access.reserve(kind, owner)) {
        run(
          "UPDATE reviewJobs SET due=?,attempts=attempts-1 WHERE version=? AND kind=?",
          Date.now() + 3600000,
          version,
          kind,
        );
        return;
      }
      let result = "Sent";
      if (email) {
        await mail(
          r.address,
          "New contribution for review · Made So Far",
          [
            "A contribution is ready for " + r.project + ".",
            owner.startsWith("github:")
              ? "Sign in with GitHub to review this version with your creator account"
              : "Review this version with your creator account",
            v.url,
            "You decide whether to accept, ask for changes or decline. Opening the link makes no changes.",
            "Manage alerts at " + origin + "/reviews",
          ].join("\n\n"),
        );
      } else {
        result = await summarize(
          {
            description: scrub(v.summary),
            tests: scrub(v.change?.tests),
            files: v.change?.files.slice(0, 40).map(scrub),
          },
          (u) => access.tokens(owner, u),
        );
      }
      finish(result);
      access.success(kind, owner);
    } catch {
      if (attempts >= 2) finish("Unavailable");
    } finally {
      busy = false;
    }
  }
  function remove(id) {
    run("DELETE FROM reviewPrefs WHERE id=?", id);
    run("DELETE FROM reviewJobs WHERE id=?", id);
  }
  return {
    revisions,
    inbox,
    delegated,
    queue,
    browser,
    tick,
    remove,
    configure,
  };
}
