import { randomUUID } from "node:crypto";
export function teams({ db, sql, run, social }) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS maintainers(id TEXT,creator TEXT,member TEXT,grantId TEXT UNIQUE,active INTEGER,reports INTEGER,PRIMARY KEY(id,member));
 CREATE INDEX IF NOT EXISTS teamMember ON maintainers(member,active);
 CREATE TABLE IF NOT EXISTS teamEvents(seq INTEGER PRIMARY KEY,id TEXT,actor TEXT,event TEXT,subject TEXT,agent TEXT,created INTEGER);
 CREATE INDEX IF NOT EXISTS teamHistory ON teamEvents(id,seq);
 CREATE TABLE IF NOT EXISTS teamKeys(keyId TEXT PRIMARY KEY,id TEXT,grantId TEXT);
 CREATE TRIGGER IF NOT EXISTS teamRemove AFTER DELETE ON projects BEGIN
 DELETE FROM maintainers WHERE id=old.id;
 DELETE FROM teamEvents WHERE id=old.id;
 END;
 CREATE TRIGGER IF NOT EXISTS teamReset AFTER UPDATE OF owner,data ON projects WHEN old.owner IS NOT new.owner OR json_extract(new.data,'$.visibility') IS NOT 'public' BEGIN
 DELETE FROM maintainers WHERE id=old.id;
 END;
 `);
  const one = (...args) => sql(...args)[0];
  const fail = (msg, status = 403) => {
    throw Object.assign(Error(msg), { sourceStatus: status });
  };
  function membership(id, member) {
    if (!id || !member) return;
    return one(
      "SELECT * FROM maintainers WHERE id=? AND member=? AND active=1",
      id,
      member,
    );
  }
  function list(member) {
    return sql("SELECT * FROM maintainers WHERE member=? AND active=1", member);
  }
  function info(id, viewer) {
    const team = sql(
      "SELECT m.active,m.reports,m.member,c.handle FROM maintainers m JOIN creators c ON c.owner=m.member WHERE id=?",
      id,
    );
    const role = team.find((x) => x.member === viewer);
    return {
      maintainers: team.filter((x) => x.active).map((x) => x.handle),
      maintaining: !!role?.active,
      invited: role?.active === 0,
      reportAccess: !!role?.reports,
    };
  }
  function record(id, actor, event, subject = "", agent = "") {
    if (!social.account(actor)) return;
    run(
      "INSERT INTO teamEvents(id,actor,event,subject,agent,created) VALUES(?,?,?,?,?,?)",
      id,
      actor,
      event,
      subject,
      agent,
      Date.now(),
    );
  }
  function alert(id, actor, message, version) {
    for (const { member } of sql(
      "SELECT member FROM maintainers WHERE id=? AND active=1",
      id,
    ))
      social.notify(member, id, message, actor, version);
  }
  function handle({ body, owner }) {
    const { id, op } = body;
    if (!owner || typeof id !== "string") fail("Sign in to manage a team.");
    const project = one("SELECT owner,data FROM projects WHERE id=?", id);
    const p = project && JSON.parse(project.data);
    if (
      !p ||
      p.sample ||
      p.visibility !== "public" ||
      !social.account(project.owner)
    )
      fail("Choose a public project with a signed-in creator.");
    const mine = owner === project.owner;
    if (op === "view") {
      if (!mine && !membership(id, owner)) fail("Team access required.");
      return {
        members: sql(
          "SELECT c.handle,m.active,m.reports FROM maintainers m JOIN creators c ON m.member=c.owner WHERE m.id=? AND (m.active=1 OR ?)",
          id,
          +mine,
        ),
        events: sql(
          "SELECT c.handle,e.event,e.subject,e.agent,e.created FROM teamEvents e JOIN creators c ON c.owner=e.actor WHERE e.id=? ORDER BY seq DESC LIMIT 100",
          id,
        ),
      };
    }
    if (["accept", "decline", "leave"].includes(op)) {
      const row = one(
        "SELECT * FROM maintainers WHERE id=? AND member=?",
        id,
        owner,
      );
      if (
        !row ||
        !!row.active !== (op === "leave") ||
        (op === "accept" && !!row.reports !== body.reports)
      )
        fail("Invitation or permissions changed. Refresh first.", 409);
      if (op === "accept")
        run(
          "UPDATE maintainers SET active=1 WHERE id=? AND member=?",
          id,
          owner,
        );
      else run("DELETE FROM maintainers WHERE id=? AND member=?", id, owner);
      const event = {
        accept: "Joined the team",
        decline: "Declined invitation",
        leave: "Left the team",
      }[op];
      record(id, owner, event);
      social.notify(
        project.owner,
        id,
        "Team · @" +
          social.account(owner).handle +
          " · " +
          event +
          " · " +
          p.title,
        owner,
      );
      return { ok: true };
    }
    if (!mine || typeof body.handle !== "string")
      fail("Only the creator can appoint maintainers.");
    const target = one(
      "SELECT owner,handle FROM creators WHERE handle=? COLLATE NOCASE",
      body.handle.trim().replace(/^@/, ""),
    );
    if (!target || target.owner === owner)
      fail("Choose another member by their Made So Far handle.", 400);
    const row = one(
      "SELECT * FROM maintainers WHERE id=? AND member=?",
      id,
      target.owner,
    );
    let event;
    if (op === "invite" && !row) {
      if (one("SELECT count(*) n FROM maintainers WHERE id=?", id).n >= 30)
        fail("This team already has 30 members or invitations.", 409);
      run(
        "INSERT INTO maintainers VALUES(?,?,?,?,0,?)",
        id,
        owner,
        target.owner,
        randomUUID(),
        +(body.reports === true),
      );
      event =
        "Invited as maintainer" +
        (body.reports === true ? " with private reports" : "");
    } else if (op === "remove" && row) {
      run("DELETE FROM maintainers WHERE id=? AND member=?", id, target.owner);
      event = row.active ? "Removed as maintainer" : "Invitation cancelled";
    } else if (
      op === "reports" &&
      row?.active &&
      typeof body.reports === "boolean"
    ) {
      run(
        "UPDATE maintainers SET reports=? WHERE id=? AND member=?",
        +body.reports,
        id,
        target.owner,
      );
      event = body.reports
        ? "Granted private report access"
        : "Removed private report access";
    } else fail("Team membership has changed. Refresh and retry.", 409);
    record(id, owner, event, "@" + target.handle);
    social.notify(target.owner, id, "Team · " + event + " · " + p.title, owner);
    return { ok: true };
  }
  return { handle, membership, list, info, record, alert };
}
