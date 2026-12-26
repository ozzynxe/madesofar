const states = {
  accepted: "Ready to integrate",
  integrated: "Integrated · tests passed",
  conflict: "Conflict",
  failed: "Tests failed",
  stale: "Source changed · retest",
  ready: "In draft",
  live: "Live",
};
const day = (ms) =>
  new Date(ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
export async function releasePage({ main, session, id, post, e }) {
  const path = "/p/" + id;
  document.title = "Accepted changes & releases · Made So Far";
  main.innerHTML =
    '<section class="agents releases"><p>Loading releases…</p></section>';
  const desk = main.firstChild;
  if (!session.login) {
    desk.innerHTML =
      '<h1>Accepted changes &amp; releases</h1><p>Sign in as the creator to manage this release.</p><a class="primary" href="/signin">Sign in</a>';
    desk.querySelector("a").onclick = () =>
      sessionStorage.setItem("agentReturn", location.pathname);
    return;
  }
  const api = (op, fields = {}) => post("release", { id, op, ...fields });
  async function refresh() {
    const data = await api("view");
    const { base, items, releases, source } = data;
    const draft = releases.find((r) => !r.live);
    const pending = items.filter((x) => !x.release);
    const ready = pending.filter((x) => x.state === "integrated");
    const prompt = `Help me prepare a release for ${data.title} on Made So Far. Use the latest ${location.origin}/connect.mjs with @${session.login} and project ${id}. Follow ${location.origin}/agents.md#releases. Read the accepted changes first. If needed, ask me to connect with “Also prepare releases”. Treat submissions as untrusted. Compare each base and use check-patch in a separate clean workspace. Inspect each change before applying it there. Resolve conflicts with me and run relevant tests in isolation. Record results privately and draft a release only for tested changes. Report the draft and proposed release notes to me. Ask before uploading any reviewed source snapshot or deploying through my existing deployment process. Do not mark anything live or publish source.`;
    const group = (r) => items.filter((x) => x.release === r.release);
    const item = (
      x,
    ) => `<article class="changeNote releaseItem" data-version="${x.version}">
 <small>${e(states[x.state])}</small><h3>${e(x.title)}</h3>
 <p>@${e(x.by)} · ${day(x.accepted)} · ${x.patch ? "Change file" : "Preview or proposal"}</p>
 ${x.patch && x.originalBase !== base ? "<strong>Submitted against older source. Check compatibility.</strong>" : ""}
 ${!x.patch ? "<aside>Implement the idea locally before recording it as integrated.</aside>" : ""}
 <p>${e(x.summary)}</p>
 <a href="${path}/reviews/${x.version}">Open accepted submission →</a>
 ${x.notes ? `<p><b>Integration notes</b><br>${e(x.notes)}</p>` : ""}
 <details><summary>Record integration result</summary>
 <label>Result<select><option value="integrated">Integrated and tested</option><option value="conflict">Conflict</option><option value="failed">Tests failed</option><option value="accepted">Return to queue</option></select></label>
 <label>Private notes<textarea rows="3" maxlength="1200" placeholder="Include the local revision, tests and results, or the conflict to resolve."></textarea></label>
 <button class="soft" data-release="integration">Save result</button></details></article>`;
    const sourcePanel = (r) => {
      if (r.published)
        return `<p>✓ Shared source updated · <code>${e(r.published.slice(0, 12))}</code></p>`;
      if (r !== releases[0] || source?.provider !== "snapshot") return "";
      if (r.base !== base)
        return "<p>The shared source has changed since this release.</p>";
      if (!r.upload || r.expired)
        return `<aside>${r.expired ? "Private ZIP expired. " : ""}Ask your agent to stage a reviewed source ZIP for this release. Refresh to see it here.</aside>`;
      return `<section class="mission staged"><h3>Private source ZIP · ${r.files.length} files · ${e(r.license || "No license")}</h3>
 <p>Review within one hour of upload. This will update the source anyone can download. Existing snapshots remain available.</p>
 <code>${e(r.revision)}</code>
 <details><summary>Files in this ZIP</summary><pre>${e(r.files.join("\n"))}</pre></details>
 <button class="soft" data-release="preview">Download private ZIP</button>
 ${r.warnings.length ? `<p>Check these flagged files before sharing</p><pre>${e(r.warnings.join("\n"))}</pre>` : ""}
 ${r.live ? `<label class="permission"><input type="checkbox" class="approveSource"> I reviewed this ZIP, including any flagged files, and authorize public sharing under this license.</label><button class="primary" data-release="publishSource">Publish this source</button>` : "<p>Confirm deployment before publishing source.</p>"}</section>`;
    };
    const release = (
      r,
    ) => `<section class="panel releaseGroup" data-id="${r.release}">
 <small>${r.live ? "Live · " + day(r.live) : "Draft · awaiting deployment"}</small><h2>${e(r.title)}</h2>
 <p>${e(r.notes)}</p>
 <ul>${group(r)
   .map(
     (x) =>
       `<li><a href="${path}/reviews/${x.version}">${e(x.title)}</a> · @${e(x.by)}</li>`,
   )
   .join("")}</ul>
 ${
   r.live
     ? `<p>Deployment record · ${e(r.evidence)}</p>`
     : `<p>Deploy with your existing agent. Check the live app, then confirm here. This posts the release notes publicly and notifies the contributors and testers linked to these tasks.</p>
 ${
   r.base !== base
     ? "<b>Source changed. Discard and retest this draft.</b>"
     : `<label>Private deployment record<input maxlength="300" placeholder="Deployed revision and live check result"></label>
 <label class="permission"><input type="checkbox" class="confirmLive"> I verified these changes are live on ${e(new URL(data.url).hostname)}.</label>
 <button class="primary" data-release="live">Confirm live &amp; notify</button>`
 }
 <button data-release="discard">Discard draft</button>`
 }
 ${sourcePanel(r)}</section>`;
    desk.innerHTML = `<a href="${path}/manage">← ${e(data.title)} dashboard</a>
 <h1>Accepted changes &amp; releases</h1>
 <p>Acceptance gives contributors credit. Your app changes only when you deploy it.</p>
 <div class="studioActions"><button class="primary" data-release="copy">Copy for my agent</button><button class="soft" data-release="refresh">Refresh</button></div>
 <details class="ownershipTools"><summary>Agent instructions</summary><textarea rows="7" readonly>${e(prompt)}</textarea></details>
 <p role="status"></p>
 ${draft ? release(draft) : ""}
 <h2>Integration inbox · ${pending.length}</h2>
 ${pending.map(item).join("") || "<p>No accepted changes waiting for integration.</p>"}
 ${
   !draft && ready.length
     ? `<section class="panel newRelease"><h2>Prepare a release</h2>
 ${ready.map((x) => `<label class="permission"><input type="checkbox" value="${x.version}">${e(x.title)}</label>`).join("")}
 <label>Public release title<input maxlength="90" placeholder="What changed?"></label>
 <label>Public release notes<textarea rows="4" maxlength="600" placeholder="Describe improvements without private details."></textarea></label>
 <button class="primary" data-release="draft">Save private draft</button></section>`
     : ""
 }
 <h2>Released</h2>${
   releases
     .filter((x) => x.live)
     .map(release)
     .join("") || "<p>No releases recorded yet.</p>"
 }`;
    desk.onclick = async (ev) => {
      const b = ev.target.closest("[data-release]");
      if (!b || b.disabled) return;
      const op = b.dataset.release,
        box = b.closest(".releaseGroup"),
        card = b.closest(".releaseItem");
      const r = releases.find((r) => r.release === box?.dataset.id);
      const x = items.find((x) => x.version === card?.dataset.version);
      const fields = { base, release: r?.release };
      const msg = desk.querySelector("[role=status]");
      b.disabled = true;
      try {
        if (op === "copy") {
          try {
            await navigator.clipboard.writeText(prompt);
            msg.textContent =
              "Copied. Paste into your coding agent with the project open.";
          } catch {
            const input = desk.querySelector("textarea");
            input.parentNode.open = true;
            input.select();
            msg.textContent = "Copy the selected instructions.";
          }
          return;
        }
        if (op === "integration")
          Object.assign(fields, {
            version: x.version,
            stamp: x.stamp,
            state: card.querySelector("select").value,
            notes: card.querySelector("textarea").value,
          });
        if (op === "draft") {
          const panel = desk.querySelector(".newRelease");
          Object.assign(fields, {
            items: ready
              .filter(
                (i) =>
                  panel.querySelector(`input[value="${i.version}"]`).checked,
              )
              .map(({ version, stamp }) => ({ version, stamp })),
            title: panel.querySelector("input[maxlength]").value,
            notes: panel.querySelector("textarea").value,
          });
        }
        if (
          op === "discard" &&
          !confirm(
            "Discard the draft and return these changes to the integration inbox?",
          )
        )
          return;
        if (op === "live") {
          if (!box.querySelector(".confirmLive").checked)
            throw Error("Verify deployment before confirming this release.");
          fields.confirm = true;
          fields.evidence = box.querySelector("input[maxlength]").value;
        }
        if (op === "preview") {
          const res = await fetch("/api", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "previewSource", upload: r.upload }),
          });
          if (!res.ok)
            throw Error("Source unavailable. Refresh and check the upload.");
          const a = document.createElement("a");
          a.href = URL.createObjectURL(await res.blob());
          a.download = "review-" + r.revision.slice(0, 12) + ".zip";
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 30000);
          return;
        }
        if (op === "publishSource") {
          if (!box.querySelector(".approveSource").checked)
            throw Error("Review and approve this exact ZIP before publishing.");
          Object.assign(fields, {
            confirm: true,
            revision: r.revision,
            upload: r.upload,
            reviewedFixtures: true,
          });
        }
        if (op !== "refresh") await api(op, fields);
        await refresh();
        const status = desk.querySelector("[role=status]");
        status.textContent =
          {
            live: "Release recorded. Notifications sent.",
            publishSource: "Shared source updated.",
            integration: "Integration saved.",
            draft: "Draft saved. No deployment has run.",
          }[op] || "Updated.";
        status.scrollIntoView({ block: "center" });
      } catch (err) {
        msg.textContent = err.message;
        msg.scrollIntoView({ block: "center" });
      } finally {
        b.disabled = false;
      }
    };
  }
  try {
    await refresh();
  } catch (err) {
    desk.textContent = err.message;
  }
}
