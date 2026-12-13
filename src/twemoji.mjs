import { chars } from "@iconify-json/twemoji";

// Twemoji uses at least four hex digits per code point, including the
// digit or symbol at the start of a keycap. Preserve joiners and modifiers.
/** @param {string} segment */
export function twemojiName(segment) {
  const key = Array.from(segment.replace(/\ufe0f/g, ""), (part) =>
    part.codePointAt(0).toString(16).padStart(4, "0"),
  ).join("-");
  return chars[key];
}
