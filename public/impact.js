export function missionView(p, e) {
  const m = p.mission;
  return !m
    ? ""
    : `<div class="mission"><b>Test mission · about ${m.minutes} min</b><ol>${m.steps
        .split("\n")
        .map((x) => `<li>${e(x)}</li>`)
        .join("")}</ol>
 ${m.benefit ? `<p><b>Creator offer</b> · ${e(m.benefit)}</p><small>Request it with a private report. Any outcome qualifies. One per account, supplied by the creator.</small>` : ""}
 ${p.mine ? "" : '<button class="soft beginMission">Start mission →</button>'}</div>`;
}
export function editMission(p, { open, api, status, e, signed }) {
  const m = p.mission;
  const box = open(
    "Test mission",
    `<p>Give testers one small goal. Anyone with the project link can read these steps.</p>
 <label>Steps · one per line, up to five<textarea rows="5" maxlength="480" placeholder="Find an exam.&#10;Try a practice question.&#10;Tell me where you got stuck.">${e(m?.steps || "")}</textarea></label>
 <label>Estimated minutes<input type="number" min="1" max="60" value="${m?.minutes || 3}"></label>
 ${
   signed
     ? `<label>Optional benefit for each tester<input class="offerText" maxlength="220" value="${e(m?.benefit || "")}" placeholder="One month of early access"></label>
 <aside>You deliver this privately to each signed-in tester who requests it with a report, once per account for this project. Any outcome qualifies. Editing or ending the mission keeps existing promises.</aside>`
     : "<aside>Only signed-in creators can offer tester benefits.</aside>"
 }
 <div class="studioActions"><button class="primary saveMission">Save mission</button>${m ? '<button class="endMission">End mission</button>' : ""}</div>`,
  );
  for (const b of box.querySelectorAll("button"))
    b.onclick = async () => {
      const remove = b.matches(".endMission");
      if (
        remove &&
        !confirm(
          "End this test mission? Outstanding benefits will still be due.",
        )
      )
        return;
      b.disabled = true;
      try {
        await api("setMission", {
          remove,
          minutes: Number(box.querySelector("input").value),
          steps: box.querySelector("textarea").value,
          benefit: box.querySelector(".offerText")?.value || "",
        });
        location.reload();
      } catch (err) {
        status(box, err.message);
        b.disabled = false;
      }
    };
}
export function reviewActions(item, p, e, n) {
  const r = item.impact;
  if (!r) return "";
  return `<div class="testerFollow">
 ${r.verdict === "blocked" ? "<b>Still stuck · reopened by tester</b>" : r.verdict === "fixed" ? "<b>✓ Tester confirmed the fix</b>" : item.addressed ? "<b>Retest requested</b>" : ""}
 ${r.change ? `<p>${e(r.change)}</p>` : ""}
 ${!item.addressed ? '<label>What changed? (optional, sent privately when you mark addressed)<input maxlength="300" class="changeText" placeholder="Tell the tester what to try again"></label>' : ""}
 ${r.benefit && p.mine ? `<p>Benefit requested · ${e(r.benefit)}</p>${r.received ? "✓ Receipt confirmed" : r.delivery ? "Sent · awaiting confirmation" : `<button class="soft fulfill" data-item="${n}">Send benefit</button>`}` : ""}
 ${r.task ? `<a href="/p/${p.id}?task=${r.task}#collaboration">View opportunity →</a>` : p.collaboration?.enabled ? `<button class="soft inviteFix" data-item="${n}">Invite tester to build</button>` : ""}
 </div>`;
}
export function followUp(button, item, { api, status, open, refresh }) {
  const offer = button.matches(".fulfill");
  const box = open(
    offer ? "Deliver a benefit" : "Invite tester to build",
    offer
      ? `<p>This message goes only to the tester. Include redemption instructions or a single-use voucher. Never request passwords or payment details.</p><label>Private delivery message<textarea name="delivery" rows="4" maxlength="400"></textarea></label>`
      : `<p>This opens a public task and privately invites the tester. Anyone can volunteer. Describe the improvement without identifying the tester or copying private feedback.</p>
 <label>Public title<input name="title" maxlength="90"></label>
 <label>What should change?<textarea name="objective" maxlength="1000"></textarea></label>
 <label>How can we test it?<textarea name="criteria" maxlength="1000"></textarea></label>`,
  );
  const b = document.createElement("button");
  b.className = "primary submitFollow";
  b.textContent = offer ? "Send privately" : "Post public task and invite";
  box.append(b);
  b.onclick = async () => {
    const data = { reference: item.reference };
    for (const input of box.querySelectorAll("[name]")) {
      if (!input.value.trim()) return status(box, "Fill out each field first.");
      data[input.name] = input.value.trim();
    }
    b.disabled = true;
    try {
      await api(offer ? "deliverBenefit" : "inviteTester", data);
      await refresh("review");
    } catch (err) {
      status(box, err.message);
      b.disabled = false;
    }
  };
}
export async function impactPage({ main, e, post, signed }) {
  document.title = "Your impact · Made So Far";
  main.innerHTML =
    '<section class="impactPage"><a href="/exchange">← Feedback exchange</a><h1>Your impact</h1><div class="impactFeed" aria-live="polite">Loading…</div></section>';
  const box = main.querySelector(".impactFeed");
  try {
    const rows = await post("myImpact");
    const focus = location.hash.slice(1);
    rows.sort(
      (a, b) =>
        Number(b.ref === focus || b.id === focus) -
        Number(a.ref === focus || a.id === focus),
    );
    const fixed = rows.filter((x) => x.verdict === "fixed").length;
    box.innerHTML = `<div class="numbers"><div><b>${new Set(rows.map((x) => x.id)).size}</b>Apps helped</div><div><b>${rows.filter((x) => x.change).length}</b>Addressed</div><div><b>${fixed}</b>Fixes confirmed</div></div>
 <p>${signed ? "Only you see this page. Choose which projects appear on your public profile." : "Activity is saved in this browser. Sign in here to keep it across devices."}</p>
 ${
   rows
     .map((r, n) => {
       const link = "/p/" + r.id;
       return `<article class="panel impactCard" data-row="${n}">
 <small>${e(new Date(r.created).toLocaleDateString())} · ${r.kind === "report" ? "Private report" : "Public comment"}</small>
 <h2><a href="${link}">${e(r.title)}</a></h2>
 <p class="yourNote">${e(r.note || "")}</p>
 ${
   r.change
     ? `<b>${r.verdict === "fixed" ? "✓ You confirmed this fix" : "The creator addressed your feedback"}</b><p>${e(r.change)}</p>
 ${r.verdict ? "" : `<div class="studioActions"><a class="primary" target="_blank" rel="noopener noreferrer" href="${link}">Try again ↗</a><button class="soft" data-result="fixed">It’s fixed</button><button class="soft" data-result="blocked">Still stuck</button></div>`}
 ${signed && r.listed ? `<p><button class="shareImpact">${r.shared ? "Remove recognition from profile" : "Show on my public profile"}</button><small> Only the project name and link will appear.</small></p>` : ""}`
     : r.verdict === "blocked"
       ? "Reopened · the creator knows you’re still stuck."
       : "Feedback sent. We’ll notify you here when it’s addressed."
 }
 ${r.task ? `<p><a class="soft taskInvite" href="${link}?task=${r.task}#collaboration">Help build this improvement →</a></p>` : ""}
 ${r.benefit ? `<section class="mission"><b>Creator benefit · ${e(r.benefit)}</b>${r.delivery ? `<p>${e(r.delivery)}</p>${r.received ? "✓ Receipt confirmed" : '<button class="soft received">Confirm receipt</button>'}` : "<p>Requested · awaiting delivery</p>"}</section>` : ""}
 <p role="alert"></p></article>`;
     })
     .join("") ||
   "<p>Try a mission and send a report or comment. Your first update will appear here.</p>"
 }
 <a href="/exchange" class="primary">Find a test →</a>`;
    box.onclick = async (ev) => {
      const b = ev.target.closest("button");
      if (!b) return;
      const card = b.closest("article"),
        row = rows[card.dataset.row];
      const action = b.dataset.result
        ? "retest"
        : b.matches(".received")
          ? "receiveBenefit"
          : "shareImpact";
      b.disabled = true;
      try {
        await post(action, {
          id: row.id,
          reference: row.ref,
          cycle: row.cycle,
          verdict: b.dataset.result,
          shared: !row.shared,
        });
        location.reload();
      } catch (err) {
        card.querySelector("[role=alert]").textContent = err.message;
        b.disabled = false;
      }
    };
  } catch (err) {
    box.textContent = err.message;
  }
}
