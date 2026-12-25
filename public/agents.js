const permissions = {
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
 <p>Ask your coding agent to prepare a showcase. You can review it before publishing, with no key required.</p>
 <div class="agentPrompt"><p>${e(prompt)}</p><button class="soft" id="copyPrompt">${i("copy")}Copy prompt</button></div>
 <div class="agentLinks"><a href="/agents.md">Agent instructions ↗</a><a href="/share">Open share form →</a></div>
 <section class="panel"><h2>API keys</h2><p>Give an agent ongoing access to your projects. Keys expire after 90 days and can be revoked at any time.</p>
 ${me ? `<div id="keyList" aria-live="polite"></div><button class="primary" id="newKey">${i("plus")}Create API key</button>` : signIn()}</section></section>`;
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
  const list = main.querySelector("#keyList");
  async function refresh() {
    try {
      const { keys } = await post("listKeys");
      list.innerHTML =
        keys
          .map(
            (
              k,
            ) => `<section class="keyRow"><div><b>${e(k.label)}</b><aside>Expires ${e(new Date(k.expires).toLocaleDateString())} ${k.permissions.includes("tests:request") ? " · " + k.remaining + " credits left on key" : ""}</aside>
 ${k.permissions.map((p) => `<small>${e(p)}</small>`).join(" ")}</div><button class="soft" aria-label="Revoke ${e(k.label)}" data-key="${k.id}">Revoke</button></section>`,
          )
          .join("") || "<aside>No active keys</aside>";
    } catch (err) {
      list.textContent = err.message;
    }
  }
  list.onclick = async (ev) => {
    const b = ev.target.closest("[data-key]");
    if (!b || !confirm("Revoke this key immediately?")) return;
    try {
      await post("revokeKey", { keyId: b.dataset.key });
      await refresh();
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
       `<label class="permission"><input type="checkbox" name="permission" value="${v}">${label}</label>`,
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
