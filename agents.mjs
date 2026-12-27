import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
const digest = (value) => createHash("sha256").update(value).digest("hex");
const scopes = [
  "collaboration:recommend",
  "release:prepare",
  "source:stage",
  "projects:write",
  "tests:request",
  "feedback:read",
  "summary:read",
  "collaboration:read",
  "collaboration:contribute",
  "collaboration:manage",
];
const categories = [
  "Productivity",
  "Design",
  "Developer tools",
  "Music",
  "Games",
  "Other",
];
export function agents({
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
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS agentKeys(
 id TEXT PRIMARY KEY,owner TEXT NOT NULL,label TEXT,hash TEXT UNIQUE,permissions TEXT,remaining INTEGER CHECK(remaining>=0),expires INTEGER);
 CREATE TABLE IF NOT EXISTS receipts(keyId TEXT,ref TEXT,signature TEXT,response TEXT,PRIMARY KEY(keyId,ref));`);
  db.exec(`CREATE TRIGGER IF NOT EXISTS expireTeamKey AFTER DELETE ON maintainers BEGIN
 DELETE FROM agentKeys WHERE id IN (SELECT keyId FROM teamKeys WHERE grantId=old.grantId);
 END;
 CREATE TRIGGER IF NOT EXISTS deleteKeyScope AFTER DELETE ON agentKeys BEGIN
 DELETE FROM teamKeys WHERE keyId=old.id;
 DELETE FROM receipts WHERE keyId=old.id;
 END;`);
  // Pairing grants no access until the creator confirms the code in their
  // signed-in browser. Only the requesting client can redeem the grant.
  const pending = new Map();
  function pair({ owner, body, client, base, send }) {
    const { action, id } = body;
    const now = Date.now();
    for (const [key, r] of pending) if (r.expires <= now) pending.delete(key);
    const missing = () =>
      send(
        {
          error:
            "Connection expired or unavailable. Ask your agent to start again.",
        },
        404,
      );
    if (action === "startAgent") {
      if (pending.size >= 400 || limited("pair:" + client, 15, 3600000))
        return send({ error: "Please retry later." }, 429);
      if (
        typeof body.handle !== "string" ||
        body.handle.length > 70 ||
        typeof body.label !== "string" ||
        !body.label.trim() ||
        body.label.length > 50
      )
        return send(
          { error: "Provide your public handle and agent name." },
          400,
        );
      const account = sql(
        "SELECT owner FROM creators WHERE handle=? COLLATE NOCASE",
        body.handle,
      )[0];
      if (!account)
        return send({ error: "Check your Made So Far handle." }, 404);
      const id = randomUUID(),
        ticket = randomBytes(32).toString("base64url"),
        code = String(randomInt(10000000, 100000000));
      const grant =
        typeof body.project === "string" &&
        social.team.membership(body.project, account.owner);
      if (body.project !== undefined && !grant)
        return send({ error: "Choose a project you maintain." }, 403);
      pending.set(id, {
        grant,
        owner: account.owner,
        label: body.label.trim(),
        hash: digest(ticket),
        code,
        tries: 5,
        expires: now + 600000,
      });
      return send(
        { id, ticket, code, url: base + "/agents?connect=" + id },
        201,
      );
    }
    const r = pending.get(id);
    if (!r) return missing();
    if (action === "finishAgent") {
      if (typeof body.ticket !== "string" || digest(body.ticket) !== r.hash)
        return missing();
      if (!r.permissions)
        return send(
          { error: "Waiting for your approval in Made So Far." },
          409,
        );
      pending.delete(id);
      return manage({
        owner: r.owner,
        body: { label: r.label, permissions: r.permissions },
        grant: r.grant,
        send,
      });
    }
    if (!owner || r.owner !== owner)
      return send(
        { error: "Sign in with the account that requested this connection." },
        403,
      );
    if (r.permissions)
      return send({ error: "Already approved. Return to your agent." }, 409);
    if (action === "viewAgent")
      return send({
        label: r.label,
        expires: r.expires,
        project: r.grant
          ? sql(
              "SELECT id,json_extract(data,'$.title') title FROM projects WHERE id=?",
              r.grant.id,
            )[0]
          : undefined,
      });
    if (body.mode === "cancel") {
      pending.delete(id);
      return send({ cancelled: true });
    }
    if (!["read", "manage"].includes(body.mode) || body.code !== r.code) {
      if (--r.tries === 0) pending.delete(id);
      return send(
        { error: "Check the eight digits shown by your agent." },
        400,
      );
    }
    r.permissions = ["collaboration:read"];
    if (body.recommend === true) r.permissions.push("collaboration:recommend");
    if (!r.grant && body.prepare === true)
      r.permissions.push("release:prepare", "source:stage");
    if (body.mode === "manage") r.permissions.push("collaboration:manage");
    return send({ approved: true });
  }
  function manage({ owner, body, send, grant }) {
    if (!owner) return send({ error: "Sign in." }, 401);
    const keys = sql(
      "SELECT id,label,permissions,remaining,expires FROM agentKeys WHERE owner=? AND expires>? ORDER BY rowid DESC",
      owner,
      Date.now(),
    );
    if (body.action === "listKeys")
      return send({
        keys: keys.map((k) => ({
          ...k,
          project: sql("SELECT id FROM teamKeys WHERE keyId=?", k.id)[0]?.id,
          permissions: JSON.parse(k.permissions),
        })),
      });
    if (body.action === "enableRelease") {
      const k = keys.find((k) => k.id === body.keyId);
      if (
        !k ||
        body.confirm !== true ||
        sql("select 1 from teamKeys where keyId=?", k.id).length
      )
        return send({ error: "Choose an active personal connection." }, 403);
      const grants = JSON.parse(k.permissions);
      if (!grants.includes("collaboration:read"))
        return send({ error: "Use a personal collaboration connection." }, 403);
      const next = [...new Set([...grants, "release:prepare", "source:stage"])];
      run(
        "update agentKeys set permissions=? where owner=? and id=?",
        JSON.stringify(next),
        owner,
        k.id,
      );
      return send({ permissions: next });
    }
    if (body.action === "revokeKey") {
      if (!keys.some((k) => k.id === body.keyId)) return send({}, 404);
      social.atomic(() => {
        run("DELETE FROM agentKeys WHERE owner=? AND id=?", owner, body.keyId);
        run("DELETE FROM receipts WHERE keyId=?", body.keyId);
      });
      return send({ ok: true });
    }
    const { permissions, label, budget = 0 } = body;
    if (keys.length >= 10)
      return send(
        { error: "Revoke an existing key first (10 active keys maximum)." },
        409,
      );
    if (
      typeof label !== "string" ||
      !label.trim() ||
      label.length > 60 ||
      !Array.isArray(permissions) ||
      !permissions.length ||
      permissions.length > scopes.length ||
      !permissions.every((p) => scopes.includes(p)) ||
      !Number.isInteger(budget) ||
      budget < 0 ||
      budget > 100 ||
      permissions.includes("tests:request") !== budget > 0
    )
      return send(
        {
          error:
            "Choose permissions and set a limit of 1–100 credits if requesting tests.",
        },
        400,
      );
    if (
      grant &&
      social.team.membership(grant.id, owner)?.grantId !== grant.grantId
    )
      return send({ error: "Maintainer access expired." }, 403);
    const secret = "vr_" + randomBytes(32).toString("base64url"),
      id = randomUUID(),
      expires = Date.now() + 90 * 86400000;
    social.atomic(() => {
      run("DELETE FROM agentKeys WHERE expires<=?", Date.now());
      run("DELETE FROM receipts WHERE keyId NOT IN (SELECT id FROM agentKeys)");
      run(
        "INSERT INTO agentKeys VALUES(?,?,?,?,?,?,?)",
        id,
        owner,
        label.trim(),
        digest(secret),
        JSON.stringify(permissions),
        budget,
        expires,
      );
      if (grant)
        run("INSERT INTO teamKeys VALUES(?,?,?)", id, grant.id, grant.grantId);
    });
    return send({ id, secret, expires }, 201);
  }
  async function api({ req, path, url, send, base, client }) {
    if (limited("agent:" + client, 90))
      return send({ error: "Slow down and retry in one minute." }, 429);
    const secret = req.headers.authorization?.match(
      /^Bearer (vr_[\w-]{43})$/,
    )?.[1];
    if (!secret) return send({ error: "Bearer key required." }, 401);
    let body = {};
    const method = req.method;
    const binary =
      path === "/api/v1/snapshots" &&
      method === "POST" &&
      req.headers["content-type"] === "application/zip";
    if (!binary && (method === "POST" || method === "PATCH")) {
      if (req.headers["content-type"]?.split(";")[0] !== "application/json")
        return send({ error: "Use application/json." }, 415);
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        if (
          (size += chunk.length) >
          (path === "/api/v1/snapshots"
            ? 2050000
            : path.endsWith("/collaboration")
              ? 600000
              : 16384)
        )
          return send({ error: "Payload too large." }, 413);
        chunks.push(chunk);
      }
      body = JSON.parse(Buffer.concat(chunks));
      if (!body || Array.isArray(body) || typeof body !== "object")
        throw Error();
    }
    const key = sql(
      "SELECT * FROM agentKeys WHERE hash=? AND expires>?",
      digest(secret),
      Date.now(),
    )[0];
    if (!key) return send({ error: "Invalid or expired key." }, 401);
    const { owner } = key,
      permissions = JSON.parse(key.permissions);
    const scopeRow = sql("SELECT * FROM teamKeys WHERE keyId=?", key.id)[0];
    if (
      scopeRow &&
      social.team.membership(scopeRow.id, owner)?.grantId !== scopeRow.grantId
    )
      return send({}, 403);
    const bound = scopeRow?.id;
    if (
      bound &&
      ![
        "/api/v1/collaboration",
        "/api/v1/reviews",
        "/api/v1/projects/" + bound + "/collaboration",
      ].includes(path)
    )
      return send(
        { error: "This agent is limited to one project’s collaboration." },
        403,
      );
    if (!social.access.allowed(owner, "agents")) return send({}, 403);
    social.access.track("agentCalls", owner);
    const releasePath = path.match(
      /^\/api\/v1\/projects\/([a-f0-9-]{36})\/releases$/,
    );
    if (releasePath) {
      const projectId = releasePath[1];
      if (method === "GET" && url.searchParams.has("preflight")) {
        if (!permissions.includes("collaboration:read"))
          return send(
            { error: "Connect for collaboration review first." },
            403,
          );
        const missing = ["release:prepare", "source:stage"].filter(
          (x) => !permissions.includes(x),
        );
        const data = releases.read(projectId, owner);
        const draft = data.releases.find((r) => !r.live);
        return send({
          id: projectId,
          title: data.title,
          base: data.base,
          provider: data.source?.provider,
          drift: data.drift,
          pendingReviews: reviews
            .inbox(owner, projectId)
            .map((v) => ({ version: v.version, url: v.url })),
          accepted: data.items
            .filter((x) => x.state !== "live")
            .map(({ version, title, state, originalBase, files }) => ({
              version,
              title,
              state,
              originalBase,
              files,
            })),
          draft: draft?.release,
          missing,
          ready: !missing.length,
          upgradeUrl: missing.length
            ? base + "/agents#release-" + key.id
            : undefined,
          reviewUrl: base + "/p/" + projectId + "/releases",
          requirements: data.source?.readiness || null,
        });
      }
      if (
        !permissions.includes("collaboration:read") ||
        !permissions.includes("release:prepare")
      )
        return send(
          { error: "Connect with Also prepare releases enabled." },
          403,
        );
      if (method === "GET") {
        const data = releases.read(projectId, owner);
        data.releases = data.releases.map(
          ({ upload, files, warnings, evidence, report, ...info }) => ({
            ...info,
            reportStamp: report?.stamp || "",
            deployedRevision: report?.deployedRevision,
          }),
        );
        return send(data);
      }
      if (
        method !== "POST" ||
        (body.op === "stage" && !permissions.includes("source:stage")) ||
        !["draft", "stage", "integration", "report"].includes(body.op)
      )
        return send(
          {
            error:
              "Only release preparation is available to authorized agents.",
          },
          403,
        );
      return send(
        social.atomic(() =>
          releases.handle(owner, { ...body, id: projectId }, key.label),
        ),
      );
    }
    if (path === "/api/v1/collaboration" && method === "GET") {
      if (!permissions.includes("collaboration:read"))
        return send({ error: "Requires collaboration:read" }, 403);
      const projects = (
        bound
          ? sql(
              "SELECT id,json_extract(data,'$.title') title FROM projects WHERE id=?",
              bound,
            )
          : sql(
              "SELECT id,json_extract(data,'$.title') title FROM projects WHERE owner=? AND json_extract(data,'$.visibility')='public' ORDER BY rowid DESC",
              owner,
            )
      ).flatMap(({ id, title }) => {
        const board = boards.view(id, owner, null, !!bound);
        if (!board) return [];
        const attention = board.tasks.flatMap((t) => {
          const requests = t.applications
            .filter((a) => a.state === "pending")
            .map((a) => a.request);
          if (!requests.length && t.status !== "review") return [];
          return [
            {
              task: t.task,
              title: t.title,
              requests,
              version:
                t.status === "review" ? t.versions.at(-1).version : undefined,
            },
          ];
        });
        return [
          {
            id,
            title,
            enabled: board.enabled,
            instant: board.instant,
            attention,
          },
        ];
      });
      return send({
        handle: social.account(owner).handle,
        permissions,
        expires: key.expires,
        projects,
      });
    }
    if (path === "/api/v1/revisions" && method === "GET") {
      if (bound || !permissions.includes("collaboration:read"))
        return send({}, 403);
      return send({ revisions: reviews.revisions(owner) });
    }
    if (path === "/api/v1/reviews" && method === "GET") {
      if (!permissions.includes("collaboration:read"))
        return send({ error: "Requires collaboration:read" }, 403);
      return send({
        reviews: bound
          ? reviews.delegated(owner, bound, null)
          : reviews.inbox(owner, url.searchParams.get("project")),
      });
    }
    if (path === "/api/v1/snapshots" && method === "POST") {
      if (
        !permissions.includes("source:stage") &&
        !permissions.includes("projects:write")
      )
        return send({ error: "Requires source:stage" }, 403);
      return send(await uploads.stage(owner, binary ? req : body.archive), 201);
    }
    if (path === "/api/v1/repositories/inspect" && method === "POST") {
      if (!permissions.includes("projects:write"))
        return send({ error: "Requires projects:write" }, 403);
      return send(await source.inspect(body.repository, owner));
    }
    const match = path.match(
      /^\/api\/v1\/projects(?:\/([a-f0-9-]{36})(?:\/(tests|feedback|summary|collaboration))?)?$/,
    );
    const missing = () =>
      send({ error: "Project or endpoint not found." }, 404);
    if (!match) return missing();
    const [, id, resource] = match;
    const collab = resource === "collaboration";
    const scope = collab
      ? method === "GET"
        ? "collaboration:read"
        : body.op === "recommend" &&
            !permissions.includes("collaboration:manage")
          ? "collaboration:recommend"
          : [
                "submit",
                "apply",
                "withdraw",
                "propose",
                "start",
                "prototype",
              ].includes(body.op)
            ? "collaboration:contribute"
            : "collaboration:manage"
      : resource === "tests"
        ? "tests:request"
        : resource === "feedback"
          ? "feedback:read"
          : resource === "summary"
            ? "summary:read"
            : "projects:write";
    if (
      method !==
      ((collab && method === "GET") ||
      resource === "feedback" ||
      resource === "summary"
        ? "GET"
        : resource || !id
          ? "POST"
          : "PATCH")
    )
      return send({ error: "Method not supported." }, 405);
    if (!permissions.includes(scope))
      return send({ error: "Requires " + scope }, 403);
    if (collab && method === "GET") {
      const data = url.searchParams.has("version")
        ? boards.download(id, owner, url.searchParams.get("version"), !!bound)
        : boards.view(id, owner, null, !!bound);
      return data ? send(data) : missing();
    }
    const row =
      id &&
      !collab &&
      sql("SELECT data FROM projects WHERE owner=? AND id=?", owner, id)[0];
    if (id && !collab && !row) return missing();
    if (resource === "summary")
      return summary({ id, owner, client, send, structured: true });
    if (resource === "feedback") {
      const page = Number(url.searchParams.get("page") ?? 1);
      if (!Number.isSafeInteger(page) || page < 1 || page > 1000000)
        throw Error();
      const read = (table) =>
        sql(
          "SELECT data FROM " +
            table +
            " WHERE id=? ORDER BY rowid DESC LIMIT 51 OFFSET ?",
          id,
          50 * (page - 1),
        ).map((x) => JSON.parse(x.data));
      const comments = read("comments"),
        reports = read("reports");
      return send({
        id,
        page,
        nextPage: comments.length > 50 || reports.length > 50 ? page + 1 : null,
        comments: comments
          .slice(0, 50)
          .map(({ message, type }) => ({ message, type })),
        reports: reports
          .slice(0, 50)
          .map(({ task, notes, outcome, seconds, submitted }) => ({
            task,
            notes,
            outcome,
            seconds,
            submitted,
          })),
      });
    }
    const ref = req.headers["idempotency-key"];
    if (ref !== undefined && !/^[\w.-]{1,100}$/.test(ref)) throw Error();
    const signature = digest(JSON.stringify([method, path, body]));
    if (ref) {
      const receipt = sql(
        "SELECT * FROM receipts WHERE keyId=? AND ref=?",
        key.id,
        ref,
      )[0];
      if (receipt)
        return receipt.signature === signature
          ? send(JSON.parse(receipt.response))
          : send({ error: "Key reused with different input." }, 409);
    }
    if (limited("agent-write:" + owner, 12))
      return send({ error: "Write limit reached. Retry in a minute." }, 429);
    function commit(fn) {
      const result = social.atomic(() => {
        const response = fn();
        if (ref)
          run(
            "INSERT INTO receipts VALUES(?,?,?,?)",
            key.id,
            ref,
            signature,
            JSON.stringify(response),
          );
        return response;
      });
      return send(result, id ? 200 : 201);
    }
    if (resource === "collaboration")
      return commit(() =>
        boards.mutate(id, owner, body, false, !!bound, key.label),
      );
    const project = row
      ? JSON.parse(row.data)
      : {
          category: "Other",
          visibility: "unlisted",
          description: "",
          question: "",
          name: social.account(owner).handle,
          cover: "",
          demo: false,
        };
    if (resource === "tests") {
      const n = body.count;
      if (
        !Number.isInteger(n) ||
        n < 1 ||
        n > 3 ||
        Object.keys(body).length !== 1
      )
        return send({ error: "Use count 1–3." }, 400);
      if (!project.question || project.visibility !== "public")
        return send({ error: "Set a public test task first." }, 422);
      if (key.remaining < n || social.account(owner).credits < n)
        return send(
          { error: "Insufficient key budget or account credits." },
          409,
        );
      return commit(() => {
        run("UPDATE agentKeys SET remaining=remaining-? WHERE id=?", n, key.id);
        social.reserve(owner, id, n);
        return {
          id,
          requested: n,
          open: social.slots(id),
          remaining: key.remaining - n,
        };
      });
    }
    source.apply(project, body, row ? JSON.parse(row.data) : null, owner);
    const lengths = {
      url: 2048,
      title: 70,
      description: 220,
      category: 30,
      question: 200,
      visibility: 10,
    };
    if (!Object.keys(body).length) throw Error();
    for (const [k, v] of Object.entries(body)) {
      if (
        [
          "source",
          "kind",
          "development",
          "demoInfo",
          "remix",
          "components",
        ].includes(k)
      )
        continue;
      if (
        !Object.hasOwn(lengths, k) ||
        typeof v !== "string" ||
        v.trim().length > lengths[k]
      )
        return send({ error: "Invalid project field: " + k }, 400);
      project[k] = v.trim();
    }
    if (
      !project.title ||
      !project.url ||
      !categories.includes(project.category) ||
      !["public", "unlisted"].includes(project.visibility)
    )
      return send(
        { error: "Supply title, HTTPS URL and valid category and visibility." },
        400,
      );
    const link = new URL(project.url);
    if (
      link.protocol !== "https:" ||
      link.username ||
      link.password ||
      link.href.length > 2048
    )
      throw Error();
    project.url = link.href;
    const projectId = id || randomUUID();
    return commit(() => {
      save(projectId, owner, row, project);
      if (!row) social.access.track("agentPublished", owner);
      return {
        id: projectId,
        showcase: base + "/p/" + projectId,
        visibility: project.visibility,
      };
    });
  }
  return { manage, api, pair };
}
