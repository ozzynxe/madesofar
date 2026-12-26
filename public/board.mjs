export const runner = `<svg class="runner" aria-hidden="true" viewBox="0 0 375 175" fill="none" stroke="#181813" stroke-linecap="round" stroke-linejoin="round" stroke-width="3">
<path d="M10 105q55-55 87-33c24 20-21 42-28 15S131 39 170 65" stroke="#2548ee" stroke-width="2.4" stroke-dasharray="6 8"/>
<path d="m105 147 50-2m-20 11 67-3m50 6 55-2" stroke-width="2"/>
<path d="M211 111q-20 37-54 9m79-12q27-29 39 25" stroke-width="8"/>
<path d="M164 121q-11 13-21 2l-15-23q-4-10 6-10 11 0 22 17l7 3zM265 129l17-7q13-19 21-10t-1 24l-28 14z" fill="#fffdf5"/>
<path d="m129 94 18 26q6 6 14-2m111 26 26-12q9-4 7-14m-25 6 6 3m-2-8 6 4m-142-15 4-6m0 11 5-6" stroke-width="2"/>
<path d="M188 77q-28-15-46 6m114-18q20 13 40-7" stroke-width="6"/>
<path d="M146 83c-4-11-18-6-21 1s4 7 6 5q-5 11 4 8 6 5 11-4 8 0 0-10ZM289 60q-7-13 3-14 3-13 10-5 10-5 8 6 9 2 0 10-12 11-21 3Z" fill="#fffdf5"/>
<path d="M181 112c-16-4-14-20-4-27-19-9-9-28 6-29-9-19 10-30 24-23 3-20 28-19 34-2 17-11 36 7 23 24 20 2 20 27-1 30 13 17-3 32-19 25-3 17-24 20-34 6-10 17-32 12-29-4Z" fill="#274bfa"/>
<g fill="white"><ellipse cx="227" cy="59" rx="9" ry="15"/><ellipse cx="245" cy="57" rx="9" ry="15"/></g>
<path d="m231 58-1 5m19-8-1 5" stroke-width="6"/>
<path d="M207 74q13 32 42 5m-45-2 7-5"/>
<path fill="#ffdb39" d="m270 27 95-21-46 49-18-13-13 12 4-19z"/>
<path d="m292 35 73-29-64 36-13 12"/>
<path d="m137 24 5 12 14 2-13 5-4 13-5-13-12-3 12-4zM330 81l4 9 10 2-10 3-3 10-4-10-9-2 9-3z" fill="#ffdb39" stroke-width="2.4"/>
<path d="m169 26-10-10m18 4-2-10m128 59 12 2m-10 5 6 5" stroke="#2448ed"/>
</svg>`;

export function mast(view) {
  if (view === "Exchange")
    return `<section class="mast exchangeMast"><div><h1>Feedback exchange</h1><p>Try a project and send a private report. Earn a credit when the creator marks it helpful.</p></div>${runner}</section>`;
  if (view === "Explore")
    return `<section class="mast welcome"><div>
  <h1>Every app can be<br>someone else’s <span>starting point.</span></h1>
  <p>Discover working software. Make it your own with AI. Share what you build.</p>
  <div class="welcomeActions"><button class="primary" data-a="exploreProjects">Find apps to remix ↓</button><button class="browseBoard" data-a="publish">Share your app</button><button class="howLink" data-a="tour">How it works →</button></div>
  <small>Free during early access. No GitHub account required.</small></div>${runner}</section>`;
  return `<section class="mast"><div><h1>${view}</h1>
 <p>${view === "Saved" ? "Projects you’ve bookmarked." : "Open a project you own or maintain to review feedback and post updates."}</p></div></section>`;
}
export const mainFeeds = [
  "Trending",
  "Remixable",
  "Needs feedback",
  "Collaborate",
];
export function tabs(feed, feeds, btn) {
  return mainFeeds
    .map((key) =>
      btn(
        "feed" + feeds.indexOf(key),
        key === "Trending" ? "All projects" : key,
        key === feed ? "current" : "",
      ),
    )
    .join("");
}
export function note(p, e, i) {
  return p.question
    ? `<div class="ask"><b>${i("pencil")} Up next</b>${e(p.question)}</div>`
    : "";
}
export function card(p, { e, i, preview, byline, save, feedback }) {
  const canRemix = p.visibility === "public" && p.source?.remixable;
  const access =
    p.sample || p.demoInfo?.access === "guest"
      ? "No signup"
      : p.demoInfo?.access === "account"
        ? "Account needed"
        : "Access unspecified";
  const maker = p.sample
    ? `<span class="avatar">${e(p.name[0])}</span>${e(p.name)} · Sample`
    : byline(p);
  return `<div class="card poster" data-id="${e(p.id)}">
    <div class="preview">${preview(p)}<span class="accessTag">${i(access === "No signup" ? "door-open" : access === "Account needed" ? "lock-keyhole" : "circle-help")}${access}</span></div>
    <div class="paperBody">
      <div class="row"><a data-a="open" href="/p/${e(p.id)}">${e(p.title)}</a>${save(p)}</div>
      <div class="row by">${maker}<span class="kindLabel">${e(p.category)}</span></div>
      <p>${e(p.description)}</p>
      ${p.maintaining ? "<small>Maintainer</small>" : ""}
      ${p.visibility === "unlisted" ? "<small>Unlisted</small>" : ""}
      ${canRemix ? `<button class="remixCard" data-a="makeVersion">${i("git-fork")} Make your own version <small>${e(p.source.license)}</small></button>` : ""}
      ${p.slots ? `<small>${p.slots} tester${p.slots === 1 ? "" : "s"} needed</small>` : ""}

      ${p.collaboration?.involved ? "<small>Collaborating</small>" : ""}
      ${p.collaboration?.enabled ? `<a class="parentLink opening" href="/p/${e(p.id)}#collaboration">${i("users")} Build with me${p.collaboration.open ? " · " + e(p.collaboration.opportunities[0]) : " · Propose an idea"}</a>` : ""}
      ${p.remix ? `<a class="parentLink" href="/p/${e(p.remix.id)}">Remixed from ${e(p.remix.title)}</a>` : ""}
      ${feedback || !canRemix ? note(p, e, i) : ""}
      <div class="row footActions">${btnOpen(p, i)}<button data-a="feedback">${i("message-circle")} Feedback${p.comments.length ? " (" + p.comments.length + ")" : ""}</button>${p.sample ? "" : `<button data-a="shareProject" aria-label="Share ${e(p.title)}" title="Share project">${i("share-2")}</button>`}</div>
    </div></div>`;
}
function btnOpen(p, i) {
  return `<button data-a="open">${p.sample ? "Try it" : p.mine || p.maintaining ? "View dashboard" : "View project"} ${i("arrow-up-right")}</button>`;
}

// A first-party cover avoids showing a screenshot of the board inside itself.
export function houseCover() {
  return `<div class="art houseCover">${runner}<strong>Made So Far</strong></div>`;
}
