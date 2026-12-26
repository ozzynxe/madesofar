import { note as questionNote } from "./board.mjs";
import { ideaTools, draftTools } from "./creator-tools.mjs";
const goals = [
  [
    "feedback",
    "message-circle",
    "Get feedback",
    "Ask a question and share a link.",
  ],
  [
    "testers",
    "clipboard-check",
    "Find testers",
    "Request a guided test for one credit per person.",
  ],
  [
    "collaborate",
    "users",
    "Find collaborators",
    "Post a public task for someone to take on.",
  ],
  [
    "remix",
    "git-fork",
    "Invite remixes",
    "Let others build on your open source.",
  ],
  [
    "showcase",
    "sparkles",
    "Showcase my work",
    "Give my creation a page of its own.",
  ],
];

export function suggestCategory(text) {
  return (
    [
      ["Games", /\b(game|puzzle|arcade|games)\b/i],
      ["Music", /\b(song|music|beats|audio|playlist)\b/i],
      [
        "Developer tools",
        /\b(api|github|code|developers?|software|coding|debug)\b/i,
      ],
      ["Design", /\b(design|color|canvas|logo|palette|mockup)\b/i],
      [
        "Productivity",
        /\b(tasks?|calendar|notes?|organize|planner|invoice|schedule)\b/i,
      ],
    ].find(([, pattern]) => pattern.test(text))?.[0] || "Other"
  );
}

export function suggestions(title, category) {
  const task = {
    Music: "Find a track or sound and try playing it.",
    Games: "Start a round and try to finish it.",
    Design: "Create a sample design and try to save it.",
    Productivity: "Add a sample item and find where to edit it.",
    "Developer tools": "Find a working example and try it with sample data.",
    Other: "Try the main feature using sample data.",
  }[category];
  return {
    question: task + " Where did you get stuck?",
    jobTitle: ("Improve onboarding for " + title).slice(0, 90),
    role: "Frontend developer",
    objective:
      "Make the first visit to " +
      title +
      " easier. Help a new visitor complete this task. " +
      task,
    criteria:
      "Share a working preview where a first-time visitor can complete the task without help.",
  };
}

export function agentPrompt(origin, url, selected) {
  return [
    "Read " +
      origin +
      "/agents.md and prepare a Made So Far sharing draft for " +
      (url || "this project. Ask me for the public HTTPS address if needed") +
      ".",
    selected.length
      ? "My goals are " + selected.join(", ") + "."
      : "Ask what I want visitors to do.",
    "Use the README to suggest a name, description, category and one specific task. Include the goals and an editable collaboration brief if relevant.",
    "For remixes, check the public repository and its license, and suggest install, start and test instructions. Ask me about missing permissions or setup.",
    "Keep secrets and private URLs out. Return an editable draft link. Do not publish, deploy, change licensing or spend credits.",
  ].join(" ");
}

export function shareFlow({
  f,
  p,
  login,
  session,
  credits,
  e,
  i,
  capture,
  getCover,
  post,
  embedding,
  editor,
}) {
  const el = f.elements,
    modal = f.closest("dialog");
  const submit = f.querySelector("button.primary");
  const options = f.querySelector(".extras");
  const source = f.querySelector(".sourceForm");
  const label = (name) => el[name].closest("label");
  const testers = el.testers && label("testers");
  const testerNote = testers?.nextElementSibling;
  const setup = document.createElement("section");
  setup.className = "sharePage";
  setup.append(...f.children);
  f.append(setup);
  // Keep the existing editor controls as the single source of form values.
  const linkLabel = label("url");
  const page = (html) => {
    const node = document.createElement("section");
    node.className = "sharePage";
    node.innerHTML = html;
    f.append(node);
    return node;
  };
  const start =
    page(`<aside>Paste a public link to your working app. It stays on its current host. After publishing, choose a button and get installation instructions for your agent.</aside>
    <button class="flowNext" type="button">Choose what you need ${i("arrow-right")}</button>
    <details class="agentHelp"><summary>Share through my agent</summary>
    <aside>Paste these instructions into your coding agent. You’ll get a draft to review here.</aside>
    <textarea readonly aria-label="Sharing instructions"></textarea>
    <button type="button" class="soft">Copy instructions</button></details>`);
  start.prepend(linkLabel);
  const localNotice = document.createElement("aside");
  localNotice.textContent =
    "Drafts are saved in this browser. Use public information only. Anyone using this profile can reopen a draft.";
  start.append(localNotice);
  if (p.from) {
    const credit = document.createElement("aside");
    credit.textContent =
      f.querySelector(".originBox").querySelector("b")?.textContent ||
      "Remix source unavailable";
    start.prepend(credit);
    linkLabel.firstChild.textContent = "Your new app URL";
  }
  const intent =
    page(`<aside>Choose one or more. You’ll review all details before publishing.</aside>
    <div class="goalList">${goals
      .map(
        ([key, icon, title, desc]) =>
          `<label>${i(icon)}<span>${title}<small>${desc}</small></span><input type="checkbox" value="${key}"></label>`,
      )
      .join("")}</div>
    <aside class="goalNote"></aside>
    <button type="button" class="flowNext">Generate preview &amp; continue</button>
    <aside class="captureHint">We’ll visit this public page to suggest details and capture a cover.</aside>
    <button type="button" class="manual">Enter details myself</button>`);
  const review = page("");
  const pages = [start, intent, setup, review];
  const headings = [
    "Share your creation",
    "What would you like to do?",
    "Prepare your project",
    "Review before publishing",
  ];
  f.prepend(
    Object.assign(document.createElement("div"), { className: "flowProgress" }),
  );
  const progress = f.firstElementChild;
  const warning = page("");
  warning.className = "flowError";
  warning.setAttribute("role", "alert");
  const footer =
    page(`<button type="button" class="backStep">${i("arrow-left")} Back</button>
    <button type="button" class="flowNext">Review project ${i("arrow-right")}</button>`);
  footer.className = "flowFooter";
  footer.append(submit);
  const controls = [...intent.querySelectorAll("input")];
  const selected = (key) => controls.some((c) => c.value === key && c.checked);
  const selectedKeys = () =>
    controls.filter((c) => c.checked).map((c) => c.value);
  const initial = p.goals ? p.goals.split(",") : ["feedback"];
  for (const c of controls) c.checked = initial.includes(c.value);
  const memberOnly = () => publicOnly() || !!p.from;
  const publicOnly = () =>
    selected("collaborate") || selected("testers") || selected("remix");
  const showError = (message) => {
    warning.textContent = message;
    if (message) warning.scrollIntoView({ block: "nearest" });
  };
  const goalNote = intent.querySelector(".goalNote");
  function explain() {
    goalNote.textContent = publicOnly()
      ? "Draft now. To publish these goals, sign in and choose Public. Nothing is posted until you confirm."
      : "Anyone with the link can give feedback. No account or credits required.";
    if (selected("testers") && session.login)
      goalNote.textContent += " You have " + credits + " credits.";
    if (p.from)
      goalNote.textContent +=
        " Publishing a remix requires sign-in for credit.";
    if (login) login.hidden = true;
    if (memberOnly() && !session.login && !login)
      goalNote.textContent =
        "Draft here without signing in. Publishing these goals requires sign-in on the hosted site.";
    showError("");
  }
  intent.onchange = explain;
  const summary = document.createElement("aside");
  summary.className = "draftSummary";
  setup.prepend(summary);
  if (login) {
    goalNote.after(login);
    const saveDraft = login.onclick;
    login.onclick = () => {
      saveDraft();
      const path = sessionStorage.getItem("agentReturn");
      const params = new URLSearchParams(path.split("#share?")[1]);
      params.set("goals", selectedKeys().join(","));
      if (!categoryChosen) params.delete("category");
      for (const k of [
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
        if (el[k]?.value && (k.startsWith("dev_") || selected("collaborate")))
          params.set(k, el[k].value);
      sessionStorage.setItem("agentReturn", "/share#share?" + params);
    };
  }
  for (const key of ["description", "question"]) {
    const input = el[key];
    const area = document.createElement("textarea");
    area.name = key;
    area.oninput = input.oninput;
    area.maxLength = input.maxLength;
    area.placeholder = input.placeholder;
    area.value = input.value;
    area.rows = 2;
    input.replaceWith(area);
  }
  const task = label("question");
  const demoPanel = el.mode.closest("details");
  options.before(demoPanel);
  demoPanel.open =
    el.mode.value !== "live" || !!el.demoUrl.value || !!el.instructions.value;
  const ideas = ideaTools({ f, post, selected, session });
  const job = document.createElement("fieldset");
  job.className = "flowJob";
  job.innerHTML = `<legend>Public collaboration brief</legend>
    <aside>Edit this suggested task. Applicants can offer help without receiving access to your repository.</aside>
    <label>Opportunity title<input name="jobTitle" maxlength="90"></label>
    <label>Role or skill<input name="role" maxlength="50"></label>
    <label>What needs doing?<textarea name="objective" maxlength="1000"></textarea></label>
    <label>What does success look like?<textarea name="criteria" maxlength="1000"></textarea></label>
    <label>Constraints (optional)<input name="constraints" maxlength="600"></label>`;
  options.before(task, job);
  const pair = options.querySelector(".pair");
  task.before(pair);
  const visibility = label("visibility");
  source.addEventListener("toggle", () => {
    if (source.open) visibility.hidden = false;
  });
  if (testers) visibility.after(testers, testerNote);
  const guide = el.dev_stack.closest("details");
  const hint = document.createElement("aside");
  hint.className = "goalNote";
  visibility.before(hint);
  const refreshVisibility = () => {
    hint.hidden = !publicOnly() || el.visibility.value === "public";
  };
  f.addEventListener("input", () => {
    if (warning.textContent) showError("");
  });
  el.visibility.addEventListener("change", refreshVisibility);
  const help = start.querySelector(".agentHelp");
  const prompt = help.querySelector("textarea");
  function updatePrompt() {
    let publicLink = "";
    try {
      const url = new URL(el.url.value.trim());
      if (url.protocol === "https:" && !url.username && !url.password)
        publicLink = url.origin + url.pathname;
    } catch {}
    prompt.value = agentPrompt(
      location.origin,
      publicLink,
      step === 0 && !p.goals ? [] : selectedKeys(),
    );
    help.querySelector("button").textContent = "Copy instructions";
  }
  help.ontoggle = updatePrompt;
  el.url.addEventListener("input", updatePrompt);
  help.querySelector("button").onclick = async () => {
    try {
      await navigator.clipboard.writeText(prompt.value);
      help.querySelector("button").textContent = "Copied";
    } catch {
      prompt.focus();
      prompt.select();
    }
  };
  for (const k of [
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
    if (p[k]) el[k].value = p[k].slice(0, el[k].maxLength);
  let step = 0,
    categoryChosen = !!p.category,
    lastURL = el.url.value;
  el.category.addEventListener("change", () => {
    categoryChosen = true;
  });
  const generated = {};
  function suggest() {
    const title = el.title.value || new URL(el.url.value).hostname.slice(0, 70);
    if (!categoryChosen)
      el.category.value = suggestCategory(title + " " + el.description.value);
    const values = suggestions(title, el.category.value);
    if (!selected("testers"))
      values.question =
        "What did you expect to do first in " +
        title +
        ", and what felt confusing?";
    for (const [k, v] of Object.entries(values)) {
      if (k === "question" && !selected("feedback") && !selected("testers"))
        continue;
      if (!el[k].value || el[k].value === generated[k])
        generated[k] = el[k].value = v;
    }
  }
  el.title.addEventListener("change", suggest);
  el.category.addEventListener("change", suggest);
  el.description.addEventListener("change", suggest);
  let wasRemix = false;
  function configure() {
    ideas.refresh();
    summary.textContent =
      (p.resumed ? "Saved draft · " : p.draft ? "Agent draft · " : "") +
      el.url.value +
      " · " +
      goals
        .filter(([key]) => selected(key))
        .map(([, , name]) => name)
        .join(" · ");
    job.hidden = job.disabled = !selected("collaborate");
    for (const control of job.elements)
      control.required = control.name !== "constraints";
    const needsTask = selected("feedback") || selected("testers");
    if (!needsTask && el.question.value === generated.question)
      el.question.value = "";
    task.hidden = !needsTask && !el.question.value;
    el.question.required = selected("testers");
    task.firstChild.textContent = selected("testers")
      ? "Up next · What should testers try?"
      : "Up next · Ask for feedback (optional)";
    if (testers) {
      testers.hidden = testerNote.hidden = !selected("testers");
      if (testers.hidden) el.testers.value = "0";
    }
    visibility.hidden = !publicOnly() && !el.repository.value && !source.open;
    refreshVisibility();
    hint.textContent =
      "Choose Public to enable your selected goals. Your project will appear in Explore.";
    if (selected("remix") || selected("collaborate")) {
      job.after(source, guide);
      if (selected("remix")) source.open = true;
      if (!selected("remix") && wasRemix && el.remixable)
        el.remixable.checked = false;
      guide.open = false;
    } else {
      options.append(source, guide);
      if (el.remixable && wasRemix) el.remixable.checked = false;
    }
    wasRemix = selected("remix");
    if (login) {
      hint.before(login);
      login.textContent = "Sign in to publish under your profile →";
      login.hidden = false;
    }
    if (selected("remix") || selected("collaborate")) {
      options.before(help);
      updatePrompt();
    } else start.append(help);
    suggest();
    if (el.testers) el.visibility.onchange();
  }
  const seen = new Set();
  function go(n) {
    if (!seen.has(n)) {
      seen.add(n);
      post("activity", {
        event: ["openShare", "goals", "details", "review"][n],
      }).catch(() => {});
    }
    step = n;
    pages.forEach((v, j) => (v.hidden = n !== j));
    modal.querySelector("#modalHeading").textContent = headings[n];
    progress.innerHTML =
      `<span>Step ${n + 1} of 4</span>` +
      pages.map((_, j) => `<b class="${j <= n ? "done" : ""}"></b>`).join("");
    footer.hidden = !n;
    footer.querySelector(".flowNext").hidden = n !== 2;
    submit.hidden = n !== 3;
    showError("");
    if (n === 0) start.append(help);
    if (n === 1) {
      intent.querySelector(".flowNext").textContent = getCover()
        ? "Continue with this cover"
        : "Generate preview & continue";
      intent.querySelector(".captureHint").hidden = !!getCover();
      if (login) goalNote.after(login);
      explain();
    }
    if (n === 2) configure();
    else embedding.close();
    if (n === 3 && !session.login && (memberOnly() || el.repository.value)) {
      submit.hidden = true;
      const note = document.createElement("aside");
      note.textContent =
        "Your draft is ready. Sign in to confirm your public listing and any tester or source options. Nothing has been published.";
      review.append(note);
      if (login) {
        login.hidden = false;
        login.textContent = "Sign in to continue →";
        review.append(login);
      }
    }
    modal.scrollTop = 0;
    modal.querySelector("#modalHeading").tabIndex = -1;
    modal.querySelector("#modalHeading").focus();
  }
  function validLink() {
    el.url.onblur();
    try {
      const url = new URL(el.url.value);
      if (
        !["http:", "https:"].includes(url.protocol) ||
        (session.hosted && url.protocol !== "https:") ||
        url.username ||
        url.password
      )
        throw Error();
      if (url.href.length > 2048) throw Error();
      el.url.value = url.href;
      return true;
    } catch {
      showError("Enter a working public HTTPS address without credentials.");
      return false;
    }
  }
  function ready() {
    if (!selectedKeys().length) return "Choose at least one goal.";
    if (session.login && step === 2 && selected("testers") && !credits)
      return "You need a credit to request a test. Choose Get feedback for free, or earn a credit in Exchange.";
    return "";
  }
  async function advance(auto = false) {
    if (step === 0) {
      if (!validLink()) return;
      if (lastURL && el.url.value !== lastURL) {
        f.clearCapture();
        ideas.reset();
        embedding.reset();
      }
      lastURL = el.url.value;
      f.saveDraft();
      return go(1);
    }
    if (step === 1) {
      if (ready()) return showError(ready());
      go(2);
      f.saveDraft();
      if (auto && !getCover()) await capture.onclick();
      else if (auto) await f.captured({});
      return;
    }
    if (step !== 2) return;
    if (capture.disabled)
      return showError("Please wait for your cover to finish.");
    showError("");
    if (ready()) return showError(ready());
    if (session.login && publicOnly() && el.visibility.value !== "public")
      return showError(
        "Set visibility to Public or go back to change your goals.",
      );
    if (session.login && selected("testers") && !Number(el.testers?.value))
      return showError(
        "Choose how many testers to request, or remove Find testers.",
      );
    if (session.login && selected("remix") && !el.remixable?.checked)
      return showError(
        "Check a licensed source ZIP or public repository and confirm the invitation to remix.",
      );
    if (el.remixable?.checked && el.visibility.value !== "public") {
      visibility.hidden = false;
      return showError(
        "Choose Public to invite remixes, or uncheck the invitation.",
      );
    }
    if (p.curationId && !el.confirmed) {
      options.open = source.open = true;
      await source.querySelector(".checkRepo").onclick();
      return showError(
        "Check the GitHub source and confirm it before continuing.",
      );
    }
    if (!f.reportValidity()) return;
    if (!el.title.value.trim()) return showError("Enter a project name.");
    if (f.dataset.stale)
      return showError(
        "Reopen the original project to refresh the remix source.",
      );
    let linked;
    try {
      if (session.login) linked = f.getSource();
    } catch (err) {
      options.open = source.open = true;
      return showError(err.message);
    }
    const rows = [
      [
        "Creator",
        session.login ? "@" + session.login : el.name.value || "Guest",
      ],
      ["Category", el.category.value + " · " + el.kind.value],
      [
        "Testers",
        el.testers?.value > 0 ? el.testers.selectedOptions[0].textContent : "",
      ],
      [
        "Collaboration",
        job.disabled ? "" : el.jobTitle.value + " · " + el.role.value,
      ],
      ["Goal", job.disabled ? "" : el.objective.value],
      ["Success", job.disabled ? "" : el.criteria.value],
      ["Constraints", job.disabled ? "" : el.constraints.value],
      [
        "Source",
        linked &&
          (linked.upload || linked.provider === "snapshot"
            ? "Made So Far ZIP"
            : linked.repository) +
            " · " +
            source.querySelector(".repoStatus b").textContent,
      ],
      [
        "Remixing",
        linked?.remixable ? "Invited under the existing license" : "",
      ],
      ["Original", f.querySelector(".originBox b")?.textContent],
      ["Changes", el.changes?.value],
      ["Testing mode", el.mode.selectedOptions[0].textContent],
      ["Demo", el.mode.value === "demo" ? el.demoUrl.value : ""],
      [
        "After sign-in",
        !session.login && (memberOnly() || el.repository.value)
          ? [
              publicOnly() ? "Choose public visibility" : "",
              selected("testers") ? "Select tester credits" : "",
              selected("remix") || el.repository.value
                ? "Confirm source and license"
                : "",
              p.from ? "Confirm remix credit" : "",
            ]
              .filter(Boolean)
              .join(" · ")
          : "",
      ],
      ["Instructions", el.instructions.value],
      [
        "Access",
        el.access.value === "unknown"
          ? ""
          : el.access.selectedOptions[0].textContent,
      ],
      ["Sample data", el.hasExamples.checked ? "Included" : ""],
      ...[...guide.querySelectorAll("input")].map((input) => [
        input.closest("label").firstChild.textContent,
        input.value,
      ]),
      [
        "Components",
        [...f.querySelectorAll('[name="component"]:checked')]
          .map((c) => c.closest("label").textContent)
          .join(", "),
      ],
      ["HTML demo", el.demoFile.files[0]?.name],
    ];
    review.innerHTML = `<article class="shareCard">${getCover() ? '<img alt="Project cover" src="' + e(getCover()) + '">' : ""}<h3>${e(el.title.value)}</h3><small>${e(el.url.value)}</small><p>${e(el.description.value)}</p>${questionNote({ question: el.question.value }, e, i)}</article>
      <fieldset class="listingChoice">
       <legend>List this project on the noticeboard?</legend>
       <label><input type="radio" name="listingChoice" value="unlisted"><span>No, share by link only<small>Anyone with the link can open it. It won’t appear on the noticeboard.</small></span></label>
       <label><input type="radio" name="listingChoice" value="public"><span>Yes, list it publicly<small>Anyone can find it on the noticeboard. Shared links can show the title, description and cover.</small></span></label>
       ${publicOnly() || linked?.upload || el.remixable?.checked ? "<aside>Your selected options require a public listing. Go back to change them.</aside>" : ""}
      </fieldset>
      <dl>${rows
        .filter(([, v]) => v)
        .map(([k, v]) => `<dt>${k}</dt><dd>${e(v)}</dd>`)
        .join("")}</dl>
      ${!session.login ? "<aside>Keep this browser to manage your project.</aside>" : ""}`;
    const choice = review.querySelector(".listingChoice");
    const needsListing =
      publicOnly() || !!linked?.upload || !!el.remixable?.checked;
    for (const input of choice.querySelectorAll("input")) {
      input.checked = input.value === el.visibility.value;
      input.disabled = needsListing && input.value === "unlisted";
      input.onchange = () => {
        el.visibility.value = input.value;
        el.visibility.dispatchEvent(new Event("change"));
        updateSubmit();
      };
    }
    function updateSubmit() {
      submit.textContent =
        el.visibility.value === "public"
          ? "Publish publicly"
          : "Create unlisted link";
    }
    updateSubmit();
    f.saveDraft();
    go(3);
  }
  start.querySelector(".flowNext").onclick = () => advance();
  intent.querySelector(".flowNext").onclick = () => advance(true);
  intent.querySelector(".manual").onclick = () => advance();
  footer.querySelector(".flowNext").onclick = () => advance();
  footer.querySelector(".backStep").onclick = () => {
    if (!capture.disabled && (step !== 3 || !submit.disabled)) go(step - 1);
  };
  f.noValidate = true;
  f.addEventListener("submit", (ev) => {
    if (step !== 3) {
      ev.preventDefault();
      ev.stopPropagation();
      advance();
    }
  });
  f.job = () =>
    job.disabled
      ? undefined
      : {
          title: el.jobTitle.value,
          role: el.role.value,
          objective: el.objective.value,
          criteria: el.criteria.value,
          constraints: el.constraints.value,
        };
  f.retry = () => go(2);
  f.captured = async (result) => {
    suggest();
    if (result.captureId) ideas.offer(result.captureId);
    f.saveDraft();
    if (result.cover || result.captureId || getCover()) embedding.run();
    if (
      !el.confirmed &&
      selected("remix") &&
      result.repository &&
      !el.repository.value
    ) {
      el.repository.value = result.repository;
      el.repository.oninput();
    }
    if (
      selected("remix") &&
      session.login &&
      el.repository.value &&
      !el.confirmed &&
      !source.querySelector(".checkRepo").disabled
    ) {
      await source.querySelector(".checkRepo").onclick();
    }
  };
  draftTools({ f, start, p, login, selectedKeys, getCover, ideas, editor });
  embedding.reset();
  if (p.agent) help.open = true;
  if (p.draft && el.url.value && validLink()) {
    lastURL = el.url.value;
    go(ready() ? 1 : 2);
  } else go(0);
}
