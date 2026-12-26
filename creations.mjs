const limits = {
  stack: 160,
  requirements: 400,
  install: 500,
  start: 500,
  test: 500,
  environment: 400,
  services: 400,
  sampleData: 400,
  limitations: 500,
};
function fail(message, status = 400) {
  throw Object.assign(Error(message), { sourceStatus: status });
}
function text(value, max) {
  if (value == null) return "";
  if (typeof value !== "string" || value.length > max)
    fail("Check your creation details and field lengths.");
  return value.trim();
}
function guide(input) {
  if (!input) return null;
  if (
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !Object.hasOwn(limits, k))
  )
    fail("Invalid development guide.");
  const result = Object.fromEntries(
    Object.entries(limits).map(([field, max]) => [
      field,
      text(input[field], max),
    ]),
  );
  if (
    result.environment &&
    !/^[A-Za-z_][A-Za-z_0-9]*(?:[\s,]+[A-Za-z_][A-Za-z_0-9]*)*$/.test(
      result.environment,
    )
  )
    fail("List environment variable names only, separated by commas.");
  return Object.values(result).some(Boolean) ? result : null;
}
export function ready(p) {
  return !!(
    p.source &&
    p.development?.stack &&
    p.development.install &&
    p.development.start &&
    p.development.test
  );
}
export function creations({ db, sql, run, social, landingPage }) {
  db.exec(`CREATE TABLE IF NOT EXISTS availability(id TEXT PRIMARY KEY,checked INTEGER,ok INTEGER,failures INTEGER);
 CREATE TABLE IF NOT EXISTS remixPublished(id TEXT PRIMARY KEY);
 CREATE INDEX IF NOT EXISTS parentProject ON projects(json_extract(data,'$.remix.id'));`);
  const lookup = (id) =>
    sql(
      "SELECT owner,json_remove(data,'$.cover') data FROM projects WHERE id=?",
      id,
    )[0];
  function snapshot(id, revision, remix) {
    const row = lookup(id),
      p = row && JSON.parse(row.data);
    if (
      !p ||
      p.visibility !== "public" ||
      p.sample ||
      !p.source?.openSource ||
      (remix && !p.source.remixable) ||
      revision !== p.source.revision
    )
      fail(
        "The original is unavailable or its revision changed. Reopen the project to get the current version.",
        409,
      );
    const { repository, license, licenseUrl } = p.source;
    return {
      id,
      title: p.title,
      creator: social.account(row.owner)?.handle,
      repository,
      ...(p.source.provider === "snapshot"
        ? { archive: p.source.archive }
        : {}),
      revision,
      license,
      licenseUrl,
    };
  }
  function apply(p, body, old, owner) {
    p.development =
      body.development === undefined
        ? (old?.development ?? null)
        : guide(body.development);
    const info = body.demoInfo === undefined ? old?.demoInfo : body.demoInfo;
    if (info != null && (typeof info !== "object" || Array.isArray(info)))
      fail("Check demo information.");
    const url = text(info?.url, 2048),
      access = info?.access || "unknown";
    if (!["unknown", "guest", "account"].includes(access))
      fail("Choose a demo access option.");
    if (url) {
      const u = new URL(url);
      if (u.protocol !== "https:" || u.username || u.password || u.port)
        fail("Provide a public HTTPS demo URL without credentials.");
    }
    const mode = info?.mode ?? (url ? "demo" : "live");
    if (
      !["live", "demo", "external"].includes(mode) ||
      (mode === "demo" && !url) ||
      (mode === "live" && url)
    )
      fail("Choose a testing mode and a matching demo URL.");
    p.demoInfo = {
      mode,
      url: url ? new URL(url).href : "",
      access,
      instructions: text(info?.instructions, 500),
      sampleData: info?.sampleData === true,
    };
    const r = body.remix;
    if (old) {
      if (
        r !== undefined &&
        (!old.remix ||
          r?.id !== old.remix.id ||
          r?.revision !== old.remix.revision)
      )
        fail("The original attribution cannot be replaced.", 409);
      p.remix = old.remix ?? null;
      if (r && p.remix) p.remix = { ...p.remix, changes: text(r.changes, 600) };
    } else if (r != null) {
      if (!owner) fail("Sign in to publish a remix.", 401);
      const parent = snapshot(text(r.id, 36), r.revision, true);
      const ancestors = JSON.parse(lookup(parent.id).data).remix;
      p.remix = {
        ...parent,
        changes: text(r.changes, 600),
        ancestors: ancestors
          ? [
              ...(ancestors.ancestors || []),
              {
                id: ancestors.id,
                title: ancestors.title,
                creator: ancestors.creator,
                revision: ancestors.revision,
              },
            ]
          : [],
      };
    }
    if (p.remix && !p.remix.changes)
      fail("Describe what changed in this remix.");
    if (body.components === undefined) p.components = old?.components || [];
    else {
      if (!Array.isArray(body.components) || body.components.length > 12)
        fail("Choose up to 12 components.");
      p.components = body.components.map(
        (c) =>
          old?.components?.find(
            (x) => x.id === c.id && x.revision === c.revision,
          ) || snapshot(text(c.id, 36), c.revision, false),
      );
      if (new Set(p.components.map((x) => x.id)).size !== p.components.length)
        fail("Remove duplicate components.");
    }
  }
  function saved(id, owner, previous, p) {
    if (p.components?.some((c) => c.id === id))
      fail("A creation cannot depend on itself.");
    if (
      (previous?.demoInfo?.url || previous?.url) !==
        (p.demoInfo?.url || p.url) ||
      p.visibility !== "public"
    )
      run("delete from availability where id=?", id);
    if (
      p.remix &&
      p.visibility === "public" &&
      run("INSERT OR IGNORE INTO remixPublished VALUES(?)", id).changes
    ) {
      const parent = lookup(p.remix.id);
      if (parent && JSON.parse(parent.data).visibility === "public")
        social.notify(
          parent.owner,
          id,
          "@" +
            social.account(owner).handle +
            " remixed " +
            p.remix.title +
            " · " +
            p.title,
          owner,
        );
      return true;
    }
    return false;
  }
  function status(id) {
    const check = sql("select checked,ok from availability where id=?", id)[0];
    return check ? { checked: check.checked, reachable: !!check.ok } : null;
  }
  function children(id) {
    return sql(
      `select p.id,json_extract(p.data,'$.title') title,c.handle creator,json_extract(p.data,'$.remix.changes') changes from projects p left join creators c on c.owner=p.owner where json_extract(p.data,'$.remix.id')=? and json_extract(p.data,'$.visibility')='public' order by p.rowid desc`,
      id,
    );
  }
  function record(id, url, ok) {
    const row = lookup(id),
      p = row && JSON.parse(row.data);
    if (
      !p ||
      p.visibility !== "public" ||
      p.demo ||
      (p.demoInfo?.url || p.url) !== url
    )
      return;
    const count = sql(
      `insert into availability values(?,?,?,?) on conflict(id) do update set checked=excluded.checked,ok=excluded.ok,failures=case when excluded.ok then 0 else failures+1 end returning failures`,
      id,
      Date.now(),
      +ok,
      ok ? 0 : 1,
    )[0].failures;
    if (count === 2)
      social.notify(row.owner, id, "Two demo checks failed · " + p.title, null);
  }
  let busy = false;
  async function checkNext() {
    if (busy) return;
    busy = true;
    try {
      const row = sql(
        `select p.id,coalesce(nullif(json_extract(p.data,'$.demoInfo.url'),''),json_extract(p.data,'$.url')) url from projects p left join availability a on a.id=p.id where p.owner!='seed' and json_extract(p.data,'$.visibility')='public' and coalesce(a.checked,0)<? order by coalesce(a.checked,0) limit 1`,
        Date.now() - 6 * 3600000,
      )[0];
      if (row) {
        const ok = await landingPage(row.url).then(
          () => true,
          () => false,
        );
        record(row.id, row.url, ok);
      }
    } finally {
      busy = false;
    }
  }
  return { apply, saved, status, children, record, checkNext };
}
