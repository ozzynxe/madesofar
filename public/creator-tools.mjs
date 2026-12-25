import { isHome, homePreview } from "./preview.mjs";

export function embeddingInstructions(origin, url, mode) {
  const site = new URL(url);
  const target =
    mode === "live"
      ? site.origin + site.pathname
      : site.origin + "/demo/madesofar";
  return [
    "Prepare " +
      target +
      " for testing inside " +
      origin +
      ". Inspect the deployment and ask before deploying.",
    "Prefer a dedicated demo with fictional data, no accounts or credentials, no persistent changes, payments, real communications or sensitive actions. Reset on reload and include a reset control.",
    "Only on the chosen route, update the existing Content-Security-Policy frame-ancestors directive to " +
      origin +
      " and remove conflicting X-Frame-Options. Keep other routes and CSP protections intact. Never grant wildcard access. Serve the policy as a response header.",
    mode === "demo"
      ? "Set MadeSoFar-Demo: 1 on the dedicated /demo/madesofar HTML response to opt into discovery."
      : "If the page handles real accounts or sensitive actions, propose a dedicated demo instead and ask me first.",
    'Test in an iframe with sandbox="allow-scripts" and no cookies, storage, forms, popups or same-origin privileges. Check scripts, styles and assets in that sandbox, verify unrelated sites remain blocked and return the final HTTPS URL.',
  ].join("\n\n");
}

export function previewTools(f, post) {
  const el = f.elements,
    box = f.querySelector(".embedTools"),
    mode = el.mode,
    demo = el.demoUrl;
  box.innerHTML = `<aside></aside><div class="toolActions"><button type="button" class="soft check">Check embedding</button><button type="button" class="soft use" hidden>Use interactive demo</button><button type="button" class="soft try" hidden>Try preview</button></div>
 <div role="status"></div><div class="trial"></div>
 <details><summary>Enable with my agent</summary><aside>Copy these instructions for your coding agent. Keep private pages protected.</aside>
 <label>Setup for<select aria-label="Embedding setup"><option value="demo">Dedicated demo (recommended)</option><option value="live">Public app page</option></select></label>
 <textarea readonly aria-label="Embedding instructions"></textarea><button type="button" class="soft copySetup">Copy setup instructions</button></details>`;
  const find = (s) => box.querySelector(s),
    status = find("[role=status]"),
    check = find(".check"),
    use = find(".use"),
    test = find(".try"),
    trial = find(".trial"),
    help = find("details"),
    output = find("textarea");
  let sequence = 0;
  const target = () =>
    mode.value === "demo" ? demo.value.trim() : el.url.value.trim();
  function prompt() {
    try {
      output.value = embeddingInstructions(
        location.origin,
        el.url.value,
        find("select").value,
      );
    } catch {
      output.value = "Enter your app URL first.";
    }
    find(".copySetup").textContent = "Copy setup instructions";
  }
  help.ontoggle = prompt;
  find("select").onchange = prompt;
  find(".copySetup").onclick = async () => {
    try {
      await navigator.clipboard.writeText(output.value);
      find(".copySetup").textContent = "Copied";
    } catch {
      output.select();
    }
  };
  function reset() {
    sequence++;
    check.disabled = false;
    test.hidden = use.hidden = true;
    test.textContent = "Try preview";
    trial.replaceChildren();
    status.textContent = "";
    demo.disabled = mode.value !== "demo";
    demo.required = !demo.disabled;
    demo.closest("label").hidden = demo.disabled;
    const external = mode.value === "external";
    check.hidden = external;
    find("aside").textContent = external
      ? "Visitors will open the app in a new tab."
      : "Only scripts are allowed in external previews. Use a demo for anything involving accounts or private data. Visitors can always open a new tab.";
    if (help.open) prompt();
  }
  async function run() {
    reset();
    const url = target(),
      current = sequence;
    if (mode.value === "external") return;
    if (!url) {
      status.textContent = "Enter a public HTTPS address to check.";
      return;
    }
    check.disabled = true;
    status.textContent = "Checking the final page and its embedding policy…";
    try {
      const result = await post("diagnose", {
        url,
        discover: mode.value === "live",
      });
      if (current !== sequence) return;
      status.textContent = result.allowed
        ? "Embedding allowed by " +
          result.host +
          ". Try the preview to check how it works."
        : result.host +
          " blocks embedding (" +
          result.policy +
          "). Visitors will get a new tab.";
      if (result.demo && mode.value === "live" && result.demo !== url) {
        status.textContent +=
          " A dedicated demo is available at " + result.demo;
        use.hidden = false;
        use.onclick = () => {
          demo.value = result.demo;
          mode.value = "demo";
          mode.dispatchEvent(new Event("change", { bubbles: true }));
          run();
        };
      }
      test.hidden = !result.allowed;
      test.onclick = () => {
        if (trial.firstChild) {
          trial.replaceChildren();
          test.textContent = "Try preview";
          return;
        }
        const frame = document.createElement("iframe");
        frame.title = "Test embedded app";
        frame.referrerPolicy = "no-referrer";
        if (isHome(url, location.origin)) frame.src = homePreview;
        else {
          frame.setAttribute("sandbox", "allow-scripts");
          frame.setAttribute("credentialless", "");
          frame.src = url;
        }
        trial.append(frame);
        test.textContent = "Close test preview";
      };
    } catch (error) {
      if (current === sequence) status.textContent = error.message;
    } finally {
      if (current === sequence) check.disabled = false;
    }
  }
  check.onclick = run;
  mode.addEventListener("change", reset);
  for (const input of [demo, el.url]) input.addEventListener("input", reset);
  reset();
  return {
    run,
    reset,
    close: () => {
      trial.replaceChildren();
      test.textContent = "Try preview";
    },
  };
}

export function ideaTools({ f, post, selected, session }) {
  const host = document.createElement("div");
  host.className = "ideas";
  f.querySelector("#thumbnail").after(host);
  const el = f.elements;
  let id,
    version = 0,
    prior;
  function show(ideas) {
    prior = ideas;
    host.replaceChildren();
    const heading = document.createElement("strong");
    heading.textContent = "What we understood";
    const overview = document.createElement("p");
    overview.textContent = ideas.overview;
    host.append(heading, overview);
    function choice(label, fn) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "soft";
      b.textContent = label;
      b.onclick = () => {
        fn();
        f.saveDraft?.();
        b.textContent = "✓ " + label;
      };
      host.append(b);
    }
    choice(
      "Use this description",
      () => (el.description.value = ideas.overview),
    );
    if ([...el.category.options].some((o) => o.value === ideas.category))
      choice("Use category · " + ideas.category, () => {
        el.category.value = ideas.category;
        el.category.dispatchEvent(new Event("change", { bubbles: true }));
      });
    const section = (text) => {
      const h = document.createElement("strong");
      h.textContent = text;
      host.append(h);
    };
    if (selected("feedback") || selected("testers")) {
      section("Choose a testing task");
      for (const q of ideas.questions)
        choice(q, () => {
          el.question.value = q;
          el.question.dispatchEvent(new Event("input", { bubbles: true }));
        });
    }
    if (selected("collaborate")) {
      section("Choose a collaboration brief");
      for (const brief of ideas.briefs) {
        const d = document.createElement("details"),
          title = document.createElement("summary"),
          desc = document.createElement("p"),
          done = document.createElement("p");
        title.textContent = brief.jobTitle;
        desc.textContent = brief.role + " · " + brief.objective;
        done.textContent = "Success · " + brief.criteria;
        d.append(title, desc, done);
        host.append(d);
        choice("Use this brief", () => {
          for (const k of ["jobTitle", "role", "objective", "criteria"])
            el[k].value = brief[k];
        });
        d.append(host.lastChild);
      }
    }
  }
  function reset() {
    id = null;
    version++;
    prior = null;
    host.replaceChildren();
  }
  function offer(captureId) {
    reset();
    if (!session.ai || !captureId) return;
    id = captureId;
    host.innerHTML =
      '<strong>Want ideas specific to your project?</strong><aside>Send the captured public page title, description and up to 3,000 characters of visible text to OpenAI. Your draft and screenshot stay out.</aside><button type="button" class="soft">Suggest with AI</button><aside role="status"></aside>';
    const button = host.querySelector("button"),
      status = host.querySelector("[role=status]");
    button.onclick = async () => {
      const ticket = version;
      button.disabled = true;
      status.textContent = "Reading the public page and preparing ideas…";
      try {
        const ideas = await post("ideas", { captureId: id });
        if (version === ticket) {
          show(ideas);
          f.saveDraft?.();
        }
      } catch (error) {
        status.textContent = error.message;
        button.disabled = false;
      }
    };
  }
  return {
    reset,
    offer,
    refresh: () => {
      if (prior) show(prior);
    },
    restore: show,
    data: () => prior,
  };
}

const prefix = "vr:creation:";
export function storedDrafts() {
  try {
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(prefix))
      .map((k) => readDraft(k.slice(prefix.length)))
      .filter(Boolean)
      .sort((a, b) => b.saved - a.saved);
  } catch {
    return [];
  }
}
export function readDraft(id) {
  try {
    const d = JSON.parse(localStorage.getItem(prefix + id));
    return d?.key === id && d.fields && typeof d.fields.url === "string"
      ? d
      : null;
  } catch {
    return null;
  }
}
export function resumeData(d) {
  const {
    url,
    title,
    description,
    question,
    kind,
    category,
    repository,
    changes,
    name,
  } = d.fields;
  return {
    draft: true,
    resumed: d,
    curationId: d.curationId,
    visibility: "unlisted",
    url,
    title,
    description,
    question,
    kind,
    category,
    repository,
    changes,
    name,
    from: d.from,
    revision: d.revision,
    goals: d.goals,
    cover: d.cover || "",
  };
}
export function draftTools({
  f,
  start,
  p,
  login,
  selectedKeys,
  getCover,
  ideas,
  editor,
}) {
  f.draftAbort = new AbortController();
  const key = p.resumed?.key || crypto.randomUUID();
  const status = document.createElement("aside");
  status.className = "draftStatus";
  f.append(status);
  let complete = false,
    timer;
  const save = () => {
    clearTimeout(timer);
    timer = null;
    if (complete || !f.isConnected || !f.elements.url.value.trim())
      return false;
    const fields = {};
    for (const c of f.elements) {
      if (
        !c.name ||
        ["file", "button", "submit", "password"].includes(c.type) ||
        [
          "confirmed",
          "remixable",
          "testers",
          "visibility",
          "listingChoice",
          "component",
        ].includes(c.name)
      )
        continue;
      fields[c.name] = c.type === "checkbox" ? c.checked : c.value;
    }
    const data = {
      key,
      saved: Date.now(),
      curationId: p.curationId,
      fields,
      goals: selectedKeys().join(","),
      from: p.from,
      revision: p.revision,
      cover: getCover(),
      ideas: ideas.data(),
      components: new FormData(f).getAll("component"),
    };
    try {
      try {
        localStorage.setItem(prefix + key, JSON.stringify(data));
        status.textContent =
          "Draft saved in this browser. Reopen Share project to resume.";
      } catch {
        delete data.cover;
        localStorage.setItem(prefix + key, JSON.stringify(data));
        status.textContent =
          "Text saved in this browser. Regenerate the cover after resuming.";
      }
      return true;
    } catch {
      status.textContent = "Draft storage unavailable. Keep this tab open.";
      return false;
    }
  };
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(save, 250);
  }
  window.addEventListener(
    "pagehide",
    () => {
      if (timer && f.isConnected) save();
    },
    { once: true, signal: f.draftAbort.signal },
  );
  f.addEventListener("input", schedule);
  f.addEventListener("change", schedule);
  f.saveDraft = save;
  f.stopDraft = () => {
    if (timer) save();
    f.draftAbort.abort();
  };
  f.clearDraft = () => {
    complete = true;
    clearTimeout(timer);
    try {
      localStorage.removeItem(prefix + key);
    } catch {}
  };
  if (login) {
    const fallback = login.onclick;
    login.onclick = () => {
      if (save()) sessionStorage.setItem("agentReturn", "draft:" + key);
      else fallback?.();
    };
  }
  if (p.resumed) {
    for (const c of f.elements) {
      if (c.name === "component")
        c.checked = p.resumed.components?.includes(c.value);
      else if (Object.hasOwn(p.resumed.fields, c.name)) {
        const value = p.resumed.fields[c.name];
        if (c.type === "checkbox") c.checked = !!value;
        else c.value = value;
      }
    }
    if (p.resumed.ideas) ideas.restore(p.resumed.ideas);
    status.textContent =
      "Draft restored. Reconfirm visibility, tester credits and source permissions.";
  }
  const saved = document.createElement("div");
  saved.className = "savedDrafts";
  start.prepend(saved);
  function list() {
    saved.replaceChildren();
    for (const d of storedDrafts().filter((d) => d.key !== key)) {
      const item = document.createElement("div"),
        open = document.createElement("button"),
        remove = document.createElement("button");
      open.type = remove.type = "button";
      open.textContent = "Resume · " + (d.fields.title || d.fields.url);
      remove.textContent = "Discard";
      open.onclick = () => {
        f.stopDraft();
        editor(resumeData(d));
      };
      remove.onclick = () => {
        if (confirm("Discard this local draft?")) {
          localStorage.removeItem(prefix + d.key);
          list();
        }
      };
      item.append(open, remove);
      saved.append(item);
    }
  }
  list();
  return { save };
}
