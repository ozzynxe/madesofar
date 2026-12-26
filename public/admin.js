const count = (n) => Number(n || 0).toLocaleString("en-US");
const date = (ts) => new Date(ts).toISOString().slice(0, 10);
const money = (n) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 5,
  }).format((n || 0) / 1e9);
const stat = (title, value, note) =>
  `<section class="pane"><small>${title}</small><strong class="value">${value}</strong><small>${note}</small></section>`;
const metric = (label, value) =>
  `<div class="metric"><span>${label}</span><strong>${value}</strong></div>`;
const bar = (n, max) =>
  `<div class="track"><div style="width:${(100 * n) / Math.max(1, max)}%"></div></div>`;
function content(data) {
  const { days, asOf, totals: t, cohort: c, limits: l } = data;
  const f = data.followups;
  const n = (k) => t[k] || 0;
  const cost = n("aiNanoUSD") + n("emailNanoUSD");
  const steps = [
    ["openShare", "Opened editor"],
    ["goals", "Reached goal selection"],
    ["details", "Project details"],
    ["review", "Reached review"],
  ];
  const maxStep = Math.max(...steps.map(([k]) => n(k)));
  const daily = Array.from({ length: days }, (_, i) => {
    const day = Math.floor(asOf / 86400000) - days + 1 + i;
    const value = Object.fromEntries(
      data.rows.filter((r) => r.day === day).map((r) => [r.event, r.n]),
    );
    return {
      date: date(day * 86400000),
      projects: value.published || 0,
      replies:
        (value.comments || 0) + (value.reports || 0) + (value.accepted || 0),
    };
  });
  const peak = Math.max(1, ...daily.map((d) => d.projects));
  const usage = [
    ["capture", "Screenshots"],
    ["ideas", "AI suggestions"],
    ["summary", "AI summaries"],
    ["email", "Sign-in emails"],
  ];
  return `<small>Tracking since ${date(data.since)} · Updated ${date(asOf)} ${new Date(asOf).toISOString().slice(11, 16)} UTC</small>
  <div class="stats">
  ${stat("Members", count(data.members), count(n("joined")) + " new · " + count(data.founders) + " founding")}
  ${stat("Active members", count(data.active), "Signed-in visits or activity")}
  ${stat("Projects now", count(data.projects), count(data.listed) + " public · " + count(data.projects - data.listed) + " unlisted")}
  ${stat("Estimated usage cost", money(cost), "AI and sign-in email only")}
  </div>
  ${
    data.invitations
      ? `<section class="pane"><h2>Vennick invitation test</h2>
 <small>Visitors grouped by the first invitation featured on Vennick’s page during the selected period. They can choose any route. Each column counts distinct visitors.</small>
 <div style="overflow:auto"><table><thead><tr><th>Featured invitation</th><th>Saw it</th><th>Clicked it</th><th>Completed any</th><th>Remixed</th><th>Contributed</th><th>Prototyped</th><th>Repeated</th></tr></thead><tbody>${data.invitations.map((row) => `<tr><td>${{ remix: "Make your own version", improve: "Help me improve this", prototype: "Show me a better way" }[row.variant]}</td>${["shown", "clicked", "completed", "remix", "improve", "prototype", "repeated"].map((k) => "<td>" + count(row[k]) + "</td>").join("")}</tr>`).join("")}</tbody></table></div>
 <small>Within 30 days of first view, a public remix, submitted improvement or prototype counts as a completion. Repeats require a different project or task. Revisions and private builds don’t count. Links are not verified as working. Recent visitors have had less time to finish.</small></section>`
      : ""
  }
  <div class="pairing">
  <section class="pane highlight"><h2>Feedback within seven days</h2>
  <strong class="value">${c.mature ? Math.round((c.reached * 100) / c.mature) + "%" : "Awaiting a full week"}</strong>
  ${metric("Projects with a response", count(c.reached) + " of " + count(c.mature))}
  ${bar(c.reached, c.mature)}
  ${metric("Still in their first week", count(c.launched - c.mature))}
  ${metric("Already reached in that group", count(c.responded - c.reached))}
  <small>Projects first shared since ${date(Math.max(data.since, data.cohortStart))}, including unlisted ones. Only full weeks count toward the rate. A response is a test report, a comment of at least 20 characters or an accepted contribution from someone else. Each project counts once.</small></section>
  <section class="pane"><h2>New projects</h2><strong class="value">${count(n("published"))}</strong>
  <small>${count(n("agentPublished"))} published by API · ${count(n("remixed"))} remixes</small>
  <div class="days" aria-hidden="true">${daily.map((d) => `<div title="${d.date} · ${d.projects} published" style="height:${(100 * d.projects) / peak}%;opacity:${d.projects ? 1 : 0.15}"></div>`).join("")}</div>
  <div class="topline"><small>${daily[0].date}</small><small>Today</small></div>
  <details><summary>Daily activity</summary><table><thead><tr><th>Date</th><th>Published</th><th>Responses</th></tr></thead><tbody>${daily
    .slice()
    .reverse()
    .map(
      (d) =>
        `<tr><td>${d.date}</td><td>${d.projects}</td><td>${d.replies}</td></tr>`,
    )
    .join("")}</tbody></table></details></section>
  </div>
  <div class="pairing">
  <section class="pane"><h2>Sharing steps</h2>
  ${steps.map(([k, label]) => metric(label, count(n(k))) + bar(n(k), maxStep)).join("")}
  ${metric("Published on the web", count(n("published") - n("agentPublished")))}
  <small>Each step counts once per editor opening. Resumed drafts can skip steps. These counts show where people stop, without tracking individual journeys.</small></section>
  <section class="pane"><h2>Community activity</h2>
  ${[
    ["comments", "Detailed comments"],
    ["slots", "Testing credits reserved"],
    ["briefs", "Collaboration briefs"],
    ["applications", "Applications"],
    ["submissions", "Previews submitted"],
    ["accepted", "Contributions accepted"],
  ]
    .map(([k, label]) => metric(label, count(n(k))))
    .join("")}</section></div>
  <div class="pairing"><section class="pane"><h2>Trying and responding</h2>
  ${metric("App opens", count(n("appLaunch")))}
  ${metric("Public comments posted", count(n("comments") + n("shortComments")))}
  ${metric("Private reports started", count(n("testStarted")))}
  ${metric("Private reports submitted", count(n("reports")))}
  <small>Excludes creators and samples. Opens count link clicks and preview starts. They don’t confirm loading. Repeat actions and resumed reports can occur in different periods.</small></section>
  <section class="pane"><h2>After feedback</h2>
  ${metric("Projects receiving feedback", count(f.received))}
  ${metric("Creator viewed feedback area", count(f.seen))}
  ${metric("Project edited", count(f.edited))}
  ${metric("App link, demo or source revision changed", count(f.build))}
  <small>Each project counts once per line. Includes any comment or report from someone else during this period. Visits and changes are measured independently after feedback. An edit does not prove the issue was fixed.</small></section></div>
  <section class="pane"><h2>Usage and limits</h2><div class="tableScroll">
  <table><thead><tr><th>Service</th><th>Attempts</th><th>Completed</th><th>Blocked</th><th>Limit</th></tr></thead><tbody>
  ${usage.map(([k, label]) => `<tr><td>${label}</td><td>${count(n(k + "Attempts"))}</td><td>${count(n(k))}</td><td>${count(n(k + "Blocked"))}</td><td>${l[k][0]} per ${k === "capture" ? "minute" : "hour"}${k === "email" ? " total" : "/user"}${l[k][2] !== undefined ? " · " + l[k][2] + " daily total" : ""}</td></tr>`).join("")}
  </tbody></table></div>
  ${metric("Authenticated agent requests", count(n("agentCalls")))}
  ${metric("Database size", (data.bytes / 1048576).toFixed(1) + " MiB")}
  <small>Blocked counts show plan and usage limits. Separate abuse protections also apply. Attempts can include failed or in-progress requests.</small></section>
  <section class="pane"><h2>Estimated costs</h2>
  ${metric("AI · " + count(n("input") + n("cached")) + " input tokens, " + count(n("output")) + " output", money(n("aiNanoUSD")))}
  ${metric("Sign-in email", money(n("emailNanoUSD")))}
  ${metric("Estimated usage cost per active member", data.active ? money(cost / data.active) : "—")}
  <small>Includes guest usage. Estimates use configured rates at request time. Excludes hosting, taxes, discounts and any unmetered requests. ${n("unpriced") ? count(n("unpriced")) + " AI responses lacked rates or usage data." : ""}</small></section>`;
}
export function dashboard(main) {
  main.innerHTML = `<section class="insights"><div class="topline"><div><small>ADMINISTRATION</small> · <a href="/curate">GitHub discovery →</a><h1>Early access</h1></div><div class="topline"><select aria-label="Reporting period"><option value="7">Last 7 days</option><option value="30" selected>Last 30 days</option><option value="90">Last 90 days</option></select> <button type="button">Refresh</button></div></div><div class="insights" id="results"></div></section>`;
  const target = main.querySelector("#results"),
    period = main.querySelector("select"),
    refresh = main.querySelector("button");
  async function load() {
    period.disabled = refresh.disabled = true;
    target.textContent = "Loading…";
    try {
      const response = await fetch("/api/admin?days=" + period.value);
      if (!response.ok) throw Error();
      target.innerHTML = content(await response.json());
    } catch {
      target.textContent =
        "Could not load the dashboard. Check your admin sign-in and refresh.";
    } finally {
      period.disabled = refresh.disabled = false;
    }
  }
  refresh.onclick = period.onchange = load;
  load();
}
