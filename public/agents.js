import { connectionCard, bindConnect } from "./pair.js";
const permissions = {
  "collaboration:recommend":
    "Draft private review recommendations for your approval",
  "release:prepare":
    "Record integration results and prepare private releases (also select collaboration read)",
  "source:stage":
    "Upload private ZIPs for your review without permission to publish",
  "collaboration:read":
    "Read your boards, private applications, reviews and change files",
  "collaboration:contribute":
    "Propose, start, apply, withdraw and submit previews or code as you",
  "collaboration:manage":
    "Set participation rules, manage tasks and accept contributions",
  "projects:write":
    "Publish and edit projects, including visibility and public source and uploaded snapshots",
  "tests:request": "Use credits to request testers",
  "feedback:read": "Read public comments and private test notes",
  "summary:read": "Generate AI summaries of public comments via OpenAI",
};
export function agentPage({ main, me, signIn, post, e, i, dialog }) {
  const prompt =
    "Read " +
    location.origin +
    "/agents.md and prepare a Made So Far draft for this project.";
  main.innerHTML = `<section class="agents"><a href="/">← Explore</a>
 <h1>Agent access</h1>
 ${me ? connectionCard(e, me.handle) : "<p>Sign in to connect your coding agent.</p>"}
 <section class="panel"><h2>Connections</h2><p>Access expires after 90 days. Revoke a connection to stop access immediately.</p>
 ${me ? `<div id="keyList" aria-live="polite"></div><details ${location.hash === "#reviews" ? "open" : ""}><summary>Advanced · Manual API keys</summary><button class="soft" id="newKey">${i("plus")}Create API key</button></details>` : signIn()}</section>
 ${
   me
     ? `<section class="panel"><h2>Follow revisions</h2><p>Give your agent these instructions to monitor your contributions and recheck revised submissions. Alerts run while your agent is monitoring. Only enable draft recommendations if you want feedback saved here.</p>
<details><summary>Agent instructions</summary><p id="watchText">${e("Use the latest " + location.origin + "/connect.mjs for @" + me.handle + " and follow " + location.origin + "/agents.md#revision-workflow. Monitor revision requests and revised reviews every 15 minutes while running. Tell me when my work needs changes and give me its private link. For incoming revisions, independently check each prior issue and test the updated patch in isolation. If authorized, save a private recommendation. Never send decisions or contributions, deploy, or publish. Tell me if continuous monitoring is unavailable.")}</p></details>
<button class="soft" id="copyWatch">Copy monitoring instructions</button></section>`
     : ""
 }
 <details><summary>Share a project with an agent</summary> <p>Ask your coding agent to prepare a showcase. You can review it before publishing, with no key required.</p>
 <div class="agentPrompt"><p>${e(prompt)}</p><button class="soft" id="copyPrompt">${i("copy")}Copy prompt</button></div>
 <div class="agentLinks"><a href="/agents.md">Agent instructions ↗</a><a href="/share">Open share form →</a></div>
 <section class="panel"><h2>Share source once</h2><p>Ask your agent to read the <a href="/agents.md#share-source-without-github">source guide</a>, check your project in a clean folder and request a private upload${me ? " for @" + e(me.handle) : ""}. Open its approval link and compare the ZIP fingerprint. You can review it here before sharing.</p><a href="/share">Share a project →</a></section>
 </details></section>`;
  bindConnect(main);
  const copy = (b, value) => async () => {
    try {
      await navigator.clipboard.writeText(value);
      b.textContent = "Copied";
    } catch {
      b.textContent = "Select and copy the text";
    }
  };
  const promptButton = main.querySelector("#copyPrompt");
  promptButton.onclick = copy(promptButton, prompt);
  if (!me) return;
  const watch = main.querySelector("#copyWatch");
  watch.onclick = copy(watch, main.querySelector("#watchText").textContent);
  const list = main.querySelector("#keyList");
  async function refresh() {
    try {
      const { keys } = await post("listKeys");
      list.innerHTML =
        keys
          .map(
            (
              k,
            ) => `<section class="keyRow" id="release-${k.id}"><div><b>${e(k.label)}</b><aside>${k.project ? "Maintainer · " + e(k.project) + " · " : ""}Expires ${e(new Date(k.expires).toLocaleDateString())} ${k.permissions.includes("tests:request") ? " · " + k.remaining + " credits left on key" : ""}</aside>
 ${k.permissions.map((p) => `<small>${e(k.project && p === "collaboration:manage" ? "Manage tasks and review other contributors’ work" : permissions[p] || p)}</small>`).join(" ")}
${!k.project && k.permissions.includes("collaboration:read") && (!k.permissions.includes("release:prepare") || !k.permissions.includes("source:stage")) ? `<p>Allow this connection to prepare releases, report deployment checks and stage private source ZIPs across projects you own. You control confirmation and publication.</p><button class="soft" data-upgrade="${k.id}">Enable release preparation</button>` : ""}</div><button class="soft" aria-label="Revoke ${e(k.label)}" data-key="${k.id}">Revoke</button></section>`,
          )
          .join("") || "<aside>No agents connected</aside>";
      if (/^#release-[a-f0-9-]{36}$/.test(location.hash))
        list.querySelector(location.hash)?.scrollIntoView({ block: "center" });
    } catch (err) {
      list.textContent = err.message;
    }
  }
  list.onclick = async (ev) => {
    const upgrade = ev.target.closest("[data-upgrade]");
    if (upgrade) {
      if (
        !confirm(
          "Enable release preparation and private source uploads on this connection for all projects you own? Existing permissions and expiry stay the same.",
        )
      )
        return;
      try {
        await post("enableRelease", {
          keyId: upgrade.dataset.upgrade,
          confirm: true,
        });
        await refresh();
      } catch (err) {
        alert(err.message);
      }
      return;
    }
    const b = ev.target.closest("[data-key]");
    if (!b || !confirm("Disconnect this agent immediately?")) return;
    try {
      await post("revokeKey", { keyId: b.dataset.key });
      await refresh();
      if (/^#release-[a-f0-9-]{36}$/.test(location.hash))
        list.querySelector(location.hash)?.scrollIntoView({ block: "center" });
    } catch (err) {
      list.textContent = err.message;
    }
  };
  main.querySelector("#newKey").onclick = () => {
    dialog(
      "Create API key",
      `<form id="keyForm"><label>Key name<input required maxlength="60" name="label" placeholder="My coding agent"></label>
 <fieldset><legend>Permissions for all your projects</legend>${Object.entries(
   permissions,
 )
   .map(
     ([v, label]) =>
       `<label class="permission"><input type="checkbox" name="permission" value="${v}" ${location.hash === "#reviews" && v === "collaboration:read" ? "checked" : ""}>${label}</label>`,
   )
   .join("")}</fieldset>
 <div hidden id="budget"><label>Lifetime credit limit<input type="number" min="1" max="100" required name="budget" value="1"></label><aside>Refunds restore your account balance only.</aside></div>
 <aside>Only grant permissions your agent needs. Summaries can incur AI charges. Feedback can contain personal information.</aside>
 <div role="alert"></div><button class="primary">Generate key</button></form>`,
    );
    const f = document.querySelector("#keyForm");
    f.onchange = () => {
      f.querySelector("#budget").hidden = !f.querySelector(
        '[value="tests:request"]',
      ).checked;
    };
    f.onsubmit = async (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      const data = new FormData(f),
        selected = data.getAll("permission");
      const b = f.querySelector("button");
      b.disabled = true;
      try {
        const { secret } = await post("createKey", {
          label: data.get("label"),
          permissions: selected,
          budget: selected.includes("tests:request")
            ? Number(data.get("budget"))
            : 0,
        });
        if (f.isConnected && f.closest("dialog").open) {
          dialog(
            "Save your key",
            `<p>This key appears only once. Store it as MADESOFAR_TOKEN in your agent’s secret manager. Keep it out of chats, URLs and source control.</p><label>API key<textarea readonly spellcheck="false"></textarea></label><button class="primary" id="copyKey">Copy key</button>`,
          );
          const box = document.querySelector("dialog textarea"),
            button = document.querySelector("#copyKey");
          box.value = secret;
          button.onclick = copy(button, secret);
          const modal = box.closest("dialog");
          modal.addEventListener(
            "close",
            () => {
              box.value = "";
              button.onclick = null;
            },
            { once: true },
          );
        }
        await refresh();
      } catch (err) {
        f.querySelector("[role=alert]").textContent = err.message;
        b.disabled = false;
      }
    };
  };
  refresh();
}

export async function uploadApproval({
  id,
  post,
  main,
  e,
  session,
  list,
  editor,
}) {
  const page = (heading, content) => {
    main.innerHTML = `<section class="agents"><a href="/">← Made So Far</a><h1>${heading}</h1><section class="panel">${content}</section></section>`;
  };
  if (!session.login) {
    page(
      "Review an agent upload",
      '<p>Sign in with the Made So Far account that requested this upload.</p><a class="primary" href="/signin">Sign in to continue</a>',
    );
    main.querySelector("a.primary").onclick = () =>
      sessionStorage.setItem("agentReturn", "/agents#upload=" + id);
    return;
  }
  async function refresh(decision) {
    try {
      const info = await post(
        decision === undefined ? "viewUpload" : "decideUpload",
        { id, allow: decision },
      );
      if (location.hash !== "#upload=" + id) return;
      const title = e(info.title),
        summary = `<h2>${title}</h2><p>${(info.size / 1e6).toFixed(2)} MB · ZIP fingerprint <code>${e(info.digest.slice(0, 12))}</code></p>`;
      if (info.state === "waiting") {
        page(
          "Allow one private upload?",
          summary +
            `<p>Match this fingerprint with the one your agent showed you. Approve only a request you started.</p><p>Your agent can send this ZIP once. It cannot read your projects, publish or edit anything. You can review the files before sharing.</p><p>Expires ${new Date(info.expires).toLocaleTimeString()}</p><div class="repoActions"><button class="primary approveUpload">Allow private upload</button><button class="soft denyUpload">Decline</button></div>`,
        );
        main.querySelector(".approveUpload").onclick = () => refresh(true);
        main.querySelector(".denyUpload").onclick = () => refresh(false);
        return;
      }
      if (["approved", "receiving"].includes(info.state)) {
        page(
          "Waiting for your agent",
          summary +
            "<p role='status'>Keep your agent running. We’ll open the review step when the ZIP arrives.</p>",
        );
        setTimeout(() => refresh(), 3500);
        return;
      }
      if (info.state !== "ready") {
        page(
          "Upload closed",
          "<p>Nothing was shared. Ask your agent to start again if needed.</p>",
        );
        return;
      }
      const mine = list.filter((p) => p.mine && !p.sample);
      page(
        "Your ZIP is private",
        summary +
          `<p>Choose where to review it. This upload expires in one hour. You decide whether to publish.</p><label>Project<select id="chooseUpload"><option value="">Share a new project</option>${mine.map((p) => `<option value="${e(p.id)}" ${p.title.toLowerCase() === info.title.toLowerCase() ? "selected" : ""}>${e(p.title)}</option>`).join("")}</select></label><button class="primary openUpload">Review source</button>`,
      );
      main.querySelector(".openUpload").onclick = () => {
        const project = mine.find(
          (p) => p.id === main.querySelector("#chooseUpload").value,
        );
        editor({
          ...(project || { title: info.title, visibility: "unlisted" }),
          sourceUpload: info.upload,
        });
      };
    } catch (err) {
      page("Upload unavailable", "<p>" + e(err.message) + "</p>");
    }
  }
  await refresh();
}
