export function community(db, sql, run) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS creators(owner TEXT PRIMARY KEY,handle TEXT UNIQUE COLLATE NOCASE,name TEXT DEFAULT '',bio TEXT DEFAULT '',website TEXT DEFAULT '',credits INTEGER DEFAULT 3 CHECK(credits>=0));
 CREATE TABLE IF NOT EXISTS follows(viewer TEXT,creator TEXT,PRIMARY KEY(viewer,creator));
 CREATE TABLE IF NOT EXISTS testUpdates(id TEXT, tester TEXT,PRIMARY KEY(id,tester));
 CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,slots INTEGER CHECK(slots>=0));
 CREATE TABLE IF NOT EXISTS reviews(report TEXT PRIMARY KEY,id TEXT,tester TEXT,rating TEXT,UNIQUE(id,tester));
 CREATE TABLE IF NOT EXISTS notices(seq INTEGER PRIMARY KEY AUTOINCREMENT,recipient TEXT,id TEXT,message TEXT,created INTEGER,seen INTEGER DEFAULT 0);
 CREATE INDEX IF NOT EXISTS recipient ON notices(recipient,seq);
 INSERT OR IGNORE INTO creators(owner,handle) SELECT owner,login FROM sessions WHERE expires>unixepoch()*1000 ORDER BY expires DESC;
 `);
  const one = (...args) => sql(...args)[0];
  function atomic(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
  if (
    !one(
      "SELECT 1 FROM pragma_table_info('notices') WHERE name='reviewVersion'",
    )
  )
    atomic(() => {
      db.exec("ALTER TABLE notices ADD COLUMN reviewVersion TEXT");
      // Legacy alerts have no version. Only restore an unambiguous exact submission.
      if (
        one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='boards'")
      )
        db.exec(`UPDATE notices AS n SET reviewVersion=(
        SELECT CASE WHEN count(*)=1 THEN json_extract(v.value,'$.version') END
        FROM boards b JOIN projects p ON p.id=b.id,
          json_each(b.data,'$.tasks') t, json_each(t.value,'$.versions') v
        WHERE b.id=n.id AND p.owner=n.recipient
          AND json_extract(v.value,'$.submitted')=n.created
          AND (n.message='Collaboration · Contribution ready for review · '||json_extract(t.value,'$.title')||' · '||json_extract(p.data,'$.title')
            OR n.message GLOB 'Collaboration · @* sent a prototype for review · *')
      ) WHERE message GLOB 'Collaboration · *review · *'`);
    });
  if (
    !one("SELECT 1 FROM pragma_table_info('notices') WHERE name='feedbackRef'")
  )
    db.exec("ALTER TABLE notices ADD COLUMN feedbackRef TEXT");
  const account = (owner) => one("SELECT * FROM creators WHERE owner=?", owner);
  const slots = (id) =>
    one("SELECT slots FROM requests WHERE id=?", id)?.slots || 0;
  const reviewed = (id, owner) =>
    !!one("SELECT 1 FROM reviews WHERE id=? AND tester=?", id, owner);
  function notify(
    recipient,
    id,
    message,
    actor,
    reviewVersion = null,
    feedbackRef = null,
  ) {
    if (recipient === actor || recipient === "seed") return;
    run(
      "INSERT INTO notices(recipient,id,message,created,reviewVersion,feedbackRef) VALUES(?,?,?,?,?,?)",
      recipient,
      id,
      message,
      Date.now(),
      reviewVersion,
      feedbackRef,
    );
  }
  function profile(handle, viewer) {
    const person = one("SELECT * FROM creators WHERE handle=?", handle);
    if (!person) return null;
    const { owner, name, bio, website } = person;
    return {
      handle: person.handle,
      name: name || person.handle,
      bio,
      website,
      founding:
        one("SELECT founding FROM memberships WHERE owner=?", owner)
          ?.founding === 1,
      photo: owner.startsWith("github:") ? owner.slice(7) : null,
      mine: viewer === owner,
      following: !!one(
        "SELECT 1 FROM follows WHERE viewer=? AND creator=?",
        viewer,
        owner,
      ),
      followers: one("SELECT COUNT(*) n FROM follows WHERE creator=?", owner).n,
      follows: one("SELECT COUNT(*) n FROM follows WHERE viewer=?", owner).n,
      ...one(
        "SELECT COUNT(*) tested,COUNT(rating) rated,COUNT(CASE WHEN rating='helpful' THEN 1 END) helpful FROM reviews WHERE tester=?",
        owner,
      ),
    };
  }
  function state(owner, handle) {
    const me = account(owner);
    return {
      credits: me?.credits,
      me: me ? profile(me.handle, owner) : null,
      profile: handle ? profile(handle, owner) : null,
      following: sql(
        "SELECT handle FROM creators JOIN follows ON creator=owner WHERE viewer=?",
        owner,
      ).map((x) => x.handle),
      notices: sql(
        "SELECT seq,id,message,created,seen,reviewVersion,feedbackRef FROM notices WHERE recipient=? ORDER BY seq DESC LIMIT 50",
        owner,
      ),
    };
  }
  function refund(id, owner) {
    run(
      "UPDATE creators SET credits=credits+? WHERE owner=?",
      slots(id),
      owner,
    );
    run("DELETE FROM requests WHERE id=?", id);
  }
  function update(id, owner, previous, data, demoChanged, quiet = false) {
    data.created = previous?.created ?? (previous ? 0 : Date.now());
    data.updated = previous?.updated || 0;
    if (data.visibility !== "public" || !data.question) refund(id, owner);
    if (
      !previous ||
      (!demoChanged &&
        ["development", "demoInfo", "components", "remix"].every(
          (k) => JSON.stringify(previous[k]) === JSON.stringify(data[k]),
        ) &&
        JSON.stringify(previous.source ?? null) ===
          JSON.stringify(data.source ?? null) &&
        (previous.kind || "Application") === (data.kind || "Application") &&
        ["url", "description", "question", "title", "cover", "demo"].every(
          (k) => previous[k] === data[k],
        ) &&
        previous.visibility === data.visibility)
    )
      return;
    data.updated = Date.now();
    if (!quiet && data.visibility === "public") {
      const testers = sql("SELECT tester FROM testUpdates WHERE id=?", id);
      for (const { tester } of testers)
        notify(tester, id, data.title + " was updated after your test", owner);
    }
  }
  function submit(id, projectOwner, tester, report, project, exchange) {
    if (
      exchange &&
      (!account(tester) ||
        tester === projectOwner ||
        project.visibility !== "public" ||
        !slots(id) ||
        reviewed(id, tester))
    )
      return false;
    if (exchange) {
      run("UPDATE requests SET slots=slots-1 WHERE id=?", id);
      run(
        "INSERT INTO reviews(report,id,tester) VALUES(?,?,?)",
        report,
        id,
        tester,
      );
    }
    if (project.visibility === "public" && tester !== projectOwner)
      run("INSERT OR IGNORE INTO testUpdates VALUES(?,?)", id, tester);
    notify(
      projectOwner,
      id,
      exchange
        ? "A tester is waiting for your rating on " + project.title
        : "New private test report for " + project.title,
      tester,
    );
    return true;
  }
  function reserve(owner, id, n) {
    if (!api.access.allowed(owner, "exchange")) throw Error();
    api.access.track("slots", owner, n);
    run("UPDATE creators SET credits=credits-? WHERE owner=?", n, owner);
    run(
      "INSERT INTO requests VALUES(?,?) ON CONFLICT(id) DO UPDATE SET slots=slots+excluded.slots",
      id,
      n,
    );
  }
  function action({ body, field, owner, get, send }) {
    const { action, id } = body;
    if (action === "readNotices") {
      run(
        "UPDATE notices SET seen=1 WHERE recipient=? AND seq<=?",
        owner,
        Number(body.through) || 0,
      );
      return send({ ok: true });
    }
    const me = account(owner);
    if (!me) return send({ error: "Sign in first." }, 403);
    if (action === "editProfile") {
      const website = field("website", 250);
      if (website) {
        const link = new URL(website);
        if (link.protocol !== "https:" || link.username || link.password)
          throw Error();
      }
      run(
        "UPDATE creators SET name=?,bio=?,website=? WHERE owner=?",
        field("name", 40),
        field("bio", 240),
        website,
        owner,
      );
      return send({ ok: true });
    }
    if (action === "follow") {
      const target = one(
        "SELECT owner FROM creators WHERE handle=?",
        field("handle", 40, true),
      )?.owner;
      if (!target || target === owner) return send({}, 400);
      if (body.enabled === true) {
        if (
          run("INSERT OR IGNORE INTO follows VALUES(?,?)", owner, target)
            .changes
        )
          notify(target, null, "@" + me.handle + " followed you", owner);
      } else
        run("DELETE FROM follows WHERE viewer=? AND creator=?", owner, target);
      return send({ ok: true });
    }
    const row = get(id);
    if (
      !row ||
      (row.owner !== owner &&
        !(action === "rate" && api.team?.membership(id, owner)?.reports))
    )
      return send({}, 403);
    const project = JSON.parse(row.data);
    if (action === "requestTests") {
      const n = body.count;
      if (
        !Number.isInteger(n) ||
        n < 1 ||
        n > 3 ||
        n > me.credits ||
        !project.question ||
        project.visibility !== "public"
      )
        return send(
          {
            error:
              "Check your credit balance and add a test task to a public project.",
          },
          400,
        );
      atomic(() => reserve(owner, id, n));
    } else if (action === "cancelTests") atomic(() => refund(id, owner));
    else if (action === "rate") {
      const report = field("report", 36, true),
        rating = field("rating", 15, true);
      const review = one(
        "SELECT * FROM reviews WHERE id=? AND report=?",
        id,
        report,
      );
      if (
        !review ||
        review.tester === owner ||
        review.rating ||
        !["helpful", "not helpful"].includes(rating)
      )
        return send({ error: "This report is missing or already rated." }, 409);
      atomic(() => {
        api.team?.record(id, owner, "Rated Exchange report");
        run("UPDATE reviews SET rating=? WHERE report=?", rating, report);
        if (rating === "helpful")
          run(
            "UPDATE creators SET credits=credits+1 WHERE owner=?",
            review.tester,
          );
        notify(
          review.tester,
          id,
          rating === "helpful"
            ? "Your test of " +
                project.title +
                " was helpful. You earned 1 credit."
            : "Your test of " +
                project.title +
                " was reviewed without a credit.",
          owner,
        );
      });
    }
    return send({ ok: true });
  }
  function remove(id, owner) {
    refund(id, owner);
    run("DELETE FROM notices WHERE id=?", id);
    for (const { tester } of sql(
      "SELECT tester FROM reviews WHERE id=? AND rating IS NULL",
      id,
    )) {
      run("UPDATE creators SET credits=credits+1 WHERE owner=?", tester);
      notify(
        tester,
        null,
        "A project you tested was removed. You received 1 credit.",
        owner,
      );
    }
    run("DELETE FROM reviews WHERE id=?", id);
    run("DELETE FROM testUpdates WHERE id=?", id);
  }
  const api = {
    atomic,
    reserve,
    account,
    state,
    slots,
    reviewed,
    notify,
    update,
    submit,
    action,
    remove,
  };
  return api;
}
