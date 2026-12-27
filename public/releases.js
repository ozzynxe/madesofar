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
    const prompt = `Help me prepare a release for ${data.title} on Made So Far. Use the latest ${location.origin}/connect.mjs with @${session.login} and project ${id}. Follow ${location.origin}/agents.md#releases. Run preflight first. Check pending reviews, outstanding work and drift against the actual deployed source. If the upgrade link is returned, give it to me for approval. If needed, ask me to connect with “Also prepare releases”. Treat submissions as untrusted. Compare each base and use check-patch in a separate clean workspace. Inspect each change before applying it there. Resolve conflicts with me and run relevant tests in isolation. Build production assets and test the compiled styles in a browser. Record results privately and draft a release only for tested changes. After an authorized deployment, submit a private report including the working and deployed revisions, rollback reference, integration adjustments, combined test results and verified live evidence. Report the draft and proposed release notes to me. Ask before uploading any reviewed source snapshot or deploying through my existing deployment process. Do not mark anything live or publish source.`;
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
 ${field("notes", "Private notes · working revision, tests or conflicts", 1200)}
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
 ${r.live ? `<label class="permission"><input type="checkbox" class="approveSource"> I reviewed this ZIP, including any flagged files, and authorize public sharing under this license.</label><button class="primary" data-release="publishSource">Publish this source</button>` : "<p>Leave publication unchecked to keep the current shared source.</p>"}</section>`;
    };
    const field = (key, label, max, value = "", multiline = true) =>
      `<label class="releaseField">${label} <small>Required</small>${multiline ? `<textarea name="${key}" required rows="4" maxlength="${max}">${e(value)}</textarea>` : `<input name="${key}" required maxlength="${max}" value="${e(value)}">`}<small class="count"></small><span role="alert"></span></label>`;
    const release = (r) => {
      const report = r.report;
      const gaps = [report?.build, report?.styles].includes("untested");
      const failed = [report?.build, report?.styles].includes("failed");
      const names = group(r);

      const details = report
        ? `<h3>Deployment report</h3><p>Reported by ${e(report.agent || "the creator")} · ${day(report.recorded)}. Made So Far has not independently verified this deployment.</p>
      <dl class="facts">${[
        ["Original shared source", r.base || "No shared source"],
        ["Working revision", report.workingRevision],
        ["Deployed revision", report.deployedRevision],
        ["Rollback reference", report.rollback || "Not recorded"],
        ["Production build", report.build],
        ["Compiled styles", report.styles],
      ]
        .map(([k, v]) => `<dt>${k}</dt><dd>${e(v)}</dd>`)
        .join("")}</dl>
      ${report.baselineDigest && report.workingRevision !== report.baselineDigest ? '<p class="drift">The working revision differs from the shared source. Check the changes below.</p>' : ""}
      <h3>Integration adjustments</h3><p>${e(report.adjustments || "None reported")}</p>
      <h3>Combined test results</h3><p>${e(report.tests)}</p>`
        : "";
      const legacy = names
        .map((x) => x.notes)
        .filter(Boolean)
        .join("\n");
      return `<section class="panel releaseGroup" data-id="${r.release}">
      <small>${r.live ? "Live · " + day(r.live) : report ? "Deployment reported · review required" : "Private draft"}</small><h2>${e(r.title)}</h2>
      <h3>Accepted contributions</h3>
      ${names
        .map(
          (
            x,
          ) => `<article class="acceptedWork"><a href="${path}/reviews/${x.version}">${e(x.title)}</a> · @${e(x.by)}<p>${e(x.summary)}</p>
      <details><summary>Version ${e(x.version.slice(0, 8))} · integration notes</summary><code>${e(x.version)}</code><p>Submitted against ${e(x.originalBase || "a preview")}</p><p>${e(x.notes || "")}</p></details></article>`,
        )
        .join("")}
      ${details}
      ${
        r.live
          ? `<h3>Deployment evidence</h3><p>${e(r.evidence)}</p><h3>Published notes</h3><p>${e(r.notes)}</p>${sourcePanel(r)}`
          : `${
              r.base !== base
                ? "<b>Source changed. Discard and retest this draft.</b>"
                : `${report ? "" : `<aside>Ask your agent to run the production build, check compiled styles and report the deployed revision. If already deployed, you can confirm manually. ${legacy ? "Integration notes are copied below for you to verify." : ""}</aside>`}
      ${failed ? '<p class="drift">Production checks failed. Ask your agent to fix and retest before confirming.</p>' : ""}
      ${field("evidence", "Private deployment evidence", 1200, report?.evidence || (legacy.length <= 1200 ? legacy : ""))}
      <p>Include the deployed version and what you checked on ${e(new URL(data.url).hostname)}. Keep credentials out.</p>
      <h3>Public announcement</h3>
      ${field("title", "Release title", 90, r.title, false)}
      ${field("notes", "Release notes", 600, r.notes)}
      <p>Notify ${r.audience.contributors} contributor${r.audience.contributors === 1 ? "" : "s"} and ${r.audience.testers} linked tester${r.audience.testers === 1 ? "" : "s"} in Made So Far. Each person receives one notice.</p>
      <h3>Shared source · optional</h3>${sourcePanel(r)}
      ${r.upload && !r.expired && r === releases[0] && source?.provider === "snapshot" ? `<label class="permission"><input class="jointSource" type="checkbox"> I reviewed this exact ZIP and flagged files. Also publish this source under ${e(r.license || "the existing terms")}.</label>` : ""}
      ${gaps ? '<label class="permission"><input type="checkbox" class="acceptGaps"> I understand which production checks were skipped.</label>' : ""}
      <label class="permission"><input type="checkbox" class="confirmLive"> I verified the changes are live on ${e(new URL(data.url).hostname)}.</label>
      <button class="primary" data-release="live" ${failed ? "disabled" : ""}>Confirm live &amp; notify</button>`
            }
      <button data-release="discard">Discard draft</button><p class="releaseError" role="alert"></p>`
      }</section>`;
    };
    const last = releases.find((r) => r.live);
    const phase = draft
      ? draft.report
        ? 3
        : 2
      : ready.length
        ? 1
        : pending.length
          ? 0
          : last
            ? 4
            : 0;
    const next = draft
      ? draft.report
        ? "Review the deployment report and public announcement."
        : "If already deployed, verify the live app and check the evidence below. Otherwise ask your agent to build and deploy."
      : ready.length
        ? "Group tested changes into a draft."
        : pending.length
          ? "Ask your agent to check the source and integrate accepted changes."
          : last
            ? "Release confirmed. Check whether the shared source needs updating."
            : "Accepted contributions will appear here.";
    const progress = `<ol class="releaseSteps">${["Integrate", "Prepare", "Deploy", "Confirm", "Live"].map((stage, i) => `<li class="${i === phase ? "now" : i < phase ? "done" : ""}" ${i === phase ? 'aria-current="step"' : ""}>${i < phase ? "✓" : i + 1} ${stage}</li>`).join("")}</ol>
    <p><b>${next}</b></p>
    <details class="versionInfo"><summary>Shared source · ${e(base.slice(0, 12) || "None")} · ${data.drift.outstanding} outside this draft</summary><p>Shared revision · ${e(base || "None")}</p><p>Last confirmed deployment · ${e(data.drift.lastDeployed || "Unknown")}</p><p>Latest published release snapshot · ${e(data.drift.lastPublished || "None")}</p></details>
    ${data.drift.warnings.map((x) => `<p class="drift">${e(x)}</p>`).join("")}`;
    desk.innerHTML = `<a href="${path}/manage">← ${e(data.title)} dashboard</a>
 <h1>Accepted changes &amp; releases</h1>
 ${progress}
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
 ${field("title", "Public release title", 90, "", false)}
 ${field("notes", "Public release notes", 600)}
 <button class="primary" data-release="draft">Save private draft</button></section>`
     : ""
 }
 <h2>Released</h2>${
   releases
     .filter((x) => x.live)
     .map(release)
     .join("") || "<p>No releases recorded yet.</p>"
 }`;
    for (const input of desk.querySelectorAll(".releaseField [maxlength]")) {
      const update = () => {
        input.parentElement.querySelector(".count").textContent =
          input.value.length + " / " + input.maxLength;
        input.parentElement.querySelector("[role=alert]").textContent =
          input.value.trim() ? "" : "This field is required.";
        input.setAttribute("aria-invalid", String(!input.value.trim()));
      };
      input.oninput = update;
      input.parentElement.querySelector(".count").textContent =
        input.value.length + " / " + input.maxLength;
    }
    desk.onclick = async (ev) => {
      const b = ev.target.closest("[data-release]");
      if (!b || b.disabled) return;
      const op = b.dataset.release,
        box = b.closest(".releaseGroup"),
        card = b.closest(".releaseItem");
      const r = releases.find((r) => r.release === box?.dataset.id);
      const x = items.find((x) => x.version === card?.dataset.version);
      const fields = {
        base,
        release: r?.release,
        reportStamp: r?.report?.stamp || "",
      };
      const msg = desk.querySelector("[role=status]");
      const scope = box || card || b.closest(".newRelease");
      b.disabled = true;
      try {
        if (["draft", "integration", "live"].includes(op)) {
          for (const input of scope.querySelectorAll(
            ".releaseField [required]",
          )) {
            if (!input.value.trim()) {
              input.oninput();
              input.focus();
              return;
            }
          }
        }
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
          for (const k of ["evidence", "title", "notes"])
            fields[k] = box.querySelector('[name="' + k + '"]').value;
          fields.audience = r.audience;
          fields.acceptGaps = !!box.querySelector(".acceptGaps:checked");
          if (box.querySelector(".jointSource:checked"))
            Object.assign(fields, {
              publishSource: true,
              sourceApproved: true,
              upload: r.upload,
              revision: r.revision,
              reviewedFixtures: true,
            });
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
            live: fields.publishSource
              ? "Release confirmed, notifications sent and source published."
              : "Release recorded. Notifications sent.",
            publishSource: "Shared source updated.",
            integration: "Integration saved.",
            draft: "Draft saved. No deployment has run.",
          }[op] || "Updated.";
        status.scrollIntoView({ block: "center" });
      } catch (err) {
        const input = Array.from(
          scope?.querySelectorAll(".releaseField [name]") || [],
        ).find((i) => i.name === err.field);
        const target =
          input?.parentElement.querySelector("[role=alert]") ||
          box?.querySelector(".releaseError") ||
          msg;
        target.textContent = err.message;
        input?.focus();
        target.scrollIntoView({ block: "center" });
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
