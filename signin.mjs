import {
  randomBytes,
  randomInt,
  createHash,
  timingSafeEqual,
} from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";

const random = () => randomBytes(32).toString("base64url");
const digest = (value) => createHash("sha256").update(value).digest();
const ttl = 10 * 60 * 1000;
const sender = process.env.SIGNIN_FROM;
export const emailEnabled = !!(sender && process.env.AWS_REGION);
export const googleId = process.env.GOOGLE_CLIENT_ID || "";
const google = new OAuth2Client();
const ses = emailEnabled && new SESv2Client({ maxAttempts: 1 });

export async function deliver(address, link, code) {
  const text = [
    "Sign in to Made So Far",
    "Open this link in the same browser where you requested it:",
    link,
    "Or enter this code in the original tab: " + code,
    "Both expire in 10 minutes and can be used only once. Never share them.",
    "If you didn’t request this email, ignore it.",
  ].join("\n\n");
  return sendText(address, "Your Made So Far sign-in link", text);
}
export async function sendText(address, subject, text) {
  await ses.send(
    new SendEmailCommand({
      FromEmailAddress: "Made So Far <" + sender + ">",
      Destination: { ToAddresses: [address] },
      Content: {
        Simple: {
          Subject: { Data: subject, Charset: "UTF-8" },
          Body: { Text: { Data: text, Charset: "UTF-8" } },
        },
      },
    }),
    { abortSignal: AbortSignal.timeout(10000) },
  );
}

export function addressOf(input) {
  if (typeof input !== "string") return null;
  const address = input.trim().toLowerCase();
  if (
    address.length > 254 ||
    !/^[a-z0-9_+.'%-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(address)
  )
    return null;
  return address;
}

// Keep challenges in memory. A restart invalidates pending requests.
export function challenges(
  sendMail = deliver,
  verifier = google,
  now = Date.now,
) {
  const codes = new Map(),
    nonces = new Map();
  function store(map, key, data) {
    for (const [k, v] of map) if (v.until <= now()) map.delete(k);
    if (map.size >= 3000) throw Error();
    map.set(key, { ...data, until: now() + ttl });
  }
  return {
    async request(key, base, address) {
      const link = random(),
        code = String(randomInt(10000000, 100000000));
      store(codes, key, {
        address,
        link: digest(link),
        code: digest(code),
        tries: 5,
      });
      try {
        await sendMail(address, base + "/signin#" + link, code);
      } catch {
        if (codes.get(key)?.address === address) codes.delete(key);
        throw Error();
      }
    },
    email(key, proof) {
      const record = codes.get(key);
      if (!record || record.until <= now() || typeof proof !== "string")
        throw Error();
      if (--record.tries <= 0) codes.delete(key);
      if (
        !timingSafeEqual(
          digest(proof),
          proof.length === 8 ? record.code : record.link,
        )
      )
        throw Error();
      codes.delete(key);
      return "email:" + record.address;
    },
    start(key) {
      const nonce = random();
      store(nonces, key, { nonce });
      return nonce;
    },
    async google(key, idToken, audience) {
      const record = nonces.get(key);
      if (
        !record ||
        record.until <= now() ||
        !audience ||
        typeof idToken !== "string"
      )
        throw Error();
      nonces.delete(key);
      const ticket = await verifier.verifyIdToken({ idToken, audience });
      const claims = ticket.getPayload();
      if (
        !claims.sub ||
        claims.nonce !== record.nonce ||
        claims.email_verified !== true
      )
        throw Error();
      // Google is authoritative for Gmail, but third-party mailboxes can change hands.
      const address = addressOf(claims.email);
      if (address?.endsWith("@gmail.com")) return "email:" + address;
      return "google:" + claims.sub;
    },
  };
}

export function accounts(db) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS identities(subject TEXT PRIMARY KEY, owner TEXT UNIQUE)",
  );
  return (subject) => {
    const row = db
      .prepare(
        "SELECT owner,handle FROM identities JOIN creators USING(owner) WHERE subject=?",
      )
      .get(subject);
    if (row) return { owner: row.owner, login: row.handle };
    const owner = "member:" + random();
    db.prepare("INSERT INTO identities VALUES(?,?)").run(subject, owner);
    // Underscores cannot conflict with GitHub usernames.
    return { owner, login: "maker_" + randomBytes(5).toString("hex") };
  };
}
