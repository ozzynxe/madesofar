import { teamPanel, teamLine, invitationsFor } from "./team.js";
import { missionView, impactPage } from "./impact.js";
import {
  ownershipBadge,
  verificationPanel,
  recoveryPanel,
  bindBackup,
} from "./ownership.js";
import { approveConnection } from "./pair.js";
import { buildPage, reviewId } from "./build.mjs";
import { landing, configure, embed, invitations, house } from "./embed.mjs";
import { sharing } from "./sharing.mjs";
import { projectStudio, recognition } from "./studio.mjs";
import { houseCover, mast, mainFeeds, tabs, card, note } from "./board.mjs";
import { previewTools, readDraft, resumeData } from "./creator-tools.mjs";
import { shareFlow } from "./share-flow.mjs";
import { fillMetadata, homePreview, isHome } from "./preview.mjs";
import {
  extras,
  extraValues,
  creationSections,
  remixDialog,
  accessText,
} from "./creation.js";
import { ranker } from "./discovery.mjs";
import {
  sourceEditor,
  sourcePanel,
  sourceBadges,
  typeSelect,
} from "./source.js";
import { boardUI } from "./collaboration.js";
import { agentPage, uploadApproval } from "./agents.js";
import { published, keepAccess, bindClaim } from "./published.js";
import { privateReports, testing } from "./testing.js";
import { landscape, waves } from "./art.js";
const $ = (s) => document.querySelector(s),
  main = $("main"),
  modal = $("dialog");
const e = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const i = (name) => `<i style="--icon:url(/icons/${name}.svg)"></i>`;
const btn = (a, html, cl = "", label = "") =>
  `<button data-a="${a}" class="${cl}" ${label ? 'aria-label="' + label + '"' : ""}>${html}</button>`;
const categories = [
  "All projects",
  "Productivity",
  "Design",
  "Developer tools",
  "Music",
  "Games",
  "Other",
];
const session = await (await fetch("/session")).json();
$("footer").insertAdjacentHTML(
  "beforeend",
  '<span class="houseButton"></span>' +
    btn("tour", "How it works") +
    btn("agentShare", "Share through my agent") +
    (session.earlyAccess
      ? '<span class="accessInfo">Free during early access. No credit card required.</span>'
      : ""),
);
let list = [],
  view = "Explore",
  category = categories[0],
  kind = "",
  query = "",
  sort = "Default",
  active,
  cover = "",
  timer,
  dispose = () => {};
const avatar = (p) =>
  p.photo
    ? `<img class="avatar" alt="" referrerpolicy="no-referrer" src="https://avatars.githubusercontent.com/u/${p.photo}?s=180">`
    : `<span class="avatar">${e((p.name || p.handle || "Guest")[0])}</span>`;
let community = { notices: [], following: [] },
  feed =
    {
      "?feed=collaborate": "Collaborate",
      "?feed=open": "Open source",
      "?feed=remix": "Remixable",
      "?feed=feedback": "Needs feedback",
    }[location.search] || "Trending";
const handle = () =>
  location.pathname.startsWith("/@") ? location.pathname.slice(2) : "";
const feeds = [
  "Trending",
  "Open source",
  "Remixable",
  "Fresh builds",
  "Collaborate",
  "Needs testers",
  "Needs feedback",
  "Recently improved",
  "Following",
];
async function refresh() {
  const res = await fetch("/api?community=" + encodeURIComponent(handle()));
  if (!res.ok) return;
  community = await res.json();
  const bell = $(".bell");
  if (bell) bell.innerHTML = bellIcon();
}
function bellIcon() {
  const count = community.notices?.filter((n) => !n.seen).length;
  return i("bell") + (count ? "<span>" + count + "</span>" : "");
}
function dialog(title, content) {
  document.body.append($("#toast"));
  modal.innerHTML =
    '<div class="row"><h2 id="modalHeading">' +
    title +
    "</h2>" +
    btn("close", i("x"), "", "Close") +
    "</div>" +
    content;
  modal.showModal();
}
const byline = (p) =>
  (p.handle
    ? `<a class="creator" data-a="creator" href="/@${e(p.handle)}">${avatar(p)} @${e(p.handle)}</a>`
    : avatar(p) + (p.name === "Guest" && p.ownership ? "" : e(p.name))) +
  ownershipBadge(p, e);
const canSignIn = session.github || session.google || session.email;
const signIn = () =>
  canSignIn
    ? '<a class="primary" href="/signin">Sign in</a>'
    : "<aside>Sign-in is available on the production site.</aside>";
function profile() {
  const p = community.profile;
  if (!p) {
    main.innerHTML =
      "<h2>Creator unavailable</h2>" + btn("Explore", "Explore projects");
    return;
  }
  const projects = list.filter(
    (x) => x.handle === p.handle && x.visibility === "public",
  );
  const contributions = list.flatMap((x) =>
    (x.collaboration?.credits || [])
      .filter((c) => c.handle === p.handle)
      .map((c) => ({ ...c, project: x.title, id: x.id })),
  );
  const maintained = list.filter((x) => x.maintainers?.includes(p.handle));
  const ratings = p.rated ? Math.round((p.helpful * 100) / p.rated) + "%" : "—";
  main.innerHTML = `<div class="back">${btn("Explore", i("arrow-left") + "Explore")}${btn("copy", i("link") + "Copy profile link")}</div>
 <div class="profileHeader">${avatar(p)}<div><h1>${e(p.name)}</h1>${p.founding ? '<span class="founder">Founding member</span>' : ""}${p.photo ? `<a href="https://github.com/${e(p.handle)}" target="_blank" rel="noreferrer">@${e(p.handle)} ↗</a>` : "@" + e(p.handle)}</div>
 ${p.mine ? btn("account", i("pencil") + "Edit profile", "soft") : btn("follow", p.following ? "Unfollow" : i("plus") + "Follow", p.following ? "soft" : "primary")}</div>
 <div class="bio">${e(p.bio)}${p.website ? `<a href="${e(p.website)}" target="_blank" rel="noreferrer">${i("link")} ${e(new URL(p.website).hostname)}</a>` : ""}</div>
 <div class="numbers">${[
   [projects.length, "Projects"],
   [p.tested, "Exchange tests"],
   [ratings, "Helpful · " + p.rated + " rated"],
   [p.followers, "Followers"],
   [p.follows, "Following"],
 ]
   .map(([n, k]) => `<div><b>${n}</b>${k}</div>`)
   .join("")}</div>
 ${maintained.length ? '<h2 class="sectionTitle">Maintains</h2>' + maintained.map((x) => `<a class="activity" href="/p/${x.id}">${e(x.title)} →</a>`).join("") : ""}
 ${community.recognition?.length ? '<h2 class="sectionTitle">Helped improve</h2>' + community.recognition.map((x) => `<a class="activity" href="/p/${x.id}">${e(x.title)} →</a>`).join("") : ""}
 ${contributions.length ? '<h2 class="sectionTitle">Accepted contributions (' + contributions.length + ")</h2>" + contributions.map((c) => `<a class="activity" href="/p/${c.id}#collaboration">${i("users")} ${e(c.project)} · ${e(c.title)} <span>${e(c.role)}</span></a>`).join("") : ""}
 <h2 class="sectionTitle">Public projects</h2><div class="grid">${projects.map(cardHTML).join("") || "<p>No public projects yet.</p>"}</div>
 ${
   projects.length
     ? '<h2 class="sectionTitle">Recent activity</h2>' +
       projects
         .slice()
         .sort(
           (a, b) =>
             (b.updated || b.created || 0) - (a.updated || a.created || 0),
         )
         .slice(0, 5)
         .map(
           (x) =>
             `<a class="activity" href="/p/${x.id}">${i("history")} ${x.updated ? "Updated" : "Published"} ${e(x.title)} <span>${x.updated || x.created ? new Date(x.updated || x.created).toLocaleDateString() : ""}</span></a>`,
         )
         .join("")
     : ""
 }`;
  paint();
}
function exchange() {
  const mine = list.filter((p) => p.mine && !p.sample);
  const queue = list.filter(
    (p) =>
      (p.slots || p.mission) &&
      !p.mine &&
      !p.tested &&
      p.visibility === "public" &&
      !(p.mission?.requested && !p.slots),
  );
  main.innerHTML =
    mast("Exchange") +
    `<div class="exchangeAccount"><a href="/impact">Your impact →</a>
 ${community.me ? '<div class="wallet">' + i("coins") + " " + community.credits + (community.credits === 1 ? " credit" : " credits") + " available</div>" : signIn()}${btn("tour", "How it works", "soft")}</div>
 <div class="exchangeLayout"><section><h2>Ready to test</h2><aside>Earn one credit for a helpful Exchange report. Volunteer tests don’t use credits. Any creator offer is separate.</aside>
 ${queue.map((p) => `<div class="offer"><div class="mini">${preview(p)}</div><div><b>${e(p.title)}</b><p>${e(p.mission?.steps.split("\n")[0] || p.question)}</p><small>${p.mission ? p.mission.minutes + " min · " : ""}${p.slots ? p.slots + " open · +1 if helpful" : "Volunteer test"}${p.mission?.benefit ? " · " + e(p.mission.benefit) : ""}</small></div><a class="soft" href="/p/${p.id}">View task ${i("arrow-right")}</a></div>`).join("") || '<div class="vacant">' + i("inbox") + "<b>No open tasks for you right now</b><p>New requests from other creators will appear here.</p>" + btn("Explore", "Browse projects", "soft") + "</div>"}
 </section><section class="panel"><h2>Request testers</h2><aside>Start with 3 credits. Reserve 1 credit per tester. Cancel any unfilled slots to get those credits back.</aside>
 ${
   !community.me
     ? "<p>Sign in to earn and spend credits.</p>"
     : mine
         .map(
           (
             p,
           ) => `<div class="fund" data-project="${p.id}"><b>${e(p.title)}</b><p>${e(p.question || "Add a test task first.")}</p>
 ${
   p.visibility !== "public" || !p.question
     ? `<a href="/p/${p.id}">Edit to add a public task →</a>`
     : `<div class="fundRow">${
         community.credits
           ? `<select aria-label="Testers for ${e(p.title)}">${[1, 2, 3]
               .filter((n) => n <= community.credits)
               .map(
                 (n) =>
                   `<option value="${n}">${n} tester${n > 1 ? "s" : ""}</option>`,
               )
               .join("")}</select>${btn("fund", "Request", "primary")}`
           : "<small>No credits available</small>"
       }</div>${p.slots ? btn("refund", "Cancel " + p.slots + " open · Refund " + p.slots, "refund") : ""}`
 }</div>`,
         )
         .join("") ||
       "<p>Share a public project with a task to request feedback.</p>"
 }
 ${community.me ? btn("publish", i("plus") + "Share project", "soft") : ""}</section></div>`;
  paint();
}
function noticeLink(n) {
  if (n.message.startsWith("Revision · ") && n.feedbackRef)
    return "/p/" + n.id + "/revisions/" + n.feedbackRef;
  if (n.message.startsWith("Ready to integrate · "))
    return "/p/" + n.id + "/releases";
  if (n.message.startsWith("Team · "))
    return list.some((p) => p.id === n.id && (p.mine || p.maintaining))
      ? "/p/" + n.id + "/manage#team"
      : "/my-projects";
  if (n.message.startsWith("Your impact · "))
    return "/impact#" + (n.feedbackRef || n.id);
  if (n.message.startsWith("Tester update · "))
    return "/p/" + n.id + "/manage?feedback=" + (n.feedbackRef || 1);

  if (
    n.id &&
    /^(New private test report for |A tester is waiting for your rating on |New comment on |New bug report on )/.test(
      n.message,
    )
  )
    return "/p/" + n.id + "/manage";
  if (n.reviewVersion) return "/p/" + n.id + "/reviews/" + n.reviewVersion;
  if (
    /^Collaboration · (Contribution ready for review|@\S+ sent a prototype for review) · /.test(
      n.message,
    )
  )
    return "/reviews";
  if (n.id)
    return (
      "/p/" +
      n.id +
      (n.message.startsWith("Collaboration · ") ? "#collaboration" : "")
    );
  return n.message.startsWith("@")
    ? "/" + n.message.split(" ")[0]
    : "/exchange";
}
async function notifications() {
  await refresh();
  const rows = community.notices;
  dialog(
    "Notifications",
    rows.length
      ? rows
          .map(
            (n) =>
              `<a class="notice ${n.seen ? "" : "unread"}" href="${e(noticeLink(n))}"><div>${e(n.message)}${n.reviewVersion ? "<br><strong>Open private review →</strong>" : ""}<aside>${e(new Date(n.created).toLocaleString())}</aside></div>${i("chevron-right")}</a>`,
          )
          .join("")
      : "<p>New tests, feedback, saves and followers will appear here.</p>",
  );
  if (rows.some((n) => !n.seen)) {
    await post("readNotices", { through: rows[0].seq });
    await refresh();
  }
}

const id = () => location.pathname.split("/")[2];
function toast(s) {
  $("#toast").textContent = s;
  clearTimeout(timer);
  timer = setTimeout(() => ($("#toast").textContent = ""), 2900);
}
async function post(action, data = {}) {
  const res = await fetch("/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, action }),
  });
  const v = await res.json();
  if (!res.ok)
    throw Object.assign(Error(v.error || "Unable to save changes"), {
      field: v.field,
    });
  return v;
}
async function load() {
  await refresh();
  list = await (
    await fetch("/api?id=" + encodeURIComponent(id() || ""))
  ).json();
}
function navigate(path) {
  history.pushState(null, "", path);
  render();
  scrollTo(0, 0);
}
const routes = {
  Explore: "/explore",
  Exchange: "/exchange",
  Saved: "/saved",
  "My projects": "/my-projects",
};
function showDiscovery(root, mode) {
  import("./curation.mjs")
    .then(({ discovery }) => {
      if (root.isConnected)
        discovery({ root, mode, session, e, i, post, editor, categories });
    })
    .catch(
      () => (root.textContent = "Could not load discovery. Refresh to retry."),
    );
}
function showDrafts(projectId) {
  const drafts = (community.workDrafts || []).filter(
    (d) =>
      (!projectId || d.id === projectId) &&
      list.some((p) => p.id === d.id && p.visibility === "public"),
  );
  if (drafts.length)
    main.insertAdjacentHTML(
      "afterbegin",
      `<section class="resumeWork"><strong>My contribution drafts</strong>${drafts.map((d) => `<a href="/p/${e(d.id)}/review/${e(d.draft)}">${e(list.find((p) => p.id === d.id).title)} · ${d.ready ? "Review draft" : "Waiting for agent"} → <span>Expires ${e(new Date(d.expires).toLocaleString())}</span></a>`).join("")}</section>`,
    );
}
function render() {
  dispose();
  dispose = () => {};
  if ($("#toast").parentNode === modal) document.body.append($("#toast"));
  modal.close();
  if (!id())
    view =
      Object.keys(routes).find((v) => routes[v] === location.pathname) ||
      "Explore";
  document.title =
    (location.pathname === "/agents"
      ? "Agent access"
      : handle()
        ? "@" + handle()
        : view) + " · Made So Far";
  const homePage =
    location.pathname === "/" && !location.search.startsWith("?feed=");
  if (homePage) document.title = "Made So Far · Turn users into collaborators";
  const own = list.find((p) => p.id === house && p.collaboration?.enabled);
  $(".houseButton").innerHTML = own
    ? embed(house, "improve", "mascot", "light").html
    : "";
  $("nav").innerHTML =
    btn(
      "Home",
      '<img alt="" src="/mark.svg" width="38" height="38">Made So Far',
      "brand",
    ) +
    "<section>" +
    ["Explore", "Exchange", "Saved", "My projects"]
      .map((v, n) =>
        btn(
          v,
          i(["compass", "repeat-2", "bookmark", "folder"][n]) + v,
          !homePage &&
            location.pathname !== "/impact" &&
            location.pathname !== "/agents" &&
            view === v
            ? "selected"
            : "",
        ),
      )
      .join("") +
    "</section>" +
    btn("publish", i("plus") + "Add a project", "primary") +
    btn("alerts", bellIcon(), "bell", "Notifications") +
    btn(
      "account",
      community.me ? avatar(community.me) : i("circle-user-round"),
      "account",
      "Profile",
    );

  if (session.membership?.admin && !$("footer .adminLink"))
    $("footer").insertAdjacentHTML(
      "beforeend",
      '<a class="adminLink" href="/admin">Admin dashboard</a><a href="/curate">GitHub discovery</a>',
    );
  $("nav .selected")?.setAttribute("aria-current", "page");
  active = list.find((p) => p.id === id());
  if (location.pathname === "/impact")
    return impactPage({ main, e, post, signed: !!session.login });
  const revisionMatch = location.pathname.match(
    /^\/p\/([a-f0-9-]{36})\/revisions\/([a-f0-9-]{36})$/,
  );
  if (revisionMatch) {
    import("./revisions.js").then(({ revisionPage }) => {
      if (location.pathname === revisionMatch[0])
        revisionPage({ main, e, post, session, match: revisionMatch });
    });
    return;
  }
  const releaseMatch = location.pathname.match(
    /^\/p\/([a-f0-9-]{36})\/releases$/,
  );
  if (releaseMatch) {
    const path = location.pathname;
    import("./releases.js").then(({ releasePage }) => {
      if (location.pathname === path)
        releasePage({ id: releaseMatch[1], main, post, e, session });
    });
    return;
  }
  const reviewMatch = location.pathname.match(
    /^\/p\/([a-f0-9-]{36})\/reviews\/([a-f0-9-]{36})$/,
  );
  if (location.pathname === "/reviews" || reviewMatch) {
    import("./reviews.js").then(({ reviewPage }) => {
      if (
        location.pathname === "/reviews" ||
        location.pathname === reviewMatch?.[0]
      )
        reviewPage({ main, session, e, post, match: reviewMatch });
    });
    return;
  }
  if (active) document.title = active.title + " · Made So Far";
  if (["/invite", "/curate"].includes(location.pathname)) {
    const mode = location.pathname === "/invite" ? "invite" : "admin";
    document.title =
      (mode === "invite" ? "Project invitation" : "GitHub discovery") +
      " · Made So Far";
    if (mode === "admin" && !session.membership?.admin) {
      main.innerHTML =
        "<h2>Administrator access required</h2>" +
        (session.login ? "" : signIn());
      return;
    }
    main.innerHTML = '<section id="discovery"></section>';
    showDiscovery($("#discovery"), mode);
    return;
  }
  if (location.pathname === "/admin") {
    document.title = "Early access · Made So Far";
    main.innerHTML = "<p>Loading dashboard…</p>";
    if (!session.membership?.admin) {
      main.innerHTML =
        "<h2>Administrator access required</h2><p>Use your administrator account to open this page.</p>" +
        (session.login ? "" : signIn());
      return;
    }
    import("./admin.js").then(({ dashboard }) => {
      if (location.pathname === "/admin") dashboard(main);
    });
    return;
  }
  if (location.pathname === "/agents") {
    const connect = new URLSearchParams(location.search).get("connect");
    if (/^[a-f0-9-]{36}$/.test(connect))
      return approveConnection({ main, post, e, session, id: connect });
    const upload = location.hash.match(/^#upload=([a-f0-9-]{36})$/);
    if (upload)
      return uploadApproval({
        id: upload[1],
        post,
        main,
        e,
        session,
        list,
        editor,
      });
    agentPage({ main, me: community.me, signIn, post, e, i, dialog });
    const login = main.querySelector('a[href="/signin"]');
    if (login)
      login.onclick = () => sessionStorage.setItem("agentReturn", "/agents");
    return;
  }
  if (handle()) return profile();
  if (location.pathname === "/exchange") return exchange();
  if ((active?.mine || active?.maintaining) && !active.sample) {
    if (location.pathname === "/p/" + active.id + "/manage")
      return manageProject(active);
    if (active.mine && history.state?.published === active.id && !location.hash)
      return published(main, active, { e, i, session, navigate, post });
  }
  if (location.pathname.endsWith("/manage")) {
    main.innerHTML =
      "<h2>Creator access required</h2><p>Open this dashboard in the browser you used to publish or sign in with the creator account.</p>" +
      (!session.login ? signIn() : "") +
      '<p><a href="/my-projects#recover">Recover a guest project with a saved code →</a></p>';
    const login = main.querySelector('a[href="/signin"]');
    if (login)
      login.onclick = () =>
        sessionStorage.setItem("agentReturn", location.pathname);
    return;
  }
  if (active) return detail(active);
  if (id()) {
    main.innerHTML =
      "<h2>Project unavailable</h2>" + btn("Explore", "Back to Explore");
    return;
  }
  if (homePage) {
    main.innerHTML = landing(list);
    showDrafts();
    return;
  }
  const explore = view === "Explore";
  main.innerHTML =
    mast(view) +
    `
 <section id="creations" aria-label="Creations">
 <section class="bar">
 ${explore ? '<div class="feeds">' + tabs(feed, feeds, btn) + "</div>" : ""}
 <div class="finder"><div class="search">${i("search")}<input type="search" aria-label="Search projects" maxlength="300" placeholder="Search projects" value="${e(query)}"><kbd>/</kbd></div>
 <button class="adjust" aria-label="Filters" aria-controls="filters">${i("sliders-horizontal")}</button></div></section>
 <div class="browseTools" id="filters">
 ${explore ? `<select aria-label="Project feed" id="projectFeed">${feeds.map((v, n) => `<option value="${n}" ${v === feed ? "selected" : ""}>${v === "Trending" ? "All projects" : v}</option>`).join("")}</select>` : ""}
 ${typeSelect(kind, true)}
 <select aria-label="Category" id="browseCategory">${categories.map((c, n) => `<option value="${c}" ${category === c ? "selected" : ""}>${n ? c : "All categories"}</option>`).join("")}</select>
 <label class="sort">${i("arrow-up-down")}<select aria-label="Sort projects">${["Default", "Newest", "Most feedback"].map((s) => `<option ${s === sort ? "selected" : ""}>${s}</option>`).join("")}</select>${i("chevron-down")}</label></div><div class="grid"></div></section>`;
  if (view === "My projects") {
    $("#creations").insertAdjacentHTML(
      "beforebegin",
      '<section id="teamInvites"></section><section id="recoverGuest"></section>',
    );
    invitationsFor(list, e, post);
    recoveryPanel($("#recoverGuest"), { session, post });
  }
  if (view === "My projects" && session.login) {
    $("#creations").insertAdjacentHTML(
      "beforebegin",
      '<section id="claimed"></section>',
    );
    showDiscovery($("#claimed"), "mine");
  }
  $(".search input").oninput = (ev) => {
    query = ev.target.value;
    grid();
  };
  $(".browseTools [name=kind]").onchange = (ev) => {
    kind = ev.target.value;
    grid();
  };
  $("#browseCategory").onchange = (ev) => {
    category = ev.target.value;
    grid();
  };
  $(".sort select").onchange = (ev) => {
    sort = ev.target.value;
    grid();
  };
  const toggle = $(".adjust"),
    filters = $("#filters");
  function expand(show) {
    filters.hidden = !show;
    toggle.setAttribute("aria-expanded", String(show));
  }
  expand(
    !!kind ||
      category !== categories[0] ||
      sort !== "Default" ||
      (explore && !mainFeeds.includes(feed)),
  );
  toggle.onclick = () => expand(filters.hidden);
  if (explore) {
    $(".feeds .current")?.setAttribute("aria-pressed", "true");
    $("#projectFeed").onchange = (ev) => changeFeed(Number(ev.target.value));
  }
  grid();
}
const cardHTML = (p) =>
  card(p, { e, i, preview, byline, save, feedback: feed === "Needs feedback" });
function changeFeed(index) {
  feed = feeds[index];
  const slug = {
    Collaborate: "collaborate",
    "Open source": "open",
    Remixable: "remix",
    "Needs feedback": "feedback",
  }[feed];
  history.replaceState(null, "", slug ? "/explore?feed=" + slug : "/explore");
  sort = "Default";
  render();
  $(".feeds .current")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
function grid() {
  const scoreQuery = ranker(query),
    scores = new Map(list.map((p) => [p.id, scoreQuery(p)]));
  let rows = list.filter(
    (p) =>
      (view === "Explore"
        ? p.visibility === "public"
        : view === "Saved"
          ? p.saved
          : p.mine ||
            p.maintaining ||
            p.collaboration?.involved ||
            p.collaboration?.credits.some((c) => c.handle === session.login)) &&
      (!kind || (!p.sample && (p.kind || "Application") === kind)) &&
      (category === categories[0] || category === p.category) &&
      (view !== "Explore" ||
        (feed === "Open source"
          ? p.source?.openSource
          : feed === "Remixable"
            ? p.source?.remixable
            : feed === "Collaborate"
              ? p.collaboration?.enabled
              : feed === "Following"
                ? community.following.includes(p.handle)
                : feed === "Needs testers"
                  ? p.slots > 0
                  : feed === "Needs feedback"
                    ? !!p.question || p.slots > 0
                    : feed === "Recently improved"
                      ? !!p.updated
                      : feed === "Fresh builds"
                        ? !p.sample
                        : true)) &&
      scores.get(p.id) > 0,
  );
  const now = Date.now();
  const trend = (p) =>
    p.sample
      ? -1000 + p.likes
      : (1 + p.likes + 2 * p.comments.length) /
        Math.pow(
          1 +
            Math.max(0, now - (p.updated || p.created || now - 7 * 86400000)) /
              86400000,
          0.65,
        );
  const score = (p) =>
    sort === "Most feedback"
      ? p.comments.length
      : sort === "Newest"
        ? p.created || 0
        : feed === "Recently improved" && view === "Explore"
          ? p.updated
          : view === "Explore" && feed === "Trending"
            ? trend(p)
            : p.created || 0;
  rows.sort(
    (a, b) =>
      (sort === "Default" && query.trim()
        ? scores.get(b.id) - scores.get(a.id)
        : 0) || score(b) - score(a),
  );
  // Surface one accessible starting point without reordering searches or manual sorts.
  if (
    view === "Explore" &&
    feed === "Trending" &&
    sort === "Default" &&
    !query.trim()
  ) {
    const first = rows.findIndex((p) => p.demoInfo?.access === "guest");
    if (first > 0) rows.unshift(...rows.splice(first, 1));
    rows.sort(
      (a, b) => Number(!!b.source?.remixable) - Number(!!a.source?.remixable),
    );
  }
  if (
    !rows.length &&
    view === "Explore" &&
    feed === "Collaborate" &&
    !query.trim() &&
    !kind &&
    category === categories[0]
  ) {
    $(".grid").innerHTML =
      `<div class="empty inviteTeam"><h2>What could someone help you build?</h2><p>No open tasks yet. Pick one small change, describe how to test it and invite someone to send a preview.</p><p>Already shared a project? Sign in and open your public project in My projects to manage the team.</p>${btn("inviteTeam", "Share a project with a task", "primary")} ${btn("My projects", "My projects", "soft")}</div>`;
    return;
  }
  $(".grid").innerHTML =
    rows.map(cardHTML).join("") ||
    `<div class="empty"><h2>${query || kind || category !== categories[0] ? "No matching projects" : view === "Explore" && ["Open source", "Remixable"].includes(feed) ? "No " + feed.toLowerCase() + " creations yet" : view === "Saved" ? "No saved projects yet" : view === "Explore" && feed === "Collaborate" ? "No open opportunities yet" : view === "Explore" && feed === "Following" ? "Follow a creator to see their projects here" : view === "Explore" && feed === "Needs testers" ? "No open test requests yet" : view === "Explore" && feed === "Recently improved" ? "No updates yet" : "No projects yet"}</h2>${view === "My projects" ? btn("publish", "Share project", "primary") : btn("Explore", "Explore all projects", "primary")}</div>`;
  paint();
}
const save = (p) =>
  btn(
    "saved",
    i("bookmark"),
    "save " + (p.saved ? "on" : ""),
    p.saved ? "Remove bookmark" : "Save project",
  );
const stats = (p) =>
  btn(
    "liked",
    i("heart") + p.likes,
    "like " + (p.liked ? "on" : ""),
    "Like project",
  ) + btn("feedback", i("message-circle") + p.comments.length, "", "Feedback");
function preview(p) {
  if (
    p.id === "f29e8560-4c16-4a2d-be28-afdd35bdb227" &&
    isHome(p.url, location.origin)
  )
    return houseCover();
  const art = {
    waves: `<canvas></canvas><strong>${i("audio-lines")} Sonic Bloom</strong><div class="controls">${i("skip-back")}<b>${i("play")}</b>${i("skip-forward")}</div>`,
    habits: `<div class="paper"><strong>Weekly habits</strong><span> This week ⌄</span><div class="week"><div></div>${"MTWTFSS"
      .split("")
      .map((l) => "<div>" + l + "</div>")
      .join(
        "",
      )}${["🏃 Run", "📖 Read", "💧 Water", "🌱 Meditate"].map((s, j) => "<div>" + s + "</div>" + Array.from({ length: 7 }, (_, k) => `<button style="--c:${["#ff9057", "#b396fc", "#75bafc", "#61c9a1"][j]}" class="${k < 5 && k !== j + 1 ? "done" : ""}" aria-label="${s} day ${k + 1}">✓</button>`).join("")).join("")}</div></div>`,
    timer:
      "<span>F O C U S</span><strong>25:00</strong><button>▷ &nbsp; Start focus</button>",
    code: '<div class="editor">🔴 🟡 🟢　 data.json<pre>{\n  "project": "Made So Far",\n  "active": true,\n  "tags": ["tools", "web"]\n}</pre></div>',
    colors:
      '<strong>Hue Studio</strong><div class="palette">' +
      ["ff7855", "fca6c3", "ffe696", "bfa6fc", "7154de"]
        .map((c) => '<div style="background:#' + c + '"></div>')
        .join("") +
      "</div>",
    game: "<canvas></canvas><strong>Cloud Hop</strong><span>▶ PLAY</span>",
  };
  return `<div class="art ${p.sample ? p.id : "custom"}">${p.sample ? art[p.id] : p.cover ? '<img src="' + p.cover + '" alt="">' : "<strong>" + e(p.title) + "</strong>"}</div>`;
}
function paint() {
  document.querySelectorAll(".waves canvas").forEach(waves);
  document.querySelectorAll(".game canvas").forEach((c) => landscape(c, true));
  document.querySelectorAll(".card .art").forEach((a) => (a.inert = true));
}
function manageProject(p) {
  const path = "/p/" + p.id;
  document.title = "Manage " + p.title + " · Made So Far";
  main.innerHTML = `<section class="manageProject">
 <a href="/my-projects">← My projects</a>
 <h1>${e(p.title)}</h1>
 <div class="creatorQueue"><a href="${path}">View project →</a>${p.mine ? btn("edit", "Edit project", "soft") : "<b>Maintainer</b>"}
 ${session.login && p.mine ? `<a href="/agents">${session.hasReviewAgent ? "Manage agents" : "Connect my agent"}</a>` : ""}</div>
 ${p.mine ? (session.login ? '<div id="verifyWebsite"></div>' : keepAccess(p, session)) : ""}
 ${p.maintainers ? '<section id="teamPanel"></section>' : ""}
 <section id="creatorDesk" aria-label="Creator dashboard"></section>
 ${session.login && p.visibility === "public" ? `<div class="creatorQueue"><a href="${path}#collaboration">Manage collaboration →</a><a href="/reviews">Reviews &amp; alerts</a>${p.mine ? `<a href="${path}/releases">Accepted changes &amp; releases →</a>` : ""}${p.mine ? '<a href="/exchange">Request testers</a>' : ""}</div>` : ""}
 <section id="projectLog" hidden></section>
 <div id="inbox" class="reports" hidden></div>
 ${p.comments.length ? `<section class="panel"><h2 class="publicHeading">Public comments (${p.comments.length})</h2><div id="insights"></div>${p.comments.map((c) => `<section class="comment"><b>${e(c.name)}</b> · ${e(c.type)}<p>${e(c.message)}</p><span data-recognition="${e(c.reference)}">${recognition(c)}</span></section>`).join("")}</section>` : ""}
 </section>`;
  bindClaim(p);
  teamPanel(p, { post, e, handle: session.login });
  if (session.login && p.mine)
    verificationPanel($("#verifyWebsite"), p, { post, e });
  else bindBackup(p, post);
  projectStudio(p, { post, e, i, dialog, modal, toast });
  const inbox = $("#inbox");
  if (p.mine || p.reportAccess) {
    privateReports(inbox, p.id, { post, e, i });
    $(".refreshDesk").addEventListener("click", () =>
      privateReports(inbox, p.id, { post, e, i }),
    );
  }
  if (p.mine && p.comments.length) insights(p);
  const seen = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) {
      seen.disconnect();
      post("activity", { event: "creatorVisit", id: p.id }).catch(() => {});
    }
  });
  seen.observe($("#inbox"));
  if (p.comments.length) seen.observe($(".publicHeading"));
  dispose = () => seen.disconnect();
}

function detail(p) {
  const referral = new URLSearchParams(location.search).get("button");
  const requested =
    referral ||
    (location.hash.startsWith("#join-") ? location.hash.slice(6) : "");
  const direct =
    requested && invitations(p).includes(requested) ? requested : "";
  if (direct && referral && !p.mine && !p.sample)
    post("button", { id: p.id, event: "visit" }).catch(() => {});
  if (
    !p.sample &&
    (reviewId() ||
      (!p.mine &&
        p.visibility === "public" &&
        p.collaboration?.enabled &&
        (direct === "improve" ||
          direct === "team" ||
          location.hash === "#build")))
  ) {
    if (!reviewId())
      post("activity", { id: p.id, event: "projectVisit" }).catch(() => {});
    dispose = buildPage(p, {
      main,
      e,
      post,
      signed: !!session.login,
      pending: community.workDrafts,
    });
    return;
  }
  const demoUrl = p.demoInfo?.url || p.url;
  const home = !p.demo && isHome(demoUrl, location.origin);
  const external = p.demoInfo?.mode === "external";
  const canPreview =
    !external && (home ? window === window.top : demoUrl?.startsWith("https:"));
  const hasBoard = !!(
    p.collaboration &&
    (p.mine ||
      p.maintaining ||
      p.collaboration.enabled ||
      p.collaboration.credits.length ||
      p.collaboration.participant)
  );
  const byCreator = `<div class="row by">${byline(p)} · ${e(p.category)}${stats(p)}</div>`;
  main.innerHTML = `<div class="back">${btn("back", i("arrow-left") + view)}${p.sample ? btn("copy", i("link") + "Copy link") : p.mine ? "" : btn("shareProject", i("share-2") + "Share project", "soft")}${p.mine ? btn("edit", "Edit project") : ""}</div>
 <section class="creationHeading"><div><h1>${e(p.title)}</h1>${byCreator}</div>${p.sample ? "<small>Interactive sample</small>" : sourceBadges(p, e)}</section>
 ${teamLine(p, e)}
 ${(p.mine || p.maintaining) && !p.sample ? `<div class="creatorQueue"><a href="/p/${p.id}/manage">My dashboard →</a>${btn("shareProject", "Share project", "soft")}</div>` : ""}
 <div class="details"><div><div class="soFar">${e(p.description || p.category)}</div>
 ${
   p.sample
     ? "<aside>Interactive sample · Example creator and activity</aside>"
     : `<section class="testIntro">
 <div class="testLabel">${i("pencil")} Up next</div><strong>${e(p.question || "Try the main feature. What was easy, and where did you get stuck?")}</strong>
 ${missionView(p, e)}<div class="tryMeta">${e([accessText(p), external ? "Opens in a new tab" : home ? "Uses your current session" : p.demo ? "Standalone demo" : new URL(demoUrl).hostname].filter(Boolean).join(" · "))}</div>
 <div class="row links">${p.demo || canPreview ? btn("preview", i("play") + (p.demo ? "Try demo" : "Try it"), "primary") : ""}<a class="${p.demo || canPreview ? "external" : "primary"}" data-launch href="${e(demoUrl)}" target="_blank" rel="noopener noreferrer">Open app ${i("arrow-up-right")}</a>${btn("feedback", i("message-circle") + "Give feedback", "soft")}${hasBoard ? '<button class="soft improve">' + i("users") + (p.mine || p.maintaining ? "Collaboration" : p.collaboration.enabled ? "Build with me" : "View team") + "</button>" : ""}</div><aside class="previewHint"></aside>
 <div id="reward"></div></section>`
 }
 <div id="play"></div><div id="live"></div><div class="preview">${preview(p)}${save(p)}</div><section id="projectLog" hidden></section></div>
 <section class="panel feedbackPanel">${p.sample ? note(p, e, i) : ""}<h2>Give feedback</h2>
 <div id="testing"></div>
 <div id="publicEntry"><p>Everyone with the project link can read your comment.</p>
 <form id="feedback"><select name="type" aria-label="Feedback type"><option>General</option><option>Idea</option><option>Bug</option><option>Design</option></select>
 <textarea name="message" aria-label="Feedback message" maxlength="1200" placeholder="Share your feedback…" required></textarea><input name="name" aria-label="Your name (optional)" maxlength="40" placeholder="Your name (optional)" value="${e(localStorage.name || session.login || "")}"><button class="primary">Post public comment</button></form></div>

 <h2 class="publicHeading">Public comments (${p.comments.length})</h2>

 ${p.comments.map((c) => `<section class="comment"><b>${e(c.name)}</b> · ${e(c.type)}<p>${e(c.message)}</p><span data-recognition="${e(c.reference)}">${recognition(c)}</span></section>`).join("")}</section></div>`;
  paint();
  if (!p.sample) {
    projectStudio(p, { post, e, i, dialog, modal, toast });

    const left = $(".details>div");
    sourcePanel({ p, e, i, left, dialog });
    if (hasBoard) {
      left.insertAdjacentHTML(
        "beforeend",
        '<section aria-label="Collaboration" id="collaboration" class="workBoard">Loading opportunities…</section>',
      );
      boardUI({
        connected: session.hasReviewAgent,
        handle: community.me?.handle,
        p,
        box: $("#collaboration"),
        e,
        i,
        post,
        dialog,
        modal,
        signed: !!session.login,
        changed: async () => {
          await load();
          if (active?.id === p.id) {
            const updated = list.find((x) => x.id === p.id);
            if (updated) {
              p.collaboration = updated.collaboration;
            }
          }
        },
      });
    }
  }
  if (!p.sample)
    creationSections(p, {
      direct,
      post,
      signed: !!session.login,
      left: $(".details>div"),
      e,
      i,
      dialog,
      editor,
      hasBoard,
    });
  if (p.mission && $(".details .invitation"))
    $(".testIntro").after($(".details .invitation"));
  if (requested && !direct)
    toast(
      "That invitation is no longer available. See the current options below.",
    );
  if (direct === "feedback" || location.hash === "#give-feedback")
    $(".links [data-a=feedback]")?.click();
  if (!direct && !location.hash && !p.sample) showDrafts(p.id);
  if (p.sample) play(p.id);

  if (!p.sample) {
    const cleanup = dispose;
    const previewReady =
      !p.demo && !home && canPreview
        ? preparePreview(p)
        : Promise.resolve(home && canPreview);
    const stop = testing(
      {
        ...p,
        url: demoUrl,
        inlinePreview: canPreview && (home || p.demoInfo?.mode === "demo"),
      },
      {
        signed: !!community.me,
        post,
        e,
        i,
        openDemo: async () => {
          if (!(p.demo || (await previewReady)) || active?.id !== p.id)
            return false;
          if (!$("#live iframe")) livePreview(p);
          $("#live").scrollIntoView({ block: "start" });
          return true;
        },
      },
    );
    dispose = () => {
      stop();
      cleanup();
    };
  }
}
function insights(p) {
  const box = $("#insights");
  if (!p.comments.length) {
    box.innerHTML = "";
    return;
  }
  const counts = new Map();
  for (const { type } of p.comments)
    counts.set(type, 1 + (counts.get(type) || 0));
  box.innerHTML =
    '<div class="breakdown">' +
    Array.from(
      counts,
      ([k, v]) => "<small>" + v + " " + e(k) + "</small>",
    ).join("") +
    "</div>" +
    (session.ai
      ? btn("summarize", i("sparkles") + "Summarize feedback", "soft") +
        "<aside>Summarizing sends up to 50 recent messages and their categories to OpenAI.</aside>"
      : "<aside>Configure OPENAI_API_KEY for AI summaries.</aside>") +
    '<div class="result"></div>';
}
async function preparePreview(p) {
  const button = $("[data-a=preview]"),
    link = $(".links a"),
    note = $(".links + aside");
  button.disabled = true;
  button.textContent = "Checking preview…";
  const result = await post("preview", { id: p.id }).catch(() => ({
    mode: "unknown",
  }));
  if (!button.isConnected) return;
  const health = $(".demoState");
  if (health && result.mode !== "unknown")
    health.textContent = "Demo page reachable · checked recently";
  if (health && result.mode === "unknown")
    health.textContent = "Could not confirm page availability";
  if (result.mode === "live") {
    button.disabled = false;
    button.innerHTML =
      i("play") + (p.demoInfo?.mode === "demo" ? "Try demo" : "Live preview");
    return true;
  }
  button.remove();
  link.className = "primary";
  link.innerHTML = "Open app in new tab " + i("arrow-up-right");
  note.textContent =
    result.mode === "external"
      ? "This site blocks embedded previews. Open it in a new tab to try it, then return here to leave feedback."
      : "We couldn’t verify the embedded preview. You can still try the app in a new tab.";
  if (result.image) {
    const img = new Image();
    img.alt = p.title + " screenshot";
    img.src = result.image;
    $(".details .art").replaceChildren(img);
  }
  const art = $(".details .art");
  const target = link.cloneNode(false);
  target.className = "previewLink";
  target.setAttribute("aria-label", "Open " + p.title + " in a new tab");
  art.replaceWith(target);
  target.append(art);
}
function livePreview(p) {
  p = { ...p, url: p.demoInfo?.url || p.url };
  const home = !p.demo && isHome(p.url, location.origin);
  const box = $("#live"),
    shown = !!box.firstChild;
  if (!shown) $(".details").dispatchEvent(new Event("previewopen"));
  $(".details .preview").hidden = !shown;
  $("[data-a=preview]").innerHTML = shown
    ? i("play") +
      (p.demo || p.demoInfo?.mode === "demo" ? "Try demo" : "Live preview")
    : i("x") + "Close preview";
  box.innerHTML = shown
    ? ""
    : '<div class="previewbar">' +
      (p.demo ? "Sandboxed HTML demo" : e(new URL(p.url).hostname)) +
      btn("reset", i("rotate-ccw") + "Reload") +
      '</div><iframe title="Live app" referrerpolicy="no-referrer" ' +
      (home ? "" : 'sandbox="allow-scripts" credentialless ') +
      'src="' +
      (home ? homePreview : p.demo ? "/demo/" + p.id : e(p.url)) +
      '"></iframe><aside>' +
      (p.demo
        ? "Use sample data only. Reload to reset the demo."
        : home
          ? "You’re using the live site. Close the preview to return to feedback."
          : "Live external site. Use sample data only. If embedding is blocked, choose Open app.") +
      "</aside>";
}
function editor(p = {}) {
  document.body.append($("#toast"));
  cover = p.cover || "";
  modal.innerHTML = `<div class="row"><h2 id="modalHeading">${p.draft ? "Review project" : p.id ? "Edit project" : "Share project"}</h2>${btn("close", i("x"), "", "Close")}</div>
 ${!session.login && canSignIn ? '<a class="agentLink" id="draftLogin" href="/signin">Sign in to publish under your profile →</a>' : ""}
 <form id="editor">${[
   ["url", "App URL", 2048, "https://myapp.com"],
   ["title", "Project name", 70, "My app"],
   ["description", "Made so far", 220, "What can people try today?"],
   [
     "question",
     "Test task or feedback question (optional)",
     200,
     "What would you like someone to try or explain?",
   ],
 ]
   .map(
     ([key, title, max, ph]) =>
       `<label>${title}<input name="${key}" maxlength="${max}" placeholder="${ph}" value="${e(p[key])}" ${key == "title" || key == "url" ? "required" : ""}></label>${key === "url" ? '<div class="generate"><button type="button" class="soft" id="capture">' + i("scan") + 'Generate preview</button><span>From a public HTTPS page</span></div><div id="captureStatus" role="status"></div><img id="thumbnail" alt="Cover preview" hidden>' : ""}`,
   )
   .join("")}
 <div class="pair"><label>Creator<input name="name" maxlength="40" placeholder="Your name" value="${e(p.name || localStorage.name || session.login || "")}"></label><label>Category<select name="category" aria-label="Category">${categories
   .slice(1)
   .map((s) => `<option ${p.category === s ? "selected" : ""}>${s}</option>`)
   .join("")}</select></label></div>
 <label>Creation type${typeSelect(p.kind)}</label>
 ${extras(p, list, e)}
 <details class="sectionForm sourceForm" ${p.sourceUpload || p.source || p.repository ? "open" : ""}><summary>Share source · ZIP, agent or GitHub</summary><div class="sourceEditor"></div></details>
 <label>Cover image (optional)<input type="file" accept="image/*"></label>
 <details class="localDemo"><summary>${p.demo ? "Replace or remove HTML demo" : "Add a standalone demo"}</summary>
 <aside>One HTML file with inline CSS and scripts, up to 400 KB. Use sample data only. Anyone with the link can read the file. External resources and API requests are blocked by the demo policy.</aside>
 <input type="file" id="demoFile" aria-label="HTML demo" accept=".html,.htm">
 ${p.demo ? '<label class="remove"><input type="checkbox" name="removeDemo"> Remove current demo</label>' : ""}</details>
 <label>Visibility<select name="visibility" aria-label="Visibility"><option value="unlisted">Unlisted · Link only</option><option value="public" ${p.id && p.visibility === "public" ? "selected" : ""}>Public · Listed on the noticeboard</option></select></label>
 ${
   !p.id && community.credits
     ? '<label>Request testers<select name="testers" aria-label="Request testers"><option value="0">No request</option>' +
       [1, 2, 3]
         .filter((n) => n <= community.credits)
         .map(
           (n) =>
             '<option value="' +
             n +
             '">' +
             n +
             " tester" +
             (n > 1 ? "s" : "") +
             " · " +
             n +
             " credit" +
             (n > 1 ? "s" : "") +
             "</option>",
         )
         .join("") +
       "</select></label><aside>Requires a public project with a test task.</aside>"
     : ""
 }
 <aside>${session.login ? "Managed by @" + e(session.login) : "You can manage this project from this browser."}</aside>
 <button class="primary">${p.id ? "Save changes" : "Publish project"}</button></form>${p.id ? btn("delete", "Delete project", "danger") : ""}`;
  const f = $("#editor");
  f.creation = p;
  if (!p.id) {
    const options = document.createElement("details");
    options.className = "sectionForm extras";
    options.innerHTML =
      "<summary>More options · source, demo & setup</summary>";
    options.open = !!(
      p.sourceUpload ||
      p.repository ||
      (p.kind && p.kind !== "Application") ||
      p.question
    );
    const visibility = f.elements.visibility.closest("label");
    f.insertBefore(options, visibility);
    for (const node of [...f.children]) {
      if (
        node.matches(".pair,.sectionForm:not(.extras),.localDemo") ||
        node.contains(f.elements.question) ||
        node.contains(f.elements.kind) ||
        node.querySelector('input[type="file"]')
      ) {
        if (node !== options && !node.classList.contains("originBox"))
          options.append(node);
      }
    }
    const testers = f.elements.testers?.closest("label");
    if (testers) options.append(testers, testers.nextElementSibling);
    const origin = f.querySelector(".originBox");
    if (origin) f.insertBefore(origin, options);
  }
  if (p.from && !session.login) {
    f.querySelector("button.primary").hidden = true;
    const hint = document.createElement("aside");
    hint.textContent =
      "Sign in above to publish a remix with your creator credit.";
    f.append(hint);
  }

  f.addEventListener(
    "invalid",
    (ev) => {
      for (const section of f.querySelectorAll("details"))
        if (section.contains(ev.target)) section.open = true;
    },
    true,
  );
  if (p.from || p.remix) {
    const origin = p.remix || list.find((x) => x.id === p.from);
    if (
      !origin ||
      (p.from &&
        (!origin.source?.remixable || origin.source.revision !== p.revision))
    ) {
      f.querySelector(".originBox").textContent =
        "Source unavailable or changed. Reopen the original to start a new remix.";
      f.dataset.stale = "1";
      f.querySelector("button.primary").disabled = true;
    }
  }

  f.getSource = sourceEditor({
    f,
    p,
    e,
    post,
    handle: community.me?.handle,
    signed: !!session.login,
  });
  const login = $("#draftLogin");
  if (login)
    login.onclick = () => {
      const params = new URLSearchParams();
      for (const k of [
        "url",
        "title",
        "description",
        "category",
        "question",
        "kind",
        "repository",
      ])
        params.set(k, f.elements[k].value);
      if (p.from) {
        params.set("from", p.from);
        params.set("revision", p.revision);
        params.set("changes", f.elements.changes?.value || "");
      }
      sessionStorage.setItem("agentReturn", "/share#share?" + params);
    };
  if (f.elements.testers) {
    const sync = () => {
      f.elements.testers.disabled =
        f.elements.visibility.value !== "public" ||
        !f.elements.question.value.trim();
      if (f.elements.testers.disabled) f.elements.testers.value = "0";
    };
    f.elements.visibility.onchange = sync;
    f.elements.question.oninput = sync;
    sync();
  }
  if (session.hosted) f.querySelector(".localDemo").hidden = true;
  f.dataset.id = p.id || "";
  f.elements.url.onblur = () => {
    try {
      let u = f.elements.url;
      if (u.value && !u.value.includes("://")) u.value = "https://" + u.value;
      if (!f.elements.title.value)
        f.elements.title.placeholder = new URL(u.value).hostname
          .replace(/^www\./, "")
          .split(".")[0]
          .replace(/^./, (x) => x.toUpperCase());
    } catch {}
  };
  const shot = $("#thumbnail"),
    status = $("#captureStatus"),
    capture = $("#capture");
  const refreshCover = () => {
    shot.hidden = !cover;
    if (cover) shot.src = cover;
  };
  refreshCover();
  const lock = (busy) => {
    capture.disabled = busy;
    f.querySelector("button.primary").disabled = busy || !!f.dataset.stale;
    f.querySelector('input[accept="image/*"]').disabled = busy;
    f.elements.url.readOnly = busy;
  };
  capture.onclick = async () => {
    f.elements.url.onblur();
    if (!f.elements.url.value) {
      f.elements.url.reportValidity();
      return;
    }
    lock(true);
    status.textContent = "Capturing page…";
    try {
      const result = await post("capture", { url: f.elements.url.value });
      if (!f.isConnected || !modal.open) return;
      fillMetadata(f.elements, result);
      cover = result.cover;
      refreshCover();
      await f.captured?.(result);
      status.textContent = "Review your cover and details before publishing.";
    } catch (err) {
      status.textContent = err.message;
    } finally {
      lock(false);
    }
  };
  f.querySelector('input[accept="image/*"]').onchange = async (ev) => {
    lock(true);
    try {
      const img = await createImageBitmap(ev.target.files[0]),
        c = document.createElement("canvas");
      c.width = 960;
      c.height = 540;
      const s = Math.max(960 / img.width, 540 / img.height);
      c.getContext("2d").drawImage(
        img,
        (960 - img.width * s) / 2,
        (540 - img.height * s) / 2,
        img.width * s,
        img.height * s,
      );
      if (f.isConnected && modal.open) {
        cover = c.toDataURL("image/jpeg", 0.86);
        f.saveDraft?.();
        refreshCover();
      }
    } catch {
      status.textContent = "Choose a valid image";
    } finally {
      lock(false);
    }
  };
  const embedding = previewTools(f, post);
  if (!p.id) {
    f.clearCapture = () => {
      cover = "";
      refreshCover();
      status.textContent = "";
    };
    if (p.curationId) {
      f.querySelector('[name="repository"]').readOnly = true;
      f.querySelector(".clearRepo").hidden = true;
    }
    shareFlow({
      f,
      p,
      login,
      session,
      credits: community.credits || 0,
      e,
      i,
      capture,
      getCover: () => cover,
      post,
      embedding,
      editor,
    });
  }
  modal.onclose = () => {
    embedding.close();
    f.stopDraft?.();
  };
  modal.showModal();
}
document.onsubmit = async (ev) => {
  ev.preventDefault();
  const f = ev.target,
    d = Object.fromEntries(new FormData(f));
  try {
    if (f.id === "creatorForm") {
      await post("editProfile", d);
      localStorage.name = d.name;
      location.assign("/@" + community.me.handle);
      return;
    }
    localStorage.name = d.name;
    if (f.id === "profile") {
      modal.close();
      toast("Profile saved");
      return;
    }
    if (f.id === "editor") {
      const file = f.querySelector("#demoFile").files[0];
      if (file && (file.size > 400000 || !/[.]html?$/i.test(file.name)))
        throw Error("Choose an HTML file up to 400 KB.");
      const demo = file ? await file.text() : "";
      if (file && !demo.trim()) throw Error("Choose a non-empty HTML file.");
      const submit = f.querySelector("button.primary");
      if (submit.disabled || submit.hidden) return;
      submit.disabled = true;
      let r;
      try {
        r = await post("publish", {
          ...d,
          ...extraValues(f, f.creation, d),
          source: f.getSource(),
          curationId: f.creation.curationId,
          opportunity: f.job?.(),
          testers: Number(d.testers || 0),
          cover,
          demo,
          id: f.dataset.id,
        });
      } finally {
        if (!r) submit.disabled = false;
      }
      f.clearDraft?.();
      const managing = f.dataset.id && location.pathname.endsWith("/manage");
      history.pushState(
        f.dataset.id
          ? null
          : {
              published: r.id,
              task: !!f.job?.(),
              testers: Number(d.testers || 0),
            },
        "",
        "/p/" + r.id + (managing ? "/manage" : ""),
      );
      try {
        await load();
      } catch {
        location.reload();
        return;
      }
      render();
      scrollTo(0, 0);
      if (f.dataset.id) toast("Showcase saved");
    } else {
      await post("comment", { ...d, id: active.id });
      await load();
      active = list.find((p) => p.id === id());
      const section = $(".panel");
      section.querySelector(".publicHeading").textContent =
        "Public comments (" + active.comments.length + ")";
      f.querySelector("textarea").value = "";
      section
        .querySelector(".publicHeading")
        .insertAdjacentHTML(
          "afterend",
          '<section class="comment"><b>' +
            e(d.name || "Guest") +
            "</b> · " +
            e(d.type) +
            "<p>" +
            e(d.message) +
            '</p><span data-recognition="' +
            e(active.comments[0]?.reference) +
            '"></span></section>',
        );
      $(".by button:last-child").innerHTML =
        i("message-circle") + active.comments.length;

      if (!active.mine && !active.sample && !$(".followImpact"))
        $("#feedback").insertAdjacentHTML(
          "afterend",
          '<a class="followImpact" href="/impact">Follow your impact →</a>',
        );
      toast("Feedback posted");
    }
  } catch (err) {
    toast(err.message);
    if (modal.open) {
      modal.append($("#toast"));
      if (f.id === "editor") f.retry?.();
      if (f.id === "editor" && d.repository) {
        for (const x of f.querySelectorAll(".extras,.sourceForm"))
          x.open = true;
      }
    }
  }
};
document.onclick = async (ev) => {
  if (ev.target.closest(".parentLink")) return;
  const card = ev.target.closest(".card"),
    a = ev.target.closest("[data-a]")?.dataset.a || (card ? "open" : ""),
    p = card ? list.find((x) => x.id === card.dataset.id) : active;
  if (!a) return;
  ev.preventDefault();
  try {
    if (a === "Home") {
      await load();
      navigate("/");
      return;
    }
    if (a === "configure" && p?.mine) return configure(p, dialog, post);
    if (a === "makeVersion") return remixDialog(p, { dialog, e, editor, post });
    if (a === "creator") {
      location.assign(ev.target.closest("a").href);
      return;
    }
    if (a === "alerts") return await notifications();
    if (a === "follow") {
      if (!community.me) {
        dialog("Follow a creator", signIn());
        return;
      }
      await post("follow", {
        handle: community.profile.handle,
        enabled: !community.profile.following,
      });
      await refresh();
      render();
      return;
    }
    if (a === "fund" || a === "refund") {
      const box = ev.target.closest(".fund"),
        button = ev.target.closest("button");
      button.disabled = true;
      try {
        await post(a === "fund" ? "requestTests" : "cancelTests", {
          id: box.dataset.project,
          count: Number(box.querySelector("select")?.value),
        });
        await load();
        render();
        toast(
          a === "fund"
            ? "Request added to Needs testers"
            : "Unfilled credits returned",
        );
      } finally {
        button.disabled = false;
      }
      return;
    }
    if (/^feed[0-9]+$/.test(a)) return changeFeed(Number(a.slice(4)));
    if (["Explore", "Exchange", "Saved", "My projects"].includes(a)) {
      view = a;
      feed = "Trending";
      sort = "Default";
      await load();
      kind = "";
      category = categories[0];
      query = "";
      navigate(routes[a]);
    }
    if (a === "preview") {
      livePreview(p);
      if ($("#live iframe")) $(".links").scrollIntoView({ block: "start" });
    }
    if (a === "reset") {
      const frame = $("#live iframe");
      frame.src = frame.src;
    }
    if (a === "summarize") {
      const output = $(".result"),
        button = ev.target.closest("button");
      button.disabled = true;
      output.textContent = "Reading feedback…";
      try {
        output.textContent = (await post("summary", { id: p.id })).text;
      } catch (err) {
        output.textContent = err.message;
      } finally {
        button.disabled = false;
      }
    }
    if (a === "logout") {
      await post("logout");
      localStorage.removeItem("name");
      location.assign("/");
    }
    if (a === "account" && community.me) {
      const u = community.me;
      dialog(
        "Creator profile",
        `<a class="creator" href="/@${e(u.handle)}">${avatar(u)} View @${e(u.handle)} ↗</a><div class="membership"><strong>Free plan</strong>${u.founding ? '<span class="founder">Founding member</span>' : ""}${session.membership?.admin ? '<a href="/admin">Admin dashboard →</a>' : ""}</div><form id="creatorForm"><label>Public display name<input name="name" maxlength="40" value="${e(u.name)}"></label><label>Bio<textarea name="bio" maxlength="240">${e(u.bio)}</textarea></label><label>Website<input name="website" type="url" pattern="https://.*" value="${e(u.website)}" placeholder="https://"></label><aside>Your handle and public projects appear on your profile.</aside><button class="primary">Save profile</button></form><a class="agentLink" href="/impact">Your impact →</a><a class="agentLink" href="/reviews">Contribution reviews &amp; alerts →</a><a class="agentLink" href="/agents">Connect or manage agents →</a><section class="signin">${btn("Exchange", i("coins") + community.credits + (community.credits === 1 ? " credit" : " credits") + " · Feedback exchange", "soft")}${btn("logout", "Sign out")}</section>`,
      );
      return;
    }
    if (a === "account") {
      document.body.append($("#toast"));
      modal.innerHTML =
        '<div class="row"><h2 id="modalHeading">Profile</h2>' +
        btn("close", i("x"), "", "Close") +
        '</div><form id="profile"><label>Display name<input name="name" maxlength="40" value="' +
        e(localStorage.name || session.login || "") +
        '" placeholder="Guest"></label><aside>Used for new projects and feedback in this browser.</aside><button class="primary">Save profile</button></form>';
      modal.insertAdjacentHTML(
        "beforeend",
        '<a class="agentLink" href="/impact">Your impact →</a><section class="signin">' +
          (session.login
            ? "Signed in as @" +
              e(session.login) +
              btn("logout", "Sign out", "soft")
            : canSignIn
              ? '<a href="/signin" class="primary">Sign in</a><aside>Your projects and saves in this browser will move to your account. Your handle, public projects and aggregate exchange stats will be visible on your profile.</aside>'
              : "<b>Local profile</b><aside>Your projects and saves are linked to this browser. Clearing cookies removes your access.</aside>") +
          "</section>",
      );
      modal.showModal();
    }
    if (a.startsWith("cat")) {
      category = categories[+a.slice(3)];
      render();
    }
    if (a === "open" || a === "feedback") {
      if (!active)
        navigate(
          "/p/" +
            p.id +
            ((p.mine || p.maintaining) && a === "open" && !p.sample
              ? "/manage"
              : ""),
        );
      if (a === "feedback") {
        const panel = $(".feedbackPanel");
        panel.scrollIntoView({ block: "start" });
        const input = panel.querySelector(
          "#publicEntry:not([hidden]) textarea, .workbench:not([hidden]) textarea",
        );
        (input || panel.querySelector(".startTest"))?.focus({
          preventScroll: true,
        });
      }
    }
    if (a === "back") {
      await load();
      navigate(routes[view]);
    }
    if (a === "exploreProjects") {
      kind = query = "";
      category = categories[0];
      changeFeed(feeds.indexOf("Remixable"));
      const board = $("#creations");
      board.tabIndex = -1;
      board.focus({ preventScroll: true });
      board.scrollIntoView({ block: "start" });
    }
    if (a === "tour")
      dialog(
        "How Made So Far works",
        `<div class="guideSteps"><h3>Find a starting point</h3><p>Try an app with sample data. What would you change for yourself or your community?</p><h3>Make your own version</h3><p>On a remixable app, describe your idea and copy the instructions into your coding agent. Check the license and test your version locally. Keep it private or use the supplied link to share it with credit to the original.</p><h3>Help the creator</h3><p>Give feedback or join an open task. Where invited, send a working prototype built from scratch for the creator to try.</p><h3>Share your work</h3><p>Paste a link, ask for feedback and choose who can find your app. To invite remixes, include source with a license that allows reuse.</p><a href="/share" class="primary">Share a project</a><a href="/?feed=remix">Find a remixable project →</a></div>`,
      );
    if (a === "inviteTeam")
      editor({ visibility: "unlisted", goals: "collaborate" });
    if (a === "agentShare") editor({ visibility: "unlisted", agent: true });
    if (a === "publish") editor({ visibility: "unlisted" });
    if (a === "edit") editor(active);
    if (a === "dismissNext") {
      history.replaceState(null, "", "/p/" + p.id);
      render();
      scrollTo(0, 0);
    }
    if (["shareProject", "shareBuild"].includes(a) && p && !p.sample) {
      dialog("Share project", '<div class="projectShare"></div>');
      sharing(modal.querySelector(".projectShare"), p, {
        e,
        i,
        build: a === "shareBuild",
      });
    }
    if (a === "close") modal.close();
    if (a === "copy") {
      await navigator.clipboard.writeText(location.href);
      toast("Link copied");
    }
    if (
      a === "delete" &&
      confirm("Delete this project and all its feedback?")
    ) {
      await post("delete", { id: p.id });
      await load();
      navigate("/");
    }
    if (["saved", "liked"].includes(a)) {
      await post(a, { id: p.id });
      await load();
      if (!active) {
        if (handle() || view === "Exchange") render();
        else grid();
      } else {
        active = list.find((x) => x.id === p.id);
        $(".save").outerHTML = save(active);
        $(".like").outerHTML = btn(
          "liked",
          i("heart") + active.likes,
          "like " + (active.liked ? "on" : ""),
          "Like project",
        );
      }
    }
  } catch (err) {
    toast(err.message);
  }
};
window.onpopstate = async () => {
  await load();
  render();
};
document.onkeydown = (ev) => {
  if (
    ev.key === "/" &&
    !modal.open &&
    !active &&
    !ev.target.matches("input,textarea,select")
  ) {
    ev.preventDefault();
    $(".search input")?.focus();
  }
};
await load();
render();
setInterval(() => {
  if (!document.hidden) refresh().catch(() => {});
}, 45000);
if (location.search === "?signin=failed") {
  toast("Could not sign in. Try again.");
  history.replaceState(null, "", "/");
}
const buildReturn = sessionStorage.getItem("buildReturn");
const resumeReview =
  location.pathname === "/" &&
  session.login &&
  /^\/p\/[a-f0-9-]{36}\/review\/[a-f0-9-]{36}$/.test(buildReturn);
if (resumeReview) {
  for (const key of [
    "buildReturn",
    "joinProject",
    "joinPrototype",
    "agentReturn",
  ])
    sessionStorage.removeItem(key);
  location.replace(buildReturn);
} else if (
  location.pathname === "/" &&
  buildReturn &&
  /^[a-f0-9-]{36}$/.test(buildReturn)
) {
  sessionStorage.removeItem("buildReturn");
  if (session.login) location.replace("/p/" + buildReturn + "#build");
}
const join = sessionStorage.getItem("joinProject");
if (location.pathname === "/" && join && /^[a-f0-9-]{36}$/.test(join)) {
  sessionStorage.removeItem("joinProject");
  const prototype = sessionStorage.getItem("joinPrototype") === join;
  sessionStorage.removeItem("joinPrototype");
  if (session.login)
    location.replace(
      "/p/" + join + (prototype ? "#prototype" : "#collaboration"),
    );
}
const returnPath = sessionStorage.getItem("agentReturn");
if (location.pathname === "/" && returnPath) {
  sessionStorage.removeItem("agentReturn");
  if (
    /^\/p\/[a-f0-9-]{36}\/manage$/.test(returnPath) ||
    returnPath === "/my-projects#recover" ||
    returnPath === "/reviews" ||
    /^\/p\/[a-f0-9-]{36}\/releases$/.test(returnPath) ||
    /^\/p\/[a-f0-9-]{36}\/(?:reviews|revisions)\/[a-f0-9-]{36}$/.test(
      returnPath,
    ) ||
    returnPath === "/agents" ||
    /^\/agents\?connect=[a-f0-9-]{36}$/.test(returnPath) ||
    /^\/agents#upload=[a-f0-9-]{36}$/.test(returnPath) ||
    returnPath.startsWith("/share#share?")
  )
    location.replace(returnPath);
}
const restored =
  location.pathname === "/" &&
  returnPath?.startsWith("draft:") &&
  readDraft(returnPath.slice(6));
if (restored) editor(resumeData(restored));
else if (location.hash.startsWith("#share?")) {
  const params = new URLSearchParams(location.hash.slice(7));
  history.replaceState(null, "", "/");
  const draft = { visibility: "unlisted", draft: true };
  for (const key of [
    "url",
    "title",
    "description",
    "question",
    "category",
    "kind",
    "repository",
  ])
    draft[key] = params.get(key) || "";
  for (const key of [
    "from",
    "revision",
    "changes",
    "goals",
    "jobTitle",
    "role",
    "objective",
    "criteria",
    "constraints",
    "dev_stack",
    "dev_install",
    "dev_start",
    "dev_test",
  ])
    draft[key] = params.get(key) || "";
  const mode = params.get("mode");
  if (["demo", "external", "live"].includes(mode))
    draft.demoInfo = {
      mode,
      url: mode === "demo" ? params.get("demoUrl") || "" : "",
      instructions: params.get("instructions") || "",
    };
  editor(draft);
} else if (location.pathname === "/share") {
  history.replaceState(null, "", "/");
  editor({ visibility: "unlisted" });
}
function play(key) {
  const box = $("#play"),
    art = $(".art");
  if (key === "habits")
    art.onclick = (ev) => {
      if (ev.target.tagName === "BUTTON") ev.target.classList.toggle("done");
    };
  if (key === "timer") {
    let seconds = 1500,
      t,
      button = art.querySelector("button");
    dispose = () => clearInterval(t);
    button.onclick = () => {
      if (t) {
        dispose();
        t = null;
        button.textContent = "Resume";
        return;
      }
      button.textContent = "Pause";
      t = setInterval(() => {
        seconds--;
        art.querySelector("strong").textContent = [
          Math.floor(seconds / 60),
          seconds % 60,
        ]
          .map((n) => String(n).padStart(2, "0"))
          .join(":");
        if (!seconds) {
          dispose();
          button.textContent = "Done";
          button.disabled = true;
        }
      }, 1000);
    };
  }
  if (key === "waves") {
    $(".controls").remove();
    box.innerHTML =
      '<button class="primary">Play mix</button>' +
      ["Rain", "Wind", "Drone"]
        .map(
          (s) =>
            "<label>" +
            s +
            '<input type="range" min="0" max="1" step=".01" value=".4"></label>',
        )
        .join("");
    let ctx;
    dispose = () => ctx?.close();
    box.querySelector("button").onclick = async (ev) => {
      const b = ev.target;
      if (ctx) {
        if (ctx.state === "running") {
          await ctx.suspend();
          b.textContent = "Play mix";
        } else {
          await ctx.resume();
          b.textContent = "Pause";
        }
        return;
      }
      ctx = new AudioContext();
      b.textContent = "Pause";
      box.querySelectorAll("input").forEach((input, n) => {
        const volume = ctx.createGain(),
          filter = ctx.createBiquadFilter();
        filter.frequency.value = [4500, 350, 400][n];
        const source =
          n === 2 ? ctx.createOscillator() : ctx.createBufferSource();
        if (n === 2) source.frequency.value = 146.83;
        else {
          const buf = ctx.createBuffer(1, ctx.sampleRate * 5, ctx.sampleRate),
            data = buf.getChannelData(0);
          for (let j = 0; j < data.length; j++) data[j] = Math.random() * 2 - 1;
          source.buffer = buf;
          source.loop = true;
        }
        input.oninput = () =>
          (volume.gain.value = input.value * [0.13, 0.45, 0.06][n]);
        input.oninput();
        source.connect(filter).connect(volume).connect(ctx.destination);
        source.start();
      });
    };
  }
  if (key === "colors") {
    box.innerHTML =
      '<button class="primary">Generate palette</button><span></span>';
    box.querySelector("button").onclick = () => {
      let colors = [];
      document.querySelectorAll(".palette div").forEach((d) => {
        const c =
          "#" +
          Math.floor(Math.random() * 16777216)
            .toString(16)
            .padStart(6, "0");
        d.style.background = c;
        colors.push(c);
      });
      box.querySelector("span").textContent = colors.join(" ");
    };
  }
  if (key === "code") {
    box.innerHTML =
      '<textarea aria-label="JSON"></textarea><button class="primary">Format JSON</button><span></span>';
    const area = box.querySelector("textarea");
    area.value = $("pre").textContent;
    box.querySelector("button").onclick = () => {
      try {
        area.value = JSON.stringify(JSON.parse(area.value), null, 2);
        box.querySelector("span").textContent = "Valid JSON";
      } catch {
        box.querySelector("span").textContent = "Invalid JSON";
      }
    };
  }
  if (key === "game") {
    const c = art.querySelector("canvas"),
      g = c.getContext("2d");
    let t,
      y = 0,
      v = 0,
      x = 150,
      score = 0;
    dispose = () => clearInterval(t);
    art.style.cursor = "pointer";
    art.onclick = () => {
      if (t) {
        if (!y) v = 6;
        return;
      }
      art.querySelector("strong").remove();
      art.querySelector("span").remove();
      t = setInterval(() => {
        landscape(c, true);
        y = Math.max(0, y + v);
        v -= 0.6;
        x -= 2;
        if (x < 0) {
          x = 155;
          score++;
        }
        g.fillStyle = "white";
        g.fillRect(0, 73, 160, 2);
        g.fillRect(20, 65 - y, 8, 8);
        g.fillStyle = "#402276";
        g.fillRect(x, 62, 7, 11);
        g.fillText(score, 8, 14);
        if (x < 28 && x > 13 && y < 11) {
          dispose();
          t = null;
          g.fillText("Click to retry", 50, 35);
          x = 150;
          score = y = v = 0;
        }
      }, 32);
    };
  }
}
