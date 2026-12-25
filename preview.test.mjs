import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";

test("public link cards escape fields, serve covers and stop exposing them when unlisted", async (t) => {
  Object.assign(process.env, {
    PORT: "31776",
    DB: ":memory:",
    PUBLIC_ORIGIN: "",
    LEGACY_ORIGIN: "",
  });
  const { server } = await import("./server.mjs");
  t.after(() => server.close());
  if (!server.listening) await once(server, "listening");
  const base = "http://127.0.0.1:31776";
  const cookie = (await fetch(base + "/session")).headers
    .get("set-cookie")
    .split(";")[0];
  const fields = {
    title: "A & B </title><script> $&",
    description: 'Private "quote" <tag> & $&',
    url: "https://example.org/",
    action: "publish",
    category: "Other",
  };
  const save = async (data) => {
    const r = await fetch(base + "/api", {
      method: "POST",
      headers: { cookie, "content-type": "application/json", origin: base },
      body: JSON.stringify({ ...fields, ...data }),
    });
    assert.equal(r.status, 200);
    return (await r.json()).id;
  };
  const id = await save({ visibility: "public" }),
    url = base + "/p/" + id;
  const without = await (await fetch(url)).text();
  assert.match(
    without,
    /<title>A &amp; B &lt;\/title&gt;&lt;script&gt; \$&amp; · Made So Far<\/title>/,
  );
  assert.match(
    without,
    /property="og:description" content="Private &quot;quote&quot; &lt;tag&gt; &amp; \$&amp;"/,
  );
  assert.ok(without.includes('property="og:url" content="' + url + '"'));
  assert.doesNotMatch(without, /og:image/);
  const cover = "data:image/jpeg;base64,/9j/2Q==";
  await save({ id, cover, visibility: "public" });
  const html = await (await fetch(url + "?via=chat")).text();
  for (const tag of ['property="og:image"', 'name="twitter:image"'])
    assert.ok(html.includes(tag + ' content="' + url + '/cover.jpg"'));
  const image = await fetch(url + "/cover.jpg");
  assert.equal(image.headers.get("content-type"), "image/jpeg");
  assert.equal(
    Buffer.from(await image.arrayBuffer()).toString("base64"),
    cover.split(",")[1],
  );
  await save({ id, cover, visibility: "unlisted" });
  for (const headers of [{}, { cookie }]) {
    const page = await fetch(url, { headers });
    assert.match(page.headers.get("x-robots-tag"), /noindex/);
    assert.doesNotMatch(
      await page.text(),
      /Private|A &amp; B|og:image|twitter:image/,
    );
    assert.equal((await fetch(url + "/cover.jpg", { headers })).status, 404);
  }
});
