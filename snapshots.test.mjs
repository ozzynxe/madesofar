import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { zipSync, unzipSync, strToU8 } from "fflate";
import { snapshots, inspectZip } from "./snapshots.mjs";

const zip = (files) => Buffer.from(zipSync(files));
const archive = (title = "first") =>
  zip({
    "app/LICENSE": readFileSync("LICENSE"),
    "app/src/index.js": strToU8(title),
  });
test("normalize one wrapper, verify license and preserve source", async () => {
  const first = await inspectZip(archive());
  assert.equal(first.license, "MIT");
  assert.deepEqual(first.files, ["LICENSE", "src/index.js"]);
  assert.equal((await inspectZip(first.data)).revision, first.revision);
  assert.equal(
    Buffer.from(unzipSync(first.data)["src/index.js"]).toString(),
    "first",
  );
  assert.equal(
    (await inspectZip(zip({ LICENSE: strToU8("MIT License") }))).license,
    null,
  );
});
test("reject malformed ZIPs, links, private settings and oversized entries", async () => {
  for (const data of [
    Buffer.from("bad"),
    zip({}),
    zip({ "key.txt": strToU8("-----BEGIN " + "PRIVATE KEY-----") }),
    zip({ "app.js": [strToU8("link"), { os: 3, attrs: 0xa1ff0000 }] }),
    zip({ "large.txt": new Uint8Array(15000001) }),
    ...[
      ".env",
      "app/.git/config",
      "../unsafe",
      "/unsafe",
      "app/.ssh/key",
      "a.pem",
      "db.sqlite",
      "nested.zip",
    ].map((name) => zip({ [name]: strToU8("a") })),
  ]) {
    await assert.rejects(inspectZip(data), { sourceStatus: 400 });
  }
});
test("private staging is account bound and expires, publication pins versions, removal clears them", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec("create table projects(id text primary key,data text)");
  const sql = (q, ...a) => db.prepare(q).all(...a),
    run = (q, ...a) => db.prepare(q).run(...a);
  const store = snapshots({
    db,
    sql,
    run,
    limited: () => false,
    origin: "https://example.com",
  });
  const id = "f29e8560-4c16-4a2d-be28-afdd35bdb227",
    stage = (text) => store.stage("owner", archive(text).toString("base64"));
  const a = await stage("first");
  assert.throws(() => store.preview("other", a.upload));
  assert.throws(() =>
    store.attach(id, "owner", { visibility: "unlisted", source: a }),
  );
  assert.throws(() =>
    store.attach(id, "owner", {
      visibility: "public",
      source: { ...a, revision: "wrong" },
    }),
  );
  const publish = (source) => {
    const p = { visibility: "public", source };
    store.attach(id, "owner", p);
    run("insert or replace into projects values(?,?)", id, JSON.stringify(p));
    return p.source;
  };
  const first = publish(a);
  assert.throws(() => store.review("owner", a.upload));
  const second = publish(await stage("second"));
  assert.notEqual(first.archive, second.archive);
  const read = (s) =>
    store.serve(
      new URL(s.archive).pathname,
      { writeHead: () => {}, end: (b) => assert.ok(b.length) },
      "client",
    );
  read(first);
  read(second);
  publish(null);
  assert.throws(() => read(first));
  assert.throws(() => read(second));
  const expired = await stage("third");
  run("update snapshots set created=1");
  assert.throws(() => store.review("owner", expired.upload));
});
import { uploadGrants } from "./upload-grants.mjs";
import { identify, credentials } from "./public/source-check.mjs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
test("recognize supported license terms, not labels or edited grants", () => {
  const require = createRequire(import.meta.url);
  for (const id of [
    "MIT",
    "ISC",
    "BSD-2-Clause",
    "BSD-3-Clause",
    "Apache-2.0",
  ]) {
    const text = require(
      "spdx-license-list/licenses/" + id + ".json",
    ).licenseText;
    assert.equal(identify(text), id);
    assert.equal(identify(text + " additional conditions"), null);
  }
});
test("distinguish credential lookups and test markers from credentials", () => {
  const warnings = new Set();
  credentials("server.py", "api_key = stripe_secret_key()", warnings);
  assert.equal(warnings.size, 0);
  const fixture = "secret = '" + "test-" + "secret".repeat(4) + "'";
  credentials("tests/unit/test_demo.py", fixture, warnings);
  assert.equal(warnings.size, 1);
  assert.throws(() => credentials("server.py", fixture, warnings));
  assert.throws(() =>
    credentials(
      "tests/unit/test_demo.py",
      "sk_live_" + "a".repeat(30),
      warnings,
    ),
  );
});
test("JSON index survives repacking, opaque gzip rejected", async () => {
  const gz = gzipSync('{"test":1}');
  const x = await inspectZip(zip({ "index.json.gz": gz }));
  assert.equal(
    gunzipSync(unzipSync(x.data)["index.json.gz"]).toString(),
    '{"test":1}',
  );
  await assert.rejects(inspectZip(zip({ "nested.gz": gz })));
});
test("one-time upload is account and file bound, denied until approved and single use", async () => {
  const db = new DatabaseSync(":memory:");
  const sql = (q, ...a) => db.prepare(q).all(...a),
    run = (q, ...a) => db.prepare(q).run(...a);
  db.exec(
    "create table creators(owner,handle); insert into creators values('owner','maker')",
  );
  const config = {
    db,
    sql,
    run,
    limited: () => false,
    origin: "http://localhost",
  };
  const grants = uploadGrants({ ...config, uploads: snapshots(config) });
  const data = archive(),
    digest = createHash("sha256").update(data).digest("hex");
  const request = () =>
    grants.handle(
      {
        action: "requestUpload",
        digest,
        size: data.length,
        handle: "maker",
        title: "Example",
      },
      null,
      "client",
      config.origin,
    );
  const send = ({ key, id }, body = data) =>
    grants.receive(
      Object.assign([body], {
        headers: {
          "content-length": body.length,
          authorization: "Bearer " + key,
        },
      }),
      id,
    );
  const first = request();
  const approve = (who, id, allow = true) =>
    grants.handle(
      { action: "decideUpload", id, allow },
      who,
      "client",
      config.origin,
    );
  await assert.rejects(send(first));
  assert.throws(() => approve("other", first.id));
  approve("owner", first.id, false);
  await assert.rejects(send(first));
  const changed = request();
  approve("owner", changed.id);
  await assert.rejects(send(changed, Buffer.alloc(data.length)), /changed/);
  const second = request();
  approve("owner", second.id);
  await assert.rejects(send({ ...second, key: "bad" }));
  assert.equal((await send(second)).license, "MIT");
  await assert.rejects(send(second));
});
