import { runner } from "./board.mjs";
export const house = "f29e8560-4c16-4a2d-be28-afdd35bdb227",
  example = "5f7cebaa-a472-48fe-ae51-a6ab4faf63b6";
const labels = {
  improve: "Build with me",
  team: "Build with us",
  feedback: "Give feedback",
  prototype: "Show a better way",
  remix: "Make your own version",
};
export function invitations(p) {
  const open = p.visibility === "public" && p.collaboration?.enabled;
  return [
    ...(open ? ["improve", "team"] : []),
    "feedback",
    ...(open && p.collaboration.prototypes ? ["prototype"] : []),
    ...(p.visibility === "public" && p.source?.remixable ? ["remix"] : []),
  ];
}
export function badge(kind, style = "mascot", theme = "light") {
  const label = labels[kind],
    dark = theme === "dark",
    ink = dark ? "#fffdf5" : "#181813",
    text = style === "text",
    small = style === "badge";
  const width =
      (small ? 116 : text ? 10 : 60) +
      Math.ceil(label.length * (small ? 6.5 : 8)),
    height = small ? 30 : 42;
  const icon = runner.replace(
    '<svg class="runner" aria-hidden="true" viewBox="0 0 375 175"',
    '<svg x="3" y="2" width="46" height="38" viewBox="100 0 210 175"',
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}${text ? "" : " on Made So Far"}">
 ${text ? "" : `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="${small ? 5 : 12}" fill="${dark ? "#191a17" : theme === "light" ? "#fffdf5" : "none"}" stroke="${ink}" stroke-width="1.5"/>`}
 ${small ? '<rect x="1" y="1" width="89" height="28" rx="4" fill="#2046ea"/><text x="45" y="19" text-anchor="middle" fill="white" font-family="Arial,sans-serif" font-weight="bold" font-size="12">Made So Far</text>' : text ? "" : icon}
 <text x="${small ? 100 : text ? 4 : 49}" y="${small ? 19 : 26}" fill="${ink}" font-family="Arial,sans-serif" font-size="${small ? 12 : 15}" font-weight="bold"${text ? ' text-decoration="underline"' : ""}>${label}</text></svg>`;
}
export function embed(id, kind, style, theme, origin = location.origin) {
  const url = origin + "/p/" + encodeURIComponent(id) + "?button=" + kind;
  const svg = badge(kind, style, theme);
  const content = style === "text" ? labels[kind] : svg;
  const html = `<a href="${url}" target="_blank" rel="noopener noreferrer"${style === "text" && theme !== "transparent" ? ` style="color:${theme === "dark" ? "#fffdf5" : "#181813"}"` : ""}>${content}</a>`;
  return { url, svg, html };
}
export function configure(p, dialog, post, preferred) {
  const kinds = invitations(p);
  dialog(
    "Add to your app",
    `<section class="kit">
 ${p.visibility !== "public" ? "<aside>Anyone who sees the button can visit your unlisted project. Only install it where you want to share that link.</aside>" : ""}
 <div class="kitPreview"></div>
 <label>Invitation<select name="invitation">${kinds.map((k) => `<option value="${k}">${labels[k]}</option>`).join("")}</select></label>
 <div class="kitPair"><label>Style<select name="style"><option value="mascot">Mascot</option><option value="badge">Compact badge</option><option value="text">Text link</option></select></label>
 <label>Theme<select name="theme"><option value="light">Light</option><option value="dark">Dark</option><option value="transparent">Transparent</option></select></label></div>
 <small class="kitHelp"></small>
 <div class="kitExtra">${p.visibility === "public" && p.collaboration ? `<button id="kitEnable">${!p.collaboration.enabled ? "Open collaboration and allow prototypes" : p.collaboration.prototypes ? "Stop accepting new prototypes" : "Allow prototype submissions"}</button>` : ""}</div>
 <button class="primary" id="kitAgent">Copy instructions for my agent</button>
 <div class="kitLinks"><button id="kitHTML">Copy HTML</button><button id="kitURL">Copy link</button><a download="made-so-far.svg" id="kitSVG">Download SVG</a></div>
 <div role="status" aria-live="polite"></div>
 <details><summary>View installation instructions</summary><textarea readonly rows="6" aria-label="Installation instructions"></textarea></details>
 <small>Test the preview above. For a downloaded image, add the copied link wherever you place it. No third-party scripts or tracking pixels.</small>
 </section>`,
  );
  const box = document.querySelector(".kit"),
    q = (s) => box.querySelector(s);
  if (preferred && kinds.includes(preferred)) q("select").value = preferred;
  const enable = q("#kitEnable");
  if (enable)
    enable.onclick = async () => {
      const allow = !p.collaboration.prototypes;
      if (
        !confirm(
          allow
            ? p.collaboration.enabled
              ? "Allow signed-in visitors to send working previews for review? No source is required."
              : "Open collaboration to proposals and let signed-in visitors send working previews for review? No source is required."
            : "Stop new prototype submissions? Existing submissions remain available.",
        )
      )
        return;
      enable.disabled = true;
      try {
        await post("collaboration", {
          id: p.id,
          op: "settings",
          enabled: true,
          prototypes: allow,
        });
        p.collaboration.enabled = true;
        p.collaboration.prototypes = allow;
        document.querySelector("[data-op=refresh]")?.click();
        configure(p, dialog, post, allow ? "prototype" : "improve");
      } catch (err) {
        q("[role=status]").textContent = err.message;
        enable.disabled = false;
      }
    };
  function update() {
    const [kind, style, theme] = Array.from(
      box.querySelectorAll("select"),
      (s) => s.value,
    );
    const { url, svg, html } = embed(p.id, kind, style, theme);
    q(".kitPreview").dataset.theme = theme;
    q(".kitPreview").innerHTML = html;
    q("#kitSVG").href =
      "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    const help =
      {
        feedback: "Opens the feedback form.",
        remix: "Opens the remix instructions.",
        prototype: "Invites a working preview built from scratch.",
      }[kind] || "Opens the collaboration board.";
    if (enable)
      enable.hidden = p.collaboration.prototypes && kind !== "prototype";
    q(".kitHelp").textContent =
      help +
      (!kinds.includes("improve")
        ? " To invite improvements, sign in and open collaboration on a public project."
        : "") +
      (!kinds.includes("remix")
        ? " Allow licensed remixes to add a remix button."
        : "");
    const plan = `Add this ${theme} ${style === "text" ? "text link" : style === "badge" ? "compact badge" : "mascot button"} to the public footer of my app. Match the spacing of nearby controls, preserve the exact destination and accessible label, and adapt the HTML to this framework. Keep assets local. Do not add trackers, third-party scripts or dependencies. Check mobile, keyboard navigation and the link in a new tab. Show me the result and ask before deploying.\n\n${html}`;
    q("textarea").value = plan;
    q("[role=status]").textContent = "";
    for (const [selector, value, msg] of [
      ["#kitAgent", plan, "Paste into your coding agent."],
      ["#kitURL", url, "Link copied."],
      ["#kitHTML", html, "HTML copied."],
    ])
      q(selector).onclick = async () => {
        try {
          await navigator.clipboard.writeText(value);
          q("[role=status]").textContent = msg;
        } catch {
          q("details").open = true;
          q("textarea").value = value;
          q("textarea").select();
          q("[role=status]").textContent = "Copy the selected text.";
        }
      };
  }
  box.onchange = update;
  update();
}
export function landing(list) {
  const vennick = list.find(
    (p) =>
      p.id === example && p.visibility === "public" && p.collaboration?.enabled,
  );
  const live =
    vennick || list.find((p) => p.id === house && p.collaboration?.enabled);
  const link = live ? "/p/" + live.id + "#join-improve" : "/explore";
  return `<section class="makerHome">
 <div class="pitch"><div><h1>Your next collaborator might already be <span>using your app.</span></h1>
 <p>Add a button that lets people give feedback, build a working prototype or make their own version with AI.</p>
 <div class="pitchActions"><button class="primary" data-a="publish">Add to my app →</button><a href="${link}">${live ? "See it in action" : "Explore projects"} ↗</a></div>
 <small>Free during early access. No GitHub account required.</small></div>
 <div class="sampleWrap">${runner}<div class="appSheet"><div class="sheetBar"><b>● ● ●</b><span>${vennick ? "vennick.app" : "madesofar.com"}</span></div>
 <div class="sheetBody"><b>${vennick ? "Vennick" : "Made So Far"}</b><h2>${vennick ? "Review the offer" : "Share your project"}</h2><p>${vennick ? "Payment terms" : "Visibility"} <strong>${vennick ? "30 days" : "Public"}</strong></p><p>${vennick ? "Liability cap" : "License"} <strong>${vennick ? "€12,000" : "MIT"}</strong></p></div>
 <div class="sheetFoot"><span>${vennick ? "Vennick" : "Made So Far"}</span><a href="${link}">${badge("improve")}</a></div></div><div class="scribble">↖ Try the button</div></div></div>
 <section class="steps"><h2>How it works</h2><div>
 <article><b>1</b><h3>Share your app</h3><p>Paste a link and choose what you’d like help with. Start with feedback or open your project to collaborators.</p></article>
 <article><b>2</b><h3>Add the button</h3><p>Choose an invitation and a style. Give your agent the instructions or paste the HTML yourself.</p></article>
 <article><b>3</b><h3>Build together</h3><p>Review ideas and working previews. You decide what goes into your app. Licensed remixes stay independent.</p></article></div></section>
 <div class="already">Already shared your app? <button data-a="My projects">Choose a project →</button><a href="/explore">Explore projects ↗</a></div>
 </section>`;
}
