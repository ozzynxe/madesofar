const el = (id) => document.getElementById(id);
const link = location.hash.slice(1);
if (link) history.replaceState(null, "", "/signin");
const report = (message) => (el("status").textContent = message);
async function post(path, body) {
  const response = await fetch("/auth/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok)
    throw Error(result.error || "Please refresh and try again.");
  return result;
}
async function finish(path, body) {
  report("");
  try {
    await post(path, body);
    if (link && "BroadcastChannel" in window) {
      new BroadcastChannel("signin").postMessage("complete");
    }
    location.replace("/");
  } catch {
    report(
      path === "google"
        ? "Google sign-in failed. Refresh to try again."
        : "This link or code didn’t work. Use the original browser and the latest email, or start over.",
    );
  }
}
function verify(prompt) {
  el("providers").hidden = true;
  el("verify").hidden = false;
  document.querySelector("h1").textContent = link
    ? "Finish signing in"
    : "Check your inbox";
  el("intro").textContent = prompt;
  el("codeLabel").hidden = el("code").hidden = !!link;
  el("code").required = !link;
  if (!link) {
    el("code").focus();
    if ("BroadcastChannel" in window) {
      const updates = new BroadcastChannel("signin");
      updates.onmessage = async () => {
        if ((await (await fetch("/session")).json()).login)
          location.replace("/");
      };
    }
  }
}
el("request").onsubmit = async (event) => {
  event.preventDefault();
  const button = event.target.querySelector("button");
  button.disabled = true;
  report("Sending…");
  try {
    await post("email", { email: el("address").value });
    report("");
    verify(
      "We sent a link to " +
        el("address").value +
        ". Open it in this browser or enter the code below within 10 minutes.",
    );
  } catch (error) {
    report(error.message);
  } finally {
    button.disabled = false;
  }
};
el("verify").onsubmit = (event) => {
  event.preventDefault();
  finish("email/verify", { proof: link || el("code").value });
};
async function googleButton() {
  const config = await post("google/start", {});
  const script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client?hl=en";
  script.onerror = () => report("Google couldn't load. Try another method.");
  script.onload = () => {
    const box = el("google");
    box.hidden = false;
    google.accounts.id.initialize({
      client_id: config.clientId,
      nonce: config.nonce,
      callback: ({ credential }) => finish("google", { credential }),
    });
    google.accounts.id.renderButton(box, {
      type: "standard",
      locale: "en",
      theme: "outline",
      size: "large",
      text: "continue_with",
      width: Math.min(400, box.clientWidth),
    });
  };
  script.referrerPolicy = "strict-origin-when-cross-origin";
  document.head.append(script);
}
try {
  const session = await (await fetch("/session")).json();
  if (session.login) location.replace("/");
  else if (link)
    verify("Only continue if you requested a sign-in link in this browser.");
  else {
    el("providers").hidden = false;
    el("github").hidden = !session.github;
    el("request").hidden = !session.email;
    if (session.google)
      googleButton().catch(() =>
        report("Google couldn't load. Try another method."),
      );
    if (!session.github && !session.google && !session.email)
      report("No sign-in providers are configured on this site.");
  }
} catch {
  report("Could not load sign-in options. Refresh to try again.");
}
