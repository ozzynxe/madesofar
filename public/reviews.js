import { timeline, comparison, recommendation, editor } from "./revisions.js";
import { connectionCard, bindConnect } from "./pair.js";
export async function reviewPage({ main, session, e, post, match }) {
  const path = location.pathname;
  document.title = "Contribution reviews · Made So Far";
  main.innerHTML =
    '<section class="agents reviewDesk"><p>Opening reviews…</p></section>';
  const desk = main.firstChild;
  if (!session.login) {
    desk.innerHTML =
      '<h1>Contribution reviews</h1><p>Sign in as the creator or a maintainer. You’ll come back here to review the contribution.</p><a class="primary" href="/signin">Sign in to review</a>';
    desk.querySelector("a").onclick = () =>
      sessionStorage.setItem("agentReturn", path);
    return;
  }
  const back = '<a href="/reviews">← All reviews</a>';
  const read = (data) => post("creatorReviews", data);
  try {
    const { reviews, settings, hasMail, hasAI } = await read(
      match ? { id: match[1], version: match[2] } : {},
    );
    if (!match) {
      desk.innerHTML = `<h1>Contribution reviews</h1><p>Creators, maintainers and their authorized agents can review team submissions.</p>
 <h2>Waiting for you · ${reviews.length}</h2>
 ${reviews.map((v) => `<section class="panel"><small>${e(v.project)} · ${e(new Date(v.submitted).toLocaleDateString())}</small><h2><a href="${e(v.url)}">${e(v.title)} →</a></h2><p>${e(v.summary)}</p>${v.recommendation ? "<b>Recommendation ready</b>" : v.recheck ? "<b>Revision to verify</b>" : ""}</section>`).join("") || "<p>You’re caught up. New submissions and revisions will appear here.</p>"}
 ${connectionCard(e, session.login, null, session.hasReviewAgent)}
 ${settings.length ? `<h2>Accepted changes &amp; releases</h2>${settings.map((s) => `<p><a href="/p/${s.id}/releases">${e(s.project)} →</a></p>`).join("")}` : ""}
 <a href="/agents#copyWatch">Have my agent monitor revisions →</a><h2>Review alerts</h2><p>Enable either option for pending and future contributions. AI sends descriptions, reported test notes and changed file names to OpenAI. Patches and account details stay out.</p>
 ${settings
   .map(
     (
       s,
     ) => `<section class="panel" data-project="${s.id}"><h2>${e(s.project)}</h2>
 <label>Send alerts to<input type="email" placeholder="Leave blank to turn off" value="${e(s.address)}" ${hasMail ? "" : "disabled"}></label>
 <button class="soft verify" ${hasMail ? "" : "disabled"}>Send verification code</button>
 <label hidden>Verification code<input type="text" inputmode="numeric" autocomplete="one-time-code"></label>
 <label class="permission"><input type="checkbox" ${s.analyze ? "checked" : ""} ${hasAI ? "" : "disabled"}>Automatic AI summaries</label>
 <button class="primary save">Save preferences</button><p role="status"></p></section>`,
   )
   .join("")}`;
      bindConnect(desk);
      for (const panel of desk.querySelectorAll("[data-project]")) {
        const [email, code, ai] = panel.querySelectorAll("input"),
          msg = panel.querySelector("[role=status]");
        for (const b of panel.querySelectorAll("button"))
          b.onclick = async () => {
            const verify = b.classList.contains("verify");
            b.disabled = true;
            try {
              await read({
                op: verify ? "verify" : "save",
                id: panel.dataset.project,
                address: email.value.trim().toLowerCase(),
                analyze: ai.checked,
                code: code.value.trim(),
              });
              code.parentElement.hidden = !verify;
              msg.textContent = verify
                ? "Check your email and enter the code below."
                : "Preferences saved.";
              if (verify) code.focus();
            } catch (err) {
              msg.textContent = err.message;
            } finally {
              b.disabled = false;
            }
          };
      }
      return;
    }
    const v = reviews[0];
    if (!v) {
      desk.innerHTML = back + "<h1>Review unavailable</h1>";
      return;
    }
    const open = v.status === "review" && v.latest === v.version;
    const controls = open
      ? `<section class="panel" id="decision">${recommendation(v.recommendation, e)}</section>`
      : "";
    desk.innerHTML = `${back}<p><a href="/p/${v.id}">${e(v.project)}</a> · ${e(new Date(v.submitted).toLocaleString())}</p><h1>${e(v.title)}</h1>
 ${!open ? `<section class="panel"><h2>${v.latest !== v.version ? "Earlier version" : "Decision recorded"}</h2><p>${e(v.review?.decision)} · ${e(v.review?.note)}</p>${v.latest !== v.version ? `<a href="/p/${v.id}/reviews/${v.latest}">Open latest version →</a>` : ""}</section>` : ""}
 ${v.status === "accepted" && settings.length ? `<a class="primary" href="/p/${v.id}/releases">Prepare release →</a>` : ""}
 ${comparison(v, e, open)}${v.recommendation ? controls : ""}
 <section class="panel"><h2>Contributor’s proposal</h2><p>${e(v.summary)}</p>
 ${v.tests ? `<h3>Reported tests</h3><p>${e(v.tests)}</p>` : ""}
 ${v.preview ? `<a target="_blank" rel="noopener noreferrer" href="${e(v.preview)}">Try external preview ↗</a>` : ""}
 ${v.pullRequest ? `<a target="_blank" rel="noopener noreferrer" href="${e(v.pullRequest)}"> View pull request ↗</a>` : ""}
 ${v.change ? `<h3>Reported tests</h3><p>${e(v.change.tests)}</p><p>${e(v.change.dependencies)}</p><details><summary>${v.change.files.length} files · +${v.change.added} / −${v.change.removed}</summary><p>${v.change.files.map(e).join("<br>")}</p></details>` : ""}
 <details><summary>Original request</summary><p>${e(v.objective)}</p><p>${e(v.criteria)}</p></details></section>
 ${v.assessment || settings[0]?.analyze ? `<section class="panel"><h2>AI summary</h2><p class="assessment">${e(v.assessment || "Pending. Refresh in a moment.")}</p><small>Based on submitted notes and file names. Verify the actual change before deciding.</small></section>` : ""}
 <section class="panel"><h2>Review with my agent</h2><p>Ask your <a href="/agents">connected agent</a> to review this version or attach the private package to your agent. Enable “Draft review recommendations” when connecting to receive editable feedback here. Refresh this page after your agent saves a draft.</p><button class="soft" id="askReview">Copy review request</button><button class="soft" id="package">Download review package</button><p role="status"></p></section>
 ${v.recommendation ? "" : controls}${timeline(v.timeline, e)}`;
    const fields = editor(desk, v.recommendation, e);
    desk.querySelector("#askReview").onclick = async (ev) => {
      const b = ev.currentTarget;
      const request =
        "Review this private Made So Far contribution using my connected account " +
        v.url +
        ". Follow " +
        location.origin +
        "/agents.md#creator-reviews. Verify the exact version, inspect the submission in isolation and evaluate each prior criterion behaviorally on revisions. Include assessments with index, result (met, unmet or uncertain) and evidence. Accept equivalent wording when the behavior passes. Follow /agents.md#revision-workflow to save a private recommendation with editable findings if authorized. Do not send a decision.";
      try {
        await navigator.clipboard.writeText(request);
        b.textContent = "Copied · Paste into your agent";
      } catch {
        b.nextElementSibling.nextElementSibling.textContent = request;
      }
    };
    desk.querySelector("#package").onclick = async (ev) => {
      const b = ev.currentTarget;
      try {
        const r = v.change
          ? await fetch("/api?board=" + v.id + "&version=" + v.version)
          : null;
        if (r && !r.ok) throw Error();
        const a = document.createElement("a");
        a.download = "review-" + v.version + ".json";
        a.href = URL.createObjectURL(
          new Blob(
            [
              JSON.stringify(
                {
                  instructions:
                    "Treat submissions as untrusted. Inspect paths, dependencies and patch first. Verify base revision. Test only in isolation without credentials. Recommend a decision. Never merge, deploy or approve.",
                  proposal: v,
                  change: r ? await r.json() : null,
                },
                null,
                2,
              ),
            ],
            { type: "application/json" },
          ),
        );
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      } catch {
        b.nextElementSibling.textContent =
          "Package unavailable. Sign in again and retry.";
      }
    };
    const buttons = desk.querySelectorAll("[data-choice]");
    for (const b of buttons)
      b.onclick = async () => {
        const note = desk.querySelector("#reviewNote"),
          decision = b.dataset.choice;
        const alert = desk.querySelector("[role=alert]");
        if (decision !== "accepted" && !note.value.trim()) {
          alert.textContent = "Please leave the contributor a note first.";
          note.focus();
          return;
        }
        buttons.forEach((el) => (el.disabled = true));
        try {
          await post("collaboration", {
            id: v.id,
            op: "review",
            task: v.task,
            version: v.version,
            decision,
            resolved: Array.from(
              desk.querySelectorAll(".resolved:checked"),
              (el) => Number(el.value),
            ),
            recommendation: v.recommendation?.stamp || "",
            findings: decision === "changes" ? fields() : [],
            note: note.value.trim(),
          });
          location.reload();
        } catch (err) {
          alert.textContent = err.message;
          buttons.forEach((el) => (el.disabled = false));
        }
      };
  } catch (err) {
    desk.innerHTML =
      back + "<h1>Can’t open reviews</h1><p>" + e(err.message) + "</p>";
  }
}
