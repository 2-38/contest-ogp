import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { NextApiRequest, NextApiResponse } from "next";
import { ImageResponse } from "next/og";

let cachedFont: Buffer | undefined;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    // Keep the font in the function trace without fetching the public demo.
    cachedFont ??= await readFile(join(process.cwd(), "public", "KosugiMaru.ttf"));
    const input = Array.isArray(req.query.title) ? req.query.title[0] : req.query.title;
    const rawTitle = input?.trim() || "My default title";
    const title = Array.from(rawTitle).slice(0, 100).join("");

    const image = new ImageResponse(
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
              fontSize: 90,
              fontStyle: "normal",
              fontWeight: "bold",
              color: "white",
              lineHeight: 1.3,
              marginBottom: "30px",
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
        fonts: [
          {
            name: "Kosugi Maru",
            data: cachedFont,
          },
        ],
      },
    );
    const body = Buffer.from(await image.arrayBuffer());
    image.headers.forEach((value, name) => res.setHeader(name, value));
    res.status(image.status).send(body);
  } catch {
    res.status(500).send("Failed to generate the image");
  }
}
