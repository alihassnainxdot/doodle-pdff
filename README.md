# doodle-pdf — Minecraft Edition

A Minecraft-authentic PDF crafting table that runs **100% in your browser**. Merge, split, rotate, convert images, compress, and sign PDFs using real Minecraft Java Edition 1.20.4 textures, GUI nine-slice sprites, and `.ogg` sound effects — with **zero file uploads**.

**Live demo:** https://alihassnainxdot.github.io/doodle-pdff/

![doodle-pdf Minecraft Edition](screenshot.png)

---

## The 6 PDF tools (all live, all local)

| Hotbar key | Item sprite | Tool | What it actually does | Output |
|---|---|---|---|---|
| **1** | Chain (Epic) | **Merge PDFs** | Combines 2+ PDFs into one in your chosen order (`↑ ↓` buttons reorder files) | `doodle-merged.pdf` |
| **2** | Shears | **Split PDF** | Two modes: **Extract pages** (`"1-3, 5"`, even supports reordering like `"4,1-2"` and reverse ranges like `"3-1"`) or **Split into parts** (N pages per file) | `doodle-split-pages.pdf` or `doodle-split-part-1.pdf`, ... |
| **3** | Compass | **Rotate PDF** | Rotates all pages or specific page ranges clockwise by **90 / 180 / 270°** relative to each page's current rotation | `doodle-rotated.pdf` |
| **4** | Painting | **Images to PDF** | Packs PNG and JPG images into one PDF. Page size **A4 / US Letter / Fit to image** (auto-landscape for wide images), margins **None / Normal / Wide**, aspect-preserving fit on white paper | `doodle-images.pdf` |
| **5** | Piston | **Compress PDF** | Renders pages with **PDF.js** at your chosen quality (**Light** 150 DPI / **Balanced** 110 DPI / **Max squeeze** 80 DPI) and rebuilds the PDF with compressed JPEG pages via **pdf-lib**. Shows before → after size and % saved | `doodle-compressed.pdf` |
| **6** | Writable Book | **Draw signature** | Built-in signature pad: draw with mouse/touch/pen **or** type your name. Choose ink color (blue/black/red), target pages (**last / first / custom range**), stamp position (6 presets incl. center), and size slider. Stamps a cropped **transparent-background PNG** so the paper shows through | `doodle-signed.pdf` |

> **Honest notes:**
> - **Compress PDF** turns pages into JPEG images to shrink scanned/image-heavy PDFs dramatically. The trade-off is that text in the output is no longer selectable or searchable. Tiny vector-only PDFs may not get smaller — the app tells you honestly if that happens.
> - When a tool outputs multiple files (like Split into parts), your browser may ask permission to **download multiple files** — click **Allow**.

---

## Minecraft controls & things to play with

- **`1` – `6`** — Open that PDF tool (also updates the hotbar selection frame)
- **`7`** — **Golden Apple**: real eating sounds + burp, hearts and gold particles, slime jump, **+15 XP**
- **`8`** — **TNT**: explosion sound, 0.4s screen shake, fire/smoke sparks, real dirt & stone block-break shards, **+5 XP**
- **`9`** — **Emerald**: orb pop, emerald sparks, **+10 XP**
- **`/`** — Focus search box to filter tools (number keys don't trigger hotbar while typing)
- **`Esc`** — Close open tool window (or unfocus the search box so number keys work again)
- **Mouse wheel over hotbar** — Cycle selected slot like vanilla Minecraft
- **Hover cards** — Vanilla-style item tooltips (rarity colors, enchantment line, lore, item ID)
- **Pet the slime** (bottom-left mascot) — Jump animation, `^ ^` happy eyes, hearts, squeaks, +XP, and rotating tips
- **Sun / moon button (top-right)** — Cycle sky between **day → sunset → night** (moon, stars, and sky colors change; terrain re-renders)
- **Sound button (top-right)** — Mute/unmute all Minecraft `.ogg` sounds (saved in `localStorage`)
- **Yellow splash text** — Click to reroll with Minecraft's sinusoidal pulse
- **Floating green XP orbs** — Click them for +XP; leveling up every 50 XP plays `levelup.ogg`. XP persists in `localStorage`.

---

## Privacy & offline support

- All PDF libraries (**pdf-lib 1.17.1**, **PDF.js 3.11.174**, and its Web Worker) are **vendored locally in `vendor/`** — no CDN scripts, no analytics, no server endpoints.
- Your PDFs and images are read with `File.arrayBuffer()` in JavaScript and never leave your computer.
- Over HTTP(S) (Live Server or GitHub Pages), PDF.js runs page rendering inside a **real same-origin Web Worker**, so compression keeps the UI responsive.

---

## Run locally

Because PDF.js uses a Web Worker, serve the folder over HTTP instead of double-clicking `index.html` via `file://`:

**Option A — VS Code Live Server (what I use):**
1. Open this folder (`doodle-pdff`) in VS Code.
2. Install the **Live Server** extension (Ritwick Dey).
3. Right-click `index.html` → **Open with Live Server** (opens `http://127.0.0.1:5500`).

**Option B — Python:**
```bash
python -m http.server 8000
# open http://localhost:8000
```

**Option C — Node:**
```bash
npx serve .
```

---

## Project structure

```
doodle-pdff/
├── index.html              # Page skeleton, modal, hotbar HUD, canvas layers
├── css/
│   └── style.css           # 9-slice border-image textures, fonts, sky themes, HUD scale
├── js/
│   └── app.js              # Sound engine, particles, world/slime canvases, 6 PDF runners, UI
├── assets/mc/
│   ├── gui/                # button.png, window.png, slot.png, hotbar.png, xp bars, toast, glint...
│   ├── items/              # chain, shears, compass, painting, writable_book, golden_apple...
│   ├── blocks/             # grass, dirt, stone, ores, logs, leaves, TNT, piston, crafting table
│   ├── env/                # sun.png, moon_full.png, clouds.png
│   ├── font/               # MinecraftTen-VGORe.woff, Silkscreen (regular + bold)
│   └── sounds/             # 14 real Minecraft .ogg sound effects
├── vendor/                 # pdf-lib.min.js, pdf.min.js, pdf.worker.min.js (local, offline-ready)
└── .wakatime-project       # Maps Hackatime heartbeats to the linked project name
```

### How the Minecraft look works
- **Nine-slice `border-image`** with exact slice sizes from Minecraft's `.mcmeta` files (`button.png` slice 3, `window.png` slice 4, `slot.png`/`text_field.png` slice 1) — corners never stretch.
- **Exact vanilla hotbar geometry** at 3× scale: `hotbar.png` (182×22 → 546×66), slot `i` at `(3 + i*20)*3` px, selection frame at `-3 + i*60` px — taken straight from vanilla `Gui.java` coordinates.
- **Real enchanted glint** using `enchanted_glint.png` masked to each item sprite (`mask-image` + `mix-blend-mode: screen`).
- **Block-break particles** are 4×4 sub-crops of the real 16×16 block textures, with gravity and ground bounce.
- Vanilla text colors and drop shadows (`#e0e0e0` on `#3f3f3f` shadow, `#ffffa0` hover yellow, `#80ff20` XP level green).

---

## Credits & licenses

- **Minecraft textures, GUI sprites, item/block sprites, clouds/sun/moon, and sound effects:** © **Mojang AB / Microsoft**. Extracted from the Minecraft Java Edition **1.20.4** client asset index (via the `InventivetalentDev/minecraft-assets` mirror). Used **non-commercially as a fan tribute**. This project is **not affiliated with, endorsed by, or sponsored by Mojang or Microsoft**.
- **Silkscreen font** (`Silkscreen-Regular.ttf`, `Silkscreen-Bold.ttf`): by **Jason Kottke**, released under the **SIL Open Font License 1.1**.
- **Minecraft Ten webfont** (`MinecraftTen-VGORe.woff`): community Minecraft-style font (via cdnfonts), used here non-commercially for fan-tribute styling.
- **pdf-lib 1.17.1:** MIT License — © Andrew Dillon and contributors.
- **PDF.js 3.11.174:** Apache License 2.0 — Mozilla Foundation.

## Author & disclosure

Built by **Ali Hassnain Maher** ([`@alihassnainxdot`](https://github.com/alihassnainxdot)) for Hack Club Phantom. This repo is a fresh Minecraft-themed rebuild of my earlier `doodle-pdf` project idea. AI assistance (OpenCode) was used for parts of the UI, asset pipeline, and PDF tool code; everything was tested end-to-end in a browser.
