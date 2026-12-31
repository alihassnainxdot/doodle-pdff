/* =========================================================================
   doodle-pdf — Minecraft Edition
   =========================================================================
   HOW TO READ THIS FILE (top to bottom):
   1. Tool catalog + real item textures      (lines ~10-80)
   2. Sound engine (real Minecraft .ogg)     (search "const Sfx")
   3. Particle engine (block shards/hearts)  (search "const fxCanvas")
   4. World: clouds, stars, block terrain    (search "function drawTerrain")
   5. Doodle Slime mascot                   (search "const slimeCanvas")
   6. Merge tool (already live!)            (search "runners.merge")
   7. UI: cards, tooltips, hotbar, modal    (search "function renderGrid")
   8. YOUR TURN: 3 TODOs for you to type!   (bottom of the file)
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
    desc: "Cut page ranges out of a PDF like shears cutting wool.",
    accept: ".pdf",
    icon: MC + "items/shears.png",
    rarity: "#55ffff",
    ench: "Sharpness IV",
    itemId: "doodle:split_pdf"
  },
  {
    id: "rotate", name: "Rotate PDF", cat: "organize", min: 1,
    desc: "Spin every page by 90, 180 or 270 degrees, then save a new PDF.",
    accept: ".pdf",
    icon: MC + "items/compass.png",
    rarity: "#ffff55",
    ench: "Efficiency III",
    itemId: "doodle:rotate_pdf"
  },
  {
    id: "img2pdf", name: "Images to PDF", cat: "convert", min: 1,
    desc: "Frame PNG or JPG pictures into pages of a PDF document.",
    accept: "image/png,image/jpeg",
    icon: MC + "items/painting.png",
    rarity: "#ffff55",
    ench: "Power II",
    itemId: "doodle:image_to_pdf"
  },
  {
    id: "compress", name: "Compress PDF", cat: "convert", min: 1,
    desc: "Push a PDF through a piston to shrink its file size.",
    accept: ".pdf",
    icon: MC + "blocks/piston_side.png",
    rarity: "#55ffff",
    ench: "Punch III",
    itemId: "doodle:compress_pdf"
  },
  {
    id: "sign", name: "Draw signature", cat: "edit", min: 1,
    desc: "Write your signature with a book and quill and stamp it onto a page.",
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
  rotateAngle: 90,     // used by Rotate (and your TODO #3!)
  xp: Number(loadVal("dpdf_xp", "0")) || 0
};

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

function slimeSay(text) {
  while (chatEl.children.length >= 3) chatEl.removeChild(chatEl.firstChild);
  const d = document.createElement("div");
  d.className = "chat-msg";
  const u = document.createElement("span");
  u.className = "chat-user";
  u.textContent = "<DoodleSlime> ";
  d.append(u, document.createTextNode(text));
  chatEl.appendChild(d);
  setTimeout(() => d.remove(), 8100);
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
    ["items/chain.png", "MERGE PDFS IS LIVE", true],
    ["blocks/tnt_side.png", "ZERO UPLOADS, ZERO SERVERS", false],
    ["items/emerald.png", "CLICK XP ORBS FOR LEVELS", true],
    ["blocks/diamond_ore.png", "PUNCH TREES, MERGE PDFS", false],
    ["items/golden_apple.png", "SLOTS 7-9 ARE FOR YOU TO CODE!", true]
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
  "Type TODO #1-3 for XP!"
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

function drawSlime(t, dt) {
  const step = Math.min(3, dt / 16.67);
  const r = mascotBtn.getBoundingClientRect();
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
  "Hover any item to see its Minecraft tooltip + item ID.",
  "Press 1-6 to open tools, or scroll your mouse wheel over the hotbar!",
  "Catch floating green XP orbs for levels (and the levelup.ogg sound)!",
  "Open js/app.js and find 'YOUR TURN' to write Golden Apple, TNT and Rotate!",
  "Click the yellow splash text to reroll it like Minecraft's title screen!",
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
   6. MERGE TOOL — REAL PDF LOGIC (already working! Uses pdf-lib)
   ========================================================================= */
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

runners.merge = async function (files) {
  if (!window.PDFLib) throw new Error("pdf-lib didn't load. Check your internet and refresh the page.");
  const { PDFDocument } = window.PDFLib;
  const out = await PDFDocument.create();
  let totalPages = 0;

  for (const f of files) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    let src;
    try {
      src = await PDFDocument.load(bytes);
    } catch {
      throw new Error('Could not read "' + f.name + '" — it may be password-protected or damaged.');
    }
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach(p => out.addPage(p));
    totalPages += pages.length;
  }

  if (totalPages === 0) throw new Error("Those PDFs had no pages to merge.");
  const merged = await out.save();
  downloadBlob(new Blob([merged], { type: "application/pdf" }), "doodle-merged.pdf");
  return "Merged " + files.length + " PDFs (" + totalPages + " pages) -> doodle-merged.pdf";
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
  keyLine.textContent = "Press [" + slotNum + "] or click to open | " + t.cat.toUpperCase();

  const idLine = document.createElement("div");
  idLine.className = "tt-id";
  idLine.textContent = t.itemId;

  tooltipEl.append(title, ench, lore, keyLine, idLine);
  tooltipEl.hidden = false;

  const r = card.getBoundingClientRect();
  const tw = tooltipEl.offsetWidth;
  const th = tooltipEl.offsetHeight;
  let left = r.right + 12;
  if (left + tw > window.innerWidth - 10) left = r.left - tw - 12;
  if (left < 8) left = Math.min(Math.max(8, r.left), window.innerWidth - tw - 8);
  let top = r.top - 6;
  top = Math.max(10, Math.min(top, window.innerHeight - th - 135));
  tooltipEl.style.left = left + "px";
  tooltipEl.style.top = top + "px";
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

/* ---------- Bonus hotbar items (slots 7, 8, 9) ----------
   Slot 9 (Emerald) is a WORKING EXAMPLE so you can see how these functions look.
   Slots 7 (Golden Apple) and 8 (TNT) call YOUR functions at the bottom of this file!
   Once you write eatGoldenApple / tntExplode and save, they start working instantly!
*/
function useBonusItem(index, x, y) {
  if (index === 0) {
    if (typeof eatGoldenApple === "function") {
      eatGoldenApple(x, y);
    } else {
      Sfx.play("pop", 0.35);
      slimeSay("Golden Apple has no recipe yet! Open js/app.js and write TODO #1.");
    }
  } else if (index === 1) {
    if (typeof tntExplode === "function") {
      tntExplode(x, y);
    } else {
      Sfx.play("click", 0.4);
      slimeSay("TNT needs a fuse! Write TODO #2 (tntExplode) in js/app.js to blow stuff up.");
    }
  } else {
    tossEmerald(x, y);
  }
}

// EXAMPLE (written for you): Slot 9 Emerald — read this to see how your TODOs can work!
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
  const typing = tag === "INPUT" || tag === "TEXTAREA";

  if (e.key === "/" && !typing) {
    e.preventDefault();
    search.focus();
    return;
  }
  if (e.key === "Escape") {
    hideTooltip();
    closeModal();
    return;
  }
  if (!typing && modal.hidden && /^[1-9]$/.test(e.key)) {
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

function renderOptionsForTool(t) {
  optionsEl.innerHTML = "";
  if (t.id === "rotate") {
    // Already wired up for your TODO #3! Sets state.rotateAngle = 90 / 180 / 270.
    const label = document.createElement("p");
    label.className = "opt-label";
    label.textContent = "Rotate all pages clockwise by:";

    const row = document.createElement("div");
    row.className = "opt-row";
    for (const angle of [90, 180, 270]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "mc-btn" + (state.rotateAngle === angle ? " active" : "");
      b.textContent = angle + " deg";
      b.onclick = () => {
        state.rotateAngle = angle;
        Sfx.play("click", 0.5);
        renderOptionsForTool(t);
      };
      row.appendChild(b);
    }
    optionsEl.append(label, row);
  }
}

function openTool(t, fromHotbar = false) {
  hideTooltip();
  state.current = t;
  state.files = [];
  state.selectedSlot = tools.indexOf(t);
  updateHotbarSel();
  flashHotbarLabel(t.name);

  $("modal-title").textContent = t.name;
  $("modal-desc").textContent = t.desc;
  $("dz-icon").src = t.icon;
  fileInput.accept = t.accept;
  fileInput.multiple = t.min > 1 || t.id === "img2pdf";
  fileInput.value = "";

  const dzSub = $("dz-sub");
  if (runners[t.id]) {
    if (t.id === "merge") {
      dzSub.textContent = "PDF files only | minimum 2 files | click arrows below to reorder pages";
      setStatus("READY! Add at least 2 PDFs and press Run tool.", "ok");
    } else {
      dzSub.textContent = "PDF file | stays 100% on your device";
      setStatus("READY! Pick your file and press Run tool.", "ok");
    }
  } else {
    dzSub.textContent = (t.id === "img2pdf" ? "PNG or JPG images" : "PDF files") + " | never uploaded to any server";
    if (t.id === "rotate") {
      setStatus("Still crafting... Want to make it live yourself? Write TODO #3 in js/app.js!", "warn");
    } else {
      setStatus("Still crafting this tool's PDF engine. Merge PDFs (slot 1) is live right now!", "warn");
    }
  }

  renderOptionsForTool(t);
  renderFiles();
  modal.hidden = false;
  Sfx.play(fromHotbar ? "pop" : "click", 0.5);
}

function closeModal() {
  if (modal.hidden) return;
  modal.hidden = true;
  state.current = null;
  renderGrid(); // refresh READY badges in case you just wrote a runner!
  Sfx.play("click", 0.4);
}

$("modal-close").onclick = closeModal;
modal.addEventListener("click", e => { if (e.target === modal) closeModal(); });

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

  const multi = t.min > 1 || t.id === "img2pdf";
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
    setStatus("Skipped " + skipped + " file(s): this tool needs " + (t.id === "img2pdf" ? "PNG/JPG images" : "PDF files") + ".", "warn");
  } else if (state.files.length && runners[t.id]) {
    setStatus("Added " + state.files.length + " file(s). Press Run tool when ready!", "ok");
  }
  renderFiles();
}

function renderFiles() {
  fileList.innerHTML = "";
  const t = state.current;
  const multi = t && (t.min > 1 || t.id === "img2pdf");

  state.files.forEach((f, i) => {
    const li = document.createElement("li");

    const iconBox = document.createElement("div");
    iconBox.className = "f-slot";
    const im = document.createElement("img");
    im.src = t && t.id === "img2pdf" ? t.icon : MC + "items/paper.png";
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
      up.title = "Move earlier (merge order)";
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
      down.title = "Move later (merge order)";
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

  runBtn.disabled = state.busy || !t || state.files.length < t.min;
}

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

// Run button — checks runners[t.id] LIVE every click
runBtn.onclick = async () => {
  const t = state.current;
  if (!t || state.busy || state.files.length < t.min) return;

  const runner = runners[t.id];
  if (!runner) {
    Sfx.play("click", 0.5);
    setStatus("Still crafting! Merge PDFs (press 1) is live — or build this tool yourself via the TODOs in js/app.js.", "warn");
    slimeSay(t.id === "rotate" ? "You can code Rotate yourself! See TODO #3 in js/app.js." : "That recipe is still cooking! Try Merge PDFs (press 1).");
    return;
  }

  state.busy = true;
  renderFiles();
  setStatus("Crafting... crunching bytes in your browser (0 uploads).", "working");
  Sfx.play("click", 0.5);

  try {
    const msg = await runner(state.files.slice());
    setStatus(msg || "Done!", "ok");
    Sfx.play("challenge", 0.55);
    celebrate();
    addXp(25);
    showToast(t.name + " complete - 0 uploads!", "Advancement Made!", false, t.icon);
    slimeSay("NAILED IT! " + t.name + " finished locally. +25 XP!");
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

  // Vanilla-style sinusoidal splash pulse + -20deg tilt
  const pulse = 1.06 + Math.sin(t / 130) * 0.07;
  splashBtn.style.transform = "rotate(-20deg) scale(" + pulse.toFixed(3) + ")";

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
  flashHotbarLabel("Merge PDFs is enchanted & ready — press 1!");
  slimeSay("Yo! I use real Minecraft .ogg sounds now. Press 1 for Merge, or pet me!");
}, 2000);


/* =========================================================================
   ========================================================================
   =======================  YOUR TURN, BRO!  ===============================
   ========================================================================
   Write these 3 pieces YOURSELF in VS Code. Do NOT paste — TYPE them line by
   line so Hackatime counts them 1x and you actually learn how they work!

   GOLDEN RULES:
   - Keep VS Code opened on the doodle-pdff folder so Hackatime logs to doodle-pdf.
   - Press Ctrl+S often to save (Live Server / refresh will update the site).
   - If you get an error, open browser DevTools (F12 -> Console) and read it!
   - Commit in GitHub Desktop after EACH thing you finish!
     e.g. "add golden apple effect", "add tnt explosion", "wire up rotate pdf".
   =========================================================================


   -------------------------------------------------------------------------
   REFERENCE EXAMPLE (scroll up to see "function tossEmerald(x, y)"):
   It shows you how to:
     - play sounds:      Sfx.play("orb", 0.55);
     - spawn particles:  burstChroma(x, y, ["#33d6a6", "#ffffff"], 20, 6);
                         burstHearts(x, y, 8);
                         burstBlock(x, y, "grass_side", 20);
     - give XP:          addXp(15);
     - make slime talk:  slimeSay("Your message here!");
   -------------------------------------------------------------------------


   >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
   TODO #1 — GOLDEN APPLE (Hotbar slot 7 / key 7)
   >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
   Write a function called:  eatGoldenApple(x, y)
   What it should do when someone clicks the Golden Apple:
     1. Play the eating sound 2 times in a row, then a burp:
          Sfx.play("eat", 0.6);
          Sfx.play("eat", 0.6, 260);   // 3rd argument = milliseconds delay!
          Sfx.play("burp", 0.6, 650);
     2. Burst hearts and golden particles at (x, y) using burstHearts and burstChroma.
          Tip: gold colors are "#ffd166" and "#fff35c".
     3. Give the player 15 XP with addXp(15).
     4. Call slimeSay(...) with a funny message about eating a golden apple.

   Write your function right under this line (between the arrows):
   >>>>> YOUR TODO #1 CODE BELOW >>>>>



   <<<<< END OF TODO #1 <<<<<



   >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
   TODO #2 — TNT EXPLOSION (Hotbar slot 8 / key 8)
   >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
   Write a function called:  tntExplode(x, y)
   What it should do:
     1. Play the explosion sound:   Sfx.play("explode", 0.65);
     2. Shake the screen using our CSS class (we already wrote .shake in style.css!):
          document.body.classList.add("shake");
          setTimeout(() => document.body.classList.remove("shake"), 400);
     3. Spawn THREE big bursts at (x, y):
          - burstChroma(x, y, ["#ff5500", "#ffb700", "#3a3a3a"], 50, 11);  (fire + smoke colors)
          - burstBlock(x, y, "dirt", 28);   (real flying dirt chunks!)
          - burstBlock(x, y, "stone", 18);  (real flying stone chunks!)
     4. Give 5 XP and make Doodle Slime say something dramatic (like "MY EARS!!").

   Write your function right under this line (between the arrows):
   >>>>> YOUR TODO #2 CODE BELOW >>>>>



   <<<<< END OF TODO #2 <<<<<



   >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
   TODO #3 — ROTATE PDF (makes Rotate PDF go from CRAFTING -> READY!)
   >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
   The UI is ALREADY DONE for you:
     - User picks 1 PDF -> arrives in "files" (an Array of File objects, use files[0])
     - User clicks 90 / 180 / 270 deg -> saved in state.rotateAngle (a number!)
     - When runners.rotate exists, our site automatically:
         * flips Rotate's card badge to READY and lights its enchanted glint!
         * calls your function when they press "Run tool"
     - "files[0].arrayBuffer()" reads the file's raw bytes (await it!)
     - downloadBlob(blob, "filename.pdf") downloads the result locally (already written above)

   Exact skeleton to TYPE (fill in each ___ step by following the hints):
     runners.rotate = async function (files) {
       const { PDFDocument, degrees } = window.PDFLib;

       // STEP A: read the first file into bytes (Uint8Array) and load it into pdf-lib:
       //   const bytes = new Uint8Array(await files[0].arrayBuffer());
       //   const doc = await PDFDocument.load(bytes);

       // STEP B: loop over doc.getPages() and rotate EVERY page relative to its current angle:
       //   Hint: page.getRotation().angle gives the current angle in degrees (a number).
       //   Call:  page.setRotation(degrees( page.getRotation().angle + state.rotateAngle ));
       //   Write it with a for...of loop:
       //   for (const page of doc.getPages()) { ... }

       // STEP C: save the modified PDF and trigger the download:
       //   const outBytes = await doc.save();
       //   downloadBlob(new Blob([outBytes], { type: "application/pdf" }), "doodle-rotated.pdf");

       // STEP D: return a success message string that shows in #status:
       //   return "Rotated " + doc.getPageCount() + " pages by " + state.rotateAngle + " deg!";
     };

   Write your function right under this line (between the arrows):
   >>>>> YOUR TODO #3 CODE BELOW >>>>>



   <<<<< END OF TODO #3 <<<<<
*/
