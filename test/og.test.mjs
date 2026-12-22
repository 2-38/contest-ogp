import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import { inflateSync } from "node:zlib";
import { Resvg } from "@resvg/resvg-js";
import next from "next";
import { twemojiName } from "../src/twemoji.mjs";

function badgeBounds(png) {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const idats = [];
  for (let offset = 8; offset < png.length; ) {
    const len = png.readUInt32BE(offset);
    const type = png.toString("ascii", offset + 4, offset + 8);
    if (type === "IDAT") idats.push(png.subarray(offset + 8, offset + 8 + len));
    offset += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idats));
  const stride = width * 4;
  const row = Buffer.alloc(stride);
  const prev = Buffer.alloc(stride);
  let minY = height;
  let maxY = -1;
  let count = 0;
  for (let y = 0; y < height; y++) {
    const base = y * (stride + 1);
    const filter = raw[base];
    for (let x = 0; x < stride; x++) {
      const byte = raw[base + 1 + x];
      const a = x >= 4 ? row[x - 4] : 0;
      const b = y > 0 ? prev[x] : 0;
      const c = x >= 4 && y > 0 ? prev[x - 4] : 0;
      if (filter === 0) row[x] = byte;
      else if (filter === 1) row[x] = (byte + a) & 0xff;
      else if (filter === 2) row[x] = (byte + b) & 0xff;
      else if (filter === 3) row[x] = (byte + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        row[x] = (byte + pred) & 0xff;
      } else {
        throw new Error("Unsupported PNG filter: " + filter);
      }
    }
    for (let px = 0; px < stride; px += 4) {
      if (row[px] === 255 && row[px + 1] === 162 && row[px + 2] === 0 && row[px + 3] === 255) {
        count++;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    row.copy(prev);
  }
  return { count, minY, maxY };
}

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

test("badgeBounds returns empty bounds for a blank non-orange PNG", () => {
  const blank = new Resvg(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="black"/></svg>',
    { font: { loadSystemFonts: false } },
  )
    .render()
    .asPng();
  assert.deepEqual(badgeBounds(blank), { count: 0, minY: 630, maxY: -1 });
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
  assert.deepEqual(await png("\u0000\u0007\u001b"), await png());
  assert.deepEqual(await png("\u200b\ufeff"), await png());
  assert.deepEqual(await png("\u200d"), await png());
  assert.deepEqual(await png("\u2061"), await png());
  assert.deepEqual(await png("\u200d \u2061"), await png());
  assert.deepEqual(await png("Hello\u0000\u0007World"), await png("HelloWorld"));
  assert.deepEqual(await png("  \u200bTea\u0007  "), await png("Tea"));
  for (const sep of ["\u000b", "\u000c", "\u0085", "\u2028", "\u2029"]) {
    assert.deepEqual(await png(`Hello${sep}World`), await png("Hello World"));
  }
  assert.deepEqual(await png("Hello\u2028\u200b\u2028World"), await png("Hello World"));
  assert.deepEqual(await png("Hello\u2028\u0007\u2029World"), await png("Hello World"));
  assert.deepEqual(await png("Hello\u0085\u200b\u0085World"), await png("Hello World"));
  assert.deepEqual(await png("\u2028\u2029\u0085"), await png());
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

  const shortBadge = badgeBounds(await png("Tea"));
  assert.ok(shortBadge.count > 0, "baseline badge missing");
  assert.ok(shortBadge.minY <= shortBadge.maxY, `baseline badge bounds invalid: ${shortBadge.minY}..${shortBadge.maxY}`);
  assert.ok(shortBadge.minY > 0 && shortBadge.maxY < 629, `baseline badge reached canvas edge: ${shortBadge.minY}..${shortBadge.maxY}`);
  for (const longTitle of [
    "あ".repeat(50),
    "あ".repeat(100),
    "A".repeat(100),
    "😀".repeat(100),
    ["A", "A".repeat(29), "A", "A".repeat(29), "A"].join(" "),
    "a\u2028".repeat(20) + "a",
    "a\u2029".repeat(20) + "a",
  ]) {
    const badge = badgeBounds(await png(longTitle));
    assert.ok(badge.count > 0, `badge missing for len ${longTitle.length}`);
    assert.ok(badge.minY <= badge.maxY, `badge bounds invalid for len ${longTitle.length}: ${badge.minY}..${badge.maxY}`);
    assert.ok(badge.count >= shortBadge.count * 0.95, `badge clipped for len ${longTitle.length}`);
    assert.ok(badge.minY > 0 && badge.maxY < 629, `badge reached canvas edge: ${badge.minY}..${badge.maxY}`);
  }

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
