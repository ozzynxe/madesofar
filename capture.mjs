import { call, listen } from "./bridge.mjs";
const { ASSET_SOCKET, RENDER_SOCKET } = process.env;
let allowance = 0,
  deadline = 0,
  remaining = 0;
if (RENDER_SOCKET)
  listen("/bridge/assets.sock", async (url) => {
    if (!busy || --allowance < 0 || Date.now() > deadline || remaining <= 0)
      throw Error();
    const file = await asset(url, AbortSignal.timeout(6000));
    remaining -= file.body.length;
    if (remaining < 0) throw Error();
    return file;
  });
import { chromium } from "playwright-core";
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import ipaddr from "ipaddr.js";

export async function publicAddress(url) {
  const u = new URL(url);
  if (
    u.protocol !== "https:" ||
    u.port ||
    u.username ||
    u.password ||
    u.hostname.startsWith("[")
  )
    throw Error();
  const { address } = await lookup(u.hostname, { family: 4 });
  if (ipaddr.parse(address).range() !== "unicast") throw Error();
  return address;
}
// Resolve each redirect and asset independently, pin the vetted address and
// never forward page cookies or browser headers to the upstream server.
export async function asset(url, signal) {
  if (ASSET_SOCKET) return call(ASSET_SOCKET, url, 8000);
  const address = await publicAddress(url);
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        signal,
        agent: false,
        family: 4,
        lookup: (_, opts, cb) => cb(null, address, 4),
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; MadeSoFarPreview/1.0)",
        },
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on("error", reject);
        res.on("data", (chunk) => {
          if ((size += chunk.length) > 4_000_000)
            return res.destroy(Error("size"));
          chunks.push(chunk);
        });
        res.on("end", () => {
          const headers = {};
          for (const k of [
            "content-type",
            "location",
            "access-control-allow-origin",
            "content-security-policy",
            "x-frame-options",
            "madesofar-demo",
            "viberepo-demo",
          ])
            if (res.headers[k]) headers[k] = res.headers[k];
          resolve({
            status: res.statusCode,
            headers,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}
export function frameAllowed(headers, origin) {
  const policies = (headers["content-security-policy"] || "").split(",");
  let explicit = false;
  for (const policy of policies) {
    const rule = policy
      .split(";")
      .map((d) => d.trim().split(/\s+/))
      .find(([k]) => k.toLowerCase() === "frame-ancestors");
    if (!rule) continue;
    explicit = true;
    if (
      !rule
        .slice(1)
        .some(
          (source) =>
            source === "*" ||
            source === origin ||
            source === new URL(origin).protocol,
        )
    )
      return false;
  }
  return explicit || !headers["x-frame-options"];
}
export async function landingPage(
  url,
  signal = AbortSignal.timeout(6000),
  fetchPage = asset,
) {
  for (let count = 0; count <= 5; count++) {
    const file = await fetchPage(url, signal);
    if (
      [301, 302, 303, 307, 308].includes(file.status) &&
      file.headers.location
    ) {
      url = new URL(file.headers.location, url).href;
      continue;
    }
    if (
      file.status < 200 ||
      file.status >= 300 ||
      !file.headers["content-type"]?.includes("text/html")
    )
      throw Error("Not an HTML page");
    return { url, file };
  }
  throw Error("Too many redirects");
}
// Prefer an explicit product name to a page headline. On shared hosts,
// a short document title is a better signal than the hosting provider.
export function projectName(
  { siteName, applicationName, title, documentTitle },
  url,
) {
  const clean = (s) =>
    String(s || "")
      .replace(/\s+/g, " ")
      .trim();
  const host = new URL(url).hostname.replace(/^www\./, "").split(".")[0];
  const compact = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const candidates = [applicationName, siteName]
    .map(clean)
    .filter((s) => s && s.length <= 70);
  const headline = clean(title || documentTitle);
  const parts = [headline, clean(documentTitle)].flatMap((t) =>
    t.split(/\s+[|–—-]\s+/),
  );
  if (/^(github|gitlab|vercel|netlify|itch|sites)$/.test(host) && headline)
    return headline.slice(0, 70);
  const match = [...candidates, ...parts].find(
    (s) => compact(s) && compact(s) === compact(host),
  );
  if (match) return match.slice(0, 70);
  if (
    candidates.length &&
    !/^(github|gitlab|vercel|netlify|itch\.io)$/i.test(candidates[0])
  )
    return candidates[0];
  if (
    /\w[.!?]\s+\w/.test(headline) &&
    host.length > 2 &&
    !/^(app|pages|docs|demo|www|github|sites|localhost)$/.test(host)
  )
    return host.replace(/^./, (c) => c.toUpperCase()).slice(0, 70);
  return headline.slice(0, 70);
}
let busy = false;
export async function capture(url, landing) {
  if (busy) throw Error("Busy");
  busy = true;
  let browser;
  try {
    if (RENDER_SOCKET) {
      allowance = 92;
      remaining = 20000000;
      deadline = Date.now() + 20000;
      const result = await call(RENDER_SOCKET, url, 23000);
      if (
        !/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(result.cover) ||
        result.cover.length > 1500000
      )
        throw Error();
      return {
        title: projectName(result, url),
        description: String(result.description).slice(0, 220),
        evidence: String(result.evidence || "").slice(0, 3000),
        repository: suggestedRepository(result.repository),
        cover: result.cover,
      };
    }
    const signal = AbortSignal.timeout(20000);
    const first = landing || (await landingPage(url, signal));
    url = first.url;
    browser = await chromium.launch({
      ...(ASSET_SOCKET
        ? { executablePath: "/usr/bin/chromium-headless-shell" }
        : { channel: "chrome", chromiumSandbox: true }),
      timeout: 8500,
      proxy: { server: "http://127.0.0.1:1", bypass: "<-loopback>" },
      args: ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
    });
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      serviceWorkers: "block",
      acceptDownloads: false,
    });
    const page = await ctx.newPage();
    let count = 0,
      total = 0;
    await ctx.routeWebSocket("**/*", (ws) => ws.close());
    await ctx.route("**/*", async (route) => {
      try {
        const r = route.request();
        if (
          ++count > 85 ||
          total > 16e6 ||
          r.method() !== "GET" ||
          r.frame() !== page.mainFrame() ||
          ![
            "document",
            "image",
            "stylesheet",
            "font",
            "script",
            "fetch",
            "xhr",
          ].includes(r.resourceType())
        )
          throw Error();
        const file =
          r.isNavigationRequest() && r.url() === url.split("#")[0]
            ? first.file
            : await asset(r.url(), signal);
        total += file.body.length;
        await route.fulfill(file);
      } catch {
        await route.abort().catch(() => {});
      }
    });
    const response = await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: 12000,
    });
    if (
      !response?.ok() ||
      !response.headers()["content-type"]?.includes("text/html")
    )
      throw Error();
    await page.waitForTimeout(1250);
    const info = await page.evaluate(() => {
      const meta = (k) =>
        document.querySelector(
          'meta[name="' + k + '"],meta[property="' + k + '"]',
        )?.content;
      return {
        evidence: document.body.innerText.slice(0, 3000),
        repository: Array.from(document.links, (a) => a.href).find((href) =>
          /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/i.test(href),
        ),
        siteName: meta("og:site_name"),
        applicationName: meta("application-name"),
        documentTitle: document.title,
        title:
          meta("og:title") ||
          document.title ||
          document.querySelector("h1")?.innerText,
        description:
          meta("description") ||
          meta("og:description") ||
          document.querySelector("main p, p")?.innerText ||
          document.body.innerText,
      };
    });
    const clean = (s, n) =>
      String(s || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, n);
    const jpeg = await page.screenshot({
      type: "jpeg",
      quality: 78,
      timeout: 3500,
    });
    return {
      evidence: clean(info.evidence, 3000),
      repository: suggestedRepository(info.repository),
      title: projectName(info, url),
      description: clean(info.description, 220),
      cover: "data:image/jpeg;base64," + jpeg.toString("base64"),
    };
  } finally {
    await browser?.close().catch(() => {});
    busy = false;
  }
}

// A public page link is a suggestion only. Publishing still requires a
// separate GitHub lookup and the creator's explicit source confirmation.
export function suggestedRepository(value) {
  return typeof value === "string" &&
    value.length <= 170 &&
    /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/i.test(value)
    ? value.replace(/\/$/, "")
    : "";
}

export async function diagnose(
  url,
  base,
  discover = false,
  load = landingPage,
) {
  const page = await load(url);
  const headers = page.file.headers;
  const allowed = frameAllowed(headers, base);
  const policy = allowed
    ? "allowed"
    : /frame-ancestors/i.test(headers["content-security-policy"] || "")
      ? "frame-ancestors"
      : "X-Frame-Options";
  const result = { allowed, policy, host: new URL(page.url).hostname };
  // Explicit marker prevents SPA fallback pages being mistaken for demos.
  if (discover)
    for (const name of ["madesofar", "viberepo"]) {
      try {
        const candidate = new URL("/demo/" + name, page.url).href;
        const demo = candidate === page.url ? page : await load(candidate);
        if (
          demo.url === candidate &&
          demo.file.headers[name + "-demo"] === "1" &&
          frameAllowed(demo.file.headers, base)
        ) {
          result.demo = candidate;
          break;
        }
      } catch {}
    }
  return result;
}
