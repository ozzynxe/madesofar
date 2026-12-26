import { backupControl, bindBackup } from "./ownership.js";
import { invitations, shareTarget } from "./sharing.mjs";
import { runner } from "./board.mjs";

export function keepAccess(p, session) {
  if (session.login || !(session.email || session.github || session.google))
    return "";
  return `<section class="keepProject"><strong>Keep access to your project</strong><p>Guest access is tied to this browser. Sign in here before clearing site data to keep your projects and manage them on other devices.</p><a class="claimProject" href="/signin">Sign in and keep my projects →</a>${backupControl(p)}</section>`;
}
export function bindClaim(p) {
  const claim = document.querySelector(".claimProject");
  if (claim)
    claim.onclick = () =>
      sessionStorage.setItem("agentReturn", "/p/" + p.id + "/manage");
}
export function published(main, p, { e, i, session, navigate, post }) {
  const path = "/p/" + p.id,
    link = location.origin + path,
    listed = p.visibility === "public",
    drafts = invitations(p, link);
  const task = history.state.task;
  const goal = p.collaboration?.enabled ? "Build with me" : "Give feedback";
  const agent = `Add a small “${goal}” link to my app pointing to ${link}?button=${p.collaboration?.enabled ? "improve" : "feedback"}. Open it in a new tab with noopener and noreferrer. Suggest a natural place users will see it. Use the existing design and check mobile and keyboard access. Show me a preview before deploying. Do not send any user information in the link.`;
  main.innerHTML = `<section class="publishedNext launchPage">
 <header>${runner}<div><small>${i("check")} ${listed ? "Published publicly" : "Published · Unlisted"}</small>
 <h1>${e(p.title.replace(/[.!?]+$/, ""))} is ready to share</h1></div></header>
 <p>${listed ? "Anyone can find your project on Made So Far." : "This page is unlisted. Anyone with the link can open it and pass it on."} Send it to someone who can try your app and tell you what they think.</p>
 <div class="launchLink"><input aria-label="Project link" readonly value="${e(link)}"><button class="primary copyLink">${i("link")} Copy link</button></div>
 <div class="launchOptions">${listed ? '<button class="soft postX">Share on X ↗</button>' : ""}<button data-a="shareProject">More sharing options</button></div>
 <div role="status" aria-live="polite"></div>
 ${keepAccess(p, session)}
 ${task ? `<a href="${path}#collaboration">View your opportunity →</a>` : ""}
 ${history.state.testers ? '<a href="/exchange">View your tester request →</a>' : ""}
 <details class="guestSetup"><summary>Invite people from your app</summary>
 <p>Ask your coding agent to add a “${goal}” button. No account connection is needed.</p>
 ${!listed ? "<p>Adding a button to a public app makes your unlisted link visible to anyone visiting it.</p>" : ""}
 <button class="soft setupCopy">Copy instructions for my agent</button>
 <button data-a="configure">Customize button</button>
 <textarea readonly aria-label="Agent instructions" hidden>${e(agent)}</textarea><span role="status"></span>
 ${!p.collaboration?.enabled ? `<p>${!session.login ? "Sign in to invite collaborators on a public project." : listed ? "Open collaboration from your dashboard to invite people to build with you." : "List the project publicly to invite collaborators."}</p>` : ""}</details>
 <details class="guestSetup reciprocal"><summary>Want more people to test your app?</summary><p>${session.login ? "Try" : "Sign in and try"} another creator’s Exchange task. A helpful report earns a credit you can use to request a test on your own public project.</p><a href="/exchange">Find a test →</a> · <a href="${path}/manage">Create a test mission →</a></details>
 <div class="launchFooter"><button data-a="dismissNext">View project →</button><a href="${path}/manage">My dashboard →</a></div>
 </section>`;
  bindClaim(p);
  bindBackup(p, post);
  const box = main.querySelector(".launchPage");
  if (task)
    box.querySelector('a[href$="#collaboration"]').onclick = (ev) => {
      ev.preventDefault();
      navigate(path + "#collaboration");
    };
  const copy = (selector, field, message) => {
    const input = box.querySelector(field);
    box.querySelector(selector).onclick = async () => {
      const status = (
        box.querySelector(selector).closest("details") || box
      ).querySelector("[role=status]");
      try {
        await navigator.clipboard.writeText(input.value);
        status.textContent = message;
      } catch {
        input.hidden = false;
        input.focus();
        input.select();
        status.textContent = "Select and copy the highlighted text.";
      }
    };
  };
  copy(".copyLink", "input", "Link copied. Send it to your first tester.");
  copy(".setupCopy", "textarea", "Copied. Paste into your coding agent.");
  if (listed)
    box.querySelector(".postX").onclick = () =>
      window.open(
        shareTarget("X", p, link, drafts),
        "_blank",
        "noopener,noreferrer",
      );
}
