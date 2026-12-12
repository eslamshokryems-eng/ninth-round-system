import { ImageResponse } from "next/og";

/**
 * Social share card (1200x630), generated at build time by next/og.
 *
 * The site set `twitter:card: summary_large_image` but never supplied an
 * image, so every share on WhatsApp, Facebook, X and LinkedIn rendered
 * with an empty slot - the worst of both worlds, since the large-image
 * card reserves the space either way. Next.js auto-wires this file into
 * `og:image` and `twitter:image` for every route, so one file fixes the
 * whole site.
 *
 * Rendered rather than committed as a binary so it cannot drift from the
 * brand palette and needs no design tooling to update. Typographic rather
 * than photographic: embedding one of the gym photos would mean fetching
 * it over the network during the build, which is a flaky dependency for
 * an asset that must exist on every deploy.
 */

// The edge bundle of @vercel/og is deliberate. Its Node build calls
// fileURLToPath(import.meta.url) in a way that throws "Invalid URL" during
// `next build` on Windows, where this repo is developed; the edge build
// behaves identically on every platform.
export const runtime = "edge";

export const alt = "9th Round — Kenpo & Fitness. Train Different.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Brand tokens, mirrored from tailwind.config.ts. ImageResponse cannot see
// Tailwind, so these are repeated here by necessity - keep them in step.
const RED = "#C1121F";
const BLACK = "#0F0F0F";
const BONE = "#F5F3EF";
const GREY = "#8A8A8A";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: BLACK,
          padding: "72px 80px",
        }}
      >
        <div style={{ display: "flex", width: "180px", height: "10px", backgroundColor: RED }} />

        <div style={{ display: "flex", flexDirection: "column" }}>
          <div
            style={{
              display: "flex",
              fontSize: 140,
              fontWeight: 800,
              color: BONE,
              letterSpacing: "-4px",
              lineHeight: 1,
            }}
          >
            9TH ROUND
          </div>
          <div
            style={{
              display: "flex",
              marginTop: 18,
              fontSize: 46,
              fontWeight: 700,
              color: RED,
              letterSpacing: "2px",
            }}
          >
            TRAIN DIFFERENT.
          </div>
          <div style={{ display: "flex", marginTop: 26, fontSize: 32, color: GREY }}>
            9 stations · 30 minutes · a coach with you the whole round
          </div>
        </div>

        <div style={{ display: "flex", fontSize: 26, color: GREY }}>
          Nordic Club, Highland Park, Fifth Settlement, New Cairo
        </div>
      </div>
    ),
    size,
  );
}
