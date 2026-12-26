import { ready } from "./creations.mjs";
import { ranker } from "./public/discovery.mjs";
export const kinds = [
  "Application",
  "Component",
  "Template",
  "Integration",
  "Agent skill",
  "Automation",
  "Game",
  "Experiment",
];
const recognized = new Set([
  "MIT",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "0BSD",
  "MPL-2.0",
  "Unlicense",
  "Zlib",
  "BSL-1.0",
  "EPL-2.0",
  "AGPL-3.0",
  "GPL-2.0",
  "GPL-3.0",
  "LGPL-2.1",
  "LGPL-3.0",
  ...["AGPL-3.0", "GPL-2.0", "GPL-3.0", "LGPL-2.1", "LGPL-3.0"].flatMap((v) => [
    v + "-only",
    v + "-or-later",
  ]),
]);
function fail(message, status = 400) {
  throw Object.assign(Error(message), { sourceStatus: status });
}
export function normalizeRepo(value) {
  const match =
    typeof value === "string" &&
    value
      .trim()
      .match(
        /^https:\/\/github\.com\/([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9_.-]{1,104})\/?$/i,
      );
  if (!match)
    fail("Use a public repository URL like https://github.com/owner/project.");
  const repo = match[2].replace(/\.git$/i, "");
  if (!repo || repo === "." || repo === ".." || repo.length > 100)
    fail("Check the GitHub repository name.");
  return "https://github.com/" + match[1] + "/" + repo;
}
async function github(path, accept) {
  try {
    const r = await fetch("https://api.github.com/repos/" + path, {
      headers: { Accept: accept, "User-Agent": "MadeSoFar-public-source" },
      signal: AbortSignal.timeout(9000),
      redirect: "error",
    });
    if ([403, 429].includes(r.status))
      fail("GitHub’s public lookup limit was reached. Try again later.", 429);
    if (r.status >= 500) throw Error();
    return r;
  } catch (err) {
    if (err.sourceStatus) throw err;
    fail(
      "GitHub is unavailable or the repository moved. Check the URL and retry.",
      503,
    );
  }
}
export async function inspectGithub(repository) {
  const path = repository.slice("https://github.com/".length);
  const head = await github(
    path + "/commits/HEAD",
    "application/vnd.github.sha",
  );
  if (!head.ok)
    fail(
      "No public commit found. Check the URL and make sure the repository is public and nonempty.",
      422,
    );
  const revision = (await head.text()).trim();
  if (!/^[a-f0-9]{40}$/.test(revision))
    fail("Could not verify the repository revision.", 502);
  const response = await github(
    path + "/license?ref=" + revision,
    "application/vnd.github+json",
  );
  if (!response.ok && response.status !== 404)
    fail("Could not check the license. Please retry.", 502);
  const data = response.ok ? await response.json() : {};
  const code = data.license?.spdx_id;
  const license =
    typeof code === "string" &&
    /^[A-Za-z0-9.+-]{1,60}$/.test(code) &&
    !["NOASSERTION", "NONE"].includes(code)
      ? code
      : null;
  const licenseUrl = data.path
    ? repository +
      "/blob/" +
      revision +
      "/" +
      data.path.split("/").map(encodeURIComponent).join("/")
    : null;
  return {
    repository,
    revision,
    license,
    licenseUrl,
    openSource: !!licenseUrl && recognized.has(license),
    checkedAt: Date.now(),
  };
}
export function sources({ sql, limited, creation }) {
  const checks = new Map();
  async function inspect(value, owner) {
    const repo = normalizeRepo(value);
    const now = Date.now();
    for (const [k, v] of checks)
      if (now - v.checkedAt > 1800000) checks.delete(k);
    const known = checks.get(repo);
    if (known && now - known.checkedAt < 60000) return known;
    if (
      limited("repo:" + owner, 8, 3600000) ||
      limited("repo:all", 28, 3600000)
    )
      fail("Repository lookup limit reached. Try again later.", 429);
    const result = await inspectGithub(repo);
    checks.set(repo, result);
    return result;
  }
  function apply(project, body, previous, owner) {
    creation.apply(project, body, previous, owner);
    const kind = body.kind ?? previous?.kind ?? "Application";
    if (!kinds.includes(kind)) fail("Choose a valid creation type.");
    project.kind = kind;
    if (body.source === undefined) {
      project.source = previous?.source ?? null;
      return;
    }
    if (body.source === null) {
      project.source = null;
      return;
    }
    const input = body.source;
    if (
      !owner ||
      typeof input !== "object" ||
      input.confirmed !== true ||
      typeof input.remixable !== "boolean"
    )
      fail("Sign in and confirm the public source link.");
    if (typeof input.upload === "string") {
      project.source = {
        upload: input.upload,
        reviewedFixtures: input.reviewedFixtures === true,
        revision: input.revision,
        remixable: input.remixable,
      };
      if (!input.upload) fail("Check your upload.");
      return;
    }
    if (input.provider === "snapshot") {
      const s = previous?.source;
      if (
        s?.provider !== "snapshot" ||
        s.revision !== input.revision ||
        (input.remixable && !s.openSource)
      )
        fail("Reload your project and check its source.", 409);
      project.source = { ...s, remixable: input.remixable };
      return;
    }
    const repository = normalizeRepo(input.repository);
    const current = checks.get(repository);
    const old = previous?.source;
    const checked =
      current?.revision === input.revision &&
      current?.checkedAt > Date.now() - 1800000
        ? current
        : old?.repository === repository && old.revision === input.revision
          ? old
          : null;
    if (!checked)
      fail("Check the repository again before saving this revision.", 409);
    if (input.remixable && !checked.openSource)
      fail("Remixable requires a recognized open-source license.", 422);
    project.source = { ...checked, remixable: input.remixable };
  }
  function publicApi(path, url, base, send, client) {
    const collection = path === "/api/v1/creations";
    const match = path.match(
      /^\/api\/v1\/projects\/([a-f0-9-]{36})\/(manifest|source)$/,
    );
    if (!collection && !match) return false;
    if (limited("source-read:" + client, 90))
      fail("Please retry in a minute.", 429);
    const query = `SELECT p.id,c.handle,json_remove(p.data,'$.cover') data FROM projects p LEFT JOIN creators c ON p.owner=c.owner WHERE json_extract(p.data,'$.visibility')='public' AND p.owner!='seed'`;
    function manifest(row) {
      const { id, handle } = row,
        p = JSON.parse(row.data),
        s = p.source;
      return {
        schemaVersion: 1,
        id,
        title: p.title,
        description: p.description,
        kind: p.kind || "Application",
        category: p.category,
        creator: handle,
        showcase: base + "/p/" + id,
        url: p.url,
        demo: p.demoInfo?.url || p.url,
        demoInfo: p.demoInfo || null,
        availability: creation.status(id),
        development: p.development || null,
        agentReady: ready(p),
        remix: p.remix || null,
        components: p.components || [],
        remixes: creation.children(id),
        task: p.question,
        manifest: base + "/api/v1/projects/" + id + "/manifest",
        source:
          s?.provider === "snapshot"
            ? s
            : s
              ? {
                  ...s,
                  tree: s.repository + "/tree/" + s.revision,
                  archive: s.repository + "/archive/" + s.revision + ".zip",
                  clone: s.repository + ".git",
                }
              : null,
      };
    }
    if (collection) {
      const page = Number(url.searchParams.get("page") ?? 1),
        kind = url.searchParams.get("kind"),
        filter = url.searchParams.get("source");
      if (
        !Number.isSafeInteger(page) ||
        page < 1 ||
        page > 1000000 ||
        (kind && !kinds.includes(kind)) ||
        (filter && !["open", "remixable", "linked"].includes(filter))
      )
        fail("Check page, kind and source filters.");
      const q = url.searchParams.get("q")?.trim() || "";
      if (q.length > 300) fail("Search up to 300 characters.");
      const rows = sql(
        query +
          (kind
            ? " AND coalesce(json_extract(p.data,'$.kind'),'Application')=?"
            : "") +
          (filter === "open"
            ? " AND json_extract(p.data,'$.source.openSource')=1"
            : filter === "remixable"
              ? " AND json_extract(p.data,'$.source.remixable')=1"
              : filter === "linked"
                ? " AND json_extract(p.data,'$.source.repository') IS NOT NULL"
                : "") +
          " ORDER BY p.rowid DESC" +
          (q ? "" : " LIMIT 51 OFFSET ?"),
        ...(kind ? [kind] : []),
        ...(q ? [] : [(page - 1) * 50]),
      );
      const rank = ranker(q);
      const results = q
        ? rows
            .map((r) => {
              const p = JSON.parse(r.data);
              return {
                r,
                score: rank({ ...p, handle: r.handle, agentReady: ready(p) }),
              };
            })
            .filter((x) => x.score)
            .sort((a, b) => b.score - a.score)
            .slice((page - 1) * 50, page * 50 + 1)
            .map((x) => x.r)
        : rows;
      send({
        creations: results.slice(0, 50).map(manifest),
        nextPage: results.length > 50 ? page + 1 : null,
      });
    } else {
      const row = sql(query + " AND p.id=?", match[1])[0];
      const result = row && manifest(row);
      const payload = match[2] === "source" ? result?.source : result;
      if (!payload)
        send({ error: "Public creation or source unavailable." }, 404);
      else send(payload);
    }
    return true;
  }
  return { inspect, apply, publicApi };
}
