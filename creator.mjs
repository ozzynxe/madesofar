import { randomUUID } from "node:crypto";

export function creatorTools({
  db,
  sql,
  run,
  social,
  access,
  buttons,
  impact,
}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS projectUpdates(id TEXT, entry TEXT PRIMARY KEY, created INTEGER, message TEXT);
    CREATE INDEX IF NOT EXISTS updateOrder ON projectUpdates(id,created DESC);
    CREATE INDEX IF NOT EXISTS projectComments ON comments(id);

  `);
  // Existing feedback needs a stable identifier across edits and database maintenance.
  social.atomic(() => {
    for (const c of sql(
      "SELECT rowid FROM comments WHERE json_extract(data,'$.reference') IS NULL",
    ))
      run(
        "UPDATE comments SET data=json_set(data,'$.reference',?) WHERE rowid=?",
        randomUUID(),
        c.rowid,
      );
  });
  const day = () => Math.floor(Date.now() / 86400000);
  function traffic(id, event) {
    run(
      `INSERT INTO projectTraffic VALUES(?,?,?,?) ON CONFLICT(id,day) DO UPDATE SET visits=visits+excluded.visits, opens=opens+excluded.opens`,
      id,
      day(),
      +(event === "projectVisit"),
      +(event === "appLaunch"),
    );
  }
  function history(id) {
    return sql(
      "SELECT entry,created,message FROM projectUpdates WHERE id=? ORDER BY created DESC",
      id,
    );
  }
  function stats(id, member) {
    const traffic = sql(
      "SELECT coalesce(sum(visits),0) visits,coalesce(sum(opens),0) opens FROM projectTraffic WHERE id=? AND day>=?",
      id,
      day() - 29,
    )[0];
    const counts = sql(
      `SELECT count(*) total,count(CASE WHEN isReport THEN 1 END) reportCount,count(CASE WHEN json_extract(data,'$.addressed') THEN 1 END) addressed FROM (SELECT data,0 isReport FROM comments WHERE id=? UNION ALL SELECT data,1 isReport FROM reports WHERE id=? AND ?)`,
      id,
      id,
      +(!member || member.reports),
    )[0];
    return {
      ...traffic,
      buttons: buttons?.stats(id),
      ...counts,
      updates: sql("SELECT count(*) n FROM projectUpdates WHERE id=?", id)[0].n,
    };
  }
  function handle({ action, id, row, owner, body, field, send }) {
    const p = JSON.parse(row.data);
    if (p.sample) return send({}, 403);
    if (action === "projectHistory") return send(history(id));
    const member = social.team?.membership(id, owner);
    if (row.owner !== owner && !member)
      return send({ error: "Only the creator can do that." }, 403);
    if (action === "dashboard") {
      if (body.statsOnly === true) return send({ stats: stats(id, member) });
      const comments = sql(
        "SELECT data FROM comments WHERE id=? ORDER BY rowid DESC",
        id,
      ).map((c) => {
        const item = JSON.parse(c.data);
        return { ...item, impact: impact?.detail(id, item.reference) };
      });
      const reports =
        member && !member.reports
          ? []
          : sql(
              "SELECT report,data FROM reports WHERE id=? ORDER BY rowid DESC",
              id,
            ).map((r) => {
              const { outcome, notes, addressed, task } = JSON.parse(r.data);
              return {
                reference: r.report,
                impact: impact?.detail(id, r.report),
                outcome,
                notes: notes.map((n) => ({ kind: n.kind, text: n.text })),
                addressed,
                task,
              };
            });
      return send({ stats: stats(id, member), comments, reports });
    }
    if (action === "projectUpdate") {
      const entry = field("entry", 36);
      if (member && entry) return send({}, 403);
      const message = body.remove === true ? "" : field("message", 800, true);
      if (!entry && !message) throw Error();
      const changed = social.atomic(() => {
        if (entry) {
          if (!message)
            return run(
              "DELETE FROM projectUpdates WHERE id=? AND entry=?",
              id,
              entry,
            ).changes;
          return run(
            "UPDATE projectUpdates SET message=? WHERE id=? AND entry=?",
            message,
            id,
            entry,
          ).changes;
        }
        social.team?.record(id, owner, "Published project update");
        const now = Date.now();
        run(
          "INSERT INTO projectUpdates VALUES(?,?,?,?)",
          id,
          randomUUID(),
          now,
          message,
        );
        run(
          "UPDATE projects SET data=json_set(data,'$.updated',?) WHERE id=?",
          now,
          id,
        );
        access.followUp(id, "edit");
        if (p.visibility === "public")
          for (const { tester } of sql(
            "SELECT tester FROM testUpdates WHERE id=?",
            id,
          ))
            social.notify(
              tester,
              id,
              p.title + " has a new project update",
              owner,
            );
        return true;
      });
      if (!changed) return send({ error: "Update not found." }, 404);
      return send({ history: history(id), stats: stats(id, member) });
    }
    if (action === "feedbackState") {
      const ref = field("reference", 36, true);
      const comment = body.kind === "comment";
      if (!comment && body.kind !== "report") throw Error();
      if (
        member &&
        ((!comment && !member.reports) ||
          sql(
            "SELECT 1 FROM impact WHERE id=? AND ref=? AND tester=?",
            id,
            ref,
            owner,
          ).length)
      )
        return send({}, 403);
      const item = comment
        ? sql(
            "SELECT rowid,data,owner FROM comments WHERE id=? AND json_extract(data,'$.reference')=?",
            id,
            ref,
          )[0]
        : sql(
            "SELECT rowid,data FROM reports WHERE id=? AND report=?",
            id,
            ref,
          )[0];
      if (!item) return send({ error: "Feedback not found." }, 404);
      const data = JSON.parse(item.data);
      const thank = body.thank === true;
      if (thank && !comment)
        return send({ error: "Reports stay private." }, 400);
      if (!thank && typeof body.addressed !== "boolean") throw Error();
      social.atomic(() => {
        social.team?.record(
          id,
          owner,
          thank
            ? "Thanked contributor"
            : body.addressed
              ? "Addressed feedback"
              : "Reopened feedback",
          comment ? "Public comment" : "Private report",
        );
        if (thank) {
          if (!data.thanked) {
            data.thanked = true;
            social.notify(
              item.owner,
              id,
              "The creator of " + p.title + " thanked you for your feedback",
              owner,
            );
          }
        } else {
          data.addressed = body.addressed;
          if (impact)
            impact.addressed(
              id,
              ref,
              body.addressed,
              field("change", 300),
              row,
            );
        }
        run(
          "UPDATE " +
            (comment ? "comments" : "reports") +
            " SET data=? WHERE rowid=? AND id=?",
          JSON.stringify(data),
          item.rowid,
          id,
        );
      });
      return send({
        addressed: !!data.addressed,
        thanked: !!data.thanked,
        stats: stats(id, member),
      });
    }
    throw Error();
  }
  return { handle, traffic };
}
