import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Durations and easings come from the motion tokens in variables.css (--duration-*, --ease-*).
 * A transition / animation declaration must not hard-code a time (`240ms`, `0.3s`) or a
 * cubic-bezier(). Infinite loops (spinners) and choreographed one-offs (the intro) carry
 * `motion-literal-ok: <reason>` inside the declaration. `0s` and the reduced-motion `0.01ms`
 * are allowed. variables.css, generated squircle*.css and the evaluation studio are exempt.
 */
const DECLARATION = /(?:^|[;{\s])((?:transition|animation)[\w-]*)\s*:\s*([^;{}]*)(;|})/g;
const TIME = /(?<![\w.-])(?!0s\b|0\.01m?s\b)\d*\.?\d+m?s\b/;

function cssFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "evaluation" ? [] : cssFiles(full);
    const skip = entry.name.startsWith("squircle") || entry.name === "variables.css";
    return entry.name.endsWith(".css") && !skip ? [full] : [];
  });
}

export function motionOffenders(css: string): { line: number; text: string }[] {
  const found: { line: number; text: string }[] = [];
  for (const match of css.matchAll(DECLARATION)) {
    const [whole, , value] = match;
    // The exemption may sit inside the declaration or right after it on its last line.
    const end = match.index + whole.length;
    const lineEnd = css.indexOf("\n", end);
    const tail = css.slice(end, lineEnd < 0 ? undefined : lineEnd);
    if (whole.includes("motion-literal-ok:") || tail.includes("motion-literal-ok:")) continue;
    const code = value.replace(/\/\*[\s\S]*?\*\//g, "");
    if (TIME.test(code) || code.includes("cubic-bezier(")) {
      found.push({ line: css.slice(0, match.index).split("\n").length, text: whole.trim().replace(/\s+/g, " ") });
    }
  }
  return found;
}

describe("motion token guard", () => {
  it("flags literal times and curves, honours exemptions", () => {
    expect(motionOffenders(".a { transition: opacity 120ms ease; }")).toHaveLength(1);
    expect(motionOffenders(".a { transition:\n  opacity var(--duration-micro) ease,\n  width 0.3s ease; }")).toHaveLength(1);
    expect(motionOffenders(".a { animation: x var(--duration-long) cubic-bezier(0, 0, 1, 1); }")).toHaveLength(1);
    expect(motionOffenders(".a { animation: spin 1s linear infinite; /* motion-literal-ok: spinner loop */ }")).toHaveLength(0);
    expect(motionOffenders(".a { transition: none; transition-duration: 0.01ms !important; animation-delay: 0s; }")).toHaveLength(0);
    expect(motionOffenders(".a { transition: opacity var(--duration-micro) var(--ease-standard); }")).toHaveLength(0);
  });

  it("component CSS uses motion tokens", () => {
    const offenders = cssFiles(path.resolve(__dirname, "..")).flatMap((file) =>
      motionOffenders(fs.readFileSync(file, "utf8")).map(
        ({ line, text }) => `${path.relative(path.resolve(__dirname, "../.."), file)}:${line} ${text}`
      )
    );
    expect(offenders).toEqual([]);
  });
});
