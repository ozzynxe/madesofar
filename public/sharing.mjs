// Keep unlisted project details out of suggested messages and card previews.
export function invitations(p, link) {
  if (p.visibility !== "public") {
    const text = "Try this project on Made So Far and leave feedback.\n" + link;
    return { Personal: text, LinkedIn: text, X: text };
  }
  const name = p.title.trim().replace(/[.!?]+$/, "") || "this project";
  if (!p.mine) {
    const credit = p.handle ? " by " + p.handle : "";
    const intro = "I found " + name + credit + " on Made So Far.";
    return {
      Personal: intro + " Want to give it a try?\n" + link,
      LinkedIn:
        intro +
        (p.description ? "\n\n" + p.description : "") +
        "\n\nTry it and share your feedback with the creator.\n" +
        link,
      X: intro + " Try it and give the creator feedback.\n" + link,
    };
  }
  const question =
    !p.question ||
    p.question ===
      "What did you expect to do first in " +
        p.title +
        ", and what felt confusing?"
      ? "What did you try first? Was anything confusing?"
      : p.question;
  const prompt =
    name.length + question.length <= 185
      ? question
      : "What could I make clearer?";
  const intro = /[.!?]\s/.test(name)
    ? "I’m working on a new project."
    : "I'm building " + name + ".";
  return {
    Personal: `${intro} Could you try it and tell me what you think?\n\n${question}\n\nYou can comment or leave a private report here.\n${link}`,
    LinkedIn: `${intro}${p.description ? " " + p.description : ""}\n\nI'd love a fresh perspective. ${question}\n\nTry it and leave feedback on Made So Far.\n${link}`,
    X: `${intro} Can you try it?\n\n${prompt}\n${link}`,
  };
}
export function shareTarget(channel, p, link, drafts) {
  const encode = (value) => encodeURIComponent(value.toWellFormed?.() ?? value);
  const message = (text) =>
    text.includes(link) ? text : text.trim() + "\n" + link;
  switch (channel) {
    case "X":
      return (
        "https://twitter.com/intent/tweet?text=" + encode(message(drafts.X))
      );
    case "LinkedIn":
      return (
        "https://www.linkedin.com/sharing/share-offsite/?url=" + encode(link)
      );
    case "WhatsApp":
      return "https://wa.me/?text=" + encode(message(drafts.Personal));
    case "Email": {
      const subject =
        p.visibility === "public"
          ? p.title.replace(/[\r\n]/g, " ")
          : "A project on Made So Far";
      return (
        "mailto:?subject=" +
        encode(subject) +
        "&body=" +
        encode(message(drafts.Personal).replace(/\r?\n/g, "\r\n"))
      );
    }
    default:
      throw Error("Unknown destination");
  }
}

export function buildInvitations(p, link) {
  const title = p.title;
  const opportunity = p.collaboration.opportunities?.[0];
  const intro = p.mine
    ? "Build with me on " + title + "!"
    : "The creator of " + title + " is looking for collaborators.";
  const ask = opportunity
    ? "Help with " + opportunity + " or suggest your own idea."
    : "Have an idea? Propose an improvement.";
  const mode = p.collaboration.instant
    ? "Start with your coding agent. No GitHub account needed."
    : "Apply to help or propose a change on Made So Far.";
  const text = intro + "\n\n" + ask + " " + mode + "\n" + link;
  return {
    X:
      (intro + " " + ask).length < 190
        ? intro + " " + ask + "\n" + link
        : intro + " Bring your ideas and a coding agent.\n" + link,
    Personal: text,
    LinkedIn: text,
  };
}
export function sharing(box, p, { e, i, build = false }) {
  const projectLink = location.origin + "/p/" + encodeURIComponent(p.id);
  const canBuild = p.visibility === "public" && p.collaboration?.enabled;
  const sets = {
    feedback: invitations(p, projectLink),
    ...(canBuild
      ? { build: buildInvitations(p, projectLink + "#collaboration") }
      : {}),
  };
  let link = projectLink,
    drafts = sets.feedback;
  const listed = p.visibility === "public";
  const title = listed ? p.title : "Made So Far";
  const description = listed
    ? p.description || p.question || "Try this project on Made So Far."
    : "Share your app, collect feedback from people who try it and plan improvements with your coding agent.";
  const channels = [
    ["X", "<b>𝕏</b>"],
    ["LinkedIn", "<b>in</b>"],
    ["WhatsApp", i("message-circle")],
    ["Email", i("mail")],
  ];
  box.classList.add("shareKit");
  box.innerHTML = `
    ${listed ? "" : '<p class="shareWarning">Unlisted · Anyone with the link can open this project. A public post would give others access.</p>'}
    ${canBuild ? '<label class="sharePurpose">Invite people to<select aria-label="Sharing goal"><option value="feedback">Give feedback</option><option value="build">Build together</option></select></label>' : ""}
    <div class="shareChannels">
    ${channels.map(([name, icon]) => `<button type="button" data-channel="${name}" aria-label="${name === "Email" ? "Share by email" : "Share on " + name}"><span aria-hidden="true">${icon}</span>${name}</button>`).join("")}
    <button type="button" class="linkCopy"><span>${i("link")}</span>Copy link</button>
    </div>
    <div class="shareDraft">
      <label>Post preview<select aria-label="Preview for"><option value="X">X</option><option value="LinkedIn">LinkedIn</option><option value="Personal">WhatsApp &amp; email</option></select></label>
      <textarea aria-label="Edit share message" class="copyText" rows="5"></textarea>
      <div class="shareCardView">${listed && p.cover?.startsWith("data:image/jpeg;base64,") ? `<img src="${e(p.cover)}" alt="">` : `<img class="shareMark" src="/mark.svg" alt="">`}
        <div><small>${e(location.host)}</small><b>${e(title)}</b><p>${e(description)}</p></div>
      </div>
    </div>
    <p class="shareHelp">Use the preview menu to edit each draft. LinkedIn opens with the link only. Copy your caption to paste there.</p>
    <div class="studioActions"><button type="button" class="soft copyDraft">Copy text</button>${navigator.share ? '<button type="button" class="soft shareDevice">Share via device</button>' : ""}</div>
    <div class="shareStatus" role="status"></div>`;
  const text = box.querySelector("textarea"),
    select = box.querySelector(".shareDraft select"),
    status = box.querySelector(".shareStatus");
  function preview(key) {
    select.value = key;
    text.value = drafts[key];
    box.querySelector(".copyDraft").textContent =
      key === "LinkedIn" ? "Copy caption" : "Copy text";
    status.textContent = "";
  }
  text.oninput = () => {
    drafts[select.value] = text.value;
    status.textContent = "";
  };
  select.onchange = () => preview(select.value);
  const purpose = box.querySelector(".sharePurpose select");
  if (purpose) {
    purpose.value = build ? "build" : "feedback";
    purpose.onchange = () => {
      drafts = sets[purpose.value];
      link = projectLink + (purpose.value === "build" ? "#collaboration" : "");
      preview(select.value);
    };
    purpose.onchange();
  } else preview("X");
  for (const button of box.querySelectorAll("[data-channel]")) {
    button.onclick = () => {
      const channel = button.dataset.channel;
      preview(["Email", "WhatsApp"].includes(channel) ? "Personal" : channel);
      const target = shareTarget(channel, p, link, drafts);
      if (channel === "Email") location.href = target;
      else window.open(target, "_blank", "noopener,noreferrer");
      status.textContent =
        channel === "LinkedIn"
          ? "Copy your caption here and paste it into LinkedIn."
          : "Review your message in " +
            (channel === "Email" ? "your email app" : channel) +
            " before sending.";
    };
  }
  async function copy(value, success) {
    try {
      await navigator.clipboard.writeText(value);
      status.textContent = success;
    } catch {
      const input = document.createElement("textarea");
      input.readOnly = true;
      input.value = value;
      input.setAttribute("aria-label", "Text to copy");
      status.textContent = "Copy this text manually.";
      status.append(input);
      input.focus();
      input.select();
    }
  }
  box.querySelector(".linkCopy").onclick = () =>
    copy(link, "Project link copied.");
  box.querySelector(".copyDraft").onclick = () =>
    copy(
      select.value === "LinkedIn"
        ? text.value.replace(link, "").trim()
        : text.value,
      "Copied.",
    );
  const native = box.querySelector(".shareDevice");
  if (native)
    native.onclick = async () => {
      try {
        await navigator.share({
          text: text.value.includes(link)
            ? text.value
            : text.value + "\n" + link,
        });
      } catch (err) {
        if (err.name !== "AbortError")
          status.textContent = "Copy the message to share it manually.";
      }
    };
}
