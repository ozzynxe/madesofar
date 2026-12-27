import { randomUUID } from "node:crypto";
function fail(message, status = 409, field) {
  throw Object.assign(Error(message), { sourceStatus: status, field });
}
export function releaseTools({ db, sql, run, social, uploads, save }) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS integrations(id TEXT,version TEXT,state TEXT,notes TEXT,base TEXT,stamp TEXT,updated INTEGER,PRIMARY KEY(id,version));
 CREATE TABLE IF NOT EXISTS releases(id TEXT,release TEXT PRIMARY KEY,title TEXT,notes TEXT,created INTEGER,base TEXT,live INTEGER,evidence TEXT,upload TEXT,revision TEXT,published TEXT);
 CREATE TABLE IF NOT EXISTS releaseReports(release TEXT PRIMARY KEY REFERENCES releases(release),data TEXT);
 CREATE TRIGGER IF NOT EXISTS cleanReport BEFORE DELETE ON releases BEGIN
 DELETE FROM releaseReports WHERE release=old.release;
 END;
 CREATE INDEX IF NOT EXISTS byRelease ON releases(id,created DESC);
 CREATE TABLE IF NOT EXISTS releaseItems(id TEXT,version TEXT,release TEXT,PRIMARY KEY(id,version));
 CREATE TRIGGER IF NOT EXISTS releaseCleanup AFTER DELETE ON projects BEGIN
 DELETE FROM integrations WHERE id=old.id;
 DELETE FROM releaseItems WHERE id=old.id;
 DELETE FROM releases WHERE id=old.id;
 END;
 `);
  const one = (...args) => sql(...args)[0];
  function accepted(id) {
    const data = one("select data from boards where id=?", id)?.data;
    return data
      ? JSON.parse(data).tasks.filter(
          (t) =>
            t.status === "accepted" &&
            t.versions.at(-1)?.review?.decision === "accepted",
        )
      : [];
  }
  function audience(id, owner, tasks) {
    const recipients = new Map();
    for (const task of accepted(id).filter((t) => tasks.has(t.task))) {
      for (const { tester } of sql(
        "select distinct tester from impact where id=? and task=?",
        id,
        task.task,
      ))
        if (!recipients.has(tester))
          recipients.set(tester, "An improvement you suggested is live on ");
      recipients.set(task.assignee, "Your contribution is live on ");
    }

    recipients.delete(owner);
    recipients.delete("seed");
    return recipients;
  }
  function read(id, owner) {
    const row = one(
      "select data from projects where id=? and owner=?",
      id,
      owner,
    );
    const p = row && JSON.parse(row.data);
    if (!p || p.sample || p.visibility !== "public")
      fail("Only the creator of a public project can manage releases.", 403);
    const base = p.source?.revision || "";
    const items = accepted(id)
      .map((t) => {
        const v = t.versions.at(-1);
        const integration = one(
          "select * from integrations where id=? and version=?",
          id,
          v.version,
        );
        const group = one(
          "select r.release,r.live from releases r join releaseItems i using(release) where i.id=? and i.version=?",
          id,
          v.version,
        );
        const state = group?.live
          ? "live"
          : integration && integration.base !== base
            ? "stale"
            : group
              ? "ready"
              : integration?.state || "accepted";
        return {
          version: v.version,
          task: t.task,
          title: t.title,
          by: social.account(t.assignee)?.handle,
          accepted: v.review.reviewed,
          summary: v.summary,
          preview: v.preview,
          patch: !!v.change,
          originalBase: v.change?.revision,
          tests: v.change?.tests,
          files: v.change?.files,
          state,
          notes: integration?.notes,
          stamp: integration?.stamp || "",
          release: group?.release,
        };
      })
      .sort((a, b) => b.accepted - a.accepted);
    const releases = sql(
      "select * from releases where id=? order by rowid desc",
      id,
    ).map((r) => {
      r.report = JSON.parse(
        one("select data from releaseReports where release=?", r.release)
          ?.data || "null",
      );
      if (!r.live) {
        const recipients = audience(
          id,
          owner,
          new Set(
            items.filter((x) => x.release === r.release).map((x) => x.task),
          ),
        );
        const contributors = [...recipients.values()].filter((x) =>
          x.startsWith("Your contribution"),
        ).length;
        r.audience = { contributors, testers: recipients.size - contributors };
      }
      if (r.upload && !r.published) {
        try {
          const stage = uploads.review(owner, r.upload);
          return {
            ...r,
            files: stage.files,
            warnings: stage.warnings || [],
            license: stage.license,
          };
        } catch {
          return { ...r, expired: true };
        }
      }
      return r;
    });
    const last = releases.find((r) => r.live);
    const outstanding = items.filter((x) => !x.release);
    const warnings = [];
    if (last && base && last.published !== base)
      warnings.push(
        last.published
          ? "Shared source changed since the last recorded release."
          : "The last release has no matching published snapshot. Compare with production before integrating.",
      );
    if (outstanding.some((x) => x.patch && x.originalBase !== base))
      warnings.push(
        "Some accepted changes target older source. Retest against the working version.",
      );
    if (releases.some((x) => !x.live && x.base !== base))
      warnings.push(
        "The draft is based on older source. Discard it and retest.",
      );
    if (!last?.report?.deployedRevision)
      warnings.push(
        "No confirmed deployment revision. Compare shared source with the current app before integration.",
      );
    return {
      drift: {
        warnings,
        lastDeployed: last?.report?.deployedRevision || null,
        lastPublished: releases.find((r) => r.published)?.published || null,
        outstanding: outstanding.length,
      },
      id,
      title: p.title,
      url: p.url,
      source: p.source,
      base,
      items,
      releases,
    };
  }
  function handle(owner, body, agent = "") {
    const { id, op, version, release } = body;
    if (typeof id !== "string" || !owner) fail("Choose a project.", 400);
    const state = read(id, owner);
    if (op === "view") return state;
    const selected = state.items.find((i) => i.version === version);
    const r = state.releases.find((item) => item.release === release);
    const text = (key, max, optional = false) => {
      const v = body[key];
      if (optional && (v == null || v === "")) return "";
      const label =
        {
          title: "Release title",
          notes: op === "integration" ? "Integration notes" : "Release notes",
          evidence: "Deployment evidence",
          tests: "Combined test results",
          deployedRevision: "Deployed revision",
          workingRevision: "Working revision",
          rollback: "Rollback reference",
          adjustments: "Integration adjustments",
        }[key] || key;
      if (typeof v !== "string" || (!optional && !v.trim()))
        fail(label + " is required.", 400, key);
      if (v.length > max)
        fail(
          label +
            " exceeds " +
            max +
            " characters. Shorten it by " +
            (v.length - max) +
            ".",
          400,
          key,
        );
      return v.trim();
    };
    const log = (event, label) =>
      social.team.record(id, owner, event, label, agent);
    if (agent && !["integration", "draft", "stage", "report"].includes(op))
      fail("Confirm this action yourself on Made So Far.", 403);
    if (body.base !== state.base)
      fail(
        "The project source changed. Reload and retest against the latest version.",
      );
    if (op === "integration") {
      if (!selected || selected.release || body.stamp !== selected.stamp)
        fail("This contribution changed. Reload before recording a result.");
      if (
        !["integrated", "conflict", "failed", "accepted"].includes(body.state)
      )
        fail("Choose an integration result.", 400);
      const stamp = randomUUID();
      run(
        "insert or replace into integrations values(?,?,?,?,?,?,?)",
        id,
        version,
        body.state,
        text("notes", 1200),
        state.base,
        stamp,
        Date.now(),
      );
      log("Integration · " + body.state, selected.title);
      return { stamp };
    }
    if (op === "draft") {
      const items = body.items;
      if (
        !Array.isArray(items) ||
        !items.length ||
        items.length > 50 ||
        new Set(items.map((x) => x?.version)).size !== items.length
      )
        fail("Choose 1–50 different tested changes.", 400, "items");
      if (state.releases.some((x) => !x.live))
        fail("Finish or discard the current draft first.");
      const key = randomUUID(),
        title = text("title", 90);
      run(
        "insert into releases(id,release,title,notes,created,base) values(?,?,?,?,?,?)",
        id,
        key,
        title,
        text("notes", 600),
        Date.now(),
        state.base,
      );
      for (const x of items) {
        const match = state.items.find((i) => i.version === x?.version);
        if (!match || match.state !== "integrated" || match.stamp !== x.stamp)
          fail("Choose only tested changes that haven’t been released.");
        run("insert into releaseItems values(?,?,?)", id, x.version, key);
      }
      log("Prepared release", items.length + " selected");
      return { release: key };
    }
    if (!r) fail("Release unavailable.", 404);
    if (
      ["live", "discard", "report"].includes(op) &&
      (body.reportStamp ?? "") !== (r.report?.stamp || "")
    )
      fail("The deployment report changed. Refresh and review it again.");
    if (op === "discard" && !r.live) {
      run("delete from releaseItems where release=?", release);
      run("delete from releases where release=?", release);
      log("Discarded release draft", "");
      return { ok: true };
    }
    if (state.base !== r.base)
      fail(
        "The source changed. Discard the draft and retest before releasing.",
      );
    const group = state.items.filter((i) => i.release === release);
    if (
      !group.length ||
      group.length !==
        one("select count(*) n from releaseItems where release=?", release).n
    )
      fail("This release changed.");
    if (op === "report" && !r.live) {
      for (const field of ["build", "styles"]) {
        if (
          !["passed", "failed", "untested", "not-applicable"].includes(
            body[field],
          )
        )
          fail(
            "Select a result for " +
              (field === "build"
                ? "the production build."
                : "compiled styles."),
            400,
            field,
          );
      }
      const report = {
        stamp: randomUUID(),
        agent,
        recorded: Date.now(),
        workingRevision: text("workingRevision", 160),
        baselineDigest: text("baselineDigest", 160, true),
        deployedRevision: text("deployedRevision", 160),
        adjustments: text("adjustments", 1200, true),
        tests: text("tests", 1600),
        rollback: text("rollback", 400, true),
        build: body.build,
        styles: body.styles,
        evidence: text("evidence", 1200),
      };
      run(
        "insert or replace into releaseReports values(?,?)",
        release,
        JSON.stringify(report),
      );
      log("Prepared deployment report", "");
      return { reportStamp: report.stamp };
    }
    if (op === "live" && !r.live && body.confirm !== true)
      fail("Confirm that you verified the live app.", 400, "confirm");
    if (op === "live" && !r.live && body.confirm === true) {
      if ([r.report?.build, r.report?.styles].includes("failed"))
        fail(
          "Resolve the failed production checks and update the deployment report first.",
        );
      if (
        r.report &&
        [r.report.build, r.report.styles].includes("untested") &&
        body.acceptGaps !== true
      )
        fail(
          "Review and acknowledge the untested production checks first.",
          400,
          "acceptGaps",
        );
      if (
        body.audience &&
        (body.audience.contributors !== r.audience.contributors ||
          body.audience.testers !== r.audience.testers)
      )
        fail("Recipients changed. Refresh before confirming.");
      if (body.notes !== undefined) r.notes = text("notes", 600);
      if (body.title !== undefined) r.title = text("title", 90);
      run(
        "update releases set title=?,notes=? where release=?",
        r.title,
        r.notes,
        release,
      );
      const now = Date.now();
      run(
        "update releases set live=?,evidence=? where release=?",
        now,
        text("evidence", 1200),
        release,
      );
      run(
        "insert into projectUpdates values(?,?,?,?)",
        id,
        randomUUID(),
        now,
        r.title + "\n" + r.notes,
      );
      run(
        "update projects set data=json_set(data,'$.updated',?) where id=?",
        now,
        id,
      );
      const recipients = audience(id, owner, new Set(group.map((x) => x.task)));
      for (const [to, message] of recipients)
        social.notify(to, id, message + state.title + " · " + r.title, owner);
      log("Confirmed live", r.title);
      if (body.publishSource === true) {
        const { revision } = handle(owner, {
          ...body,
          op: "publishSource",
          confirm: body.sourceApproved === true,
        });
        return { live: now, revision };
      }
      return { live: now };
    }
    if (state.source?.provider !== "snapshot" || r.published)
      fail("This release cannot replace the shared source.");
    if (state.releases[0].release !== release)
      fail("Use the latest release for source updates.");
    if (op === "stage") {
      const upload = text("upload", 80),
        s = uploads.review(owner, upload);
      if (
        s.revision === r.base ||
        s.revision !== body.revision ||
        s.license !== state.source.license
      )
        fail("Check the staged revision and keep the current license.");
      run(
        "update releases set upload=?,revision=? where release=?",
        upload,
        s.revision,
        release,
      );
      log("Staged private source", "");
      return { revision: s.revision };
    }
    if (
      op === "publishSource" &&
      r.live &&
      r.upload &&
      !r.expired &&
      r.revision === body.revision &&
      r.upload === body.upload &&
      body.confirm === true
    ) {
      const row = one(
        "select * from projects where id=? and owner=?",
        id,
        owner,
      );
      const p = JSON.parse(row.data);
      p.source = {
        upload: r.upload,
        revision: r.revision,
        remixable: p.source.remixable,
        reviewedFixtures: body.reviewedFixtures === true,
      };
      save(id, owner, row, p, false, true);
      run(
        "update releases set published=?,upload=null where release=?",
        r.revision,
        release,
      );
      log("Published release source", r.title);
      return { revision: r.revision };
    }
    fail("This release changed or requires explicit creator confirmation.");
  }
  return { handle, read };
}
