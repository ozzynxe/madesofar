export function connectPrompt(handle, project, maintaining) {
  return (
    "Connect to my Made So Far account @" +
    handle +
    " using " +
    location.origin +
    "/agents.md#connect. " +
    (maintaining
      ? "Use the latest connect.mjs with " +
        handle +
        ":" +
        project +
        ' in place of HANDLE on every command, including start, finish and inbox. For direct API pairing include "project":"' +
        project +
        '" in startAgent and stop if the approval screen does not name this project. '
      : "") +
    "Show me the approval link and code. After I approve, check " +
    (project ? "project " + project : "my projects") +
    " for submissions and applications. Recommend what to do. Ask before taking any action on my behalf."
  );
}
export function connectionCard(
  e,
  handle,
  project,
  connected = false,
  maintaining = false,
) {
  if (connected)
    return `<section class="pairCard"><h2>Work with your agent</h2><p>Paste this into an agent you’ve connected. It can check your projects and suggest next steps.</p>
 <button type="button" class="primary copyConnect">Copy request for my agent</button>
 <details><summary>View message</summary><p>${e("Check my Made So Far collaboration inbox as @" + handle + " using " + location.origin + "/agents.md#connect. Review " + (project ? "project " + project : "my projects") + " for submissions and applications. Recommend what needs my attention. Ask before making changes.")}</p></details>
 <a href="/agents">Manage access or connect another agent →</a></section>`;

  return `<section class="pairCard"><h2>Connect your agent</h2><p>Paste this message into your coding agent. It will give you a link and a code. Open the link to choose what it can do.</p>
 <button type="button" class="primary copyConnect">Copy message for my agent</button>
 <details><summary>View message</summary><p>${e(connectPrompt(handle, project, maintaining))}</p></details>
 <aside>Already connected? Ask your agent “What needs my attention on Made So Far?”</aside></section>`;
}
export function bindConnect(root) {
  const button = root.querySelector(".copyConnect");
  if (!button) return;
  button.onclick = async () => {
    const details = button.nextElementSibling;
    try {
      await navigator.clipboard.writeText(
        details.querySelector("p").textContent,
      );
      button.textContent = "Copied · Paste into your agent";
    } catch {
      details.open = true;
      button.textContent = "Select and copy the message below";
    }
  };
}
export async function approveConnection({ main, post, e, session, id }) {
  const path = "/agents?connect=" + id;
  main.innerHTML =
    '<section class="agents"><h1>Connect your agent</h1><div class="panel pairCard"></div></section>';
  const box = main.querySelector(".pairCard");
  if (!session.login) {
    box.innerHTML =
      '<p>Sign in with the account you gave your agent.</p><a class="primary" href="/signin">Sign in to connect</a>';
    box.querySelector("a").onclick = () =>
      sessionStorage.setItem("agentReturn", path);
    return;
  }
  try {
    const { label, expires, project } = await post("viewAgent", { id });
    box.innerHTML = `<h2>${e(label)} · @${e(session.login)}</h2>
 <p>Only continue if you started this connection yourself. The agent supplied its name. Never enter a code from a stranger.</p>
 <label>Code from your agent<input type="text" inputmode="numeric" maxlength="8" autocomplete="off" placeholder="8 digits"></label>
 <fieldset><legend>${project ? "Only " + e(project.title) + " · " + e(project.id) : "Your projects and contributions"} · 90 days</legend>
 <label><input type="radio" name="mode" value="read" checked> Review only</label><p>Read collaboration boards, private applications, reviews and submitted files.</p>
 <label><input type="radio" name="mode" value="manage"> Review and manage</label><p>Also post and close opportunities, ${project ? "" : "change collaboration settings, "} approve applicants and send decisions as you. Your agent can do this without another confirmation.</p></fieldset>
 <label><input type="checkbox" id="recommendReviews"> Draft review recommendations</label><p>Save proposed decisions and editable feedback privately for your approval. This permission alone cannot send them.</p>
 ${project ? "" : '<label><input type="checkbox" id="prepareReleases"> Also prepare releases</label><p>Record tests and conflicts, draft releases and upload private ZIPs for your approval. Applies to projects you own. You confirm what went live and approve source publication separately.</p>'}
 <p>Neither option allows publishing or deploying apps. Disconnect any time in Agent access.</p>
 <button class="primary" id="approveAgent">Connect for review only</button> <button class="soft" id="cancelAgent">Cancel</button><aside>Code expires at ${e(new Date(expires).toLocaleTimeString())}.</aside><p role="alert"></p>`;
    const mode = () => box.querySelector("input[name=mode]:checked").value;
    const approve = box.querySelector("#approveAgent");
    box.oninput = () => (box.querySelector("[role=alert]").textContent = "");
    const rights = () =>
      [
        mode() === "manage" ? "collaboration management" : "review",
        box.querySelector("#recommendReviews:checked") &&
          "draft recommendations",
        box.querySelector("#prepareReleases:checked") && "release preparation",
      ]
        .filter(Boolean)
        .join(" + ");
    box.onchange = () => (approve.textContent = "Allow " + rights());
    for (const b of box.querySelectorAll("button"))
      b.onclick = async () => {
        const access = b === approve ? mode() : "cancel";
        b.disabled = true;
        try {
          await post("authorizeAgent", {
            id,
            mode: access,
            recommend: !!box.querySelector("#recommendReviews:checked"),
            prepare: !!box.querySelector("#prepareReleases:checked"),
            code: box.querySelector("input").value.trim(),
          });
          box.innerHTML =
            access === "cancel"
              ? "<h2>Connection cancelled</h2>"
              : `<h2>Approved for ${rights()}</h2><p>Tell your agent “Approved. Finish connecting and check my inbox.” It has until ${e(new Date(expires).toLocaleTimeString())} to finish.</p><a href="/agents">Manage connections →</a>`;
        } catch (err) {
          box.querySelector("[role=alert]").textContent = err.message;
          b.disabled = false;
        }
      };
  } catch (err) {
    box.textContent = err.message;
  }
}
