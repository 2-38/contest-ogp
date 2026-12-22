import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { NextApiRequest, NextApiResponse } from "next";
import { icons } from "@iconify-json/twemoji";
import { twemojiName } from "../../twemoji.mjs";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";

let cachedFont: Buffer | undefined;
const graphemes = new Intl.Segmenter("ja", { granularity: "grapheme" });

// Only the bundled Twemoji paths are embedded. Never send title text to a CDN.
function emojiImages(text: string) {
  const images: Record<string, string> = {};
  for (const { segment } of Array.from(graphemes.segment(text))) {
    const icon = icons.icons[twemojiName(segment)];
    if (!icon) continue;
    const width = icon.width ?? icons.width;
    const height = icon.height ?? icons.height;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${icon.body}</svg>`;
    images[segment] = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
  }
  return images;
}

const TITLE_FONT_SIZES = [90, 72, 56, 44, 36, 28];
const LINE_BREAK_RE = /[\t\r\n\u000b\u000c\u0085\u2028\u2029]+/g;
const CONTROL_CHAR_RE = /[\u0000-\u0008\u000e-\u001f\u007f-\u0084\u0086-\u009f]/g;
const IGNORABLE_FORMAT_RE = /[\u200b\ufeff]/g;
const INVISIBLE_ONLY_RE = new RegExp("^[\\p{Cf}\\p{Z}\\u034f\\ufe00-\\ufe0f\\u{e0100}-\\u{e01ef}]+$", "u");

function sanitizeTitle(input: string | undefined): string {
  if (!input) return "";
  const cleaned = input
    .replace(CONTROL_CHAR_RE, "")
    .replace(IGNORABLE_FORMAT_RE, "")
    .replace(LINE_BREAK_RE, " ")
    .trim();
  return !cleaned || INVISIBLE_ONLY_RE.test(cleaned) ? "" : cleaned;
}

function initialFontIndex(text: string) {
  let units = 0;
  for (const { segment } of Array.from(graphemes.segment(text))) {
    units += /^[\x20-\x7e]$/.test(segment) ? 3 : 5;
  }
  if (units <= 120) return 0;
  if (units <= 220) return 1;
  if (units <= 350) return 2;
  return 3;
}

function badgeFitsCanvas(svg: string) {
  const match = svg.match(/<rect\b[^>]*\bfill="#FFA200"[^>]*>/);
  if (!match) return false;
  const y = Number(match[0].match(/\by="(-?\d+(?:\.\d+)?)"/)?.[1]);
  const height = Number(match[0].match(/\bheight="(\d+(?:\.\d+)?)"/)?.[1]);
  return Number.isFinite(y) && Number.isFinite(height) && y >= 0 && y + height <= 606;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    res.status(405).send("Method Not Allowed");
    return;
  }
  try {
    // Keep the font in the function trace without fetching the public demo.
    cachedFont ??= await readFile(join(process.cwd(), "public", "KosugiMaru.ttf"));
    const input = Array.isArray(req.query.title) ? req.query.title[0] : req.query.title;
    const rawTitle = sanitizeTitle(input) || "My default title";
    let title = "";
    let remaining = 100;
    const segments = graphemes.segment(rawTitle);
    while (title.length < rawTitle.length) {
      const segment = segments.containing(title.length)!.segment;
      const size = Array.from(segment).length;
      if (size > remaining) break;
      title += segment;
      remaining -= size;
      if (!remaining) break;
    }
    if (!title || INVISIBLE_ONLY_RE.test(title)) title = "My default title";

    const graphemeImages = emojiImages(title);
    const fonts = [{ name: "Kosugi Maru", data: cachedFont }];
    let svg = "";
    for (let i = initialFontIndex(title); i < TITLE_FONT_SIZES.length; i++) {
      svg = await satori(
        (
          <div
            style={{
              backgroundColor: "black",
              backgroundSize: "100% 100%",
              height: "100%",
              width: "100%",
              display: "flex",
              textAlign: "center",
              alignItems: "center",
              justifyContent: "center",
              flexDirection: "column",
              flexWrap: "nowrap",
            }}
          >
            <div
              style={{
                fontSize: TITLE_FONT_SIZES[i],
                fontStyle: "normal",
                fontWeight: "bold",
                color: "white",
                lineHeight: 1.3,
                marginBottom: "30px",
                maxWidth: 1104,
                wordWrap: "break-word",
              }}
            >
              {title}
            </div>
            <div
              style={{
                fontSize: 90,
                fontStyle: "normal",
                fontWeight: "bold",
                color: "white",
                lineHeight: 1.3,
                backgroundColor: "#FFA200",
                padding: "20px 40px",
              }}
            >
              選手権
            </div>
          </div>
        ),
        {
          width: 1200,
          height: 630,
          graphemeImages,
          fonts,
        },
      );
      if (badgeFitsCanvas(svg)) break;
    }
    const body = new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng();
    res.setHeader("Content-Disposition", 'inline; filename="contest.png"');
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=31536000");
    res.status(200).send(body);
  } catch {
    res.status(500).send("Failed to generate the image");
  }
}
