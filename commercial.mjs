import { createHash } from "node:crypto";

const day = 86400000;
const hash = (text) => createHash("sha256").update(text).digest("hex");
const isMember = (id) => /^(github|member):/.test(id);
const number = (value, fallback) =>
  value != null && value !== "" && Number.isFinite(+value) && +value >= 0
    ? +value
    : fallback;

export function commercial(db, env = process.env, now = Date.now) {
  const early = env.EARLY_ACCESS !== "false";
  const admins = new Set(
    (env.ADMIN_OWNERS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(isMember),
  );
  const cap = (key, n) => Math.floor(number(env[key], n));
  const limits = {
    capture: [cap("CAPTURES_PER_MINUTE", 4), 60000],
    ideas: [cap("IDEAS_PER_HOUR", 5), 3600000, cap("IDEAS_PER_DAY_TOTAL", 40)],
    summary: [
      cap("SUMMARIES_PER_HOUR", 5),
      3600000,
      cap("SUMMARIES_PER_DAY_TOTAL", 50),
    ],
    email: [cap("EMAILS_PER_HOUR_TOTAL", 100), 3600000],
  };
  const features = {
    capture: true,
    ideas: true,
    summary: true,
    agents: true,
    collaboration: true,
    exchange: true,
    remix: true,
  };
  const plans = new Map([["free", features]]);
  const model = env.OPENAI_MODEL || "gpt-4.1-mini";
  const standard = model === "gpt-4.1-mini";
  const rates = {
    model,
    input: number(env.INPUT_USD_PER_MILLION, standard ? 0.4 : null),
    cached: number(env.CACHED_USD_PER_MILLION, standard ? 0.1 : null),
    output: number(env.OUTPUT_USD_PER_MILLION, standard ? 1.6 : null),
    email: number(env.EMAIL_USD_PER_THOUSAND, 0.1),
  };
  db.exec(`
    CREATE TABLE IF NOT EXISTS memberships(owner TEXT PRIMARY KEY,plan TEXT NOT NULL DEFAULT 'free',founding INTEGER NOT NULL,joined INTEGER);
    CREATE TABLE IF NOT EXISTS activity(day INTEGER,actor TEXT,event TEXT,n INTEGER NOT NULL,PRIMARY KEY(day,actor,event)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS allowances(feature TEXT,actor TEXT,start INTEGER,n INTEGER,PRIMARY KEY(feature,actor,start)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS launches(project TEXT PRIMARY KEY,started INTEGER NOT NULL,responded INTEGER);
    CREATE INDEX IF NOT EXISTS launchTime ON launches(started);
    CREATE TABLE IF NOT EXISTS projectTraffic(id TEXT, day INTEGER, visits INTEGER DEFAULT 0, opens INTEGER DEFAULT 0, PRIMARY KEY(id,day)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS followups(project TEXT,day INTEGER,seen INTEGER DEFAULT 0,edited INTEGER DEFAULT 0,build INTEGER DEFAULT 0,PRIMARY KEY(project,day)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS measurement(started INTEGER PRIMARY KEY);
  `);
  const exec = (q, ...args) => db.prepare(q).run(...args);
  const one = (q, ...args) => db.prepare(q).get(...args);
  const all = (q, ...args) => db.prepare(q).all(...args);
  if (!one("SELECT started FROM measurement"))
    exec("INSERT INTO measurement VALUES(?)", now());
  exec(
    "INSERT OR IGNORE INTO memberships(owner,founding) SELECT owner,? FROM creators",
    +early,
  );
  function membership(owner) {
    const row =
      owner &&
      one("SELECT plan,founding FROM memberships WHERE owner=?", owner);
    const plan = row?.plan || "free";
    return {
      plan,
      founding: !!row?.founding,
      admin: admins.has(owner),
      entitlements: plans.get(plan) || features,
    };
  }
  function allowed(owner, feature) {
    return membership(owner).entitlements[feature] === true;
  }
  const bucket = () => Math.floor(now() / day);
  let cleaned = -1;
  function clean() {
    if (cleaned === bucket()) return;
    exec("DELETE FROM projectTraffic WHERE day<?", bucket() - 29);
    exec("DELETE FROM followups WHERE day<?", bucket() - 89);
    exec("DELETE FROM activity WHERE day<?", bucket() - 89);
    exec("DELETE FROM launches WHERE started<?", (bucket() - 89) * day);
    exec("DELETE FROM allowances WHERE start<?", now() - day);
    cleaned = bucket();
  }
  clean();
  function track(event, owner, n = 1) {
    clean();
    const actor = isMember(owner) ? hash(owner) : "";
    exec(
      "INSERT INTO activity VALUES(?,?,?,?) ON CONFLICT(day,actor,event) DO UPDATE SET n=n+excluded.n",
      bucket(),
      actor,
      event,
      n,
    );
  }
  function register(owner) {
    if (
      exec(
        "INSERT OR IGNORE INTO memberships(owner,founding,joined) VALUES(?,?,?)",
        owner,
        +early,
        now(),
      ).changes
    )
      track("joined", owner);
    track("login", owner);
  }
  function launch(id, owner, project) {
    if (project.sample) return;
    exec("INSERT INTO launches(project,started) VALUES(?,?)", id, now());
    track("published", owner);
    if (project.remix) track("remixed", owner);
  }
  // One row per project and feedback day. No visitor IDs or feedback contents.
  function feedback(id, owner, actor) {
    if (owner === actor || owner === "seed") return;
    clean();
    exec(
      "INSERT OR IGNORE INTO followups(project,day) VALUES(?,?)",
      id,
      bucket(),
    );
  }
  function followUp(id, action) {
    clean();
    if (action === "visit")
      exec("UPDATE followups SET seen=1 WHERE project=? AND seen=0", id);
    else if (action === "edit" || action === "build")
      exec(
        "UPDATE followups SET edited=1,build=max(build,?) WHERE project=?",
        +(action === "build"),
        id,
      );
  }
  function response(id, owner, actor, event) {
    if (owner === actor || owner === "seed") return;
    if (event === "comments" || event === "reports") feedback(id, owner, actor);
    track(event, actor);
    exec(
      "UPDATE launches SET responded=? WHERE project=? AND responded IS NULL AND started<=? AND started>?",
      now(),
      id,
      now(),
      now() - 7 * day,
    );
  }
  // Synchronous reservation before any provider I/O. Failed attempts also consume quota.
  function reserve(feature, owner, throttled = false) {
    clean();
    const [max, period, total] = limits[feature];
    const keys = [[feature === "email" ? "all" : hash(owner), period, max]];
    if (total !== undefined) keys.push(["all", day, total]);
    const windows = keys.map(([actor, ms, limit]) => ({
      actor,
      start: Math.floor(now() / ms) * ms,
      limit,
    }));
    if (
      throttled ||
      (feature !== "email" && !allowed(owner, feature)) ||
      windows.some(
        (w) =>
          (one(
            "SELECT n FROM allowances WHERE feature=? AND actor=? AND start=?",
            feature,
            w.actor,
            w.start,
          )?.n || 0) >= w.limit,
      )
    ) {
      track(feature + "Blocked", owner);
      return false;
    }
    for (const w of windows)
      exec(
        "INSERT INTO allowances VALUES(?,?,?,1) ON CONFLICT(feature,actor,start) DO UPDATE SET n=n+1",
        feature,
        w.actor,
        w.start,
      );
    track(feature + "Attempts", owner);
    return true;
  }
  function tokens(owner, usage) {
    if (
      !usage ||
      !Number.isFinite(usage.input_tokens) ||
      !Number.isFinite(usage.output_tokens)
    )
      return track("unpriced", owner);
    const cached = Math.min(
      usage.input_tokens,
      usage.input_tokens_details?.cached_tokens || 0,
    );
    const input = usage.input_tokens - cached,
      output = usage.output_tokens;
    track("input", owner, input);
    track("cached", owner, cached);
    track("output", owner, output);
    if (
      rates.input === null ||
      rates.output === null ||
      (cached && rates.cached === null)
    )
      return track("unpriced", owner);
    track(
      "aiNanoUSD",
      owner,
      Math.round(
        (input * rates.input + cached * rates.cached + output * rates.output) *
          1000,
      ),
    );
  }
  function success(feature, owner) {
    track(feature, owner);
    if (feature === "email")
      track("emailNanoUSD", owner, Math.round(rates.email * 1e6));
  }
  function dashboard(days) {
    if (![7, 30, 90].includes(days)) throw Error();
    clean();
    const start = bucket() - days + 1;
    const rows = all(
      "SELECT day,event,sum(n) n FROM activity WHERE day>=? GROUP BY day,event ORDER BY day",
      start,
    );
    const totals = {};
    for (const r of rows) totals[r.event] = (totals[r.event] || 0) + r.n;
    const counts = one(
      `SELECT count(*) members,coalesce(sum(founding),0) founders FROM memberships`,
    );
    const projects = one(
      `SELECT count(*) projects,coalesce(sum(json_extract(data,'$.visibility')='public'),0) listed FROM projects WHERE owner!='seed'`,
    );
    const active = one(
      "SELECT count(distinct actor) n FROM activity WHERE day>=? AND actor<>''",
      start,
    ).n;
    // Always include a completed week even when the activity selector is seven days.
    const cohortStart = days === 7 ? now() - 14 * day : start * day;
    const cohort = one(
      `SELECT count(*) launched,count(CASE WHEN started<=? THEN 1 END) mature,count(CASE WHEN started<=? THEN responded END) reached,count(responded) responded FROM launches WHERE started>=?`,
      now() - 7 * day,
      now() - 7 * day,
      cohortStart,
    );
    return {
      days,
      cohortStart,
      asOf: now(),
      since: one("SELECT started FROM measurement").started,
      early,
      limits,
      rates,
      totals,
      rows,
      active,
      cohort: { ...cohort },
      followups: {
        ...one(
          `SELECT count(distinct project) received,
       count(distinct case when seen then project end) seen,
       count(distinct case when edited then project end) edited,
       count(distinct case when build then project end) build
       FROM followups WHERE day>=?`,
          start,
        ),
      },
      ...counts,
      ...projects,
      bytes:
        one("PRAGMA page_count").page_count * one("PRAGMA page_size").page_size,
    };
  }
  return {
    early,
    limits,
    membership,
    allowed,
    track,
    register,
    launch,
    response,
    feedback,
    followUp,
    reserve,
    tokens,
    success,
    dashboard,
  };
}
