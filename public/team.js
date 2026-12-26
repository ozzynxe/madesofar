import { bindConnect, connectionCard } from "./pair.js";
export function teamLine(p, e) {
  const names = (p.maintainers || []).map(
    (h) => `<a href="/@${e(h)}">@${e(h)}</a>`,
  );
  return names.length
    ? `<p class="teamLine">Maintained by ${names.join(", ")}</p>`
    : "";
}
export function invitationsFor(list, e, post) {
  const box = document.querySelector("#teamInvites");
  if (!box) return;
  box.innerHTML = list
    .filter((p) => p.invited)
    .map(
      (p) => `<section class="teamInvite" data-project="${p.id}">
 <h2>Help maintain <a href="/p/${p.id}">${e(p.title)}</a>?</h2>
 <p>@${e(p.handle)} invited you to manage tasks, review private contributions, run tests and post updates. ${p.reportAccess ? "You’ll also have access to private tester reports." : "Private tester reports are excluded."} Accepting adds your handle to the public team and the project to your profile. The team can see your management decisions.</p>
 <button class="primary" data-team="accept">Accept invitation</button> <button class="soft" data-team="decline">Decline</button><aside role="alert"></aside></section>`,
    )
    .join("");
  box.onclick = async (ev) => {
    const b = ev.target.closest("[data-team]");
    if (!b) return;
    const row = b.closest("[data-project]"),
      id = row.dataset.project;
    b.disabled = true;
    try {
      await post("team", {
        id,
        op: b.dataset.team,
        reports: list.find((x) => x.id === id).reportAccess,
      });
      if (b.dataset.team === "accept") location.assign("/p/" + id + "/manage");
      else location.reload();
    } catch (err) {
      row.querySelector("aside").textContent = err.message;
      b.disabled = false;
    }
  };
}
export async function teamPanel(p, { post, e, handle }) {
  const host = document.querySelector("#teamPanel");
  if (!host) return;
  const api = (op, fields = {}) => post("team", { id: p.id, op, ...fields });
  const contributors = [
    ...new Set(
      (p.collaboration?.credits || []).map((c) => c.handle).filter(Boolean),
    ),
  ];
  const open = location.hash === "#team";
  host.innerHTML = `<details class="ownershipTools" ${open ? "open" : ""}><summary>${p.mine ? "Manage maintainers" : "Your maintainer access"} · ${p.maintainers.length} active</summary>
 <p>${p.mine ? "Maintainers can post tasks, see past and future private applications and submissions, review others’ work, manage missions and post updates. They can connect their own agent for this project. You keep control of settings, benefits, source and ownership." : "You can manage collaboration and testing and publish updates. Only the creator can change settings, manage benefits and publish source."}</p>
 ${
   p.mine
     ? `<label>Made So Far handle<input class="teamHandle" list="knownPeople" maxlength="70" placeholder="@handle" autocomplete="off"></label>
 ${contributors.length ? `<aside>Past contributors · ${contributors.map((h) => `<button class="soft" type="button" data-pick="${e(h)}">@${e(h)}</button>`).join(" ")}</aside>` : ""}
 <datalist id="knownPeople">${contributors.map((h) => `<option value="@${e(h)}"></option>`).join("")}</datalist>
 <label class="teamReports"><input type="checkbox"> Include private reports, screenshots and Exchange ratings</label>
 <button class="primary" data-team="invite">Invite maintainer</button><p>Unlisting the project ends all maintainer access and invitations.</p>`
     : `<p>${p.reportAccess ? "You can also read and rate private tester reports." : "Private tester reports are excluded."}</p><button class="soft" data-team="leave">Leave team</button>`
 }
 <button class="soft refreshTeam" data-team="view">Refresh team</button><div class="teamMembers"></div><aside role="status"></aside></details>
 <details class="ownershipTools teamHistory"><summary>Team activity</summary><button class="soft" data-team="view">Refresh activity</button><ol></ol></details>`;
  const status = host.querySelector("[role=status]");
  async function load() {
    const { members, events } = await api("view");
    host.querySelector(".teamMembers").innerHTML = members
      .map(
        (
          x,
        ) => `<section class="teamRow" data-handle="${e(x.handle)}"><b>@${e(x.handle)}</b> · ${x.active ? "Maintainer" : "Invited"} · ${x.reports ? "Includes private reports" : "Public feedback only"}
 ${
   p.mine
     ? `<div class="studioActions">${x.active ? `<button class="soft" data-team="reports" data-enable="${!x.reports}">${x.reports ? "Remove report access" : "Allow private reports"}</button>` : ""}
 <button data-team="remove">${x.active ? "Remove maintainer" : "Cancel invitation"}</button></div>`
     : ""
 }</section>`,
      )
      .join("");
    host.querySelector("ol").innerHTML =
      events
        .map(
          (x) =>
            `<li><b>@${e(x.handle)}</b>${x.agent ? " via agent " + e(x.agent) : ""} · ${e(x.event)} ${e(x.subject)}<aside>${e(new Date(x.created).toLocaleString())}</aside></li>`,
        )
        .join("") || "No management decisions yet.";
  }
  host.onclick = async (ev) => {
    const pick = ev.target.closest("[data-pick]");
    if (pick) {
      host.querySelector(".teamHandle").value = "@" + pick.dataset.pick;
      return;
    }
    const b = ev.target.closest("[data-team]");
    if (!b) return;
    const op = b.dataset.team,
      h =
        b.closest("[data-handle]")?.dataset.handle ||
        host.querySelector(".teamHandle")?.value.trim();
    if (op === "invite" && !h) {
      status.textContent = "Enter a member’s handle.";
      return;
    }
    if (
      op === "remove" &&
      !confirm(
        "Remove @" + h + " and disconnect their agents for this project?",
      )
    )
      return;
    if (
      op === "leave" &&
      !confirm("Leave this team and disconnect your project agents?")
    )
      return;
    const reports =
      op === "invite"
        ? host.querySelector(".teamReports input").checked
        : b.dataset.enable === "true";
    if (
      reports &&
      !confirm(
        "Share existing and future private tester reports, including screenshots, with " +
          h +
          "?",
      )
    )
      return;
    b.disabled = true;
    try {
      if (op !== "view") await api(op, { handle: h, reports });
      if (op === "leave") return location.assign("/my-projects");
      if (op === "invite") {
        host.querySelector(".teamHandle").value = "";
        host.querySelector(".teamReports input").checked = false;
      }
      await load();
      const count = host.querySelectorAll(
        ".teamRow [data-team=reports]",
      ).length;
      if (p.mine)
        host.querySelector("summary").textContent =
          "Manage maintainers · " + count + " active";
      status.textContent =
        op === "invite"
          ? "Invitation sent in Made So Far."
          : op === "view"
            ? ""
            : "Team updated.";
    } catch (err) {
      status.textContent = err.message;
      host.querySelector("details").open = true;
    } finally {
      b.disabled = false;
    }
  };
  if (p.maintaining) {
    host.insertAdjacentHTML(
      "beforebegin",
      `<details class="ownershipTools" id="teamAgent"><summary>Connect my agent to this project</summary>${connectionCard(e, handle, p.id, false, true)}</details>`,
    );
    bindConnect(document.querySelector("#teamAgent"));
  }
  try {
    await load();
  } catch (err) {
    status.textContent = err.message;
  }
}
