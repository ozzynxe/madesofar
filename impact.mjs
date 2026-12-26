import { randomUUID } from "node:crypto";
export function impactTools({ db, sql, run, social, boards }) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS missions(id TEXT PRIMARY KEY, version TEXT,minutes INTEGER,steps TEXT,benefit TEXT);
 CREATE TABLE IF NOT EXISTS impact(ref TEXT PRIMARY KEY,id TEXT,tester TEXT,kind TEXT,created INTEGER, change TEXT, verdict TEXT, shared INTEGER DEFAULT 0,task TEXT,benefit TEXT,delivery TEXT,received INTEGER DEFAULT 0,cycle TEXT);
 CREATE INDEX IF NOT EXISTS impactByTester ON impact(tester, created DESC);
 CREATE INDEX IF NOT EXISTS impactByProject ON impact(id);
 CREATE UNIQUE INDEX IF NOT EXISTS oneBenefit ON impact(id,tester) WHERE benefit IS NOT NULL;
 CREATE TRIGGER IF NOT EXISTS removeImpact AFTER DELETE ON projects BEGIN
 DELETE FROM impact WHERE id=old.id;
 DELETE FROM missions WHERE id=old.id;
 END;
 CREATE TRIGGER IF NOT EXISTS hideImpact AFTER UPDATE OF data ON projects WHEN json_extract(new.data,'$.visibility')!='public' BEGIN
 UPDATE impact SET shared=0 WHERE id=old.id;
 END;
 `);
  const one = (...args) => sql(...args)[0];
  const fail = (error, status = 400) => {
    throw Object.assign(Error(error), { sourceStatus: status });
  };
  function mission(id, viewer) {
    const m = one(
      "select version,minutes,steps,benefit from missions where id=?",
      id,
    );
    if (m && m.benefit)
      m.requested = !!one(
        "select 1 from impact where id=? and tester=? and benefit is not null",
        id,
        viewer,
      );
    return m;
  }
  function track(id, ref, tester, kind, owner, offer) {
    if (owner === tester || owner === "seed") {
      if (offer) fail("You cannot claim this benefit.", 403);
      return;
    }
    let benefit = null;
    if (offer) {
      const m = mission(id, tester);
      if (
        !social.account(tester) ||
        !m?.benefit ||
        m.version !== offer ||
        m.requested
      )
        fail(
          "This offer changed or was already requested. Uncheck the benefit to send your report without it.",
          409,
        );
      benefit = m.benefit;
    }
    run(
      "insert into impact(ref,id,tester,kind,created,benefit) values(?,?,?,?,?,?)",
      ref,
      id,
      tester,
      kind,
      Date.now(),
      benefit,
    );
  }
  function detail(id, ref) {
    return one(
      "select change,verdict,task,benefit,delivery is not null as delivery,received from impact where ref=? and id=?",
      ref,
      id,
    );
  }
  function addressed(id, ref, yes, message, project) {
    const row = one("select * from impact where ref=? and id=?", ref, id);
    if (!row || !!row.change === yes) return;
    run(
      "update impact set change=?,verdict=null,shared=0,cycle=? where ref=?",
      yes ? message || "The creator marked your feedback as addressed." : null,
      randomUUID(),
      ref,
    );
    if (yes)
      social.notify(
        row.tester,
        id,
        "Your impact · Try the update to " + JSON.parse(project.data).title,
        project.owner,
        null,
        ref,
      );
  }
  function recognition(handle) {
    return sql(
      `select distinct i.id,json_extract(p.data,'$.title') title from impact i join creators c on i.tester=c.owner join projects p on p.id=i.id where c.handle=? and i.shared=1 and i.change is not null and json_extract(p.data,'$.visibility')='public' and i.tester<>p.owner`,
      handle,
    );
  }
  function handle({ body, owner, session, field }) {
    const { action, id } = body;
    if (action === "myImpact") {
      return sql(
        `select i.*,json_extract(p.data,'$.visibility') visibility,json_extract(p.data,'$.title') title,case when i.kind='report' then (select substr(json_extract(r.data,'$.notes[0].text'),1,180) from reports r where r.report=i.ref and r.id=i.id) else (select substr(json_extract(c.data,'$.message'),1,180) from comments c where c.id=i.id and json_extract(c.data,'$.reference')=i.ref) end note from impact i join projects p on i.id=p.id where tester=? and p.owner<>i.tester order by i.created desc`,
        owner,
      ).map(({ tester, visibility, ...item }) => {
        const listed = visibility === "public";
        const p =
          item.task && listed
            ? JSON.parse(
                one("select data from projects where id=?", item.id).data,
              )
            : null;
        return {
          ...item,
          listed,
          task:
            listed && item.task && boards.summary(item.id, owner, p).enabled
              ? item.task
              : null,
        };
      });
    }
    if (typeof id !== "string") fail("Project unavailable.");
    const project = one("select * from projects where id=?", id);
    if (!project || JSON.parse(project.data).sample)
      fail("Project unavailable.", 404);
    const p = JSON.parse(project.data),
      mine = project.owner === owner,
      member = social.team?.membership(id, owner);
    const tell = (text) =>
      social.notify(
        project.owner,
        id,
        "Tester update · " + text + " · " + p.title,
        owner,
        null,
        ref,
      );
    if (action === "setMission") {
      if (!mine && !member) fail("Creator access required.", 403);
      if (member && (body.benefit || mission(id, owner)?.benefit))
        fail("Only the creator can change a mission with a benefit.", 403);
      social.team?.record(
        id,
        owner,
        body.remove === true ? "Ended test mission" : "Saved test mission",
      );
      if (body.remove === true) {
        run("delete from missions where id=?", id);
        return {};
      }
      const steps = field("steps", 480, true)
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean);
      const minutes = body.minutes,
        benefit = field("benefit", 220);
      if (
        !Number.isInteger(minutes) ||
        minutes < 1 ||
        minutes > 60 ||
        steps.length > 5 ||
        !steps.length
      )
        fail("Add one to five steps and a time of 1–60 minutes.");
      if (benefit && !session) fail("Sign in to offer a benefit.");
      run(
        "insert or replace into missions values(?,?,?,?,?)",
        id,
        randomUUID(),
        minutes,
        steps.join("\n"),
        benefit,
      );
      return mission(id, owner);
    }
    const ref = field("reference", 36, true);
    const r = one("select * from impact where ref=? and id=?", ref, id);
    if (!r) fail("Feedback unavailable.", 404);
    const ping = (text) =>
      social.notify(
        r.tester,
        id,
        "Your impact · " + text + " · " + p.title,
        owner,
        null,
        ref,
      );
    if (
      mine ||
      (member &&
        action === "inviteTester" &&
        r.tester !== owner &&
        (r.kind === "comment" || member.reports))
    ) {
      if (action === "deliverBenefit" && r.benefit && !r.delivery) {
        run(
          "update impact set delivery=? where ref=?",
          field("delivery", 400, true),
          ref,
        );
        ping("Your tester benefit is ready");
        return { ok: true };
      }
      if (
        action === "inviteTester" &&
        session &&
        !r.task &&
        p.visibility === "public"
      ) {
        const { task } = boards.mutate(id, owner, {
          op: "create",
          role: "Contributor",
          title: body.title,
          objective: body.objective,
          criteria: body.criteria,
        });
        run("update impact set task=? where ref=?", task, ref);
        ping("You’re invited to help build this improvement");
        return { task };
      }
      fail("This action is unavailable.", 403);
    }
    if (r.tester !== owner)
      fail("This feedback belongs to another tester.", 403);
    if (action === "receiveBenefit" && r.delivery && !r.received) {
      run("update impact set received=1 where ref=?", ref);
      tell("Benefit received");
      return { ok: true };
    }
    if (!r.change || body.cycle !== r.cycle)
      fail("This update changed. Refresh your impact page.", 409);
    if (
      action === "shareImpact" &&
      session &&
      typeof body.shared === "boolean" &&
      (!body.shared || p.visibility === "public")
    ) {
      if (body.shared) run("update impact set shared=1 where ref=?", ref);
      else run("update impact set shared=0 where id=? and tester=?", id, owner);
      return { ok: true };
    }
    if (
      action === "retest" &&
      !r.verdict &&
      ["fixed", "blocked"].includes(body.verdict)
    ) {
      const fixed = body.verdict === "fixed";
      run(
        "update impact set verdict=?,shared=case when ? then shared else 0 end where ref=?",
        body.verdict,
        +fixed,
        ref,
      );
      if (!fixed) {
        const query =
          r.kind === "report"
            ? "update reports set data=json_set(data,'$.addressed',json('false')) where id=? and report=?"
            : "update comments set data=json_set(data,'$.addressed',json('false')) where id=? and json_extract(data,'$.reference')=?";
        run(query, id, ref);
        run("update impact set change=null where ref=?", ref);
      }
      tell(fixed ? "Fix confirmed" : "Still stuck, feedback reopened");
      return { ok: true };
    }
    fail("This action is no longer available.", 409);
  }
  return { track, mission, detail, addressed, recognition, handle };
}
