/* =========================================================================
   doodle-pdf — Minecraft Edition
   =========================================================================
   100% browser-side PDF crafting table. Your files never touch a server.
   HOW TO READ THIS FILE (top to bottom):
   1. Tool catalog + real item textures       (search "const tools")
   2. Sound engine (real Minecraft .ogg)      (search "const Sfx")
   3. Particle engine (block shards/hearts)   (search "const fxCanvas")
   4. World: clouds, stars, block terrain     (search "function drawTerrain")
   5. Doodle Slime mascot                    (search "const slimeCanvas")
   6. PDF ENGINE: all 6 tools (pdf-lib+pdf.js)(search "runners.merge")
   7. UI: cards, tooltips, hotbar, options    (search "function renderGrid")
   8. Modal, file handling & main loop        (search "function openTool")
   ========================================================================= */

const MC = "assets/mc/";

/* ---------- 1. TOOL CATALOG ----------
   icon: a real 16x16 Minecraft item/block sprite from Mojang's 1.20.4 jar
   rarity: vanilla Minecraft item name colors (Uncommon=yellow, Rare=aqua, Epic=purple)
*/
const tools = [
  {
    id: "merge", name: "Merge PDFs", cat: "organize", min: 2,
    desc: "Chain 2 or more PDFs together into one single PDF file, in your chosen order.",
    accept: ".pdf",
    icon: MC + "items/chain.png",
    rarity: "#ff55ff",
    ench: "Unbreaking III",
    itemId: "doodle:merge_pdf"
  },
  {
    id: "split", name: "Split PDF", cat: "organize", min: 1,
    desc: "Cut page ranges out like shears (even reorders pages!), or slice into equal parts.",
    accept: ".pdf",
    icon: MC + "items/shears.png",
    rarity: "#55ffff",
    ench: "Sharpness IV",
    itemId: "doodle:split_pdf"
  },
  {
    id: "rotate", name: "Rotate PDF", cat: "organize", min: 1,
    desc: "Spin all pages or chosen page ranges by 90, 180 or 270 degrees clockwise.",
    accept: ".pdf",
    icon: MC + "items/compass.png",
    rarity: "#ffff55",
    ench: "Efficiency III",
    itemId: "doodle:rotate_pdf"
  },
  {
    id: "img2pdf", name: "Images to PDF", cat: "convert", min: 1,
    desc: "Frame PNG or JPG pictures into PDF pages — A4, Letter or fit-to-image.",
    accept: "image/png,image/jpeg",
    icon: MC + "items/painting.png",
    rarity: "#ffff55",
    ench: "Power II",
    itemId: "doodle:image_to_pdf"
  },
  {
    id: "compress", name: "Compress PDF", cat: "convert", min: 1,
    desc: "Piston-squeeze file size by rebuilding pages as JPEG images at your chosen quality.",
    accept: ".pdf",
    icon: MC + "blocks/piston_side.png",
    rarity: "#55ffff",
    ench: "Punch III",
    itemId: "doodle:compress_pdf"
  },
  {
    id: "sign", name: "Draw signature", cat: "edit", min: 1,
    desc: "Draw or type your signature in ink and stamp it onto any pages of a PDF.",
    accept: ".pdf",
    icon: MC + "items/writable_book.png",
    rarity: "#ff55ff",
    ench: "Silk Touch",
    itemId: "doodle:sign_pdf"
  }
];

// Extra hotbar items (slots 7, 8, 9 — keys 7, 8, 9)
const bonusItems = [
  { name: "Golden Apple", icon: MC + "items/golden_apple.png" },
  { name: "TNT", icon: MC + "blocks/tnt_side.png" },
  { name: "Emerald", icon: MC + "items/emerald.png" }
];

/* ---------- Storage helpers (never crash in private browsing) ---------- */
function loadVal(key, fallback) {
  try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch { return fallback; }
}
function saveVal(key, val) {
  try { localStorage.setItem(key, val); } catch { /* ignore */ }
}

/* ---------- App state ---------- */
const runners = {}; // holds the real PDF functions. If runners[tool.id] exists -> tool is READY!
const state = {
  cat: "all",
  q: "",
  current: null,       // currently opened tool object
  files: [],           // File objects added in the modal
  busy: false,         // true while a PDF runner is running
  selectedSlot: 0,     // 0..8 hotbar index
  rotateAngle: 90,     // 90 | 180 | 270 clockwise
  rotatePages: "",     // blank = all pages, or "1-3, 5"
  splitMode: "range",  // "range" (extract pages) or "size" (N pages per part)
  splitRange: "",      // e.g. "1-3, 5"
  splitSize: 2,        // pages per part in "size" mode
  imgPageSize: "a4",   // "a4" | "letter" | "fit"
  imgMargin: 24,       // 0 | 24 | 48 (PDF points)
  compressLevel: "medium", // "light" | "medium" | "max"
  opts: {},                // per-tool option values for the 56 bonus tools
  filesByTool: {},         // remembers dropped files per tool when closing/switching modals
  fromChest: false,        // whether current modal was opened from More Features chest
  sign: {
    text: "",
    color: "#1d4ed8",  // blue ballpoint ink default
    pageMode: "last",  // "last" | "first" | "custom"
    pageSpec: "1",
    pos: "bottom-right",
    widthPct: 28
  },
  xp: Number(loadVal("dpdf_xp", "0")) || 0
};

// Which tools let you drop multiple files at once
function toolAllowsMulti(t) {
  if (!t) return false;
  if (typeof t.multi === "boolean") return t.multi;
  return t.min > 1 || ["img2pdf", "split", "rotate", "compress", "sign"].includes(t.id);
}

// Shorthand element lookup
const $ = id => document.getElementById(id);
const grid = $("grid");
const pills = $("pills");
const search = $("search");
const modal = $("modal");
const fileInput = $("file-input");
const fileList = $("file-list");
const runBtn = $("run-btn");
const statusEl = $("status");
const optionsEl = $("options");
const hotbarSlotsEl = $("hotbar-slots");
const hotbarSelImg = $("hotbar-sel");
const hotbarLabel = $("hotbar-label");
const tooltipEl = $("mc-tooltip");
const chatEl = $("chat");
const toastsEl = $("toasts");
const chestModal = $("chest-modal");
const reportBox = $("report-box");
const clearFilesBtn = $("clear-files-btn");
const backChestBtn = $("back-chest-btn");

/* =========================================================================
   2. SOUND ENGINE — plays real Minecraft .ogg sound files from assets/mc/sounds
   No synthesizer beeps! Each sound has 1-3 variants (Minecraft randomizes too).
   ========================================================================= */
const SFX_FILES = {
  click: ["click.ogg"],                 // stone button click
  pop: ["pop.ogg"],                     // item pickup pop
  orb: ["orb.ogg"],                     // XP orb pickup ding
  levelup: ["levelup.ogg"],             // level up sparkle chord
  explode: ["explode.ogg"],             // TNT / creeper boom
  anvil: ["anvil.ogg"],                 // anvil clang (we play it on errors!)
  toast: ["toast_in.ogg"],              // advancement toast sound
  challenge: ["challenge.ogg"],         // "Challenge Complete!" fanfare
  slime: ["slime1.ogg", "slime2.ogg", "slime3.ogg"],
  dig: ["dig.ogg"],                     // block break crunch
  eat: ["eat1.ogg"],                    // eating crunch
  burp: ["burp.ogg"]                    // golden apple burp
};
const Sfx = {
  enabled: loadVal("dpdf_sfx", "1") !== "0",
  cache: {},
  init() {
    for (const key of Object.keys(SFX_FILES)) {
      this.cache[key] = SFX_FILES[key].map(file => {
        const a = new Audio(MC + "sounds/" + file);
        a.preload = "auto";
        a.load();
        return a;
      });
    }
  },
  play(name, volume = 0.55, delayMs = 0) {
    if (!this.enabled) return;
    const list = this.cache[name];
    if (!list || !list.length) return;
    const fire = () => {
      try {
        const base = list[Math.floor(Math.random() * list.length)];
        const sound = base.cloneNode(true); // clone lets sounds overlap cleanly
        sound.volume = Math.max(0, Math.min(1, volume));
        sound.play().catch(() => { /* browser blocked before first gesture */ });
      } catch { /* ignore audio errors */ }
    };
    if (delayMs > 0) setTimeout(fire, delayMs);
    else fire();
  }
};

/* =========================================================================
   3. PARTICLE ENGINE — draws real block sub-textures, hearts and chroma sparks
   Minecraft's dig particles are 4x4 crops of the block's 16x16 texture!
   ========================================================================= */
const fxCanvas = $("fx");
const fxCtx = fxCanvas.getContext("2d");
let particles = [];
const CHROMA = ["#ec3750", "#ffd166", "#33d6a6", "#38bdf8", "#b565f2", "#ff5cd6"];
const TEX = {}; // block texture Image objects, loaded once at startup

function resizeFx() {
  fxCanvas.width = window.innerWidth;
  fxCanvas.height = window.innerHeight;
}
resizeFx();
window.addEventListener("resize", resizeFx);

const HEART_BITMAP = [
  ".XX.XX.",
  "XXXXXXX",
  "XXXXXXX",
  ".XXXXX.",
  "..XXX..",
  "...X..."
];

// Block-break shards that fall, bounce on the ground, and shrink
function burstBlock(x, y, texName = "dirt", count = 14) {
  const img = TEX[texName] || TEX.dirt;
  for (let i = 0; i < count; i++) {
    particles.push({
      kind: "block",
      img,
      sx: Math.floor(Math.random() * 4) * 4, // random 4x4 tile inside 16x16 texture
      sy: Math.floor(Math.random() * 4) * 4,
      x: x + (Math.random() - 0.5) * 18,
      y: y + (Math.random() - 0.5) * 18,
      vx: (Math.random() - 0.5) * 7,
      vy: -2 - Math.random() * 5,
      size: 8 + Math.floor(Math.random() * 3) * 4, // 8 or 12 or 16 px
      gravity: 0.26,
      life: 850 + Math.random() * 400,
      maxLife: 1250
    });
  }
  trimParticles();
}

function burstChroma(x, y, colors = CHROMA, count = 18, power = 6) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = (0.4 + Math.random() * 0.6) * power;
    particles.push({
      kind: "square",
      color: colors[Math.floor(Math.random() * colors.length)],
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 2,
      size: 6 + Math.floor(Math.random() * 3) * 2,
      gravity: 0.22,
      life: 550 + Math.random() * 400,
      maxLife: 950
    });
  }
  trimParticles();
}

// Hearts float upward like Minecraft mob-breeding hearts!
function burstHearts(x, y, count = 7) {
  for (let i = 0; i < count; i++) {
    particles.push({
      kind: "heart",
      color: i % 2 === 0 ? "#ec3750" : "#ff6b81",
      x: x + (Math.random() - 0.5) * 60,
      y: y + (Math.random() - 0.5) * 16,
      vx: (Math.random() - 0.5) * 1.6,
      vy: -1.6 - Math.random() * 1.8,
      gravity: 0.015,
      cell: 3,
      life: 1100 + Math.random() * 500,
      maxLife: 1600
    });
  }
  trimParticles();
}

function trimParticles() {
  if (particles.length > 550) particles = particles.slice(-550);
}

function drawParticles(dt) {
  fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
  fxCtx.imageSmoothingEnabled = false;
  const step = Math.min(3, dt / 16.67);
  const floorY = window.innerHeight - 6;

  particles = particles.filter(p => {
    p.life -= dt;
    if (p.life <= 0) return false;

    p.vy += p.gravity * step;
    p.x += p.vx * step;
    p.y += p.vy * step;

    // Block particles bounce once on the "floor" like real MC drop particles
    if (p.kind === "block" && p.y > floorY - p.size) {
      p.y = floorY - p.size;
      p.vy *= -0.32;
      p.vx *= 0.65;
    }

    const fade = Math.min(1, p.life / 320);
    if (p.kind === "block") {
      if (!p.img || !p.img.complete || !p.img.naturalWidth) return true;
      const s = Math.max(4, Math.round(p.size * fade));
      fxCtx.drawImage(p.img, p.sx, p.sy, 4, 4, Math.round(p.x - s / 2), Math.round(p.y - s / 2), s, s);
    } else if (p.kind === "square") {
      const s = Math.max(2, Math.round(p.size * fade));
      fxCtx.fillStyle = p.color;
      fxCtx.fillRect(Math.round(p.x - s / 2), Math.round(p.y - s / 2), s, s);
    } else if (p.kind === "heart") {
      fxCtx.globalAlpha = Math.min(1, fade * 1.4);
      fxCtx.fillStyle = p.color;
      const s = p.cell;
      const ox = Math.round(p.x - (7 * s) / 2);
      const oy = Math.round(p.y - (6 * s) / 2);
      for (let r = 0; r < HEART_BITMAP.length; r++) {
        for (let c = 0; c < HEART_BITMAP[r].length; c++) {
          if (HEART_BITMAP[r][c] === "X") fxCtx.fillRect(ox + c * s, oy + r * s, s, s);
        }
      }
      fxCtx.globalAlpha = 1;
    }
    return true;
  });
}

/* =========================================================================
   XP & LEVELS (50 XP per level, saved in localStorage)
   ========================================================================= */
function updateXpUi() {
  const lvl = Math.floor(state.xp / 50);
  $("xp-level").textContent = String(lvl);
  $("xp-fill").style.width = (((state.xp % 50) / 50) * 100) + "%";
}

function addXp(amount) {
  const prevLvl = Math.floor(state.xp / 50);
  state.xp += amount;
  saveVal("dpdf_xp", String(state.xp));
  updateXpUi();

  if (Math.floor(state.xp / 50) > prevLvl) {
    const nextLvl = Math.floor(state.xp / 50);
    Sfx.play("levelup", 0.6);
    showToast("Reached level " + nextLvl + "!", "Challenge Complete!", true, MC + "items/emerald.png");
    slimeSay("LEVEL " + nextLvl + "! Enchanting table unlocked (not really, keep mining).");
  }
  const bar = document.querySelector(".xp-bar").getBoundingClientRect();
  burstChroma(bar.left + bar.width / 2, bar.top + 6, ["#8cf52b", "#efffb0", "#ffff55"], 12, 4);
}

function spawnOrb() {
  if (document.visibilityState !== "visible") return;
  const layer = $("orbs");
  if (layer.children.length >= 5) return;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "xp-orb";
  b.title = "+5 XP";
  b.setAttribute("aria-label", "Catch XP orb (+5 XP)");
  b.style.left = (4 + Math.random() * 88) + "vw";
  b.style.animationDuration = (10 + Math.random() * 4) + "s";
  const cleanup = setTimeout(() => b.remove(), 14500);
  b.addEventListener("click", e => {
    e.stopPropagation();
    clearTimeout(cleanup);
    Sfx.play("orb", 0.5);
    addXp(5);
    burstChroma(e.clientX, e.clientY, ["#8cf52b", "#efffb0"], 12, 3.5);
    b.remove();
  });
  layer.appendChild(b);
}
setInterval(spawnOrb, 3800);
setTimeout(spawnOrb, 1500);
setTimeout(spawnOrb, 2800);

/* =========================================================================
   TOASTS & MINECRAFT CHAT
   ========================================================================= */
function showToast(text, header = "Advancement Made!", isChallenge = false, iconSrc = MC + "items/paper.png") {
  while (toastsEl.children.length >= 3) toastsEl.removeChild(toastsEl.firstChild);

  const t = document.createElement("div");
  t.className = "toast";

  const slot = document.createElement("div");
  slot.className = "toast-icon-slot";
  const img = document.createElement("img");
  img.src = iconSrc;
  img.alt = "";
  slot.appendChild(img);

  const box = document.createElement("div");
  const h = document.createElement("div");
  h.className = "t-head" + (isChallenge ? " challenge" : "");
  h.textContent = header;
  const b = document.createElement("div");
  b.className = "t-body";
  b.textContent = text;
  box.append(h, b);

  t.append(slot, box);
  toastsEl.appendChild(t);
  Sfx.play(isChallenge ? "challenge" : "toast", 0.45);
  setTimeout(() => t.remove(), 4500);
}

let chatTimer = null;
function slimeSay(text) {
  // Keep just one compact slime line at a time so chat bubbles never pile over cards
  chatEl.innerHTML = "";
  clearTimeout(chatTimer);
  const d = document.createElement("div");
  d.className = "chat-msg";
  const u = document.createElement("span");
  u.className = "chat-user";
  u.textContent = "<DoodleSlime> ";
  d.append(u, document.createTextNode(text));
  chatEl.appendChild(d);
  chatTimer = setTimeout(() => { d.remove(); }, 5200);
}

/* =========================================================================
   4. WORLD: SKY, CLOUDS, STARS, REAL-TEXTURE TERRAIN CANVAS
   ========================================================================= */
const SKY_SVG = {
  day: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="5" y="5" width="6" height="6" fill="#ffe66d"/><rect x="7" y="1" width="2" height="2" fill="#ffb703"/><rect x="7" y="13" width="2" height="2" fill="#ffb703"/><rect x="1" y="7" width="2" height="2" fill="#ffb703"/><rect x="13" y="7" width="2" height="2" fill="#ffb703"/><rect x="3" y="3" width="2" height="2" fill="#ffb703"/><rect x="11" y="3" width="2" height="2" fill="#ffb703"/><rect x="3" y="11" width="2" height="2" fill="#ffb703"/><rect x="11" y="11" width="2" height="2" fill="#ffb703"/></svg>',
  sunset: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="4" y="6" width="8" height="5" fill="#ff7b29"/><rect x="6" y="4" width="4" height="2" fill="#ff7b29"/><rect x="1" y="11" width="14" height="2" fill="#b565f2"/><rect x="3" y="13" width="10" height="2" fill="#6d28d9"/><rect x="7" y="1" width="2" height="2" fill="#ffd166"/></svg>',
  night: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="3" y="2" width="8" height="12" fill="#f4f4ff"/><rect x="7" y="3" width="6" height="9" fill="#555555" opacity="0.45"/><rect x="12" y="2" width="2" height="2" fill="#fff35c"/></svg>'
};
const SFX_SVG = {
  on: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="1" y="6" width="3" height="4" fill="#fff"/><rect x="4" y="4" width="3" height="8" fill="#fff"/><rect x="7" y="2" width="2" height="12" fill="#fff"/><rect x="11" y="5" width="2" height="6" fill="#55ff55"/><rect x="13" y="3" width="2" height="10" fill="#55ff55"/></svg>',
  off: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="1" y="6" width="3" height="4" fill="#ccc"/><rect x="4" y="4" width="3" height="8" fill="#ccc"/><rect x="7" y="2" width="2" height="12" fill="#ccc"/><rect x="11" y="4" width="2" height="2" fill="#ff5c72"/><rect x="13" y="6" width="2" height="2" fill="#ff5c72"/><rect x="11" y="8" width="2" height="2" fill="#ff5c72"/><rect x="13" y="10" width="2" height="2" fill="#ff5c72"/><rect x="11" y="12" width="2" height="2" fill="#ff5c72"/></svg>'
};

function updateSkyBtn() { $("sky-btn").innerHTML = SKY_SVG[document.body.dataset.sky] || SKY_SVG.day; }
function updateSfxBtn() { $("sfx-btn").innerHTML = Sfx.enabled ? SFX_SVG.on : SFX_SVG.off; }

$("sky-btn").addEventListener("click", () => {
  const order = ["day", "sunset", "night"];
  const next = order[(order.indexOf(document.body.dataset.sky) + 1) % order.length];
  document.body.dataset.sky = next;
  updateSkyBtn();
  Sfx.play("click", 0.5);
  const msgs = {
    day: "Morning in the overworld! Sun's out, PDFs out.",
    sunset: "Sunset mode. Chroma levels rising.",
    night: "Night time! Watch out for creepers — and aurora clouds."
  };
  slimeSay(msgs[next]);
});

$("sfx-btn").addEventListener("click", () => {
  Sfx.enabled = !Sfx.enabled;
  saveVal("dpdf_sfx", Sfx.enabled ? "1" : "0");
  updateSfxBtn();
  if (Sfx.enabled) Sfx.play("pop", 0.55);
  slimeSay(Sfx.enabled ? "Minecraft sounds: ON (click.ogg, orb.ogg, slime.ogg!)" : "Sounds muted.");
});

function buildStars() {
  const wrap = $("stars");
  for (let i = 0; i < 60; i++) {
    const s = document.createElement("span");
    const size = i % 6 === 0 ? 6 : 4;
    s.style.width = size + "px";
    s.style.height = size + "px";
    s.style.left = (Math.random() * 100) + "%";
    s.style.top = (Math.random() * 62) + "%";
    s.style.animationDelay = (Math.random() * 3) + "s";
    wrap.appendChild(s);
  }
}

function buildTape() {
  const entries = [
    ["blocks/grass_side.png", "100% CLIENT-SIDE CRAFTING", false],
    ["items/chain.png", "ALL 6 TOOLS ENCHANTED & LIVE", true],
    ["blocks/tnt_side.png", "ZERO UPLOADS, WORKS OFFLINE", false],
    ["items/emerald.png", "CLICK XP ORBS FOR LEVELS", true],
    ["blocks/diamond_ore.png", "PUNCH TREES, SIGN PDFS", false],
    ["items/golden_apple.png", "PRESS 7 FOR GOLDEN APPLE, 8 FOR TNT!", true]
  ];
  const inner = $("tape-inner");
  inner.innerHTML = "";
  for (let copy = 0; copy < 2; copy++) {
    const chunk = document.createElement("div");
    chunk.className = "tape-chunk";
    for (const [src, text, alt] of entries) {
      const item = document.createElement("span");
      item.className = "tape-item" + (alt ? " alt" : "");
      const img = document.createElement("img");
      img.src = MC + src;
      img.alt = "";
      item.append(img, document.createTextNode(text));
      chunk.appendChild(item);
    }
    inner.appendChild(chunk);
  }
}

// Preload real block textures and draw the ground from actual 16x16 block sprites
const BLOCK_SRCS = {
  grass_side: MC + "blocks/grass_side.png",
  dirt: MC + "blocks/dirt.png",
  stone: MC + "blocks/stone.png",
  diamond_ore: MC + "blocks/diamond_ore.png",
  redstone_ore: MC + "blocks/redstone_ore.png",
  oak_log: MC + "blocks/oak_log.png",
  oak_leaves: MC + "blocks/oak_leaves.png",
  crafting_table: MC + "blocks/crafting_table_front.png",
  tnt: MC + "blocks/tnt_side.png"
};

function loadBlockTextures() {
  const entries = Object.entries(BLOCK_SRCS);
  return Promise.all(entries.map(([key, src]) => new Promise(resolve => {
    const img = new Image();
    img.onload = () => { TEX[key] = img; resolve(); };
    img.onerror = () => { resolve(); };
    img.src = src;
  })));
}

// Deterministic hash so resizing the window doesn't reshuffle your landscape
function hash1(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function drawTerrain() {
  const canvas = $("terrain-canvas");
  const ctx = canvas.getContext("2d");
  const B = 48; // 16px block texture drawn at exact 3x scale = 48px (no blur!)
  const width = window.innerWidth;
  canvas.width = width;
  canvas.height = 288; // 6 block rows
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!TEX.grass_side) return;

  const cols = Math.ceil(width / B) + 1;
  // Grass surface row (3 or 4 on a 0..5 grid) -> gentle 1-block hills
  const surfaceRow = col => {
    const wave = Math.sin(col * 0.32) + Math.cos(col * 0.15);
    return wave > 1.05 ? 3 : 4;
  };

  for (let col = 0; col < cols; col++) {
    const sr = surfaceRow(col);
    const x = col * B;
    ctx.drawImage(TEX.grass_side, x, sr * B, B, B);
    for (let r = sr + 1; r < 6; r++) {
      const y = r * B;
      if (r >= sr + 2 && hash1(col * 13 + r * 7) < 0.14) {
        ctx.drawImage(TEX.diamond_ore, x, y, B, B);
      } else if (r >= sr + 1 && hash1(col * 29 + r * 11) < 0.12) {
        ctx.drawImage(TEX.redstone_ore, x, y, B, B);
      } else if (r >= sr + 2) {
        ctx.drawImage(TEX.stone, x, y, B, B);
      } else {
        ctx.drawImage(TEX.dirt, x, y, B, B);
      }
    }
  }

  // Oak trees built from real log + leaves blocks (on a 7-block rhythm)
  for (let col = 2; col < cols - 2; col += 7) {
    const sr = surfaceRow(col);
    const trunkH = sr === 4 ? 3 : 2;
    const topTrunkRow = sr - trunkH;

    // Leaf canopy (3 wide x 2 tall + 1 block cap)
    if (TEX.oak_leaves) {
      for (let dc = -1; dc <= 1; dc++) {
        for (let dr = 0; dr <= 1; dr++) {
          const rr = topTrunkRow - 1 + dr;
          if (rr >= 0) ctx.drawImage(TEX.oak_leaves, (col + dc) * B, rr * B, B, B);
        }
      }
      if (topTrunkRow - 2 >= 0) ctx.drawImage(TEX.oak_leaves, col * B, (topTrunkRow - 2) * B, B, B);
    }
    // Trunk drawn on top of leaves center so trunk is visible
    for (let k = 0; k < trunkH; k++) {
      const rr = sr - 1 - k;
      if (rr >= 0 && TEX.oak_log) ctx.drawImage(TEX.oak_log, col * B, rr * B, B, B);
    }
  }

  // A crafting table sitting on the surface + a TNT block easter egg further along
  for (let col = 5; col < cols; col += 21) {
    const sr = surfaceRow(col);
    const nextSr = surfaceRow(col + 1);
    if (sr === nextSr && sr - 1 >= 0 && TEX.crafting_table) {
      ctx.drawImage(TEX.crafting_table, col * B, (sr - 1) * B, B, B);
    }
  }
  if (cols > 12) {
    const tc = 10;
    ctx.drawImage(TEX.tnt, tc * B, (surfaceRow(tc) - 1) * B, B, B);
  }
}

/* =========================================================================
   SPLASH TEXT (pulses smoothly in the main loop, just like Minecraft's title)
   ========================================================================= */
const SPLASHES = [
  "100% client-side!!",
  "Zero uploads!!",
  "Punch trees, merge PDFs!",
  "Now with real .ogg sounds!",
  "Crafted, not uploaded!",
  "Also try touching grass!",
  "Made of blocks & bytes!",
  "Hack Club hyper-chroma!",
  "Creeper? Aww man!",
  "All 6 tools enchanted!!",
  "Now offline-ready!!"
];
let splashIdx = 0;
const splashBtn = $("splash");
splashBtn.addEventListener("click", () => {
  splashIdx = (splashIdx + 1 + Math.floor(Math.random() * (SPLASHES.length - 1))) % SPLASHES.length;
  splashBtn.textContent = SPLASHES[splashIdx];
  Sfx.play("pop", 0.45);
  const r = splashBtn.getBoundingClientRect();
  burstChroma(r.left + r.width / 2, r.top + r.height / 2, ["#ffff00", "#ffd166", "#ffffff"], 14, 4);
});

/* =========================================================================
   5. DOODLE SLIME — Minecraft-style layered cube slime with headband
   Drawn on a 24x24 grid scaled 4x to 96x96 CSS pixels (crisp pixels!)
   ========================================================================= */
const slimeCanvas = $("slime-canvas");
const slimeCtx = slimeCanvas.getContext("2d");
const mascotBtn = $("mascot");
const slime = {
  lookX: 0, lookY: 0,
  jumpY: 0, jumpV: 0, squash: 0,
  blinkUntil: 0, nextBlink: performance.now() + 2500,
  happyUntil: 0, nextIdleHop: performance.now() + 3500,
  lastPetXp: 0
};
let mouseX = window.innerWidth / 2, mouseY = window.innerHeight / 2;
window.addEventListener("mousemove", e => {
  mouseX = e.clientX;
  mouseY = e.clientY;
  const dbg = $("debug-pos");
  if (dbg) dbg.textContent = "Block: " + Math.floor(e.clientX / 48) + ", " + Math.floor((window.innerHeight - e.clientY) / 48) + ", 0";
});

function jumpSlime(power = -5.2) {
  if (slime.jumpY >= -0.5) slime.jumpV = power;
  slime.squash = -0.22;
}

let slimeRectCache = { left: 0, top: 0, width: 96, height: 96, checkedAt: 0 };
function drawSlime(t, dt) {
  const step = Math.min(3, dt / 16.67);
  if (t - slimeRectCache.checkedAt > 200) {
    const r = mascotBtn.getBoundingClientRect();
    slimeRectCache = { left: r.left, top: r.top, width: r.width, height: r.height, checkedAt: t };
  }
  const r = slimeRectCache;
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const targetX = Math.max(-1, Math.min(1, (mouseX - cx) / 170)) * 1.1;
  const targetY = Math.max(-1, Math.min(1, (mouseY - cy) / 170)) * 1.1;
  slime.lookX += (targetX - slime.lookX) * 0.18 * step;
  slime.lookY += (targetY - slime.lookY) * 0.18 * step;

  // Jump physics
  if (slime.jumpY < 0 || slime.jumpV < 0) {
    slime.jumpV += 0.34 * step;
    slime.jumpY += slime.jumpV * step;
    if (slime.jumpY >= 0) {
      slime.jumpY = 0;
      slime.jumpV = 0;
      slime.squash = 0.3;
    }
  } else if (t > slime.nextIdleHop) {
    jumpSlime(-3.0);
    slime.nextIdleHop = t + 3800 + Math.random() * 3800;
  }
  slime.squash *= Math.pow(0.86, step);
  if (Math.abs(slime.squash) < 0.005) slime.squash = 0;

  // Blink timer
  if (t > slime.nextBlink) {
    slime.blinkUntil = t + 130;
    slime.nextBlink = t + 2200 + Math.random() * 3000;
  }
  const blinking = t < slime.blinkUntil;
  const happy = t < slime.happyUntil || slime.jumpY < -2.5;

  const ctx = slimeCtx;
  ctx.clearRect(0, 0, 24, 24);
  const rect = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };

  // Ground shadow (gets smaller as slime jumps higher)
  const shW = Math.round(Math.max(6, 13 + slime.jumpY * 0.6));
  ctx.fillStyle = "rgba(20, 10, 35, 0.28)";
  ctx.fillRect(Math.round(12 - shW / 2), 22, shW, 2);

  const breathe = slime.jumpY === 0 ? Math.sin(t / 470) * 0.3 : 0;
  const w = Math.round(16 + slime.squash * 6);
  const h = Math.round(13 - slime.squash * 5 + breathe);
  const lx = Math.round(12 - w / 2);
  const ty = 22 - h + Math.round(slime.jumpY);

  // Outer dark-red chamfered border
  ctx.fillStyle = "#8f1224";
  ctx.fillRect(lx + 1, ty, w - 2, h);
  ctx.fillRect(lx, ty + 1, w, h - 2);

  // Outer translucent layer (like vanilla Slime's outer shell!)
  rect(lx + 1, ty + 1, w - 2, h - 2, "rgba(255, 95, 120, 0.75)");
  // Inner solid core (like vanilla Slime's inner cube)
  rect(lx + 3, ty + 3, w - 6, h - 4, "#ec3750");
  // Top/left face highlight, bottom face shade
  rect(lx + 3, ty + 3, w - 6, 1, "#ff8fa0");
  rect(lx + 3, ty + h - 2, w - 6, 1, "#c81e38");

  // White headband with red HC square + fluttering tails
  const hy = ty + 2;
  rect(lx + 1, hy, w - 2, 2, "#ffffff");
  rect(lx + Math.floor(w / 2) - 1, hy, 2, 2, "#ec3750");
  const wave = Math.round(Math.sin(t / 130));
  rect(lx + w, hy + wave, 3, 1, "#ffffff");
  rect(lx + w, hy + 1 - wave, 2, 1, "#dcdcdc");

  // Eyes (symmetric around the face center)
  const ey = ty + 6;
  const ex1 = Math.round(lx + 4 + slime.lookX);
  const ex2 = Math.round(lx + w - 6 + slime.lookX);
  const yy = Math.round(ey + slime.lookY);
  if (happy) {
    for (const ex of [ex1 - 1, ex2 - 1]) {
      rect(ex, yy + 1, 1, 1, "#241830");
      rect(ex + 1, yy, 1, 1, "#241830");
      rect(ex + 2, yy + 1, 1, 1, "#241830");
    }
  } else if (blinking) {
    rect(ex1 - 1, yy + 1, 3, 1, "#241830");
    rect(ex2 - 1, yy + 1, 3, 1, "#241830");
  } else {
    rect(ex1, yy, 2, 3, "#241830");
    rect(ex2, yy, 2, 3, "#241830");
    rect(ex1, yy, 1, 1, "#ffffff");
    rect(ex2, yy, 1, 1, "#ffffff");
  }

  // Blush + symmetric smile (all below the bottom eye row so nothing overlaps)
  rect(lx + 2, ey + 3, 2, 1, "#ff97ab");
  rect(lx + w - 4, ey + 3, 2, 1, "#ff97ab");
  const cxp = Math.round(lx + (w - 4) / 2 + slime.lookX * 0.4);
  const my = ty + 9;
  if (happy) {
    rect(cxp, my, 4, 3, "#5c0d1b");
    rect(cxp + 1, my + 2, 2, 1, "#ff97ab");
  } else {
    rect(cxp - 1, my, 1, 1, "#5c0d1b");
    rect(cxp + 4, my, 1, 1, "#5c0d1b");
    rect(cxp, my + 1, 4, 1, "#5c0d1b");
  }
}

const SLIME_TIPS = [
  "Everything runs in your browser. Your PDFs never touch a server!",
  "Click More Features for 56 bonus tools — 62 PDF/image tools total!",
  "Try Redact Keyword in More Features — it truly flattens redacted text!",
  "Press 1-6 for main tools, or More Features for N-up, booklet, calendars & PNG export!",
  "Press 7 to eat a Golden Apple, 8 for TNT, or 9 for Emeralds!",
  "Hover any item to see its Minecraft tooltip + item ID.",
  "Scroll your mouse wheel over the hotbar to cycle slots like Minecraft!",
  "Try the sun button up top — night mode has a moon and stars."
];
let tipIdx = 0;

mascotBtn.addEventListener("click", e => {
  e.stopPropagation();
  slime.happyUntil = performance.now() + 1500;
  jumpSlime(-6.4);
  Sfx.play("slime", 0.55);
  const r = mascotBtn.getBoundingClientRect();
  burstHearts(r.left + r.width / 2, r.top + 8, 6);
  burstChroma(r.left + r.width / 2, r.top + 20, ["#ec3750", "#ffd166", "#55ff55"], 12, 4);
  if (performance.now() - slime.lastPetXp > 1500) {
    slime.lastPetXp = performance.now();
    addXp(2);
  }
  slimeSay(SLIME_TIPS[tipIdx % SLIME_TIPS.length]);
  tipIdx++;
});

/* =========================================================================
   6. PDF ENGINE — ALL 6 TOOLS, 100% CLIENT-SIDE (pdf-lib + pdf.js)
   - pdf-lib edits PDF structure directly: merging, copying pages, rotating,
     embedding images and stamping transparent PNG signatures.
   - pdf.js renders pages to canvas for Compress (JPEG re-encoding shrinks scans).
   Nothing is uploaded — libraries and worker are served locally from vendor/.
   ========================================================================= */
function ensurePdfLib() {
  if (!window.PDFLib) throw new Error("PDF engine (pdf-lib) didn't load. Refresh the page and try again.");
  return window.PDFLib;
}

function ensurePdfJs() {
  if (!window.pdfjsLib) throw new Error("PDF renderer (pdf.js) didn't load. Refresh the page and try again.");
  // Absolute same-origin URL to our local worker file (loaded on demand via new Worker, never bundled in <script>)
  window.pdfjsLib.GlobalWorkerOptions.workerSrc =
    new URL("vendor/pdf.worker.min.js", window.location.href).href;
  return window.pdfjsLib;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

// Downloads one or more blobs with a tiny delay between files so browsers don't drop extras
async function downloadAll(items) {
  for (let i = 0; i < items.length; i++) {
    if (i > 0) await sleep(300);
    downloadBlob(items[i].blob, items[i].name);
  }
}

async function openPdfDoc(file, loadOpts) {
  const { PDFDocument } = ensurePdfLib();
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    return await PDFDocument.load(bytes, loadOpts || {});
  } catch (err) {
    if (err && err.message && /encrypted/i.test(err.message) && !(loadOpts && loadOpts.ignoreEncryption)) {
      throw new Error('Could not read "' + file.name + '" — it is password-locked. Try Remove Restrictions in More Features for owner-locked PDFs.');
    }
    throw new Error('Could not read "' + file.name + '" — it may be password-protected or damaged.');
  }
}

async function savePdfBlob(doc) {
  const bytes = await doc.save({ useObjectStreams: true });
  return new Blob([bytes], { type: "application/pdf" });
}

// Turns "1-3, 5" into 0-based page indices [0, 1, 2, 4] with friendly range errors.
// Supports backwards ranges too ("3-1" -> pages 3, 2, 1).
function parsePageSpec(spec, pageCount, label = "Pages") {
  const text = String(spec || "").trim();
  if (!text) return [];
  const out = [];
  for (const rawToken of text.split(",")) {
    const token = rawToken.trim();
    if (!token) continue;
    let a, b;
    const rangeMatch = token.match(/^(\d+)\s*-\s*(\d+)$/);
    const singleMatch = token.match(/^(\d+)$/);
    if (rangeMatch) {
      a = Number(rangeMatch[1]);
      b = Number(rangeMatch[2]);
    } else if (singleMatch) {
      a = b = Number(singleMatch[1]);
    } else {
      throw new Error(label + ': couldn\'t understand "' + token + '". Use numbers and ranges like "1-3, 5".');
    }
    const lo = Math.min(a, b), hi = Math.max(a, b);
    if (lo < 1 || hi > pageCount) {
      throw new Error(label + ": page " + (lo < 1 ? lo : hi) + " is out of range (this PDF has " +
        pageCount + " page" + (pageCount === 1 ? "" : "s") + ").");
    }
    const step = a <= b ? 1 : -1;
    for (let p = a; step > 0 ? p <= b : p >= b; p += step) out.push(p - 1);
  }
  return out;
}

function baseName(file) {
  return file.name.replace(/\.pdf$/i, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "document";
}

function fmtBytes(n) {
  if (n < 1024) return Math.round(n) + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / (1024 * 1024)).toFixed(2) + " MB";
}

function dataUrlToBytes(dataUrl) {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

/* ---------- 1) MERGE ---------- */
runners.merge = async function (files) {
  const { PDFDocument } = ensurePdfLib();
  const out = await PDFDocument.create();
  let totalPages = 0;

  for (const f of files) {
    const src = await openPdfDoc(f);
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach(p => out.addPage(p));
    totalPages += pages.length;
  }

  if (totalPages === 0) throw new Error("Those PDFs had no pages to merge.");
  downloadBlob(await savePdfBlob(out), "doodle-merged.pdf");
  return "Merged " + files.length + " PDFs (" + totalPages + " pages) -> doodle-merged.pdf";
};

/* ---------- 2) SPLIT ---------- */
runners.split = async function (files) {
  const { PDFDocument } = ensurePdfLib();
  const outFiles = [];

  if (state.splitMode === "range") {
    if (!String(state.splitRange || "").trim()) {
      throw new Error('Type pages to extract (like "1-3, 5"), or click "Split into parts".');
    }
    let extractedTotal = 0;
    for (const f of files) {
      const src = await openPdfDoc(f);
      const indices = Array.from(new Set(parsePageSpec(state.splitRange, src.getPageCount(), "Extract pages")));
      if (!indices.length) throw new Error("No pages matched that range. Try something like 1-3, 5.");
      const out = await PDFDocument.create();
      const pages = await out.copyPages(src, indices);
      pages.forEach(p => out.addPage(p));
      extractedTotal += pages.length;
      const name = files.length === 1 ? "doodle-split-pages.pdf" : baseName(f) + "-pages.pdf";
      outFiles.push({ blob: await savePdfBlob(out), name });
    }
    await downloadAll(outFiles);
    return "Split " + extractedTotal + " page(s) into " + outFiles.length + " PDF(s): " +
      outFiles.map(o => o.name).join(", ") +
      (outFiles.length > 1 ? " (click Allow if your browser asks about multiple downloads)" : "");
  }

  const per = Number(state.splitSize);
  if (!Number.isInteger(per) || per < 1) {
    throw new Error("Pages per part must be a whole number of 1 or more.");
  }
  let pagesTotal = 0;
  for (const f of files) {
    const src = await openPdfDoc(f);
    const count = src.getPageCount();
    if (count < 1) throw new Error('"' + f.name + '" has no pages to split.');
    pagesTotal += count;
    let part = 1;
    for (let start = 0; start < count; start += per) {
      const indices = [];
      for (let p = start; p < Math.min(count, start + per); p++) indices.push(p);
      const out = await PDFDocument.create();
      const pages = await out.copyPages(src, indices);
      pages.forEach(p => out.addPage(p));
      const name = files.length === 1
        ? "doodle-split-part-" + part + ".pdf"
        : baseName(f) + "-part-" + part + ".pdf";
      outFiles.push({ blob: await savePdfBlob(out), name });
      part++;
    }
  }
  await downloadAll(outFiles);
  return "Sliced " + pagesTotal + " pages into " + outFiles.length + " PDFs (" + per +
    " page(s) each). Saved to Downloads!" +
    (outFiles.length > 1 ? " If your browser asks about multiple downloads, click Allow." : "");
};

/* ---------- 3) ROTATE ---------- */
runners.rotate = async function (files) {
  const { degrees } = ensurePdfLib();
  const angle = Number(state.rotateAngle);
  if (![90, 180, 270].includes(angle)) throw new Error("Choose 90, 180 or 270 degrees first.");

  const outFiles = [];
  let pagesTouched = 0;
  for (const f of files) {
    const doc = await openPdfDoc(f);
    const total = doc.getPageCount();
    const indices = String(state.rotatePages || "").trim()
      ? Array.from(new Set(parsePageSpec(state.rotatePages, total, "Pages to rotate")))
      : doc.getPageIndices();
    if (!indices.length) throw new Error("No pages matched that page range.");

    const allPages = doc.getPages();
    for (const idx of indices) {
      const page = allPages[idx];
      const current = page.getRotation().angle || 0;
      // Add relative to the page's current rotation; wrap into 0..270 (pdf-lib wants multiples of 90)
      const next = (((current + angle) % 360) + 360) % 360;
      page.setRotation(degrees(next));
      pagesTouched++;
    }
    const name = files.length === 1 ? "doodle-rotated.pdf" : baseName(f) + "-rotated.pdf";
    outFiles.push({ blob: await savePdfBlob(doc), name });
  }
  await downloadAll(outFiles);
  return "Rotated " + pagesTouched + " page(s) by " + angle + "° -> " + outFiles.map(o => o.name).join(", ");
};

/* ---------- 4) IMAGES TO PDF ---------- */
runners.img2pdf = async function (files) {
  const { PDFDocument, rgb } = ensurePdfLib();
  const doc = await PDFDocument.create();
  const m = Number(state.imgMargin) || 0;
  let count = 0;

  for (const f of files) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const isPng = f.type === "image/png" || /\.png$/i.test(f.name);
    let img;
    try {
      img = isPng ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    } catch {
      throw new Error('Could not read image "' + f.name + '" — make sure it is a valid PNG or JPG.');
    }

    const iw = img.width, ih = img.height;
    let pw, ph;
    if (state.imgPageSize === "fit") {
      pw = iw + m * 2;
      ph = ih + m * 2;
    } else {
      const base = state.imgPageSize === "letter" ? [612, 792] : [595.28, 841.89]; // PDF points
      const landscape = iw > ih; // auto-orient page to match picture shape
      pw = landscape ? base[1] : base[0];
      ph = landscape ? base[0] : base[1];
    }

    const page = doc.addPage([pw, ph]);
    page.drawRectangle({ x: 0, y: 0, width: pw, height: ph, color: rgb(1, 1, 1) });
    const availW = Math.max(1, pw - m * 2);
    const availH = Math.max(1, ph - m * 2);
    const scale = Math.min(availW / iw, availH / ih); // aspect-preserving fit
    const w = iw * scale, h = ih * scale;
    page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
    count++;
  }

  downloadBlob(await savePdfBlob(doc), "doodle-images.pdf");
  return "Framed " + count + " image(s) into doodle-images.pdf (" + count + " page" + (count === 1 ? "" : "s") + ")!";
};

/* ---------- 5) COMPRESS ---------- */
const COMPRESS_PRESETS = {
  light:  { dpi: 150, quality: 0.82, hint: "Light: 150 DPI, 82% JPEG quality. Keeps text sharp while shrinking heavy scanned pages." },
  medium: { dpi: 110, quality: 0.65, hint: "Balanced: 110 DPI, 65% JPEG quality. Best all-round size vs readability." },
  max:    { dpi: 80,  quality: 0.45, hint: "Max squeeze: 80 DPI, 45% JPEG quality. Smallest file, slightly softer text." }
};

runners.compress = async function (files) {
  const { PDFDocument } = ensurePdfLib();
  const pdfjsLib = ensurePdfJs();
  const preset = COMPRESS_PRESETS[state.compressLevel] || COMPRESS_PRESETS.medium;

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  let beforeBytes = 0, afterBytes = 0, pageTotal = 0;
  const outFiles = [];

  for (let fi = 0; fi < files.length; fi++) {
    const f = files[fi];
    beforeBytes += f.size;
    const raw = new Uint8Array(await f.arrayBuffer());
    // pdf.js moves its input buffer into a Web Worker, so hand it a copy (.slice())
    const task = pdfjsLib.getDocument({ data: raw.slice() });
    let pdf;
    try {
      pdf = await task.promise;
    } catch {
      throw new Error('Could not render "' + f.name + '" — it may be password-protected or damaged.');
    }

    const out = await PDFDocument.create();
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const vpPoints = page.getViewport({ scale: 1 });            // page size in PDF points
      const vpRender = page.getViewport({ scale: preset.dpi / 72 }); // render size in pixels
      canvas.width = Math.max(1, Math.round(vpRender.width));
      canvas.height = Math.max(1, Math.round(vpRender.height));
      ctx.fillStyle = "#ffffff"; // JPEG has no alpha — paint white paper first!
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vpRender }).promise;
      setStatus("Squeezing " + (files.length > 1 ? "PDF " + (fi + 1) + "/" + files.length + " · " : "") +
        "page " + p + "/" + pdf.numPages + "...", "working");

      const jpg = await out.embedJpg(dataUrlToBytes(canvas.toDataURL("image/jpeg", preset.quality)));
      const outPage = out.addPage([vpPoints.width, vpPoints.height]);
      outPage.drawImage(jpg, { x: 0, y: 0, width: vpPoints.width, height: vpPoints.height });
      pageTotal++;
      page.cleanup();
    }
    await pdf.destroy();

    const blob = await savePdfBlob(out);
    afterBytes += blob.size;
    const name = files.length === 1 ? "doodle-compressed.pdf" : baseName(f) + "-compressed.pdf";
    outFiles.push({ blob, name });
  }

  await downloadAll(outFiles);
  const diffPct = beforeBytes > 0 ? Math.round((1 - afterBytes / beforeBytes) * 100) : 0;
  const sizeText = fmtBytes(beforeBytes) + " -> " + fmtBytes(afterBytes) +
    (diffPct >= 0 ? " (" + diffPct + "% smaller)" : " (" + Math.abs(diffPct) + "% larger — this PDF was already tiny)");
  return "Compressed " + files.length + " PDF(s), " + pageTotal + " pages: " + sizeText +
    ". Note: pages are now images (text no longer selectable).";
};

/* ---------- 6) DRAW SIGNATURE ---------- */
let sigSavedDataUrl = null; // remembers pad drawing if you close & reopen the modal
let sigTypedOnly = true;    // tracks whether pad holds only typed text (safe to recolor)

function drawTypedSignature(pad, text, color) {
  const ctx = pad.getContext("2d");
  ctx.clearRect(0, 0, pad.width, pad.height);
  if (!text || !text.trim()) return;
  let fontSize = 96;
  const family = 'Georgia, "Times New Roman", serif';
  ctx.font = "italic 700 " + fontSize + "px " + family;
  const measured = ctx.measureText(text.trim()).width;
  const maxW = pad.width * 0.88;
  if (measured > maxW) fontSize = Math.max(22, fontSize * (maxW / measured));
  ctx.font = "italic 700 " + fontSize + "px " + family;
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.fillText(text.trim(), pad.width * 0.06, pad.height * 0.52);
}

// Crops the transparent canvas tightly around the ink so margins don't shrink the stamp
function cropSignaturePad(pad) {
  const W = pad.width, H = pad.height;
  const data = pad.getContext("2d").getImageData(0, 0, W, H).data;
  let minX = W, minY = H, maxX = -1, maxY = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (data[(y * W + x) * 4 + 3] > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  const padPx = 6;
  minX = Math.max(0, minX - padPx);
  minY = Math.max(0, minY - padPx);
  maxX = Math.min(W - 1, maxX + padPx);
  maxY = Math.min(H - 1, maxY + padPx);
  const w = maxX - minX + 1, h = maxY - minY + 1;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d").drawImage(pad, minX, minY, w, h, 0, 0, w, h);
  return { canvas: c, w, h };
}

runners.sign = async function (files) {
  ensurePdfLib();
  const pad = $("sig-pad");
  if (!pad) throw new Error("Open the signature pad, draw or type your signature, and run again.");
  const cropped = cropSignaturePad(pad);
  if (!cropped) throw new Error("Your signature pad is empty! Draw with your mouse or type your name above first.");

  const pngBytes = dataUrlToBytes(cropped.canvas.toDataURL("image/png"));
  const outFiles = [];
  let stampedTotal = 0;

  for (const f of files) {
    const doc = await openPdfDoc(f);
    const sigImg = await doc.embedPng(pngBytes);
    const total = doc.getPageCount();
    let indices;
    if (state.sign.pageMode === "first") {
      indices = [0];
    } else if (state.sign.pageMode === "last") {
      indices = [total - 1];
    } else {
      indices = Array.from(new Set(parsePageSpec(state.sign.pageSpec, total, "Sign pages")));
      if (!indices.length) throw new Error('Type which page(s) to sign, like "1" or "1, 3".');
    }

    for (const idx of indices) {
      const page = doc.getPage(idx);
      const { width: pw, height: ph } = page.getSize();
      const drawW = pw * (state.sign.widthPct / 100);
      const drawH = drawW * (cropped.h / cropped.w);
      const m = Math.min(pw, ph) * 0.045; // page margin in points (PDF y=0 is the bottom!)
      let x = pw - drawW - m, y = m;
      switch (state.sign.pos) {
        case "bottom-left":   x = m; y = m; break;
        case "bottom-center": x = (pw - drawW) / 2; y = m; break;
        case "top-left":      x = m; y = ph - drawH - m; break;
        case "top-right":     x = pw - drawW - m; y = ph - drawH - m; break;
        case "center":        x = (pw - drawW) / 2; y = (ph - drawH) / 2; break;
        default:              x = pw - drawW - m; y = m;
      }
      page.drawImage(sigImg, { x, y, width: drawW, height: drawH });
      stampedTotal++;
    }

    const name = files.length === 1 ? "doodle-signed.pdf" : baseName(f) + "-signed.pdf";
    outFiles.push({ blob: await savePdfBlob(doc), name });
  }

  await downloadAll(outFiles);
  return "Stamped your signature on " + stampedTotal + " page(s) -> " + outFiles.map(o => o.name).join(", ");
};

/* =========================================================================
   7. UI: PILLS, CARDS, TOOLTIPS, HOTBAR, MODAL, FILE LIST
   ========================================================================= */
const cats = ["all", "organize", "convert", "edit"];

function renderPills() {
  pills.innerHTML = "";
  for (const c of cats) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "mc-btn pill" + (state.cat === c ? " active" : "");
    b.textContent = c;
    b.onclick = () => {
      state.cat = c;
      Sfx.play("click", 0.5);
      renderPills();
      renderGrid();
    };
    pills.appendChild(b);
  }
}

function renderGrid() {
  const q = state.q.toLowerCase();
  const shown = tools.filter(t =>
    (state.cat === "all" || t.cat === state.cat) &&
    (t.name + " " + t.desc).toLowerCase().includes(q)
  );
  grid.innerHTML = "";

  shown.forEach(t => {
    const slotNum = tools.indexOf(t) + 1;
    const ready = Boolean(runners[t.id]);

    const card = document.createElement("button");
    card.type = "button";
    card.className = "card";
    card.dataset.tool = t.id;
    card.dataset.cat = t.cat;

    // Real slot.png frame
    const slotBox = document.createElement("div");
    slotBox.className = "slot-box";

    const img = document.createElement("img");
    img.className = "slot-item-img";
    img.src = t.icon;
    img.alt = "";
    slotBox.appendChild(img);

    // Enchanted glint only on live (enchanted!) tools — masked to item shape
    if (ready) {
      const glint = document.createElement("div");
      glint.className = "enchant-glint";
      glint.style.webkitMaskImage = 'url("' + t.icon + '")';
      glint.style.maskImage = 'url("' + t.icon + '")';
      slotBox.appendChild(glint);
    }

    const keyNum = document.createElement("span");
    keyNum.className = "slot-key";
    keyNum.textContent = String(slotNum);
    slotBox.appendChild(keyNum);

    // Durability bar: full bright green when READY, partial amber while CRAFTING
    const dur = document.createElement("div");
    dur.className = "durability";
    const fill = document.createElement("i");
    fill.style.width = ready ? "100%" : "32%";
    fill.style.background = ready ? "#55ff55" : "#ffb02e";
    dur.appendChild(fill);
    slotBox.appendChild(dur);

    const name = document.createElement("span");
    name.className = "card-name";
    name.textContent = t.name;

    const st = document.createElement("span");
    st.className = "card-state " + (ready ? "ready" : "crafting");
    st.textContent = ready ? "READY [Enchanted]" : "CRAFTING...";

    card.append(slotBox, name, st);

    card.addEventListener("mouseenter", () => showTooltip(card, t, ready, slotNum));
    card.addEventListener("mouseleave", hideTooltip);
    card.addEventListener("focus", () => showTooltip(card, t, ready, slotNum));
    card.addEventListener("blur", hideTooltip);

    card.onclick = () => {
      hideTooltip();
      openTool(t);
    };
    grid.appendChild(card);
  });
}

/* ---------- Real Minecraft item tooltip ---------- */
function showTooltip(card, t, ready, slotNum) {
  tooltipEl.innerHTML = "";

  const title = document.createElement("div");
  title.className = "tt-title";
  title.style.color = t.rarity;
  title.textContent = t.name;

  const ench = document.createElement("div");
  ench.className = "tt-ench";
  ench.textContent = ready ? t.ench + " (Enchanted!)" : "Unfinished Enchantment";

  const lore = document.createElement("div");
  lore.className = "tt-lore";
  lore.textContent = t.desc;

  const keyLine = document.createElement("div");
  keyLine.className = "tt-key";
  const catLabel = t.catLabel || t.cat.toUpperCase();
  keyLine.textContent = (slotNum ? "Press [" + slotNum + "] or click to open" : "Click to open") + " | " + catLabel;

  const idLine = document.createElement("div");
  idLine.className = "tt-id";
  idLine.textContent = t.itemId;

  tooltipEl.append(title, ench, lore, keyLine, idLine);
  tooltipEl.hidden = false;

  const r = card.getBoundingClientRect();
  const tw = tooltipEl.offsetWidth;
  const th = tooltipEl.offsetHeight;
  let left = r.right + 12;
  if (left + tw > window.innerWidth - 12) left = r.left - tw - 12;
  left = Math.max(10, Math.min(left, window.innerWidth - tw - 12));
  let top = r.top - 6;
  const bottomLimit = Math.max(60, window.innerHeight - th - 150);
  if (top > bottomLimit) top = Math.max(10, r.top - th - 8);
  top = Math.max(10, Math.min(top, bottomLimit));
  tooltipEl.style.left = Math.round(left) + "px";
  tooltipEl.style.top = Math.round(top) + "px";
}
function hideTooltip() { tooltipEl.hidden = true; }
window.addEventListener("scroll", hideTooltip, true);

/* ---------- Hotbar (exact vanilla 182x22 texture geometry at 3x scale) ---------- */
function renderHotbar() {
  hotbarSlotsEl.innerHTML = "";
  const allIcons = tools.map(t => ({ name: t.name, icon: t.icon })).concat(bonusItems);

  allIcons.forEach((item, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "hot-slot";
    b.style.left = ((3 + i * 20) * 3) + "px"; // 9 + i*60 px
    b.title = item.name + " [" + (i + 1) + "]";
    b.setAttribute("aria-label", "Hotbar slot " + (i + 1) + ": " + item.name);

    const img = document.createElement("img");
    img.src = item.icon;
    img.alt = "";
    b.appendChild(img);

    b.addEventListener("mouseenter", () => {
      hotbarLabel.textContent = item.name;
      hotbarLabel.classList.add("show");
    });
    b.addEventListener("mouseleave", () => hotbarLabel.classList.remove("show"));

    b.addEventListener("click", e => {
      e.stopPropagation();
      activateHotbarSlot(i, true);
    });

    hotbarSlotsEl.appendChild(b);
  });
  updateHotbarSel();
}

function updateHotbarSel() {
  // Vanilla formula: selection x = (-1 + slot*20) * scale, scale = 3 -> -3 + slot*60
  hotbarSelImg.style.left = (-3 + state.selectedSlot * 60) + "px";
}

let hotLabelTimer = null;
function flashHotbarLabel(text) {
  hotbarLabel.textContent = text;
  hotbarLabel.classList.add("show");
  clearTimeout(hotLabelTimer);
  hotLabelTimer = setTimeout(() => hotbarLabel.classList.remove("show"), 1800);
}

function getHotbarItemName(i) {
  return i < tools.length ? tools[i].name : bonusItems[i - tools.length].name;
}

function activateHotbarSlot(i, openIt) {
  if (i < 0 || i >= 9) return;
  state.selectedSlot = i;
  updateHotbarSel();
  flashHotbarLabel(getHotbarItemName(i));

  if (i < 6) {
    if (openIt) openTool(tools[i], true);
    else Sfx.play("pop", 0.35);
  } else if (openIt) {
    const r = $("hotbar").getBoundingClientRect();
    const slotX = r.left + (3 + i * 20) * 3 + 24;
    const slotY = r.top + 20;
    useBonusItem(i - 6, slotX, slotY);
  }
}

// Scroll wheel over the hotbar cycles slots just like Minecraft
$("hotbar").addEventListener("wheel", e => {
  e.preventDefault();
  const dir = e.deltaY > 0 ? 1 : -1;
  const next = (state.selectedSlot + dir + 9) % 9;
  activateHotbarSlot(next, false);
}, { passive: false });

/* ---------- Bonus hotbar items (slots 7, 8, 9 — keys 7, 8, 9) ---------- */
function useBonusItem(index, x, y) {
  if (index === 0) eatGoldenApple(x, y);
  else if (index === 1) tntExplode(x, y);
  else tossEmerald(x, y);
}

// Slot 7 — Golden Apple: crunches, burps, hearts + gold sparks, +15 XP
function eatGoldenApple(x, y) {
  Sfx.play("eat", 0.6);
  Sfx.play("eat", 0.6, 260);
  Sfx.play("burp", 0.6, 650);
  burstHearts(x, y, 10);
  burstChroma(x, y, ["#ffd166", "#fff35c"], 24, 5);
  addXp(15);
  jumpSlime(-4.5);
  slime.happyUntil = performance.now() + 1200;
  const lines = [
    "Golden apple devoured! Absorption hearts activated.",
    "Crunch... burp! Notch-tier snack, +15 XP.",
    "That was a notch apple! Regenerating dignity..."
  ];
  slimeSay(lines[Math.floor(Math.random() * lines.length)]);
}

// Slot 8 — TNT: boom sound, screen shake, fire sparks + real dirt/stone block shards
function tntExplode(x, y) {
  Sfx.play("explode", 0.65);
  document.body.classList.add("shake");
  setTimeout(() => document.body.classList.remove("shake"), 400);
  burstChroma(x, y, ["#ff5500", "#ffb700", "#3a3a3a"], 50, 11);
  burstBlock(x, y, "dirt", 28);
  burstBlock(x, y, "stone", 18);
  addXp(5);
  jumpSlime(-8);
  slimeSay("MY EARS!! Why would you press 8?!");
}

// Slot 9 — Emerald: villager-style bling and +10 XP
function tossEmerald(x, y) {
  Sfx.play("orb", 0.55);
  Sfx.play("pop", 0.4, 70);
  burstChroma(x, y, ["#33d6a6", "#9ffce0", "#55ff55"], 24, 6);
  addXp(10);
  const lines = [
    "Cha-ching! +10 XP, emerald style.",
    "Emerald secured. Villagers would be jealous.",
    "Pro miner move. +10 XP added to your bar!"
  ];
  slimeSay(lines[Math.floor(Math.random() * lines.length)]);
}

// Search & keyboard shortcuts
search.addEventListener("input", () => {
  state.q = search.value;
  hideTooltip();
  renderGrid();
});

document.addEventListener("keydown", e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = document.activeElement && document.activeElement.tagName;
  const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

  if (e.key === "/" && !typing) {
    e.preventDefault();
    if (!chestModal.hidden) $("chest-search").focus();
    else if (modal.hidden) search.focus();
    return;
  }
  if (e.key === "Escape") {
    hideTooltip();
    if (!modal.hidden) { closeModal(); return; }
    if (!chestModal.hidden) { closeChest(); return; }
    // If both modals are closed and you're typing in a search box, Esc unfocuses it so 1-9 work again
    if (typing && document.activeElement) {
      document.activeElement.blur();
      return;
    }
    return;
  }
  if (!typing && modal.hidden && chestModal.hidden && /^[1-9]$/.test(e.key)) {
    e.preventDefault();
    const idx = Number(e.key) - 1;
    Sfx.play("click", 0.35);
    activateHotbarSlot(idx, true);
  }
});

/* ---------- Modal open/close & options ---------- */
function setStatus(msg, kind = "") {
  statusEl.textContent = msg;
  statusEl.className = kind;
}

// Small DOM builders for the tool option panels
function optEl(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}
function optGroup(title) {
  const g = optEl("div", "opt-group");
  if (title) g.appendChild(optEl("p", "opt-label", title));
  return g;
}
function optHint(text) { return optEl("p", "opt-hint", text); }

function optBtnRow(options, currentValue, onPick) {
  const row = optEl("div", "opt-row");
  for (const opt of options) {
    const b = optEl("button", "mc-btn" + (opt.value === currentValue ? " active" : ""), opt.label);
    b.type = "button";
    b.onclick = () => {
      Sfx.play("click", 0.5);
      onPick(opt.value);
    };
    row.appendChild(b);
  }
  return row;
}

function optField(value, placeholder, onInput, type = "text") {
  const input = optEl("input", "mc-field");
  input.type = type;
  input.value = value;
  input.placeholder = placeholder || "";
  input.addEventListener("input", () => onInput(input.value));
  return input;
}

/* ---------- Schema-driven option controls for the 56 bonus tools ----------
   Controls render ONCE per modal open and write straight into state.opts[t.id],
   so typing/sliding never rebuilds the DOM or steals focus. */
function getToolOpts(t) {
  const schema = t.opts || [];
  if (!state.opts[t.id]) state.opts[t.id] = {};
  const o = state.opts[t.id];
  const walk = list => {
    for (const s of list || []) {
      if (!s) continue;
      if (s.cols) { walk(s.cols); continue; }
      if (s.key && !(s.key in o)) o[s.key] = s.def;
    }
  };
  walk(schema);
  return o;
}

function normalizeOptChoices(s) {
  return (s.options || []).map(c => Array.isArray(c) ? { label: c[0], value: c[1] } : c);
}

function renderOptControl(t, s, o, target) {
  if (!s) return;
  if (s.type === "note") {
    target.appendChild(optHint(s.text));
    return;
  }
  if (s.cols) {
    const grid = optEl("div", "opt-two-col");
    for (const sub of s.cols) {
      const cell = optEl("div");
      if (sub.label && sub.type !== "checkbox") cell.appendChild(optEl("span", "opt-sub-label", sub.label));
      renderOptControl(t, Object.assign({}, sub, { label: sub.type === "checkbox" ? sub.label : "" }), o, cell);
      grid.appendChild(cell);
    }
    target.appendChild(grid);
    return;
  }
  if (s.type === "custom") {
    const box = optEl("div", "opt-custom");
    if (typeof s.render === "function") s.render(box, o, t, pdfApi);
    if (s.hint) box.appendChild(optHint(s.hint));
    target.appendChild(box);
    return;
  }
  if (s.type === "file") {
    const g = optGroup(s.label || "Pick a file");
    const row = optEl("div", "opt-file-row");
    const btn = optEl("button", "mc-btn", s.buttonLabel || "Choose file...");
    btn.type = "button";
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = s.accept || "image/*";
    inp.hidden = true;
    const nameEl = optEl("span", "opt-file-name", o[s.key] && o[s.key].name ? o[s.key].name : (s.placeholder || "No file chosen yet"));
    if (o[s.key] && o[s.key].name) nameEl.classList.add("has-file");
    const prev = optEl("img", "opt-file-preview");
    prev.alt = "";
    prev.hidden = true;
    let previewUrl = null;
    const showPreview = f => {
      if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
      if (f && f.type && f.type.startsWith("image/")) {
        previewUrl = URL.createObjectURL(f);
        prev.src = previewUrl;
        prev.hidden = false;
      } else {
        prev.removeAttribute("src");
        prev.hidden = true;
      }
    };
    if (o[s.key]) showPreview(o[s.key]);
    btn.onclick = () => { Sfx.play("click", 0.4); inp.click(); };
    inp.addEventListener("change", () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      o[s.key] = f;
      nameEl.textContent = f.name + " (" + fmtBytes(f.size) + ")";
      nameEl.classList.add("has-file");
      showPreview(f);
      Sfx.play("pop", 0.45);
    });
    row.append(btn, nameEl);
    g.append(row, prev, inp);
    if (s.hint) g.appendChild(optHint(s.hint));
    target.appendChild(g);
    return;
  }

  const g = optGroup(s.type === "checkbox" ? "" : (s.label || ""));
  const cur = s.key ? o[s.key] : s.def;

  if (s.type === "choice") {
    const row = optEl("div", "opt-row");
    const choices = normalizeOptChoices(s);
    const buttons = [];
    choices.forEach(c => {
      const b = optEl("button", "mc-btn" + (c.value === cur ? " active" : ""), c.label);
      b.type = "button";
      b.onclick = () => {
        o[s.key] = c.value;
        buttons.forEach(([btn, val]) => btn.classList.toggle("active", val === o[s.key]));
        Sfx.play("click", 0.5);
      };
      buttons.push([b, c.value]);
      row.appendChild(b);
    });
    g.appendChild(row);
  } else if (s.type === "select") {
    const sel = optEl("select", "mc-field mc-select");
    for (const c of normalizeOptChoices(s)) {
      const op = document.createElement("option");
      op.value = String(c.value);
      op.textContent = c.label;
      if (c.value === cur) op.selected = true;
      // Keep original typed value (number vs string) via index lookup
      sel.appendChild(op);
    }
    sel.addEventListener("change", () => {
      const list = normalizeOptChoices(s);
      const idx = sel.selectedIndex;
      if (list[idx]) o[s.key] = list[idx].value;
    });
    g.appendChild(sel);
  } else if (s.type === "range") {
    const wrap = optEl("div", "opt-range-wrap");
    const r = optEl("input", "mc-range");
    r.type = "range";
    r.min = s.min; r.max = s.max;
    if (s.step !== undefined) r.step = s.step;
    r.value = cur;
    const badge = optEl("span", "opt-range-val", String(cur) + (s.suffix || ""));
    r.addEventListener("input", () => {
      const v = Number(r.value);
      o[s.key] = v;
      badge.textContent = String(v) + (s.suffix || "");
    });
    wrap.append(r, badge);
    g.appendChild(wrap);
  } else if (s.type === "color") {
    const row = optEl("div", "opt-color-row");
    const inp = optEl("input", "opt-color");
    inp.type = "color";
    inp.value = cur || "#000000";
    const hex = optEl("span", "opt-color-hex", String(cur || "#000000").toUpperCase());
    inp.addEventListener("input", () => {
      o[s.key] = inp.value;
      hex.textContent = inp.value.toUpperCase();
    });
    row.append(inp, hex);
    g.appendChild(row);
  } else if (s.type === "checkbox") {
    const lab = optEl("label", "opt-check-label");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = Boolean(cur);
    cb.addEventListener("change", () => { o[s.key] = cb.checked; });
    lab.append(cb, optEl("span", "", s.label || ""));
    g.appendChild(lab);
  } else if (s.type === "textarea") {
    const ta = optEl("textarea", "mc-field");
    ta.rows = s.rows || 3;
    ta.value = cur == null ? "" : String(cur);
    ta.placeholder = s.placeholder || "";
    ta.addEventListener("input", () => { o[s.key] = ta.value; });
    g.appendChild(ta);
  } else if (s.type === "number") {
    const inp = optField(cur == null ? "" : cur, s.placeholder || "", v => {
      o[s.key] = v === "" ? "" : Number(v);
    }, "number");
    if (s.min !== undefined) inp.min = s.min;
    if (s.max !== undefined) inp.max = s.max;
    if (s.step !== undefined) inp.step = s.step;
    g.appendChild(inp);
  } else {
    // text
    g.appendChild(optField(cur == null ? "" : cur, s.placeholder || "", v => { o[s.key] = v; }, s.inputType || "text"));
  }

  if (s.hint) g.appendChild(optHint(s.hint));
  target.appendChild(g);
}

function renderExtraOptions(t) {
  optionsEl.innerHTML = "";
  const o = getToolOpts(t);
  for (const s of t.opts || []) renderOptControl(t, s, o, optionsEl);
}

function renderOptionsForTool(t) {
  optionsEl.innerHTML = "";
  if (!t) return;
  if (t.opts) { renderExtraOptions(t); return; }

  if (t.id === "merge") {
    const g = optGroup("Merge order = file list order above");
    g.appendChild(optHint("Use the ↑ ↓ arrows next to each PDF to set which comes first. Every page from PDF 1 comes first, then PDF 2, and so on."));
    optionsEl.appendChild(g);
  }

  if (t.id === "rotate") {
    const g1 = optGroup("Rotate clockwise by:");
    g1.appendChild(optBtnRow(
      [{ label: "90 deg", value: 90 }, { label: "180 deg", value: 180 }, { label: "270 deg", value: 270 }],
      state.rotateAngle,
      v => { state.rotateAngle = v; renderOptionsForTool(t); }
    ));
    const g2 = optGroup("Which pages? (blank = all pages)");
    g2.appendChild(optField(state.rotatePages, "All pages — or type e.g. 1-3, 6", v => { state.rotatePages = v; }));
    g2.appendChild(optHint('Example: "1-3, 6" rotates only pages 1, 2, 3 and 6. Angle adds to each page\'s current rotation (so already-sideways pages keep spinning instead of resetting).'));
    optionsEl.append(g1, g2);
  }

  if (t.id === "split") {
    const g1 = optGroup("Split mode:");
    g1.appendChild(optBtnRow(
      [{ label: "Extract pages", value: "range" }, { label: "Split into parts", value: "size" }],
      state.splitMode,
      v => { state.splitMode = v; renderOptionsForTool(t); }
    ));
    optionsEl.appendChild(g1);

    if (state.splitMode === "range") {
      const g2 = optGroup("Pages to extract:");
      g2.appendChild(optField(state.splitRange, "e.g. 1-3, 5", v => { state.splitRange = v; }));
      g2.appendChild(optHint('Pulls just those pages into a new PDF in the exact order you type them — "4,1-2" even reorders pages! With multiple PDFs, each gets its own output file.'));
      optionsEl.appendChild(g2);
    } else {
      const g2 = optGroup("Pages per output file:");
      g2.appendChild(optField(state.splitSize, "2", v => { state.splitSize = v === "" ? "" : Number(v); }, "number"));
      g2.appendChild(optHint("Saves separate PDFs of N pages each (10 pages with 3 per part -> 4 files of 3, 3, 3 and 1 pages). If your browser asks to allow multiple downloads, click Allow."));
      optionsEl.appendChild(g2);
    }
  }

  if (t.id === "img2pdf") {
    const g1 = optGroup("Page size (auto-landscape for wide pictures):");
    g1.appendChild(optBtnRow(
      [{ label: "A4", value: "a4" }, { label: "US Letter", value: "letter" }, { label: "Fit to image", value: "fit" }],
      state.imgPageSize,
      v => { state.imgPageSize = v; renderOptionsForTool(t); }
    ));
    const g2 = optGroup("Margin around picture:");
    g2.appendChild(optBtnRow(
      [{ label: "None", value: 0 }, { label: "Normal", value: 24 }, { label: "Wide", value: 48 }],
      state.imgMargin,
      v => { state.imgMargin = v; renderOptionsForTool(t); }
    ));
    g2.appendChild(optHint("All your images pack into ONE PDF in list order — use ↑ ↓ above to reorder pages. Pictures are centered and never stretched or cropped."));
    optionsEl.append(g1, g2);
  }

  if (t.id === "compress") {
    const preset = COMPRESS_PRESETS[state.compressLevel] || COMPRESS_PRESETS.medium;
    const g = optGroup("Compression level:");
    g.appendChild(optBtnRow(
      [{ label: "Light", value: "light" }, { label: "Balanced", value: "medium" }, { label: "Max squeeze", value: "max" }],
      state.compressLevel,
      v => { state.compressLevel = v; renderOptionsForTool(t); }
    ));
    g.appendChild(optHint(preset.hint));
    g.appendChild(optHint("Honest trade-off: Compress rebuilds pages as JPEG pictures so scanned PDFs shrink massively. Pages become images (text no longer selectable)."));
    optionsEl.appendChild(g);
  }

  if (t.id === "sign") renderSignOptions();
}

// Signature studio: persistent transparent canvas + ink colors + page/position/size controls
function renderSignOptions() {
  const gPad = optGroup("Draw or type your signature:");
  const pad = optEl("canvas", "sig-pad");
  pad.id = "sig-pad";
  pad.width = 640;
  pad.height = 200;
  const ctx = pad.getContext("2d", { willReadFrequently: true });

  if (state.sign.text.trim()) {
    drawTypedSignature(pad, state.sign.text, state.sign.color);
  } else if (sigSavedDataUrl) {
    const img = new Image();
    img.onload = () => ctx.drawImage(img, 0, 0);
    img.src = sigSavedDataUrl;
  }

  let drawing = false, lx = 0, ly = 0;
  const posOf = e => {
    const r = pad.getBoundingClientRect();
    return [(e.clientX - r.left) * (pad.width / r.width), (e.clientY - r.top) * (pad.height / r.height)];
  };
  pad.addEventListener("pointerdown", e => {
    e.preventDefault();
    e.stopPropagation();
    try { pad.setPointerCapture(e.pointerId); } catch {}
    drawing = true;
    sigTypedOnly = false;
    [lx, ly] = posOf(e);
    ctx.fillStyle = state.sign.color;
    ctx.beginPath();
    ctx.arc(lx, ly, 2.6, 0, Math.PI * 2);
    ctx.fill();
  });
  pad.addEventListener("pointermove", e => {
    if (!drawing) return;
    e.preventDefault();
    const [x, y] = posOf(e);
    ctx.strokeStyle = state.sign.color;
    ctx.lineWidth = 4.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(x, y);
    ctx.stroke();
    lx = x; ly = y;
  });
  const endDraw = e => {
    if (!drawing) return;
    drawing = false;
    sigSavedDataUrl = pad.toDataURL("image/png");
    try { pad.releasePointerCapture(e.pointerId); } catch {}
  };
  pad.addEventListener("pointerup", endDraw);
  pad.addEventListener("pointercancel", endDraw);

  const textRow = optEl("div", "opt-row");
  textRow.style.marginTop = "10px";
  const nameInput = optField(state.sign.text, "Or type your name here...", () => {});
  nameInput.style.flex = "1 1 200px";
  nameInput.addEventListener("input", () => {
    state.sign.text = nameInput.value;
    sigTypedOnly = true;
    sigSavedDataUrl = null;
    drawTypedSignature(pad, state.sign.text, state.sign.color);
  });
  const clearBtn = optEl("button", "mc-btn", "Clear");
  clearBtn.type = "button";
  clearBtn.onclick = () => {
    state.sign.text = "";
    nameInput.value = "";
    sigTypedOnly = true;
    sigSavedDataUrl = null;
    ctx.clearRect(0, 0, pad.width, pad.height);
    Sfx.play("dig", 0.45);
  };
  textRow.append(nameInput, clearBtn);

  const colors = [
    { label: "Blue ink", value: "#1d4ed8" },
    { label: "Black ink", value: "#151515" },
    { label: "Red ink", value: "#b91c1c" }
  ];
  const colorRow = optEl("div", "opt-row");
  colorRow.style.marginTop = "8px";
  for (const c of colors) {
    const b = optEl("button", "mc-btn" + (state.sign.color === c.value ? " active" : ""));
    b.type = "button";
    const sw = document.createElement("i");
    sw.style.background = c.value;
    b.append(sw, document.createTextNode(c.label));
    b.onclick = () => {
      state.sign.color = c.value;
      colorRow.querySelectorAll(".mc-btn").forEach(x => x.classList.remove("active"));
      b.classList.add("active");
      if (state.sign.text.trim() && sigTypedOnly) {
        drawTypedSignature(pad, state.sign.text, state.sign.color);
      }
      Sfx.play("click", 0.45);
    };
    colorRow.appendChild(b);
  }

  gPad.append(pad, textRow, colorRow);
  gPad.appendChild(optHint("Draw with mouse/finger or type a name above. Stamped onto your PDF with a transparent background so the paper shows through!"));

  // Page target group — toggled in place so drawing on the pad is never wiped
  const gPage = optGroup("Which page(s)?");
  const customRow = optEl("div", "opt-row");
  customRow.style.marginTop = "8px";
  customRow.style.display = state.sign.pageMode === "custom" ? "flex" : "none";
  const pageInput = optField(state.sign.pageSpec, "e.g. 1 or 1, 3-4", v => { state.sign.pageSpec = v; });
  customRow.appendChild(pageInput);
  const pageModes = [
    { label: "Last page", value: "last" },
    { label: "First page", value: "first" },
    { label: "Specific pages", value: "custom" }
  ];
  const modeBtns = optBtnRow(pageModes, state.sign.pageMode, v => {
    state.sign.pageMode = v;
    const idx = pageModes.findIndex(o => o.value === v);
    modeBtns.querySelectorAll(".mc-btn").forEach((el, i) => el.classList.toggle("active", i === idx));
    customRow.style.display = v === "custom" ? "flex" : "none";
    if (v === "custom") pageInput.focus();
  });
  gPage.append(modeBtns, customRow);

  // Position group
  const gPos = optGroup("Stamp position on page:");
  const posOpts = [
    { label: "Bottom right", value: "bottom-right" },
    { label: "Bottom left", value: "bottom-left" },
    { label: "Bottom center", value: "bottom-center" },
    { label: "Top right", value: "top-right" },
    { label: "Top left", value: "top-left" },
    { label: "Center", value: "center" }
  ];
  const posBtns = optBtnRow(posOpts, state.sign.pos, v => {
    state.sign.pos = v;
    const idx = posOpts.findIndex(o => o.value === v);
    posBtns.querySelectorAll(".mc-btn").forEach((el, i) => el.classList.toggle("active", i === idx));
  });
  gPos.appendChild(posBtns);

  // Size slider
  const gSize = optGroup("Signature size: " + state.sign.widthPct + "% of page width");
  const sizeLabel = gSize.querySelector(".opt-label");
  const sizeRow = optEl("div", "opt-row");
  const range = optEl("input", "mc-range");
  range.type = "range";
  range.min = "12";
  range.max = "55";
  range.step = "1";
  range.value = String(state.sign.widthPct);
  range.addEventListener("input", () => {
    state.sign.widthPct = Number(range.value);
    sizeLabel.textContent = "Signature size: " + state.sign.widthPct + "% of page width";
  });
  sizeRow.appendChild(range);
  gSize.appendChild(sizeRow);

  optionsEl.append(gPad, gPage, gPos, gSize);
}

const DZ_SUBS = {
  merge: "PDF files only | minimum 2 files | ↑ ↓ arrows set merge order",
  split: "PDF file(s) | choose page ranges or part size below",
  rotate: "PDF file(s) | choose angle and optional page range below",
  img2pdf: "PNG / JPG images | packs many images into one PDF",
  compress: "PDF file(s) | choose compression level below",
  sign: "PDF file | draw or type your signature below"
};

function showReport(text) {
  reportBox.textContent = String(text || "");
  reportBox.hidden = !text;
}
function hideReport() { reportBox.textContent = ""; reportBox.hidden = true; }

function syncModalOpenClass() {
  const anyOpen = !modal.hidden || !chestModal.hidden;
  document.body.classList.toggle("modal-open", anyOpen);
  if (anyOpen) hideTooltip();
}

function defaultAcceptHint(t) {
  if (!t.accept) return "Stays 100% on your device — 0 uploads";
  if (t.accept === ".pdf") return "PDF file(s) only | processed locally, never uploaded";
  if (t.accept.includes("image")) return "Image files (PNG, JPG, WebP...) | processed locally";
  return t.acceptLabel ? t.acceptLabel + " | processed locally" : "Files stay 100% on your device — 0 uploads";
}

function acceptLabelFor(t) {
  if (t.acceptLabel) return t.acceptLabel;
  if (t.accept === ".pdf") return "PDF files";
  if (t.accept && t.accept.includes("image")) return "image files";
  return "matching files";
}

function openTool(t, fromHotbar = false, fromChestFlag = false) {
  hideTooltip();
  const oldPad = $("sig-pad");
  if (oldPad) sigSavedDataUrl = oldPad.toDataURL("image/png");
  // Remember files you already dropped into the previously open tool
  if (state.current) state.filesByTool[state.current.id] = state.files.slice();

  if (!chestModal.hidden) {
    chestModal.hidden = true;
  }

  state.current = t;
  state.fromChest = Boolean(fromChestFlag);
  state.files = (state.filesByTool[t.id] || []).slice();
  const mainIdx = tools.indexOf(t);
  if (mainIdx >= 0) {
    state.selectedSlot = mainIdx;
    updateHotbarSel();
  }
  flashHotbarLabel(t.name);

  $("modal-title").textContent = t.name;
  $("modal-desc").textContent = t.desc;
  $("dz-icon").src = t.icon;
  $("dz-main").textContent = t.dzMain || "Drop files here or click to browse";
  fileInput.accept = t.accept || "*/*";
  fileInput.multiple = toolAllowsMulti(t);
  fileInput.value = "";
  runBtn.textContent = t.runLabel || "Run tool";
  backChestBtn.hidden = !state.fromChest;
  hideReport();

  const dzEl = $("dropzone");
  dzEl.hidden = t.min === 0; // generators need zero input files -> no dropzone clutter!
  $("dz-sub").textContent = DZ_SUBS[t.id] || t.dz || defaultAcceptHint(t);

  if (t.min === 0) {
    setStatus("READY [Enchanted]! No files needed — customize below and press " + (t.runLabel || "Run tool") + ".", "ok");
  } else if (state.files.length) {
    setStatus("Restored " + state.files.length + " file(s) you added earlier. Press " + (t.runLabel || "Run tool") + " when ready!", "ok");
  } else if (t.id === "merge") {
    setStatus("READY [Enchanted]! Add at least 2 PDFs and press Run tool.", "ok");
  } else if (t.id === "sign") {
    setStatus("READY [Enchanted]! Add PDF(s) and draw or type your signature below.", "ok");
  } else if (t.id === "img2pdf") {
    setStatus("READY [Enchanted]! Add PNG/JPG images and press Run tool.", "ok");
  } else if (t.min > 1) {
    setStatus("READY [Enchanted]! Add at least " + t.min + " files and press " + (t.runLabel || "Run tool") + ".", "ok");
  } else {
    setStatus("READY [Enchanted]! Pick your file(s) and press " + (t.runLabel || "Run tool") + ".", "ok");
  }

  renderOptionsForTool(t);
  renderFiles();
  modal.hidden = false;
  const box = modal.querySelector(".modal-box");
  if (box) box.scrollTop = 0;
  syncModalOpenClass();
  Sfx.play(fromHotbar ? "pop" : "click", 0.5);
}

function closeModal() {
  if (modal.hidden) return;
  const pad = $("sig-pad");
  if (pad) sigSavedDataUrl = pad.toDataURL("image/png");
  if (state.current) state.filesByTool[state.current.id] = state.files.slice();
  modal.hidden = true;
  state.current = null;
  optionsEl.innerHTML = "";
  hideReport();
  hideTooltip();
  syncModalOpenClass();
  Sfx.play("click", 0.4);
}

$("modal-close").onclick = closeModal;
modal.addEventListener("click", e => { if (e.target === modal) closeModal(); });

/* =========================================================================
   MORE FEATURES — 56 EXTRA TOOLS + CREATIVE INVENTORY CHEST
   Tools & runners live in js/extra-tools.js (window.DOODLE_EXTRA). Hotbar 1-6
   stays bound to the 6 core `tools` above; chest tools open the same modal.
   ========================================================================= */
const extraTools = (window.DOODLE_EXTRA && Array.isArray(window.DOODLE_EXTRA.tools))
  ? window.DOODLE_EXTRA.tools
  : [];

// Shared helper API handed to every extra-tool runner: fn(files, opts, api, tool)
const pdfApi = {
  ensurePdfLib,
  ensurePdfJs,
  sleep,
  downloadBlob,
  downloadAll,
  openPdfDoc,
  savePdfBlob,
  parsePageSpec,
  baseName,
  fmtBytes,
  dataUrlToBytes,
  setStatus,
  showReport,
  openTool,
  openChest: () => openChest(),
  getFiles: () => state.files.slice(),
  zipFiles: window.DOODLE_EXTRA && window.DOODLE_EXTRA.zipFiles ? window.DOODLE_EXTRA.zipFiles : null,
  // Resolve a page spec: blank = every page (0-based indices)
  resolvePages(spec, pageCount) {
    const s = String(spec == null ? "" : spec).trim();
    if (!s) return Array.from({ length: pageCount }, (_, i) => i);
    return parsePageSpec(s, pageCount);
  },
  // Load raw bytes with pdf-lib
  async loadPdfBytes(bytes, loadOpts) {
    const PL = ensurePdfLib();
    return PL.PDFDocument.load(bytes, loadOpts || {});
  }
};

if (window.DOODLE_EXTRA && window.DOODLE_EXTRA.runners) {
  for (const t of extraTools) {
    const fn = window.DOODLE_EXTRA.runners[t.id];
    if (typeof fn === "function") {
      runners[t.id] = files => fn(files, getToolOpts(t), pdfApi, t);
    }
  }
}

state.chestCat = "all";
state.chestQ = "";
const CHEST_CATS = [
  { id: "all", label: "All", icon: MC + "blocks/enchanting_table_top.png" },
  { id: "organize", label: "Organize", icon: MC + "blocks/shulker_box.png" },
  { id: "convert", label: "Convert", icon: MC + "blocks/furnace_front.png" },
  { id: "edit", label: "Edit & Stamp", icon: MC + "items/feather.png" },
  { id: "forms", label: "Forms & Meta", icon: MC + "items/name_tag.png" },
  { id: "craft", label: "Paper Craft", icon: MC + "items/paper.png" },
  { id: "puzzle", label: "Puzzles", icon: MC + "blocks/note_block.png" }
];
const CHEST_CAT_LABELS = {
  organize: "Organize Pages", convert: "Convert", edit: "Edit & Stamp",
  forms: "Forms & Metadata", craft: "Paper Craft", puzzle: "Puzzles & Fun"
};

function openChest() {
  if (!modal.hidden) closeModal();
  chestModal.hidden = false;
  renderChestTabs();
  renderChestGrid();
  syncModalOpenClass();
  Sfx.play("pop", 0.5);
  const cs = $("chest-search");
  cs.value = state.chestQ;
  if (window.matchMedia && window.matchMedia("(pointer: fine)").matches) {
    setTimeout(() => { if (!chestModal.hidden) cs.focus(); }, 30);
  }
}

function closeChest() {
  if (chestModal.hidden) return;
  chestModal.hidden = true;
  hideTooltip();
  syncModalOpenClass();
  Sfx.play("click", 0.4);
}

function renderChestTabs() {
  const wrap = $("chest-tabs");
  wrap.innerHTML = "";
  for (const c of CHEST_CATS) {
    const count = c.id === "all" ? extraTools.length : extraTools.filter(t => t.cat === c.id).length;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "mc-btn chest-tab" + (state.chestCat === c.id ? " active" : "");
    b.dataset.cat = c.id;
    const im = document.createElement("img");
    im.src = c.icon;
    im.alt = "";
    b.append(im, document.createTextNode(c.label + " (" + count + ")"));
    b.onclick = () => {
      state.chestCat = c.id;
      Sfx.play("click", 0.5);
      renderChestTabs();
      renderChestGrid();
      const sc = chestModal.querySelector(".chest-scroll");
      if (sc) sc.scrollTop = 0;
    };
    wrap.appendChild(b);
  }
}

function renderChestGrid() {
  const box = $("chest-grid");
  box.innerHTML = "";
  const q = state.chestQ.trim().toLowerCase();
  const shown = extraTools.filter(t => {
    const catOk = state.chestCat === "all" || t.cat === state.chestCat;
    if (!catOk) return false;
    if (!q) return true;
    const hay = (t.name + " " + t.desc + " " + (t.keywords || "") + " " + (t.catLabel || t.cat)).toLowerCase();
    return q.split(/\s+/).every(word => hay.includes(word));
  });

  shown.forEach(t => {
    t.catLabel = t.catLabel || CHEST_CAT_LABELS[t.cat] || t.cat.toUpperCase();
    const ready = Boolean(runners[t.id]);
    const card = document.createElement("button");
    card.type = "button";
    card.className = "card card-extra";
    card.dataset.tool = t.id;
    card.dataset.cat = t.cat;

    const slotBox = document.createElement("div");
    slotBox.className = "slot-box";
    const img = document.createElement("img");
    img.className = "slot-item-img";
    img.src = t.icon;
    img.alt = "";
    img.loading = "lazy";
    slotBox.appendChild(img);

    if (ready) {
      const glint = document.createElement("div");
      glint.className = "enchant-glint";
      glint.style.webkitMaskImage = 'url("' + t.icon + '")';
      glint.style.maskImage = 'url("' + t.icon + '")';
      slotBox.appendChild(glint);
    }

    const dur = document.createElement("div");
    dur.className = "durability";
    const fill = document.createElement("i");
    fill.style.width = ready ? "100%" : "32%";
    fill.style.background = ready ? "#55ff55" : "#ffb02e";
    dur.appendChild(fill);
    slotBox.appendChild(dur);

    const name = document.createElement("span");
    name.className = "card-name";
    name.textContent = t.name;
    const st = document.createElement("span");
    st.className = "card-state " + (ready ? "ready" : "crafting");
    st.textContent = ready ? "READY [Enchanted]" : "CRAFTING...";

    card.append(slotBox, name, st);
    card.addEventListener("mouseenter", () => showTooltip(card, t, ready, 0));
    card.addEventListener("mouseleave", hideTooltip);
    card.addEventListener("focus", () => showTooltip(card, t, ready, 0));
    card.addEventListener("blur", hideTooltip);
    card.onclick = () => {
      hideTooltip();
      openTool(t, false, true);
    };
    box.appendChild(card);
  });

  if (!shown.length) {
    const empty = document.createElement("div");
    empty.className = "chest-empty";
    empty.textContent = 'No bonus tools match "' + state.chestQ.trim() + '" here. Try another keyword or switch to the All tab!';
    box.appendChild(empty);
  }

  const catObj = CHEST_CATS.find(c => c.id === state.chestCat);
  $("chest-count").textContent = "Showing " + shown.length + " of " + extraTools.length + " bonus tools" +
    (state.chestCat !== "all" && catObj ? " in " + catObj.label : "") + " — all enchanted & client-side";
}

$("more-btn").addEventListener("click", openChest);
$("more-banner-btn").addEventListener("click", openChest);
$("chest-close").onclick = closeChest;
chestModal.addEventListener("click", e => { if (e.target === chestModal) closeChest(); });
$("chest-search").addEventListener("input", e => {
  state.chestQ = e.target.value;
  hideTooltip();
  renderChestGrid();
});
backChestBtn.addEventListener("click", () => {
  closeModal();
  openChest();
});

/* ---------- File handling (filter types, reorder, remove) ---------- */
function isAccepted(file, accept) {
  if (!accept) return true;
  const name = file.name.toLowerCase();
  return accept.split(",").some(raw => {
    const p = raw.trim().toLowerCase();
    if (p.startsWith(".")) return name.endsWith(p);
    if (p.endsWith("/*")) return (file.type || "").startsWith(p.slice(0, -1));
    if (file.type === p) return true;
    if (p === "image/png") return name.endsWith(".png");
    if (p === "image/jpeg") return name.endsWith(".jpg") || name.endsWith(".jpeg");
    return false;
  });
}

function addFiles(fileListLike) {
  const t = state.current;
  if (!t) return;
  const incoming = Array.from(fileListLike || []);
  const ok = incoming.filter(f => isAccepted(f, t.accept));
  const skipped = incoming.length - ok.length;

  const multi = toolAllowsMulti(t);
  if (multi) {
    for (const f of ok) {
      // Avoid adding the exact same file twice (same name + size + timestamp)
      if (!state.files.some(ex => ex.name === f.name && ex.size === f.size && ex.lastModified === f.lastModified)) {
        state.files.push(f);
      }
    }
  } else if (ok.length) {
    state.files = [ok[0]];
  }

  Sfx.play("pop", 0.5);
  if (skipped > 0) {
    setStatus("Skipped " + skipped + " file(s): this tool needs " + acceptLabelFor(t) + ".", "warn");
  } else if (state.files.length && runners[t.id]) {
    setStatus("Added " + state.files.length + " file(s). Press " + (t.runLabel || "Run tool") + " when ready!", "ok");
  }
  renderFiles();
}

function renderFiles() {
  fileList.innerHTML = "";
  const t = state.current;
  const multi = toolAllowsMulti(t);

  state.files.forEach((f, i) => {
    const li = document.createElement("li");

    const iconBox = document.createElement("div");
    iconBox.className = "f-slot";
    const im = document.createElement("img");
    im.src = (f.type && f.type.startsWith("image/")) ? MC + "items/painting.png" : (t && t.icon ? t.icon : MC + "items/paper.png");
    im.alt = "";
    iconBox.appendChild(im);

    const meta = document.createElement("div");
    meta.className = "f-meta";
    const nm = document.createElement("span");
    nm.className = "f-name";
    nm.textContent = (multi ? (i + 1) + ". " : "") + f.name;
    nm.title = f.name;
    const sz = document.createElement("span");
    sz.className = "f-size";
    sz.textContent = (f.size / 1024).toFixed(1) + " KB";
    meta.append(nm, sz);

    const actions = document.createElement("div");
    actions.className = "f-actions";

    if (multi) {
      const up = document.createElement("button");
      up.type = "button";
      up.className = "mc-btn f-btn";
      up.textContent = "↑";
      up.title = "Move earlier in list";
      up.disabled = i === 0 || state.busy;
      up.onclick = () => {
        [state.files[i - 1], state.files[i]] = [state.files[i], state.files[i - 1]];
        Sfx.play("click", 0.4);
        renderFiles();
      };

      const down = document.createElement("button");
      down.type = "button";
      down.className = "mc-btn f-btn";
      down.textContent = "↓";
      down.title = "Move later in list";
      down.disabled = i === state.files.length - 1 || state.busy;
      down.onclick = () => {
        [state.files[i + 1], state.files[i]] = [state.files[i], state.files[i + 1]];
        Sfx.play("click", 0.4);
        renderFiles();
      };
      actions.append(up, down);
    }

    const del = document.createElement("button");
    del.type = "button";
    del.className = "mc-btn f-btn";
    del.textContent = "✕";
    del.title = "Remove file";
    del.disabled = state.busy;
    del.onclick = () => {
      state.files.splice(i, 1);
      Sfx.play("dig", 0.4);
      renderFiles();
    };
    actions.appendChild(del);

    li.append(iconBox, meta, actions);
    fileList.appendChild(li);
  });

  runBtn.disabled = state.busy || !t || state.files.length < (t.min || 0);
  clearFilesBtn.hidden = state.files.length === 0;
}

clearFilesBtn.onclick = () => {
  if (state.busy) return;
  state.files = [];
  if (state.current) state.filesByTool[state.current.id] = [];
  Sfx.play("dig", 0.4);
  setStatus("Cleared file list. Add fresh files above (or press Run for generators).", "");
  renderFiles();
};

fileInput.addEventListener("change", () => {
  addFiles(fileInput.files);
  fileInput.value = "";
});

const dz = $("dropzone");
dz.addEventListener("dragover", e => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; dz.classList.add("over"); });
dz.addEventListener("dragenter", e => { e.preventDefault(); dz.classList.add("over"); });
dz.addEventListener("dragleave", e => { if (!dz.contains(e.relatedTarget)) dz.classList.remove("over"); });
dz.addEventListener("drop", e => {
  e.preventDefault();
  dz.classList.remove("over");
  if (state.current) addFiles(e.dataTransfer.files);
});
window.addEventListener("dragover", e => e.preventDefault());
window.addEventListener("drop", e => e.preventDefault());

function celebrate() {
  const w = window.innerWidth, h = window.innerHeight;
  burstChroma(w / 2, h * 0.38, CHROMA, 46, 9);
  burstChroma(w / 2 - 190, h * 0.42, CHROMA, 24, 6);
  burstChroma(w / 2 + 190, h * 0.42, CHROMA, 24, 6);
  jumpSlime(-7);
  slime.happyUntil = performance.now() + 2200;
}

// Run button — calls the real PDF runner for the open tool
runBtn.onclick = async () => {
  const t = state.current;
  if (!t || state.busy || state.files.length < t.min) return;

  const runner = runners[t.id];
  if (!runner) {
    Sfx.play("anvil", 0.45);
    setStatus("Error: this tool's PDF engine didn't load. Refresh the page.", "err");
    return;
  }

  state.busy = true;
  renderFiles();
  setStatus("Crafting " + t.name + "... crunching bytes locally (0 uploads).", "working");
  Sfx.play("click", 0.5);

  try {
    const msg = await runner(state.files.slice());
    setStatus(msg || "Done!", "ok");
    Sfx.play("challenge", 0.55);
    celebrate();
    addXp(25);
    showToast(t.name + " complete - 0 uploads!", "Advancement Made!", false, t.icon);
    slimeSay("NAILED IT! " + t.name + " finished locally. +25 XP!");
    // If runner produced a report box below the fold, make sure user notices it
    if (!reportBox.hidden) reportBox.scrollIntoView({ block: "nearest", behavior: "smooth" });
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    setStatus("Error: " + message, "err");
    Sfx.play("anvil", 0.45);
    slimeSay("Oof — anvil sound means an error! Read the red text above.");
  } finally {
    state.busy = false;
    renderFiles();
  }
};

// Click particles: buttons get sparks, clicking bare world breaks real dirt/grass blocks!
document.addEventListener("pointerdown", e => {
  const target = e.target;
  if (target.closest(".mascot") || target.closest(".xp-orb")) return;

  if (target.closest(".card, .mc-btn, .logo, #splash, .mc-close")) {
    burstChroma(e.clientX, e.clientY, ["#ffffff", "#ffd166", "#ec3750"], 6, 2.8);
  } else if (!target.closest("input, label, #file-list, .modal-box, .site-header, .gui-header, .bar, .footer-bar, .mc-hud")) {
    const nearGround = e.clientY > window.innerHeight - 280;
    burstBlock(e.clientX, e.clientY, nearGround ? "grass_side" : "dirt", 12);
    Sfx.play("dig", 0.3);
  }
}, true);

/* =========================================================================
   MAIN ANIMATION LOOP — splash pulse, slime, particles, FPS counter
   ========================================================================= */
let lastFrame = performance.now();
let fpsFrames = 0, fpsLast = performance.now();

function loop(t) {
  const dt = Math.min(50, t - lastFrame);
  lastFrame = t;

  drawParticles(dt);
  drawSlime(t, dt);

  fpsFrames++;
  if (t - fpsLast >= 1000) {
    $("fps").textContent = String(Math.round(fpsFrames * 1000 / (t - fpsLast)));
    fpsFrames = 0;
    fpsLast = t;
  }
  requestAnimationFrame(loop);
}

/* =========================================================================
   INIT
   ========================================================================= */
Sfx.init();
renderPills();
renderGrid();
renderHotbar();
buildTape();
buildStars();
updateXpUi();
updateSkyBtn();
updateSfxBtn();
loadBlockTextures().then(drawTerrain);

function updateHudScale() {
  // Keep exact 3x pixel scale whenever 546px fits comfortably; shrink proportionally on narrow phones
  const s = Math.min(1, (window.innerWidth - 20) / 546);
  document.documentElement.style.setProperty("--hud-scale", s.toFixed(4));
}
updateHudScale();

let resizeTimer = null;
window.addEventListener("resize", () => {
  updateHudScale();
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(drawTerrain, 100);
});

requestAnimationFrame(loop);

setTimeout(() => {
  showToast("Welcome to the crafting table!", "Advancement Made!", false, MC + "items/chain.png");
}, 900);

setTimeout(() => {
  const totalCount = tools.length + extraTools.length;
  flashHotbarLabel(tools.length + " main tools + " + extraTools.length + " in More Features!");
  slimeSay("Yo! " + totalCount + " tools enchanted & live. Press 1-6, or click More Features for " + extraTools.length + " bonus tools!");
}, 2000);

