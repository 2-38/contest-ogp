import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import next from "next";
import { twemojiName } from "../src/twemoji.mjs";

test("match bundled keycaps and symbols while preserving joined emoji", () => {
  assert.equal(twemojiName("1️⃣"), "keycap-1");
  assert.equal(twemojiName("1⃣"), "keycap-1");
  assert.equal(twemojiName("#️⃣"), "keycap-pound");
  assert.equal(twemojiName("*️⃣"), "keycap-asterisk");
  assert.equal(twemojiName("©️"), "copyright");
  assert.equal(twemojiName("®️"), "registered");
  assert.equal(twemojiName("👩‍💻"), "woman-technologist");
  assert.equal(twemojiName("🇯🇵"), "flag-japan");
  assert.equal(twemojiName("1"), undefined);
});

test("render PNGs without a network connection", { timeout: 45_000 }, async (t) => {
  const app = next({ dev: false, hostname: "127.0.0.1" });
  const handler = app.getRequestHandler();
  const request = globalThis.fetch;
  const outbound = [];
  const server = createServer(handler);

  t.after(async () => {
    globalThis.fetch = request;
    server.closeAllConnections();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    await app.close();
  });
  await app.prepare();
  globalThis.fetch = async () => {
    outbound.push("fetch");
    throw new Error("Outbound fetch disabled for this test");
  };
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  async function png(title) {
    const url = new URL("http://127.0.0.1:" + server.address().port + "/api/og");
    if (Array.isArray(title)) {
      for (const value of title) url.searchParams.append("title", value);
    } else if (title !== undefined) {
      url.searchParams.set("title", title);
    }
    const response = await request(url);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /^image\/png/);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("content-disposition"), 'inline; filename="contest.png"');
    const data = Buffer.from(await response.arrayBuffer());
    assert.equal(data.toString("hex", 0, 8), "89504e470d0a1a0a");
    assert.equal(data.readUInt32BE(16), 1200);
    assert.equal(data.readUInt32BE(20), 630);
    return data;
  }

  assert.deepEqual(await png("  "), await png());
  assert.deepEqual(await png("か\u3099"), await png("が"));
  assert.notDeepEqual(await png("東京 & Tea"), await png("Tea"));
  assert.notDeepEqual(await png("😀"), await png("👩‍💻"));
  assert.deepEqual(await png("1️⃣"), await png("1⃣"));
  assert.notDeepEqual(await png("1️⃣"), await png("2️⃣"));
  assert.notDeepEqual(await png("©️"), await png("®️"));
  assert.deepEqual(await png(["Tea", "Coffee"]), await png("Tea"));
  const limit = "A".repeat(99) + "😀";
  assert.deepEqual(await png(limit + "ignored"), await png(limit));
  const prefix = "i".repeat(99);
  assert.deepEqual(await png(prefix + "👩‍💻"), await png(prefix));
  assert.deepEqual(await png(prefix + "か\u3099"), await png(prefix));

  const teaPng = await png("Tea");
  const endpoint = "http://127.0.0.1:" + server.address().port + "/api/og?title=Tea";
  const get = await request(endpoint);
  const head = await request(endpoint, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.match(head.headers.get("content-type"), /^image\/png/);
  assert.equal(head.headers.get("x-content-type-options"), "nosniff");
  assert.equal(head.headers.get("content-length"), String(teaPng.length));
  assert.equal(head.headers.get("content-disposition"), 'inline; filename="contest.png"');
  assert.ok(head.headers.get("etag"));
  assert.equal(head.headers.get("etag"), get.headers.get("etag"));
  assert.equal((await head.arrayBuffer()).byteLength, 0);

  const etag = head.headers.get("etag");
  const revalidated = await request(endpoint, { headers: { "If-None-Match": etag, "Cache-Control": "max-age=0" } });
  assert.equal(revalidated.status, 304);
  assert.equal((await revalidated.arrayBuffer()).byteLength, 0);
  const changed = await request(endpoint + "2", { headers: { "If-None-Match": etag, "Cache-Control": "max-age=0" } });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.headers.get("etag"), etag);
  assert.deepEqual(Buffer.from(await changed.arrayBuffer()), await png("Tea2"));

  const post = await request(endpoint, { method: "POST" });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD");
  assert.equal(post.headers.get("x-content-type-options"), "nosniff");

  assert.deepEqual(outbound, []);
});
