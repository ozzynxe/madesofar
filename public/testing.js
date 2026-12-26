const time = (s) => Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
const marker = (pin) =>
  pin
    ? '<span class="pin" style="left:' +
      pin[0] +
      "%;top:" +
      pin[1] +
      '%"></span>'
    : "";
export function testing(project, { post, e, i, openDemo, signed }) {
  const { id, mine, demo, url, title, inlinePreview } = project;
  const key =
    "msf-report:" + id + ":" + (project.mission?.version || "default");
  let requested = project.mission?.requested;
  let eligible = signed && !mine && project.slots > 0 && !project.tested;
  const task =
    project.question ||
    "Try the main feature. What was easy, and where did you get stuck?";
  const root = document.querySelector("#testing");
  root.innerHTML = `<div class="feedbackModes" role="group" aria-label="Feedback visibility">
 <button aria-pressed="true" aria-controls="publicEntry">Public comment</button>
 <button aria-pressed="false" aria-controls="privateEntry" class="startTest">${i("lock-keyhole")} Private report</button></div><div class="workbench" id="privateEntry" hidden></div>`;
  const [publicButton, privateButton] = root.querySelectorAll("button");
  const work = root.querySelector(".workbench"),
    publicEntry = document.querySelector("#publicEntry"),
    reward = document.querySelector("#reward");

  if (eligible)
    reward.innerHTML =
      '<button class="rewardLink">Send a private report · Earn 1 credit if helpful →</button>';
  else if (project.slots && !signed)
    reward.innerHTML =
      '<a href="/signin">Sign in to earn a credit for a helpful private report →</a>';
  let floating,
    interval,
    form,
    shot = "",
    pin,
    disposed = false;
  let draft, openedAt;
  // Time the first launch even when the tester chooses a report after trying the app.
  function launched() {
    if (!draft) openedAt ??= Date.now();
    if (!mine) post("activity", { id, event: "appLaunch" }).catch(() => {});
  }
  const details = root.closest(".details");
  details.addEventListener("previewopen", launched);
  details.addEventListener("click", (event) => {
    if (event.target.closest("a[data-launch]")) launched();
  });
  try {
    draft = JSON.parse(sessionStorage.getItem(key));
  } catch {}
  if (draft) privateButton.textContent = "Resume private report";
  function selectPrivate(privateMode) {
    publicEntry.hidden = privateMode;
    work.hidden = !privateMode;
    privateButton.setAttribute("aria-pressed", String(privateMode));
    publicButton.setAttribute("aria-pressed", String(!privateMode));
    if (privateMode && !work.firstChild) start();
    if (!privateMode) closeFloat();
  }
  publicButton.onclick = () => selectPrivate(false);
  privateButton.onclick = () => selectPrivate(true);
  if (eligible)
    reward.querySelector("button").onclick = () => {
      selectPrivate(true);
      root.scrollIntoView({ block: "start" });
      privateButton.focus({ preventScroll: true });
    };
  const begin = details.querySelector(".beginMission");
  if (begin)
    begin.onclick = () => {
      selectPrivate(true);
      root.scrollIntoView({ block: "start" });
      privateButton.focus({ preventScroll: true });
    };
  function store() {
    try {
      sessionStorage.setItem(key, JSON.stringify(draft));
    } catch {}
  }
  function closeFloat() {
    if (floating && !floating.closed) floating.close();
    floating = null;
  }
  function finish() {
    clearInterval(interval);
    closeFloat();
    form?.remove();
    form = null;
    shot = "";
    pin = null;
    draft = null;
    openedAt = null;
    try {
      sessionStorage.removeItem(key);
    } catch {}
  }
  function start() {
    if (!draft && !mine && !project.sample)
      post("activity", { event: "testStarted", id }).catch(() => {});
    if (!draft)
      draft = {
        task,
        start: openedAt ?? Date.now(),
        notes: [],
        text: "",
        kind: "Observation",
        name: "",
        outcome: "",
      };
    store();
    const seconds = () =>
      Math.min(
        604800,
        Math.max(0, Math.floor((Date.now() - draft.start) / 1000)),
      );
    privateButton.textContent = "Private report";
    form = document.createElement("form");
    form.className = "testForm";
    form.innerHTML = `<div class="reportHead"><b>${e(title)}</b><span class="clock"></span><button type="button" aria-label="Discard test" class="discard">${i("x")}</button></div>
 <div class="task">${e(draft.task)}${
   project.mission
     ? `<ol>${project.mission.steps
         .split("\n")
         .map((x) => "<li>" + e(x) + "</li>")
         .join("")}</ol>`
     : ""
 }</div>
 <div class="testActions">${demo || inlinePreview ? `<button type="button" class="soft launch">${demo ? "Show demo" : "Show preview"}</button>` : ""}${!demo ? `<a class="soft" data-launch href="${e(url)}" target="_blank" rel="noopener noreferrer">Open app ${i("arrow-up-right")}</a>` : ""}
 ${window.documentPictureInPicture ? '<button type="button" class="soft float">Float panel</button>' : ""}</div>
 <div class="hint guide">${inlinePreview ? "Use the preview or open the app in a new tab and add notes here." : demo ? "Test the demo on this page." : "Open the live app in another tab and return here to add notes."} Use sample data only.</div>
 <div class="entries"></div>
 <label>What did you notice?<select name="kind">${["Observation", "Issue", "Suggestion", "Worked well"].map((v) => "<option>" + v + "</option>").join("")}</select></label>
 <textarea name="text" maxlength="1000" placeholder="Describe the step and what happened…" aria-label="Test note"></textarea>
 <div class="testActions"><button type="button" class="add soft">${i("plus")} Add note</button><button type="button" class="attach">Screenshot</button></div>
 <input hidden type="file" accept="image/png,image/jpeg,image/webp" aria-label="Attach screenshot">
 <div class="attachment"></div>
 <label>How did it go?<select name="outcome" required><option value="">Select an outcome</option><option>Completed</option><option>Got stuck</option><option>Stopped early</option></select></label>
 <input name="name" maxlength="40" aria-label="Tester name" placeholder="Name (optional)">
 <div class="hint">The creator and maintainers with report access can read this report. The creator can grant agents access to your notes, outcome and timing. Names and screenshots stay out of the agent API. Remove sensitive details first. Follow-ups are linked to your account or this browser.</div>
 ${project.mission?.benefit && !requested && !mine ? (signed ? `<label class="exchangeCheck"><input type="checkbox" name="benefit"> Request the creator’s offer · ${e(project.mission.benefit)}</label>` : "<aside>Sign in before submitting to request the creator benefit.</aside>") : ""}
 ${eligible ? '<label class="exchangeCheck"><input type="checkbox" name="exchange" checked> Enter the exchange. If a slot is open, your rating counts toward your public stats.</label>' : ""}
 <div class="warning" role="status"></div><button class="primary submitTest">Send private report</button>`;
    work.replaceChildren(form);
    const f = form,
      find = (s) => f.querySelector(s),
      fields = f.elements;
    for (const k of ["text", "kind", "name", "outcome"]) {
      fields[k].value = draft[k];
      fields[k].oninput = () => {
        draft[k] = fields[k].value;
        store();
      };
    }
    find("[data-launch]")?.addEventListener("click", () => {
      if (!details.contains(f)) launched();
    });
    if (demo || inlinePreview) {
      const launch = find(".launch");
      launch.onclick = async () => {
        if (!(await openDemo()) && launch.isConnected) {
          launch.hidden = true;
          find(".guide").textContent =
            "Open the app in a new tab and return here to add notes. Use sample data only.";
        }
      };
    }
    const tick = () => (find(".clock").textContent = time(seconds()));
    tick();
    interval = setInterval(tick, 1000);
    const warn = (msg) => (find(".warning").textContent = msg);
    function draw() {
      find(".entries").innerHTML = draft.notes
        .map(
          (n, j) =>
            `<div class="entry"><button type="button" aria-label="Remove note ${j + 1}">${i("x")}</button><small>${e(n.kind)} · ${time(n.at)}</small><p>${e(n.text)}</p></div>`,
        )
        .join("");
      find(".entries")
        .querySelectorAll("button")
        .forEach(
          (b, j) =>
            (b.onclick = () => {
              draft.notes.splice(j, 1);
              draw();
              store();
            }),
        );
    }
    draw();
    function add() {
      if (!draft.text.trim()) {
        warn("Describe your experience first.");
        fields.text.focus();
        return false;
      }
      if (draft.notes.length === 20) {
        warn("You can attach up to 20 notes.");
        return false;
      }
      draft.notes.push({
        text: draft.text.trim(),
        kind: draft.kind,
        at: seconds(),
      });
      fields.text.value = draft.text = "";
      store();
      draw();
      warn("");
      return true;
    }
    find(".add").onclick = add;
    const file = find("[type=file]");
    find(".attach").onclick = () => file.click();
    function display() {
      const box = find(".attachment");
      box.innerHTML = shot
        ? '<div class="shot"><img alt="Screenshot to send">' +
          marker(pin) +
          '</div><div class="hint">Click to mark a spot. <button type="button">Remove screenshot</button></div>'
        : "";
      if (!shot) return;
      const img = box.querySelector("img");
      img.src = shot;
      img.onclick = (ev) => {
        const r = img.getBoundingClientRect();
        pin = [
          ((ev.clientX - r.left) * 100) / r.width,
          ((ev.clientY - r.top) * 100) / r.height,
        ];
        display();
      };
      box.querySelector("button").onclick = () => {
        shot = "";
        pin = null;
        display();
      };
    }
    async function attach(image) {
      if (!image) return;
      const submit = find(".submitTest");
      submit.disabled = true;
      try {
        if (image.size > 12000000) throw Error();
        const bitmap = await createImageBitmap(image),
          scale = Math.min(1, 1440 / Math.max(bitmap.width, bitmap.height));
        const c = document.createElement("canvas");
        c.width = bitmap.width * scale;
        c.height = bitmap.height * scale;
        c.getContext("2d").drawImage(bitmap, 0, 0, c.width, c.height);
        bitmap.close();
        const data = c.toDataURL("image/jpeg", 0.77);
        if (data.length > 900000 || data === "data:,") throw Error();
        if (form !== f) return;
        shot = data;
        pin = null;
        display();
        warn("");
      } catch {
        warn("Choose a smaller PNG or JPEG screenshot.");
      } finally {
        submit.disabled = false;
        file.value = "";
      }
    }
    file.onchange = () => attach(file.files[0]);
    f.onpaste = (ev) => {
      const img = ev.clipboardData.files[0];
      if (img?.type.startsWith("image/")) {
        ev.preventDefault();
        attach(img);
      }
    };
    const float = find(".float");
    if (float)
      float.onclick = async () => {
        if (floating) {
          closeFloat();
          return;
        }
        try {
          const win = await window.documentPictureInPicture.requestWindow({
            width: 385,
            height: 680,
          });
          if (disposed || form !== f) {
            win.close();
            return;
          }
          floating = win;
          const css = win.document.createElement("link");
          css.rel = "stylesheet";
          css.href = location.origin + "/style.css";
          const theme = css.cloneNode();
          theme.href = location.origin + "/board.css";
          win.document.head.append(css, theme);
          const guide = find(".guide"),
            previous = guide.textContent;
          guide.textContent =
            "This panel stays above your app. Keep Made So Far open.";
          float.textContent = "Dock panel";
          win.document.body.append(f);
          work.innerHTML =
            '<p>Your test is in the floating panel.</p><button class="soft">Bring back panel</button>';
          work.querySelector("button").onclick = closeFloat;
          win.addEventListener(
            "pagehide",
            () => {
              floating = null;
              if (!disposed && form === f) {
                work.replaceChildren(f);
                float.textContent = "Float panel";
                guide.textContent = previous;
              }
            },
            { once: true },
          );
        } catch {
          warn(
            "Floating is unavailable here. Keep this tab open while testing.",
          );
        }
      };
    find(".discard").onclick = () => {
      if (!confirm("Discard this test and its notes?")) return;
      finish();
      work.replaceChildren();
      selectPrivate(false);
      publicButton.focus();
    };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if ((draft.text.trim() || !draft.notes.length) && !add()) return;
      const b = find(".submitTest");
      b.disabled = true;
      try {
        await post("testReport", {
          id,
          ...draft,
          offer: fields.benefit?.checked ? project.mission.version : undefined,
          exchange: !!fields.exchange?.checked,
          seconds: seconds(),
          image: shot,
          pin,
        });
        if (disposed) {
          try {
            sessionStorage.removeItem(key);
          } catch {}
          return;
        }
        if (fields.benefit?.checked) requested = true;
        const exchanged = !!fields.exchange?.checked;
        if (exchanged) {
          eligible = false;
          reward.replaceChildren();
        }
        finish();
        work.innerHTML =
          '<div class="task"><b>Report sent</b><p>Thank you. Your report won’t appear in public comments.</p><button class="soft">Test again</button></div>';
        if (exchanged)
          work.querySelector("p").textContent =
            "You’ll receive a notification when the creator rates your report.";
        if (!mine)
          work
            .querySelector(".task")
            .insertAdjacentHTML(
              "beforeend",
              '<a class="followImpact" href="/impact">Follow your impact →</a>',
            );
        work.querySelector("button").onclick = start;
      } catch (err) {
        warn(
          err.message ||
            "Could not send your report. Your notes are still here.",
        );
        b.disabled = false;
      }
    };
  }

  return () => {
    disposed = true;
    clearInterval(interval);
    closeFloat();
  };
}

export function privateReports(inbox, id, { post, e, i }) {
  async function reports() {
    inbox.innerHTML = "<aside>Loading private reports…</aside>";
    try {
      const rows = await post("reports", { id });
      inbox.hidden = !rows.length;
      if (!rows.length) return;
      const completed = rows.filter((r) => r.outcome === "Completed").length;
      inbox.innerHTML = `<div class="reportHead"><b>Private reports (${rows.length})</b><button type="button" aria-label="Refresh reports">${i("refresh-cw")}</button></div>
 ${rows.length ? `<div class="metrics">${completed} of ${rows.length} finished the task · ${rows.filter((r) => r.outcome === "Got stuck").length} got stuck</div>` : '<div class="hint">Share your project link to collect test reports.</div>'}
 ${rows
   .map(
     (
       r,
     ) => `<details class="report"><summary>${e(r.outcome)} · ${time(r.seconds)} · ${e(r.name)} <span data-recognition="${e(r.report)}">${r.addressed ? '<small class="resolved">✓ Addressed</small>' : ""}</span></summary>
 <aside>${e(new Date(r.submitted).toLocaleString())}</aside><b>${e(r.task)}</b>
 ${r.notes.map((n) => `<div class="entry"><small>${e(n.kind)} · ${time(n.at)}</small><p>${e(n.text)}</p></div>`).join("")}
 ${r.hasImage ? `<button class="soft" data-report="${r.report}">View screenshot</button>` : ""}${r.exchange ? (r.rating ? "<aside>Rated " + e(r.rating) + "</aside>" : `<div class="rating" data-review="${r.report}"><b>Was this test helpful?</b><div class="testActions"><button class="soft" type="button" data-rating="helpful">Helpful · Award 1</button><button type="button" data-rating="not helpful">Not helpful</button></div><div class="hint">Your rating is final.</div></div>`) : ""}</details>`,
   )
   .join("")}`;
      inbox.querySelector("button").onclick = reports;
      inbox.querySelectorAll("[data-rating]").forEach(
        (button) =>
          (button.onclick = async () => {
            const block = button.closest(".rating");
            block
              .querySelectorAll("button")
              .forEach((b) => (b.disabled = true));
            try {
              await post("rate", {
                id,
                report: block.dataset.review,
                rating: button.dataset.rating,
              });
              block.textContent =
                button.dataset.rating === "helpful"
                  ? "Helpful · 1 credit awarded"
                  : "Rated not helpful";
            } catch (err) {
              block.textContent = err.message;
            }
          }),
      );
      inbox.querySelectorAll("[data-report]").forEach(
        (b) =>
          (b.onclick = async () => {
            const row = rows.find((r) => r.report === b.dataset.report);
            try {
              const { image } = await post("evidence", {
                id,
                report: row.report,
              });
              const dialog = document.querySelector("dialog");
              dialog.classList.add("evidence");
              dialog.onclose = () => {
                dialog.classList.remove("evidence");
                dialog.innerHTML = "";
                dialog.onclose = null;
              };
              dialog.innerHTML =
                '<div class="reportHead">Tester screenshot<button aria-label="Close">' +
                i("x") +
                '</button></div><div class="shot"><img alt="Tester screenshot">' +
                marker(row.pin) +
                "</div>";
              dialog.querySelector("img").src = image;
              dialog.querySelector("button").onclick = () => dialog.close();
              dialog.showModal();
            } catch {
              b.textContent = "Unavailable";
            }
          }),
      );
    } catch {
      inbox.hidden = false;
      inbox.textContent = "Could not load reports.";
    }
  }
  reports();
}
