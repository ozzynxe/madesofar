import { randomUUID } from "node:crypto";
export function collaboration({ db, sql, run, social }) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS boards(id TEXT PRIMARY KEY,data TEXT NOT NULL)",
  );
  const read = (id) =>
    JSON.parse(
      sql("SELECT data FROM boards WHERE id=?", id)[0]?.data ||
        '{"enabled":false,"tasks":[]}',
    );
  const handle = (owner) => social.account(owner)?.handle;
  function summary(id, viewer) {
    const board = read(id);
    return {
      enabled: board.enabled,
      open: board.enabled
        ? board.tasks.filter((t) => t.status === "open").length
        : 0,
      participant: board.tasks.some((t) =>
        t.applications.some((a) => a.owner === viewer),
      ),
      involved: board.tasks.some((t) =>
        t.applications.some(
          (a) =>
            a.owner === viewer && ["pending", "approved"].includes(a.state),
        ),
      ),
      opportunities: board.enabled
        ? board.tasks
            .filter((t) => t.status === "open")
            .map((t) => t.title + " " + t.role)
        : [],
      credits: board.tasks
        .filter((t) => t.status === "accepted")
        .map((t) => ({
          handle: handle(t.assignee),
          role: t.role,
          title: t.title,
        })),
    };
  }
  function project(id) {
    const row = sql("select owner,data from projects where id=?", id)[0];
    if (!row) return;
    const p = JSON.parse(row.data);
    if (p.visibility === "public" && !p.sample && handle(row.owner))
      return {
        owner: row.owner,
        title: p.title,
        url: p.url,
        description: p.description,
      };
  }
  function brief(t) {
    const { task, title, role, objective, criteria, constraints, status } = t;
    return {
      task,
      title,
      role,
      objective,
      criteria,
      constraints,
      status,
      contributor: status === "accepted" ? handle(t.assignee) : undefined,
    };
  }
  function view(id, viewer, task) {
    const p = project(id);
    if (!p) return;
    const board = read(id),
      mine = p.owner === viewer;
    const tasks = board.tasks.flatMap((t) => {
      if (task && t.task !== task) return [];
      const applications = t.applications.filter(
        (a) => mine || a.owner === viewer,
      );
      if (
        !mine &&
        !applications.length &&
        t.status !== "accepted" &&
        ((!board.enabled && t.status === "open") || t.status === "closed")
      )
        return [];
      const data = brief(t);
      if (!task) {
        data.applications = applications.map(
          ({ request, owner, message, state }) => ({
            request,
            handle: handle(owner),
            message,
            state,
          }),
        );
        if (mine || (viewer === t.assignee && !!viewer))
          data.versions = t.versions;
      }
      return [data];
    });
    if (task && !tasks.length) return;
    return {
      id,
      title: p.title,
      url: p.url,
      description: p.description,
      creator: handle(p.owner),
      enabled: board.enabled,
      tasks,
    };
  }
  function mutate(id, actor, body) {
    const fail = (message, status = 400) => {
      throw Object.assign(Error(message), { collaborationError: status });
    };
    if (!actor || !handle(actor)) fail("Sign in to collaborate.", 401);
    if (!social.access.allowed(actor, "collaboration"))
      fail("Collaboration unavailable.", 403);
    const p = project(id);
    if (!p) fail("Choose a public project with a signed-in creator.", 404);
    const mine = actor === p.owner,
      board = read(id),
      op = body.op;
    const field = (k, max, optional = false) => {
      const v = body[k] ?? "";
      if (typeof v !== "string" || v.length > max || (!optional && !v.trim()))
        fail("Check " + k + " (up to " + max + " characters).");
      return v.trim();
    };
    const requireState = (ok) => {
      if (!ok) fail("This opportunity has changed. Refresh the board.", 409);
    };
    const deny = () => fail("You do not have permission for this action.", 403);
    const notify = (recipient, text) =>
      social.notify(
        recipient,
        id,
        "Collaboration · " + text + " · " + p.title,
        actor,
      );
    const finish = (extra = {}) => {
      const json = JSON.stringify(board);
      if (Buffer.byteLength(json) > 1500000) fail("This board is full.", 409);
      run(
        "INSERT INTO boards VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
        id,
        json,
      );
      if (op === "create") social.access.track("briefs", actor);
      if (op === "apply") social.access.track("applications", actor);
      if (op === "submit") social.access.track("submissions", actor);
      if (op === "review" && body.decision === "accepted")
        social.access.response(id, p.owner, t.assignee, "accepted");
      return { ok: true, ...extra };
    };
    if (!["apply", "withdraw", "submit"].includes(op) && !mine) deny();
    if (op === "settings") {
      if (typeof body.enabled !== "boolean")
        fail("Choose whether to accept applications.");
      board.enabled = body.enabled;
      return finish();
    }
    if (op === "create") {
      requireState(board.enabled && board.tasks.length < 100);
      const task = randomUUID();
      board.tasks.unshift({
        task,
        title: field("title", 90),
        role: field("role", 50),
        objective: field("objective", 1000),
        criteria: field("criteria", 1000),
        constraints: field("constraints", 600, true),
        status: "open",
        applications: [],
        versions: [],
      });
      return finish({ task });
    }
    const t = board.tasks.find((t) => t.task === body.task);
    if (!t) fail("Opportunity unavailable.", 404);
    const tell = (to, text) => notify(to, text + " · " + t.title);
    const own = t.applications.find((a) => a.owner === actor);
    const clearPending = () => {
      for (const a of t.applications)
        if (a.state === "pending") {
          a.state = "declined";
          tell(a.owner, "Opportunity closed to applications");
        }
    };
    if (op === "apply") {
      if (mine) deny();
      requireState(
        board.enabled &&
          t.status === "open" &&
          !own &&
          t.applications.length < 100,
      );
      t.applications.push({
        request: randomUUID(),
        owner: actor,
        message: field("message", 600),
        state: "pending",
      });
      tell(p.owner, "@" + handle(actor) + " would like to help");
    } else if (op === "withdraw") {
      requireState(
        own?.state === "pending" ||
          (own?.state === "approved" && t.status === "working"),
      );
      if (own.state === "approved") {
        delete t.assignee;
        t.status = "open";
      }
      own.state = "withdrawn";
      tell(p.owner, "@" + handle(actor) + " withdrew");
    } else if (op === "approve" || op === "decline") {
      const a = t.applications.find((a) => a.request === body.request);
      requireState(t.status === "open" && a?.state === "pending");
      a.state = op === "approve" ? "approved" : "declined";
      if (op === "approve") {
        t.assignee = a.owner;
        t.status = "working";
        clearPending();
      }
      tell(a.owner, "Application " + a.state);
    } else if (op === "close") {
      requireState(["open", "working", "changes"].includes(t.status));
      clearPending();
      t.status = "closed";
      if (t.assignee) {
        t.applications.find((a) => a.owner === t.assignee).state = "closed";
        tell(t.assignee, "Opportunity closed");
      }
    } else if (op === "submit") {
      if (actor !== t.assignee) deny();
      requireState(["working", "changes"].includes(t.status));
      const link = (k) => {
        const raw = field(k, 2048, k === "pullRequest");
        if (!raw) return "";
        let url;
        try {
          url = new URL(raw);
        } catch {
          fail("Enter a valid HTTPS link.");
        }
        if (
          url.protocol !== "https:" ||
          url.username ||
          url.password ||
          url.href.length > 2048
        )
          fail("Use an HTTPS link without credentials.");
        return url.href;
      };
      const version = randomUUID();
      t.versions.push({
        version,
        preview: link("preview"),
        pullRequest: link("pullRequest"),
        summary: field("summary", 1200),
        submitted: Date.now(),
      });
      t.status = "review";
      tell(p.owner, "Preview ready for review");
      return finish({ version });
    } else if (op === "review") {
      const v = t.versions.at(-1),
        decision = body.decision;
      requireState(t.status === "review" && v?.version === body.version);
      if (!["changes", "accepted", "declined"].includes(decision))
        fail("Choose a review decision.");
      v.review = {
        decision,
        note: field("note", 1000, decision === "accepted"),
        reviewed: Date.now(),
      };
      t.status = decision;
      if (decision !== "changes")
        t.applications.find((a) => a.owner === t.assignee).state = decision;
      tell(
        t.assignee,
        decision === "changes"
          ? "Changes requested"
          : "Contribution " + decision,
      );
    } else fail("Unknown collaboration action.");
    return finish();
  }
  function opportunities(page) {
    const rows = sql(
      `SELECT b.id,json_extract(p.data,'$.title') project,c.handle creator,t.value
 FROM boards b JOIN projects p ON p.id=b.id JOIN creators c ON c.owner=p.owner,
 json_each(b.data,'$.tasks') t
 WHERE json_extract(p.data,'$.visibility')='public' AND json_extract(b.data,'$.enabled')=1 AND json_extract(t.value,'$.status')='open'
 ORDER BY b.rowid DESC,t.key LIMIT 51 OFFSET ?`,
      (page - 1) * 50,
    );
    return {
      opportunities: rows.slice(0, 50).map(({ value, ...project }) => ({
        ...project,
        ...brief(JSON.parse(value)),
      })),
      nextPage: rows.length > 50 ? page + 1 : null,
    };
  }
  return { view, summary, mutate, opportunities };
}
