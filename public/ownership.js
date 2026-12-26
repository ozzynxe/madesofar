const date = (ts) =>
  new Date(ts).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
export function ownershipBadge(p, e) {
  const proof = p.ownership;
  if (!proof || p.sample) return "";
  if (proof.level === "verified")
    return ` <span class="ownerLevel verified" title="Control of ${e(proof.host)} checked ${e(date(proof.checked))}">✓ Verified creator · ${e(proof.host)}</span>`;
  if (proof.level === "claimed")
    return ' <span class="ownerLevel" title="Linked to an account. Website control has not been verified.">Claimed</span>';
  return ' <span class="ownerLevel" title="Managed from a guest browser">Guest project</span>';
}
async function copy(input, status) {
  try {
    await navigator.clipboard.writeText(input.value);
    status.textContent = "Copied.";
  } catch {
    input.focus();
    input.select();
    status.textContent = "Copy the selected text.";
  }
}
export function backupControl(p) {
  return `<details class="ownershipTools backup"><summary>Save a recovery code instead</summary><p>Keep this single-use code in a password manager. Anyone with it can take over this listing and read private feedback. It expires in one year or when you sign in here.</p>
 <button class="soft issueBackup" type="button">${p.ownership?.recovery ? "Replace existing code" : "Create recovery code"}</button><div class="backupOutput"></div><p role="status"></p></details>`;
}
export function bindBackup(p, post) {
  const box = document.querySelector(".backup");
  if (!box) return;
  const b = box.querySelector(".issueBackup"),
    status = box.querySelector("[role=status]"),
    out = box.querySelector(".backupOutput");
  b.onclick = async () => {
    if (
      p.ownership?.recovery &&
      !confirm(
        "Replace the previous recovery code? It will stop working immediately.",
      )
    )
      return;
    b.disabled = true;
    try {
      const { code } = await post("saveRecovery", { id: p.id });
      p.ownership.recovery = true;
      out.innerHTML =
        '<label>Private recovery code<input readonly autocomplete="off" spellcheck="false"></label><button class="soft copyBackup">Copy code</button> <button class="doneBackup">Done</button>';
      const input = out.querySelector("input");
      input.value = code;
      b.hidden = true;
      status.textContent =
        "Shown once. To restore access, sign in and open My projects → Recover a guest project.";
      out.querySelector(".copyBackup").onclick = () => copy(input, status);
      const clear = () => {
        input.value = "";
        out.replaceChildren();
        b.hidden = false;
        b.textContent = "Replace existing code";
        status.textContent = "Recover from My projects after signing in.";
      };
      out.querySelector(".doneBackup").onclick = clear;
      box.ontoggle = () => {
        if (!box.open) clear();
      };
      window.addEventListener("pagehide", clear, { once: true });
    } catch (err) {
      status.textContent = err.message;
    } finally {
      b.disabled = false;
    }
  };
}
export function recoveryPanel(host, { session, post }) {
  host.innerHTML = `<details class="ownershipTools" ${location.hash === "#recover" ? "open" : ""}><summary>Recover a guest project</summary>
 ${!session.login ? '<p>Sign in first, then enter your saved code to move the project to your account.</p><a href="/signin">Sign in to recover →</a>' : `<p>Move a guest listing and its private feedback to your signed-in account. This ends management access in the old browser.</p><label>Recovery code<input type="password" maxlength="64" autocomplete="off" placeholder="msf-recover-…"></label><button class="primary">Recover project</button><p role="alert"></p>`}
 <aside>No code? If you still have access to the original browser, sign in there to keep your projects. A project URL alone can’t restore private access.</aside></details>`;
  if (!session.login) {
    host.querySelector("a").onclick = () =>
      sessionStorage.setItem("agentReturn", "/my-projects#recover");
    return;
  }
  const b = host.querySelector("button"),
    input = host.querySelector("input");
  b.onclick = async () => {
    b.disabled = true;
    try {
      const { id } = await post("recoverProject", { code: input.value.trim() });
      input.value = "";
      location.replace("/p/" + id + "/manage");
    } catch (err) {
      host.querySelector("[role=alert]").textContent = err.message;
      b.disabled = false;
    }
  };
}
export function verificationPanel(box, p, { post, e }) {
  const host = new URL(p.url).hostname,
    verified = p.ownership.level === "verified";
  box.innerHTML = `<details class="ownershipTools"><summary>${verified ? "Verified creator · " + e(host) : "Claimed · Verify your website"}</summary>
 <p>${verified ? "Last checked " + e(date(p.ownership.checked)) + ". Verification expires " + e(date(p.ownership.expires)) + "." : "This project belongs to your account. Verify control of " + e(host) + " to show the verified creator badge."} The badge confirms control of this website only. We check the file daily for up to 90 days. A failed check or a change to the project URL removes the badge.</p>
 <button class="soft proofStart">${verified ? "Show verification file" : "Get verification instructions"}</button>
 <div class="proofData"></div><button class="removeProof" ${verified ? "" : "hidden"}>${verified ? "Remove verification" : "Cancel request"}</button><p role="status"></p></details>`;
  const start = box.querySelector(".proofStart"),
    remove = box.querySelector(".removeProof"),
    output = box.querySelector(".proofData"),
    status = box.querySelector("[role=status]");
  remove.onclick = async () => {
    if (
      !confirm(
        "Remove this verification and cancel any pending check? Your account will still own the listing.",
      )
    )
      return;
    try {
      await post("removeProof", { id: p.id });
      location.reload();
    } catch (err) {
      status.textContent = err.message;
    }
  };
  start.onclick = async () => {
    start.disabled = true;
    try {
      const proof = await post("startProof", { id: p.id });
      start.hidden = true;
      remove.hidden = false;
      output.innerHTML = `<p>Serve the following file as plain text at the exact address below, without a redirect.</p><code>${e(proof.url)}</code><pre>${e(proof.content)}</pre>${verified ? "" : `<p>Ask your coding agent to prepare the file, or add it yourself. Finish within 24 hours of starting the request.</p><button class="primary copyProof">Copy for my agent</button> <button class="soft checkProof">Check website</button><details><summary>View agent instructions</summary><textarea readonly aria-label="Verification instructions" rows="6"></textarea></details>`}`;
      if (verified) return;
      const input = output.querySelector("textarea");
      input.value = `Verify control of ${host} for my Made So Far listing ${location.origin}/p/${p.id}. Confirm with me that this is my listing and that this workspace serves that host. Add one public static file served at ${proof.url} with HTTP 200, Content-Type text/plain and exactly this line:
${proof.content}
Do not overwrite an existing file or expose credentials. Test locally and ask me before deploying. After deployment, check the exact HTTPS URL without redirects. Then POST JSON ${JSON.stringify({ action: "checkWebsite", challenge: proof.challenge })} to ${location.origin}/api without cookies, authorization headers or redirects. Report whether verified is true. Keep the file in place for daily checks. No account or recovery code is needed.`;
      output.querySelector(".copyProof").onclick = async (ev) => {
        input.parentElement.open = true;
        await copy(input, status);
        if (status.textContent === "Copied.") {
          input.parentElement.open = false;
          status.textContent =
            "Copied. Paste into your coding agent, then refresh here once verified.";
        }
      };
      output.querySelector(".checkProof").onclick = async (ev) => {
        const b = ev.currentTarget;
        b.disabled = true;
        status.textContent = "Checking the verification file…";
        try {
          await post("checkWebsite", { challenge: proof.challenge });
          location.reload();
        } catch (err) {
          status.textContent = err.message;
          b.disabled = false;
        }
      };
    } catch (err) {
      status.textContent = err.message;
    } finally {
      start.disabled = false;
    }
  };
}
