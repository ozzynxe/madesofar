import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { SESv2Client } from "@aws-sdk/client-sesv2";
import { OAuth2Client } from "google-auth-library";

test("passwordless and Google sign-in preserve guest work, privacy and account boundaries", async (t) => {
  const base = "http://127.0.0.1:31771";
  Object.assign(process.env, {
    PORT: "31771",
    DB: ":memory:",
    SIGNIN_FROM: "signin@example.org",
    AWS_REGION: "eu-north-1",
    GOOGLE_CLIENT_ID: "fixture",
  });
  let mail, claims;
  t.mock.method(SESv2Client.prototype, "send", async (command) => {
    mail = command.input.Content.Simple.Body.Text.Data;
  });
  t.mock.method(
    OAuth2Client.prototype,
    "verifyIdToken",
    async ({ audience, idToken }) => {
      assert.equal(audience, "fixture");
      assert.equal(idToken, "test");
      return { getPayload: () => claims };
    },
  );
  const { server } = await import("./server.mjs");
  t.after(() => server.close());
  if (!server.listening) await once(server, "listening");
  const call = (path, cookie = "", data, origin = base) =>
    fetch(base + path, {
      headers: { origin, cookie, "content-type": "application/json" },
      method: data ? "POST" : "GET",
      body: JSON.stringify(data),
      redirect: "manual",
    });
  const cookie = (r) => r.headers.get("set-cookie").split(";")[0];
  const guest = cookie(await call("/session"));
  const email = "example@gmail.com";
  const request = (origin) => call("/auth/email", guest, { email }, origin);
  const proof = (token, value) =>
    call("/auth/email/verify", token, { proof: value });
  const login = async (token, overrides = {}) => {
    const { nonce } = await (
      await call("/auth/google/start", token, {})
    ).json();
    claims = { nonce, email, sub: "123", email_verified: true, ...overrides };
    return call("/auth/google", token, { credential: "test" });
  };
  assert.equal((await request("https://elsewhere.example")).status, 403);
  assert.equal(
    (await call("/auth/email", guest, { email: "bad\n@example.com" })).status,
    400,
  );
  const { id } = await (
    await call("/api", guest, {
      action: "publish",
      url: "https://example.org",
      title: "App",
      category: "Other",
    })
  ).json();
  assert.ok(id);
  assert.equal((await request()).status, 200);
  assert.equal((await request()).status, 429);
  const link = mail.match(/signin#([\w-]+)/)[1],
    code = mail.match(/\d{8}/)[0];
  assert.equal((await proof("", link)).status, 401);
  const result = await proof(guest, code);
  assert.equal(result.status, 200);
  const signed = cookie(result);
  assert.notEqual(signed, guest);
  assert.equal((await proof(guest, link)).status, 401);
  const state = async (token) => (await call("/api?community=", token)).json();
  const first = await state(signed);
  assert.equal(first.credits, 3);
  assert.equal(first.me.photo, null);
  assert.ok(!JSON.stringify(first).includes(email));
  const projects = await (await call("/api?id=" + id, signed)).json();
  assert.ok(projects.some((p) => p.id === id && p.mine));
  assert.equal((await login(guest, { nonce: "other" })).status, 401);
  assert.equal((await login(guest, { email_verified: false })).status, 401);
  const same = cookie(await login(guest));
  assert.equal((await state(same)).me.handle, first.me.handle);
  assert.equal(
    (await call("/auth/google", guest, { credential: "test" })).status,
    401,
  );
  const other = cookie(
    await login(guest, { email: "other@example.org", sub: "124" }),
  );
  assert.notEqual((await state(other)).me.handle, first.me.handle);
  assert.equal((await call("/api", signed, { action: "logout" })).status, 200);
  assert.equal((await state(signed)).me, null);
});

test("email links expire, lock after five guesses and invalidate their codes", async () => {
  const { challenges } = await import("./signin.mjs");
  let time = 0,
    link,
    code;
  const auth = challenges(
    async (_, url, value) => {
      link = url.split("#")[1];
      code = value;
    },
    null,
    () => time,
  );
  const start = () =>
    auth.request("browser", "https://example.org", "test@example.org");
  await start();
  assert.equal(auth.email("browser", link), "email:test@example.org");
  assert.throws(() => auth.email("browser", code));
  await start();
  for (let i = 0; i < 5; i++)
    assert.throws(() => auth.email("browser", "00000000"));
  assert.throws(() => auth.email("browser", link));
  await start();
  time = 600001;
  assert.throws(() => auth.email("browser", link));
});
