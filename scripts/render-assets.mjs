// Renders public/og.png (1200x630), docs/social-preview.png (1280x640), src/app/apple-icon.png (180x180) and src/app/favicon.ico.
// The mark matches src/app/icon.svg and is drawn on whole pixels at 16, 32 and 48 so the tab icon stays crisp.
// Uses @napi-rs/canvas so it runs on machines without a browser. Fonts are fetched once into .cache/fonts.
// Runs automatically before every build (npm run prebuild). The generated icon files are not committed.
// Run by hand with: node scripts/render-assets.mjs
import fs from "node:fs/promises";
import path from "node:path";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";

const root = process.cwd();
const fontDir = path.join(root, ".cache/fonts");
const FONTS = {
  "InstrumentSerif-Regular.ttf": "https://raw.githubusercontent.com/google/fonts/main/ofl/instrumentserif/InstrumentSerif-Regular.ttf",
  "InstrumentSerif-Italic.ttf": "https://raw.githubusercontent.com/google/fonts/main/ofl/instrumentserif/InstrumentSerif-Italic.ttf",
  "InstrumentSans.ttf": "https://raw.githubusercontent.com/google/fonts/main/ofl/instrumentsans/InstrumentSans%5Bwdth%2Cwght%5D.ttf",
  "JetBrainsMono.ttf": "https://raw.githubusercontent.com/google/fonts/main/ofl/jetbrainsmono/JetBrainsMono%5Bwght%5D.ttf",
};

async function ensureFonts() {
  await fs.mkdir(fontDir, { recursive: true });
  for (const [name, url] of Object.entries(FONTS)) {
    const target = path.join(fontDir, name);
    try {
      const stat = await fs.stat(target);
      if (stat.size > 10000) continue;
    } catch {
      // download below
    }
    const res = await fetch(url, { signal: AbortSignal.timeout(40000) });
    if (!res.ok) throw new Error(`Could not fetch font ${name}: HTTP ${res.status}`);
    await fs.writeFile(target, Buffer.from(await res.arrayBuffer()));
  }
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawMark(ctx, x, y, size, { rounded = true } = {}) {
  ctx.save();
  if (rounded) {
    roundRect(ctx, x, y, size, size, size * 0.25);
  } else {
    // Apple masks the touch icon itself, so the tile must fill the whole square.
    ctx.beginPath();
    ctx.rect(x, y, size, size);
  }
  ctx.fillStyle = "#FF5A36";
  ctx.fill();
  // Envelope and fold sit on a 64-unit grid: at 16 px every edge falls on a whole pixel.
  roundRect(ctx, x + 0.1875 * size, y + 0.25 * size, 0.625 * size, 0.5 * size, 0.0625 * size);
  ctx.fillStyle = "#170B07";
  ctx.fill();
  ctx.strokeStyle = "#FF5A36";
  ctx.lineWidth = size * 0.125;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x + 0.1875 * size, y + 0.3125 * size);
  ctx.lineTo(x + 0.5 * size, y + 0.5625 * size);
  ctx.lineTo(x + 0.8125 * size, y + 0.3125 * size);
  ctx.stroke();
  ctx.restore();
}

function renderIcon(size, options) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");
  drawMark(ctx, 0, 0, size, options);
  return canvas.toBuffer("image/png");
}

// The poster keeps the detailed brand mark used in the site header.
function drawPosterMark(ctx, x, y, size) {
  ctx.save();
  roundRect(ctx, x, y, size, size, size * 0.234);
  ctx.fillStyle = "#FF5A36";
  ctx.fill();
  roundRect(ctx, x + 0.219 * size, y + 0.281 * size, 0.562 * size, 0.438 * size, 4.5 * (size / 64));
  ctx.fillStyle = "#170B07";
  ctx.fill();
  ctx.strokeStyle = "#FF5A36";
  ctx.lineWidth = size * 0.064;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x + 0.242 * size, y + 0.367 * size);
  ctx.lineTo(x + 0.5 * size, y + 0.547 * size);
  ctx.lineTo(x + 0.758 * size, y + 0.367 * size);
  ctx.stroke();
  ctx.restore();
}

function icoFromPngs(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + images.length * 16;
  for (const { size, data } of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += data.length;
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

function renderPoster(W, H) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  // Background
  ctx.fillStyle = "#0a0b0d";
  ctx.fillRect(0, 0, W, H);

  let glow = ctx.createRadialGradient(230, 90, 0, 230, 90, 600);
  glow.addColorStop(0, "rgba(255, 90, 54, 0.24)");
  glow.addColorStop(0.55, "rgba(255, 90, 54, 0.07)");
  glow.addColorStop(1, "rgba(255, 90, 54, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  let glow2 = ctx.createRadialGradient(W - 80, 30, 0, W - 80, 30, 460);
  glow2.addColorStop(0, "rgba(143, 227, 192, 0.09)");
  glow2.addColorStop(1, "rgba(143, 227, 192, 0)");
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, W, H);

  // Dotted grid, fading down the canvas
  for (let y = 16; y < 500; y += 26) {
    const alpha = 0.1 * Math.max(0, 1 - y / 500);
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
    for (let x = 16; x < W; x += 26) {
      ctx.beginPath();
      ctx.arc(x, y, 1.15, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Keep the same vertical rhythm when the canvas grows from 630 to 640.
  ctx.save();
  ctx.translate(0, (H - 630) / 2);

  // Brand row
  drawPosterMark(ctx, 62, 48, 46);
  ctx.fillStyle = "#f3f0ea";
  ctx.font = "600 28px 'Instrument Sans'";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("Postbox", 122, 80);

  // Eyebrow
  roundRect(ctx, 62, 148, 10, 10, 3);
  ctx.fillStyle = "#ff5a36";
  ctx.fill();
  ctx.fillStyle = "#9a9fa7";
  ctx.font = "400 15px 'JetBrains Mono'";
  if ("letterSpacing" in ctx) ctx.letterSpacing = "2.4px";
  ctx.fillText("HOSTED MCP SERVER FOR EMAIL", 86, 159);
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";

  // Headline
  ctx.fillStyle = "#f3f0ea";
  ctx.font = "400 100px 'Instrument Serif'";
  ctx.fillText("Your agent", 58, 276);
  const canWidth = ctx.measureText("can ").width;
  ctx.fillText("can ", 58, 374);
  ctx.fillStyle = "#ff7c5e";
  ctx.font = "italic 400 100px 'Instrument Serif'";
  ctx.fillText("send email", 58 + canWidth - 2, 374);
  ctx.fillStyle = "#f3f0ea";
  ctx.font = "400 100px 'Instrument Serif'";
  ctx.fillText("now.", 58, 472);

  // Sub copy
  ctx.fillStyle = "#c8c4bc";
  ctx.font = "400 24px 'Instrument Sans'";
  ctx.fillText("Your Resend key. Your allowlist.", 62, 530);
  ctx.fillText("Five stamps a day, reset at 07:30 Berlin.", 62, 564);

  // Footer
  ctx.fillStyle = "#c8c4bc";
  ctx.font = "500 15px 'JetBrains Mono'";
  ctx.fillText("sarang-cmd/postbox", 62, 600);
  ctx.fillStyle = "#8f949c";
  ctx.font = "400 13px 'JetBrains Mono'";
  ctx.textAlign = "right";
  ctx.fillText("send_email · list_sent · get_email · search_sent · get_quota", W - 62, 600);
  ctx.textAlign = "left";

  // Postcard on the right
  const cardW = 336;
  const cardH = 388;
  ctx.save();
  ctx.translate(W - 234, 322);
  ctx.rotate((2.4 * Math.PI) / 180);
  ctx.translate(-cardW / 2, -cardH / 2);

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
  ctx.shadowBlur = 70;
  ctx.shadowOffsetY = 34;
  roundRect(ctx, 0, 0, cardW, cardH, 26);
  const cardGrad = ctx.createLinearGradient(0, 0, cardW, cardH);
  cardGrad.addColorStop(0, "#20242b");
  cardGrad.addColorStop(0.6, "#13171c");
  cardGrad.addColorStop(1, "#0f1216");
  ctx.fillStyle = cardGrad;
  ctx.fill();
  ctx.restore();

  roundRect(ctx, 0, 0, cardW, cardH, 26);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.save();
  ctx.setLineDash([5, 5]);
  roundRect(ctx, 10, 10, cardW - 20, cardH - 20, 18);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
  ctx.stroke();
  ctx.restore();

  // Card top row
  ctx.fillStyle = "#8f949c";
  ctx.font = "400 11.5px 'JetBrains Mono'";
  if ("letterSpacing" in ctx) ctx.letterSpacing = "2px";
  ctx.fillText("OUTBOX", 26, 48);
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  ctx.font = "600 13.5px 'Instrument Sans'";
  const pillText = "Sent via Resend";
  const pillW = ctx.measureText(pillText).width + 46;
  const pillX = cardW - 26 - pillW;
  roundRect(ctx, pillX, 26, pillW, 28, 14);
  ctx.fillStyle = "rgba(143, 227, 192, 0.12)";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(pillX + 16, 40, 3.6, 0, Math.PI * 2);
  ctx.fillStyle = "#8fe3c0";
  ctx.fill();
  ctx.fillText(pillText, pillX + 26, 44.5);

  // To
  ctx.font = "400 10.5px 'JetBrains Mono'";
  ctx.fillStyle = "#8f949c";
  if ("letterSpacing" in ctx) ctx.letterSpacing = "1.6px";
  ctx.fillText("TO", 26, 98);
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  ctx.font = "400 15px 'Instrument Sans'";
  ctx.fillStyle = "#f3f0ea";
  ctx.fillText("you@example.com", 58, 98);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(26, 114);
  ctx.lineTo(cardW - 26, 114);
  ctx.stroke();

  // Subject and body
  ctx.fillStyle = "#f3f0ea";
  ctx.font = "400 31px 'Instrument Serif'";
  ctx.fillText("Notes from Dresden,", 24, 156);
  ctx.fillText("week 14", 24, 190);
  ctx.fillStyle = "#8f949c";
  ctx.font = "400 14px 'Instrument Sans'";
  ctx.fillText("Three plain lines, written by", 26, 222);
  ctx.fillText("an agent and sent with your own key.", 26, 243);

  // Meta and postage
  ctx.font = "400 11.5px 'JetBrains Mono'";
  ctx.fillStyle = "#8f949c";
  ctx.fillText("client", 26, 346);
  ctx.fillText("key", 26, 363);
  ctx.fillStyle = "#c8c4bc";
  ctx.font = "500 11.5px 'JetBrains Mono'";
  ctx.fillText("Claude", 76, 346);
  ctx.fillText("order-2041", 76, 363);

  ctx.save();
  ctx.translate(cardW - 26 - 41, 318);
  ctx.rotate((3 * Math.PI) / 180);
  roundRect(ctx, -41, -47, 82, 94, 9);
  ctx.fillStyle = "#ff5a36";
  ctx.fill();
  roundRect(ctx, -35, -41, 70, 82, 4);
  ctx.strokeStyle = "rgba(29, 10, 4, 0.55)";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = "#1d0a04";
  ctx.font = "600 9px 'JetBrains Mono'";
  ctx.textAlign = "center";
  if ("letterSpacing" in ctx) ctx.letterSpacing = "1.4px";
  ctx.fillText("POSTBOX", 0, -25);
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  ctx.font = "400 34px 'Instrument Serif'";
  ctx.fillText("4/5", 0, 25);
  ctx.textAlign = "left";
  ctx.restore();

  ctx.restore();
  ctx.restore();
  return canvas.toBuffer("image/png");
}

await ensureFonts();
GlobalFonts.registerFromPath(path.join(fontDir, "InstrumentSerif-Regular.ttf"), "Instrument Serif");
GlobalFonts.registerFromPath(path.join(fontDir, "InstrumentSerif-Italic.ttf"), "Instrument Serif");
GlobalFonts.registerFromPath(path.join(fontDir, "InstrumentSans.ttf"), "Instrument Sans");
GlobalFonts.registerFromPath(path.join(fontDir, "JetBrainsMono.ttf"), "JetBrains Mono");

await fs.mkdir(path.join(root, "public"), { recursive: true });
await fs.writeFile(path.join(root, "public/og.png"), renderPoster(1200, 630));
await fs.mkdir(path.join(root, "docs"), { recursive: true });
await fs.writeFile(path.join(root, "docs/social-preview.png"), renderPoster(1280, 640));
await fs.writeFile(path.join(root, "src/app/apple-icon.png"), renderIcon(180, { rounded: false }));
const icoImages = [16, 32, 48].map((size) => ({ size, data: renderIcon(size) }));
await fs.writeFile(path.join(root, "src/app/favicon.ico"), icoFromPngs(icoImages));
console.log("Rendered public/og.png, docs/social-preview.png, src/app/apple-icon.png, src/app/favicon.ico");
