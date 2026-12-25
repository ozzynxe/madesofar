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
    zip({ "large.txt": new Uint8Array(2000001) }),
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
