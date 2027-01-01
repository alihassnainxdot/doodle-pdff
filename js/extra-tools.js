/* =========================================================================
   doodle-pdf — 56 Extra Enchanted Tools (100% client-side, 0 uploads)
   Exposes window.DOODLE_EXTRA = { tools, runners, zipFiles }
   Loaded via <script defer> BEFORE js/app.js.
   ========================================================================= */
(function () {
  "use strict";

  const MC = "assets/mc/";
  const EXTRA_TOOLS = [];
  const EXTRA_RUNNERS = {};

  function addTool(def, fn) {
    def.itemId = def.itemId || ("doodle:" + def.id.replace(/-/g, "_"));
    def.rarity = def.rarity || "#55ffff";
    def.ench = def.ench || "Efficiency III";
    if (typeof def.multi !== "boolean") def.multi = false;
    EXTRA_TOOLS.push(def);
    EXTRA_RUNNERS[def.id] = fn;
  }

  /* ---------- Common PDF / Geometry / Color Helpers ---------- */
  const PAGE_SIZES = {
    a4: [595.28, 841.89],
    letter: [612, 792],
    legal: [612, 1008],
    a3: [841.89, 1190.55],
    a5: [419.53, 595.28],
    square: [612, 612]
  };

  function getPageSize(key, orient) {
    const base = PAGE_SIZES[key] || PAGE_SIZES.a4;
    let w = base[0], h = base[1];
    if (orient === "landscape" && w < h) { const t = w; w = h; h = t; }
    else if (orient === "portrait" && w > h) { const t = w; w = h; h = t; }
    return [w, h];
  }

  function hexToRgb(PL, hex) {
    const s = String(hex || "#000000").replace("#", "").trim();
    const full = s.length === 3 ? s.split("").map(c => c + c).join("") : s.padEnd(6, "0").slice(0, 6);
    const n = parseInt(full, 16) || 0;
    return PL.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  }

  function hexToBytesRgb(hex) {
    const s = String(hex || "#000000").replace("#", "").trim();
    const full = s.length === 3 ? s.split("").map(c => c + c).join("") : s.padEnd(6, "0").slice(0, 6);
    const n = parseInt(full, 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  // Keep text safe for pdf-lib StandardFonts (WinAnsi encoding)
  function winAnsiSafe(str) {
    return String(str == null ? "" : str)
      .replace(/\r\n/g, "\n").replace(/\r/g, "\n")
      .replace(/\t/g, "  ")
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013]/g, "-")
      .replace(/[\u2026]/g, "...")
      .replace(/[\u2610\u2611\u2612]/g, "[ ]")
      .replace(/[\u2713\u2714]/g, "v")
      .replace(/[\u2717\u2718]/g, "x")
      .replace(/[\u2190]/g, "<-").replace(/[\u2192]/g, "->")
      .replace(/[\u2191]/g, "^").replace(/[\u2193]/g, "v")
      .replace(/[^\x0A\x20-\x7E\xA0-\xFF\u2014\u2022\u20AC]/g, "?");
  }

  function wrapText(text, font, size, maxWidth) {
    const safe = winAnsiSafe(text);
    const lines = [];
    for (const para of safe.split("\n")) {
      if (!para.trim()) { lines.push(""); continue; }
      const words = para.split(/\s+/);
      let line = "";
      for (const word of words) {
        const test = line ? line + " " + word : word;
        if (font.widthOfTextAtSize(test, size) <= maxWidth) {
          line = test;
        } else {
          if (line) lines.push(line);
          if (font.widthOfTextAtSize(word, size) <= maxWidth) {
            line = word;
          } else {
            // Hard-break super-long word
            let chunk = "";
            for (const ch of word) {
              if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth && chunk) {
                lines.push(chunk); chunk = ch;
              } else chunk += ch;
            }
            line = chunk;
          }
        }
      }
      if (line) lines.push(line);
    }
    return lines;
  }

  function ensureStream(page) {
    try { page.getContentStream(); } catch { /* ignore if page already has stream */ }
    return page;
  }

  function getVisualSize(page) {
    const sz = page.getSize();
    const rot = (((page.getRotation ? page.getRotation().angle : 0) % 360) + 360) % 360;
    return (rot === 90 || rot === 270) ? { width: sz.height, height: sz.width, rot } : { width: sz.width, height: sz.height, rot };
  }

  // Exact rotation-aware Form XObject placement (fixes pdf-lib embedPages ignoring /Rotate)
  function placeEmbedded(page, PL, ep, dx, dy, dw, dh, opts) {
    opts = opts || {};
    const bb = (ep.embedder && ep.embedder.boundingBox) || { left: 0, bottom: 0, right: ep.width, top: ep.height };
    const mx = opts.mx !== undefined ? opts.mx : bb.left;
    const my = opts.my !== undefined ? opts.my : bb.bottom;
    const r = (((opts.rot || 0) % 360) + 360) % 360;
    const W = ep.width, H = ep.height;
    let a = 1, b = 0, c = 0, d = 1, e = -mx, f = -my, vw = W, vh = H;
    if (r === 90) { a = 0; b = -1; c = 1; d = 0; e = -my; f = W + mx; vw = H; vh = W; }
    else if (r === 180) { a = -1; b = 0; c = 0; d = -1; e = W + mx; f = H + my; vw = W; vh = H; }
    else if (r === 270) { a = 0; b = 1; c = -1; d = 0; e = H + my; f = -mx; vw = H; vh = W; }

    let sx, sy;
    if (opts.mode === "scale") { sx = sy = opts.scale || 1; }
    else if (opts.stretch) { sx = dw / vw; sy = dh / vh; }
    else { sx = sy = Math.min(dw / vw, dh / vh); }

    const rw = vw * sx, rh = vh * sy;
    const ah = opts.alignH || "center", av = opts.alignV || "middle";
    const offX = ah === "left" ? 0 : ah === "right" ? (dw - rw) : (dw - rw) / 2;
    const offY = av === "top" ? (dh - rh) : av === "bottom" ? 0 : (dh - rh) / 2;
    const destX0 = dx + offX, destY0 = dy + offY;

    const A = sx * a, B = sy * b, C = sx * c, D = sy * d;
    const E = destX0 + sx * e, F = destY0 + sy * f;

    const xobjName = page.node.newXObject("XObject", ep.ref);
    const ops = [PL.pushGraphicsState()];
    if ((opts.opacity !== undefined && opts.opacity < 1) || opts.blendMode) {
      const gs = { Type: "ExtGState" };
      if (opts.opacity !== undefined) { gs.ca = opts.opacity; gs.CA = opts.opacity; }
      if (opts.blendMode) gs.BM = opts.blendMode;
      const gsRef = page.doc.context.register(page.doc.context.obj(gs));
      const gsName = page.node.newExtGState("GS", gsRef);
      ops.push(PL.PDFOperator.of("gs", [gsName]));
    }
    ops.push(PL.concatTransformationMatrix(A, B, C, D, E, F), PL.drawObject(xobjName), PL.popGraphicsState());
    page.pushOperators.apply(page, ops);
    return { x: destX0, y: destY0, width: rw, height: rh };
  }

  function normRot(deg) {
    return (((Math.round(deg || 0) % 360) + 360) % 360);
  }

  // Convert visual rectangle (top-left origin? No, bottom-left visual coords vx, vy, vw, vh) -> PDF user space
  function visualToUserPoint(page, vx, vy) {
    const mb = page.getMediaBox();
    const rot = normRot(page.getRotation ? page.getRotation().angle : 0);
    const W = mb.width, H = mb.height;
    if (rot === 90) return { x: mb.x + (W - vy), y: mb.y + vx };
    if (rot === 180) return { x: mb.x + (W - vx), y: mb.y + (H - vy) };
    if (rot === 270) return { x: mb.x + vy, y: mb.y + (H - vx) };
    return { x: mb.x + vx, y: mb.y + vy };
  }

  // Convert normalized [0..1] top-left canvas coordinates -> unrotated PDF page coords
  function normCanvasToPdf(page, nx, ny) {
    const mb = page.getMediaBox();
    const rot = normRot(page.getRotation ? page.getRotation().angle : 0);
    const W = mb.width, H = mb.height;
    if (rot === 90) return { x: mb.x + ny * W, y: mb.y + nx * H };
    if (rot === 180) return { x: mb.x + (1 - nx) * W, y: mb.y + ny * H };
    if (rot === 270) return { x: mb.x + (1 - ny) * W, y: mb.y + (1 - nx) * H };
    return { x: mb.x + nx * W, y: mb.y + (1 - ny) * H };
  }

  function todayStr() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  /* ---------- Pure-JS Uncompressed ZIP Writer (STORE + CRC32 + UTF-8) ---------- */
  const CRC_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    CRC_TABLE[i] = c >>> 0;
  }
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function dosDateTime(d) {
    d = d || new Date();
    const time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() >> 1) & 31);
    const date = (((Math.max(1980, d.getFullYear()) - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
    return { time, date };
  }
  function zipFiles(entries) {
    // entries: [{ name: string, data: Uint8Array }]
    const enc = new TextEncoder();
    const dt = dosDateTime();
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    for (const ent of entries) {
      const nameBytes = enc.encode(ent.name);
      const data = ent.data instanceof Uint8Array ? ent.data : new Uint8Array(ent.data);
      const crc = crc32(data);

      const lh = new Uint8Array(30 + nameBytes.length);
      const ldv = new DataView(lh.buffer);
      ldv.setUint32(0, 0x04034b50, true);
      ldv.setUint16(4, 20, true);
      ldv.setUint16(6, 0x0800, true); // UTF-8
      ldv.setUint16(8, 0, true); // STORE
      ldv.setUint16(10, dt.time, true);
      ldv.setUint16(12, dt.date, true);
      ldv.setUint32(14, crc, true);
      ldv.setUint32(18, data.length, true);
      ldv.setUint32(22, data.length, true);
      ldv.setUint16(26, nameBytes.length, true);
      ldv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);
      localParts.push(lh, data);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cdv = new DataView(ch.buffer);
      cdv.setUint32(0, 0x02014b50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(8, 0x0800, true);
      cdv.setUint16(10, 0, true);
      cdv.setUint16(12, dt.time, true);
      cdv.setUint16(14, dt.date, true);
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, data.length, true);
      cdv.setUint32(24, data.length, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint16(30, 0, true);
      cdv.setUint16(32, 0, true);
      cdv.setUint16(34, 0, true);
      cdv.setUint16(36, 0, true);
      cdv.setUint32(38, 0, true);
      cdv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      centralParts.push(ch);

      offset += lh.length + data.length;
    }
    const cdSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new Uint8Array(22);
    const edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(4, 0, true);
    edv.setUint16(6, 0, true);
    edv.setUint16(8, entries.length, true);
    edv.setUint16(10, entries.length, true);
    edv.setUint32(12, cdSize, true);
    edv.setUint32(16, offset, true);
    edv.setUint16(20, 0, true);
    return new Blob([].concat(localParts, centralParts, [eocd]), { type: "application/zip" });
  }

  /* ---------- Canvas / PDF.js Helpers ---------- */
  async function loadPdfJsDoc(api, file) {
    const pdfjsLib = api.ensurePdfJs();
    const raw = new Uint8Array(await file.arrayBuffer());
    return await pdfjsLib.getDocument({ data: raw.slice() }).promise;
  }

  async function renderPageCanvas(pdfDoc, pageNum, scale, bg) {
    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext("2d");
    if (bg !== null) {
      ctx.fillStyle = bg || "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    await page.render({ canvasContext: ctx, viewport }).promise;
    return { canvas, viewport, page };
  }

  function canvasToBlob(canvas, mime, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(b => b ? resolve(b) : reject(new Error("Could not encode image.")), mime, quality);
    });
  }

  async function canvasToBytes(canvas, mime, quality) {
    const blob = await canvasToBlob(canvas, mime, quality);
    return { bytes: new Uint8Array(await blob.arrayBuffer()), blob, mime: blob.type || mime };
  }

  async function fileToImage(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function embedAnyImage(doc, file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = (file.type || "").toLowerCase();
    const nm = (file.name || "").toLowerCase();
    if (type === "image/png" || nm.endsWith(".png")) return await doc.embedPng(bytes);
    if (type === "image/jpeg" || nm.endsWith(".jpg") || nm.endsWith(".jpeg")) return await doc.embedJpg(bytes);
    // Fallback: decode via canvas -> PNG (supports WebP, GIF, BMP, SVG)
    const img = await fileToImage(file);
    const cv = document.createElement("canvas");
    cv.width = img.naturalWidth || img.width;
    cv.height = img.naturalHeight || img.height;
    cv.getContext("2d").drawImage(img, 0, 0);
    const png = await canvasToBytes(cv, "image/png");
    return await doc.embedPng(png.bytes);
  }

  /* ---------- Embedded Files Helper ---------- */
  async function canvasToPngBytes(canvas) {
    const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
    if (!blob) throw new Error("Could not encode PNG.");
    return new Uint8Array(await blob.arrayBuffer());
  }

  async function extractEmbeddedFiles(doc, PL) {
    const { PDFName, PDFDict, PDFArray } = PL;
    const names = doc.catalog.get(PDFName.of("Names"));
    if (!names) return [];
    const namesDict = doc.context.lookup(names, PDFDict);
    const efRef = namesDict.get(PDFName.of("EmbeddedFiles"));
    if (!efRef) return [];
    const efRoot = doc.context.lookup(efRef, PDFDict);

    const out = [];
    const walkTree = async node => {
      if (!node || !(node instanceof PDFDict)) return;
      const arrRef = node.get(PDFName.of("Names"));
      if (arrRef) {
        const arr = doc.context.lookup(arrRef, PDFArray);
        for (let i = 0; i + 1 < arr.size(); i += 2) {
          const nameObj = doc.context.lookup(arr.get(i));
          const fsDict = doc.context.lookup(arr.get(i + 1), PDFDict);
          const displayName = (fsDict.get(PDFName.of("UF")) && doc.context.lookup(fsDict.get(PDFName.of("UF"))).decodeText)
            ? doc.context.lookup(fsDict.get(PDFName.of("UF"))).decodeText()
            : (fsDict.get(PDFName.of("F")) && doc.context.lookup(fsDict.get(PDFName.of("F"))).decodeText)
              ? doc.context.lookup(fsDict.get(PDFName.of("F"))).decodeText()
              : (nameObj && nameObj.decodeText ? nameObj.decodeText() : ("attachment-" + (out.length + 1)));
          const ef = fsDict.get(PDFName.of("EF")) ? doc.context.lookup(fsDict.get(PDFName.of("EF")), PDFDict) : null;
          if (!ef) continue;
          const streamRef = ef.get(PDFName.of("UF")) || ef.get(PDFName.of("F"));
          if (!streamRef) continue;
          const stream = doc.context.lookup(streamRef);
          if (!stream) continue;
          let bytes = new Uint8Array(0);
          try {
            bytes = PL.decodePDFRawStream(stream).decode();
          } catch {
            const filter = stream.dict && stream.dict.get(PDFName.of("Filter"));
            if (filter && String(filter) === "/FlateDecode" && typeof DecompressionStream !== "undefined") {
              const ds = new DecompressionStream("deflate");
              const w = ds.writable.getWriter();
              w.write(stream.contents); w.close();
              bytes = new Uint8Array(await new Response(ds.readable).arrayBuffer());
            } else if (stream.contents) {
              bytes = stream.contents.slice();
            }
          }
          const mime = stream.dict && stream.dict.get(PDFName.of("Subtype"))
            ? String(stream.dict.get(PDFName.of("Subtype"))).replace(/^\//, "").replace(/#2F/gi, "/")
            : "application/octet-stream";
          out.push({ name: displayName, data: bytes, mime });
        }
      }
      const kidsRef = node.get(PDFName.of("Kids"));
      if (kidsRef) {
        const kids = doc.context.lookup(kidsRef, PDFArray);
        for (let i = 0; i < kids.size(); i++) await walkTree(doc.context.lookup(kids.get(i), PDFDict));
      }
    };
    await walkTree(efRoot);
    return out;
  }

  /* ---------- Pure-JS MD5 + RC4 for Owner-Password PDF Unlock ---------- */
  const MD5_S = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
  const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296));
  const PDF_PAD = new Uint8Array([0x28,0xbf,0x4e,0x5e,0x4e,0x75,0x8a,0x41,0x64,0x00,0x4e,0x56,0xff,0xfa,0x01,0x08,0x2e,0x2e,0x00,0xb6,0xd0,0x68,0x3e,0x80,0x2f,0x0c,0xa9,0xfe,0x64,0x53,0x69,0x7a]);
  function concatU8() {
    let n = 0; for (let i = 0; i < arguments.length; i++) n += arguments[i].length;
    const out = new Uint8Array(n); let o = 0;
    for (let i = 0; i < arguments.length; i++) { out.set(arguments[i], o); o += arguments[i].length; }
    return out;
  }
  function md5Bytes(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const len = bytes.length, tot = (((len + 8) >> 6) + 1) * 64;
    const buf = new Uint8Array(tot); buf.set(bytes); buf[len] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(tot - 8, (len * 8) >>> 0, true);
    dv.setUint32(tot - 4, Math.floor((len * 8) / 4294967296), true);
    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    const M = new Uint32Array(16);
    for (let off = 0; off < tot; off += 64) {
      for (let i = 0; i < 16; i++) M[i] = dv.getUint32(off + i * 4, true);
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * i) % 16; }
        F = (F + A + MD5_K[i] + M[g]) | 0;
        A = D; D = C; C = B;
        B = (B + ((F << MD5_S[i]) | (F >>> (32 - MD5_S[i])))) | 0;
      }
      a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
    }
    const out = new Uint8Array(16), odv = new DataView(out.buffer);
    odv.setUint32(0, a0 >>> 0, true); odv.setUint32(4, b0 >>> 0, true);
    odv.setUint32(8, c0 >>> 0, true); odv.setUint32(12, d0 >>> 0, true);
    return out;
  }
  function rc4Bytes(key, data) {
    const S = new Uint8Array(256);
    for (let i = 0; i < 256; i++) S[i] = i;
    let j = 0;
    for (let i = 0; i < 256; i++) { j = (j + S[i] + key[i % key.length]) & 255; const t = S[i]; S[i] = S[j]; S[j] = t; }
    const out = new Uint8Array(data.length); let i = 0; j = 0;
    for (let k = 0; k < data.length; k++) {
      i = (i + 1) & 255; j = (j + S[i]) & 255; const t = S[i]; S[i] = S[j]; S[j] = t;
      out[k] = data[k] ^ S[(S[i] + S[j]) & 255];
    }
    return out;
  }
  function rc4ObjKey(fileKey, num, gen) {
    const extra = new Uint8Array([num & 255, (num >> 8) & 255, (num >> 16) & 255, gen & 255, (gen >> 8) & 255]);
    return md5Bytes(concatU8(fileKey, extra)).subarray(0, Math.min(fileKey.length + 5, 16));
  }
  async function unlockOwnerPdfBytes(bytes, PL) {
    const doc = await PL.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const { PDFName, PDFDict, PDFArray, PDFNumber, PDFHexString, PDFString, PDFRawStream, PDFStream } = PL;
    const trailer = doc.context.trailerInfo;
    const encRef = trailer.Encrypt;
    if (!encRef) return { doc, unlocked: false, note: "PDF was not encrypted — saved a clean copy." };
    const enc = doc.context.lookup(encRef, PDFDict);
    const filterName = enc.get(PDFName.of("Filter"));
    if (!filterName || String(filterName) !== "/Standard") throw new Error("Unsupported encryption handler (not Standard).");
    const R = enc.lookup(PDFName.of("R"), PDFNumber).asNumber();
    const V = enc.lookup(PDFName.of("V"), PDFNumber).asNumber();
    if (R < 2 || R > 4) throw new Error("This PDF uses AES-256 / modern encryption (R=" + R + "). Only RC4 owner-locked PDFs (R=2–4) can be unlocked here.");
    if (V === 4) {
      const stmf = enc.get(PDFName.of("StmF")) ? String(enc.get(PDFName.of("StmF"))) : "/StdCF";
      if (stmf !== "/Identity") {
        const cf = enc.get(PDFName.of("CF")) ? doc.context.lookup(enc.get(PDFName.of("CF"))) : null;
        const stdcf = cf && cf.get(PDFName.of("StdCF")) ? doc.context.lookup(cf.get(PDFName.of("StdCF"))) : null;
        const cfm = stdcf && stdcf.get(PDFName.of("CFM"));
        if (!cfm || String(cfm) !== "/V2") throw new Error("This PDF uses AES encryption (" + (cfm ? String(cfm) : "unknown") + ") — only RC4 owner-restricted PDFs can be unlocked.");
      }
    }
    const O = enc.get(PDFName.of("O")).asBytes ? enc.get(PDFName.of("O")).asBytes() : new Uint8Array(0);
    const U = enc.get(PDFName.of("U")).asBytes ? enc.get(PDFName.of("U")).asBytes() : new Uint8Array(0);
    const P = enc.lookup(PDFName.of("P"), PDFNumber).asNumber();
    const lenObj = enc.get(PDFName.of("Length"));
    const keyBits = R === 2 ? 40 : (lenObj ? doc.context.lookup(lenObj, PDFNumber).asNumber() : 128);
    const keyLen = Math.max(5, Math.min(16, Math.floor(keyBits / 8)));
    let idBytes = new Uint8Array(0);
    const idArr = trailer.ID ? doc.context.lookup(trailer.ID) : null;
    if (idArr && idArr.get && idArr.get(0)) {
      const f = doc.context.lookup(idArr.get(0));
      if (f && f.asBytes) idBytes = f.asBytes();
    }
    const pb = new Uint8Array(4);
    new DataView(pb.buffer).setInt32(0, P, true);
    let fk = md5Bytes(concatU8(PDF_PAD, O, pb, idBytes));
    if (R >= 3) for (let i = 0; i < 50; i++) fk = md5Bytes(fk.subarray(0, keyLen));
    const fileKey = fk.subarray(0, keyLen);
    let expU = R === 2 ? rc4Bytes(fileKey, PDF_PAD) : (function () {
      let u = rc4Bytes(fileKey, md5Bytes(concatU8(PDF_PAD, idBytes)));
      for (let i = 1; i <= 19; i++) u = rc4Bytes(fileKey.map(b => b ^ i), u);
      return u;
    })();
    const cmp = R === 2 ? 32 : 16;
    let ok = U.length >= cmp;
    for (let i = 0; ok && i < cmp; i++) if (expU[i] !== U[i]) ok = false;
    if (!ok) throw new Error("This PDF requires a password just to open. Owner-restriction unlock only works on PDFs that open without a password.");

    const toHexStr = u8 => {
      let s = "";
      for (let i = 0; i < u8.length; i++) s += u8[i].toString(16).padStart(2, "0");
      return PDFHexString.of(s);
    };
    const isStr = v => (v instanceof PDFString || v instanceof PDFHexString);
    const decryptVal = (ref, val) => {
      if (isStr(val)) return toHexStr(rc4Bytes(rc4ObjKey(fileKey, ref.objectNumber, ref.generationNumber || 0), val.asBytes()));
      if (val instanceof PDFArray) {
        for (let i = 0; i < val.size(); i++) {
          const el = val.get(i);
          if (isStr(el) || el instanceof PDFArray || (el instanceof PDFDict && !(el instanceof PDFStream))) val.set(i, decryptVal(ref, el));
        }
      } else if (val instanceof PDFDict && !(val instanceof PDFStream)) {
        for (const k of val.keys()) {
          const el = val.get(k);
          if (isStr(el) || el instanceof PDFArray || (el instanceof PDFDict && !(el instanceof PDFStream))) val.set(k, decryptVal(ref, el));
        }
      }
      return val;
    };
    for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
      if (ref === encRef) continue;
      if (obj instanceof PDFRawStream) {
        const dec = rc4Bytes(rc4ObjKey(fileKey, ref.objectNumber, ref.generationNumber || 0), obj.contents);
        const d = obj.dict.clone();
        const f = d.get(PDFName.of("Filter"));
        if (f && String(f) === "/Crypt") d.delete(PDFName.of("Filter"));
        else if (f instanceof PDFArray) {
          const kept = [];
          for (let i = 0; i < f.size(); i++) if (String(f.get(i)) !== "/Crypt") kept.push(f.get(i));
          if (!kept.length) d.delete(PDFName.of("Filter"));
          else d.set(PDFName.of("Filter"), kept.length === 1 ? kept[0] : doc.context.obj(kept));
        }
        d.set(PDFName.of("Length"), PDFNumber.of(dec.length));
        doc.context.assign(ref, PDFRawStream.of(d, dec));
      } else {
        decryptVal(ref, obj);
      }
    }
    delete trailer.Encrypt;
    doc.isEncrypted = false;
    return { doc, unlocked: true, note: "Removed RC4 (R=" + R + ") owner restrictions and decrypted all streams & strings." };
  }
  /* =========================================================================
     CATEGORY 1: ORGANIZE (11 tools)
     ========================================================================= */

  // 1. Extract Pages
  addTool({
    id: "extract-pages", name: "Extract Pages", cat: "organize", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/iron_hoe.png", rarity: "#55ffff", ench: "Silk Touch II",
    runLabel: "Extract Pages",
    desc: "Pull exact pages (even reordered or repeated) into a fresh PDF without losing vector quality.",
    opts: [
      { key: "pages", type: "text", label: "Pages to extract:", def: "1", placeholder: "e.g. 1-3, 5, 2" },
      { type: "note", text: "Supports backwards ranges (\"4-1\") and duplicates (\"1,1,2\")." }
    ]
  }, async (files, o, api) => {
    const { PDFDocument } = api.ensurePdfLib();
    const src = await api.openPdfDoc(files[0]);
    const spec = String(o.pages || o.spec || "").trim();
    const idxs = api.parsePageSpec(spec, src.getPageCount(), "Pages");
    if (!idxs.length) throw new Error("Type at least one page number or range (e.g. 1-3, 5).");
    const out = await PDFDocument.create();
    const copied = await out.copyPages(src, idxs);
    copied.forEach(p => out.addPage(p));
    const blob = await api.savePdfBlob(out);
    api.downloadBlob(blob, api.baseName(files[0]) + "-extracted.pdf");
    return "Extracted " + idxs.length + " page(s) from " + src.getPageCount() + " (" + api.fmtBytes(blob.size) + ").";
  });

  // 2. Delete Pages
  addTool({
    id: "delete-pages", name: "Delete Pages", cat: "organize", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/barrier.png", rarity: "#ff55ff", ench: "Banish I",
    runLabel: "Delete Pages",
    desc: "Remove unwanted pages or ranges and save the remaining PDF cleanly.",
    opts: [
      { key: "pages", type: "text", label: "Pages to remove:", def: "", placeholder: "e.g. 2, 4-5" },
      { type: "note", text: "Every page NOT listed above is kept in original order." }
    ]
  }, async (files, o, api) => {
    const { PDFDocument } = api.ensurePdfLib();
    const src = await api.openPdfDoc(files[0]);
    const total = src.getPageCount();
    const remove = new Set(api.parsePageSpec(o.pages, total, "Pages to remove"));
    if (!remove.size) throw new Error("Enter at least one page to remove (e.g. 2 or 3-5).");
    const keep = [];
    for (let i = 0; i < total; i++) if (!remove.has(i)) keep.push(i);
    if (!keep.length) throw new Error("Can't delete every single page — leave at least 1 page!");
    const out = await PDFDocument.create();
    const copied = await out.copyPages(src, keep);
    copied.forEach(p => out.addPage(p));
    const blob = await api.savePdfBlob(out);
    api.downloadBlob(blob, api.baseName(files[0]) + "-trimmed.pdf");
    return "Deleted " + remove.size + " page(s) — kept " + keep.length + " of " + total + " (" + api.fmtBytes(blob.size) + ").";
  });

  // 3. Reverse Pages
  addTool({
    id: "reverse-pages", name: "Reverse Pages", cat: "organize", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/ender_pearl.png", rarity: "#ffff55", ench: "Chrono I",
    runLabel: "Reverse Order",
    desc: "Flip the entire PDF backwards so the last page becomes page 1.",
    opts: [{ type: "note", text: "Zero quality loss — pages are copied in reverse order." }]
  }, async (files, o, api) => {
    const { PDFDocument } = api.ensurePdfLib();
    const src = await api.openPdfDoc(files[0]);
    const idxs = src.getPageIndices().reverse();
    const out = await PDFDocument.create();
    (await out.copyPages(src, idxs)).forEach(p => out.addPage(p));
    const blob = await api.savePdfBlob(out);
    api.downloadBlob(blob, api.baseName(files[0]) + "-reversed.pdf");
    return "Reversed all " + idxs.length + " page(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 4. Interleave PDFs
  addTool({
    id: "interleave-pdfs", name: "Interleave PDFs", cat: "organize", min: 2, multi: true,
    accept: ".pdf", icon: MC + "blocks/hopper_top.png", rarity: "#55ffff", ench: "Weave III",
    runLabel: "Interleave PDFs",
    desc: "Alternate pages from 2 PDFs (A1, B1, A2, B2...) — great for combining front & back scans.",
    opts: [
      { key: "reverseB", type: "checkbox", label: "Reverse 2nd PDF (for upside-down duplex back scans)", def: false },
      { type: "note", text: "Uses the first two PDFs in the list above. Use ↑ ↓ arrows to set which is PDF A vs PDF B." }
    ]
  }, async (files, o, api) => {
    const { PDFDocument } = api.ensurePdfLib();
    const a = await api.openPdfDoc(files[0]);
    const b = await api.openPdfDoc(files[1]);
    const out = await PDFDocument.create();
    const aPages = await out.copyPages(a, a.getPageIndices());
    const bIdxs = b.getPageIndices();
    if (o.reverseB) bIdxs.reverse();
    const bPages = await out.copyPages(b, bIdxs);
    const max = Math.max(aPages.length, bPages.length);
    for (let i = 0; i < max; i++) {
      if (i < aPages.length) out.addPage(aPages[i]);
      if (i < bPages.length) out.addPage(bPages[i]);
    }
    const blob = await api.savePdfBlob(out);
    api.downloadBlob(blob, api.baseName(files[0]) + "-interleaved.pdf");
    return "Interleaved " + aPages.length + " + " + bPages.length + " = " + max + " pairs (" + out.getPageCount() + " pages, " + api.fmtBytes(blob.size) + ").";
  });

  // 5. Booklet PDF (saddle-stitch 2-up landscape vector)
  addTool({
    id: "booklet-pdf", name: "Booklet Maker", cat: "organize", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/enchanted_book.png", rarity: "#ff55ff", ench: "Binding II",
    runLabel: "Build Booklet",
    desc: "Arrange pages in saddle-stitch print order (2-up landscape) — print double-sided and fold in half!",
    opts: [
      { key: "sheetSize", type: "select", label: "Sheet size (landscape):", def: "letter", options: [["US Letter (11×8.5 in)", "letter"], ["A4 (297×210 mm)", "a4"], ["A3 (420×297 mm)", "a3"]] },
      { key: "margin", type: "number", label: "Outer margin (pt):", def: 12, min: 0, max: 72 },
      { key: "foldLine", type: "checkbox", label: "Draw light center fold line", def: true },
      { type: "note", text: "Auto-pads with blank pages to a multiple of 4. Print double-sided, flip on short edge, fold down the center." }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const { PDFDocument } = PL;
    const src = await api.openPdfDoc(files[0]);
    const srcCount = src.getPageCount();
    const padded = Math.ceil(srcCount / 4) * 4;
    const [sw, sh] = getPageSize(o.sheetSize, "landscape");
    const m = Math.max(0, Number(o.margin) || 0);
    const halfW = (sw - m * 2) / 2;
    const innerH = sh - m * 2;
    const out = await PDFDocument.create();
    const srcPages = src.getPages();
    srcPages.forEach(ensureStream);
    const embedded = await out.embedPages(srcPages);
    const rots = srcPages.map(p => normRot(p.getRotation().angle));

    const sheets = padded / 2;
    for (let s = 0; s < sheets; s++) {
      const front = s % 2 === 0;
      const leftIdx = front ? (padded - 1 - s) : s;
      const rightIdx = front ? s : (padded - 1 - s);
      const pg = out.addPage([sw, sh]);
      if (leftIdx < srcCount) placeEmbedded(pg, PL, embedded[leftIdx], m, m, halfW, innerH, { rot: rots[leftIdx] });
      if (rightIdx < srcCount) placeEmbedded(pg, PL, embedded[rightIdx], m + halfW, m, halfW, innerH, { rot: rots[rightIdx] });
      if (o.foldLine) {
        pg.drawLine({ start: { x: sw / 2, y: 0 }, end: { x: sw / 2, y: sh }, thickness: 0.5, dashArray: [4, 4], color: PL.rgb(0.65, 0.65, 0.65) });
      }
    }
    const blob = await api.savePdfBlob(out);
    api.downloadBlob(blob, api.baseName(files[0]) + "-booklet.pdf");
    return "Built " + sheets + " booklet sheet(s) from " + srcCount + " page(s) (padded to " + padded + ", " + api.fmtBytes(blob.size) + ").";
  });

  // 6. N-up Grid
  addTool({
    id: "nup-grid", name: "N-up Sheet Grid", cat: "organize", min: 1, multi: false,
    accept: ".pdf", icon: MC + "blocks/crafting_table_top.png", rarity: "#55ffff", ench: "Compact IV",
    runLabel: "Build N-up PDF",
    desc: "Pack 2, 4, 6, 9 or 16 pages onto each sheet as sharp vector thumbnails with optional borders.",
    opts: [
      { key: "perSheet", type: "choice", label: "Pages per sheet:", def: 4, options: [["2", 2], ["4", 4], ["6", 6], ["9", 9], ["16", 16]] },
      { cols: [
        { key: "size", type: "select", label: "Sheet size:", def: "a4", options: [["A4", "a4"], ["US Letter", "letter"], ["A3", "a3"]] },
        { key: "orient", type: "select", label: "Orientation:", def: "auto", options: [["Auto", "auto"], ["Portrait", "portrait"], ["Landscape", "landscape"]] }
      ]},
      { cols: [
        { key: "gap", type: "number", label: "Gap / margin (pt):", def: 12, min: 0, max: 60 },
        { key: "borders", type: "checkbox", label: "Cell borders", def: true }
      ]},
      { key: "labels", type: "checkbox", label: "Print tiny original page number below each cell", def: false }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const { PDFDocument, StandardFonts } = PL;
    const src = await api.openPdfDoc(files[0]);
    const n = Number(o.perSheet) || 4;
    const gridMap = { 2: [2, 1], 4: [2, 2], 6: [3, 2], 9: [3, 3], 16: [4, 4] };
    let [cols, rows] = gridMap[n] || [2, 2];
    const orient = o.orient === "auto" ? (cols > rows ? "landscape" : "portrait") : o.orient;
    if (orient === "portrait" && cols > rows) { const t = cols; cols = rows; rows = t; }
    const [sw, sh] = getPageSize(o.size, orient);
    const gap = Math.max(0, Number(o.gap) || 0);
    const labelH = o.labels ? 11 : 0;
    const cellW = (sw - gap * (cols + 1)) / cols;
    const cellH = (sh - gap * (rows + 1)) / rows;
    if (cellW < 10 || cellH < 10) throw new Error("Gap is too large for this sheet size.");

    const out = await PDFDocument.create();
    const font = o.labels ? await out.embedFont(StandardFonts.Helvetica) : null;
    const srcPages = src.getPages();
    srcPages.forEach(ensureStream);
    const embedded = await out.embedPages(srcPages);
    const rots = srcPages.map(p => normRot(p.getRotation().angle));

    for (let i = 0; i < srcPages.length; i += n) {
      const pg = out.addPage([sw, sh]);
      for (let j = 0; j < n && i + j < srcPages.length; j++) {
        const idx = i + j;
        const col = j % cols, row = Math.floor(j / cols);
        const x = gap + col * (cellW + gap);
        const y = sh - gap - (row + 1) * cellH - row * gap;
        if (o.borders) pg.drawRectangle({ x, y: y + labelH, width: cellW, height: cellH - labelH, borderWidth: 0.6, borderColor: PL.rgb(0.65, 0.65, 0.65) });
        placeEmbedded(pg, PL, embedded[idx], x + 2, y + labelH + 2, cellW - 4, cellH - labelH - 4, { rot: rots[idx] });
        if (font) {
          const lbl = String(idx + 1);
          pg.drawText(lbl, { x: x + cellW / 2 - font.widthOfTextAtSize(lbl, 7.5) / 2, y: y + 1.5, size: 7.5, font, color: PL.rgb(0.35, 0.35, 0.35) });
        }
      }
    }
    const blob = await api.savePdfBlob(out);
    api.downloadBlob(blob, api.baseName(files[0]) + "-" + n + "up.pdf");
    return "Packed " + srcPages.length + " page(s) into " + out.getPageCount() + " sheet(s) (" + n + "-up, " + api.fmtBytes(blob.size) + ").";
  });

  // 7. Normalize Page Size
  addTool({
    id: "normalize-size", name: "Uniform Page Size", cat: "organize", min: 1, multi: false,
    accept: ".pdf", icon: MC + "blocks/stone_bricks.png", rarity: "#ffff55", ench: "Align II",
    runLabel: "Normalize Size",
    desc: "Resize every page uniformly to A4, US Letter, A3 or Square (vector fit, never cropped).",
    opts: [
      { cols: [
        { key: "size", type: "select", label: "Target size:", def: "a4", options: [["A4", "a4"], ["US Letter", "letter"], ["Legal", "legal"], ["A3", "a3"], ["A5", "a5"], ["Square (8.5×8.5 in)", "square"]] },
        { key: "orient", type: "select", label: "Orientation:", def: "auto", options: [["Match each page", "auto"], ["Portrait", "portrait"], ["Landscape", "landscape"]] }
      ]},
      { key: "margin", type: "number", label: "Inner margin (pt):", def: 0, min: 0, max: 90 }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const src = await api.openPdfDoc(files[0]);
    const out = await PL.PDFDocument.create();
    const srcPages = src.getPages();
    srcPages.forEach(ensureStream);
    const embedded = await out.embedPages(srcPages);
    const m = Math.max(0, Number(o.margin) || 0);
    srcPages.forEach((sp, i) => {
      const vs = getVisualSize(sp);
      const orient = o.orient === "auto" ? (vs.width > vs.height ? "landscape" : "portrait") : o.orient;
      const [tw, th] = getPageSize(o.size, orient);
      const pg = out.addPage([tw, th]);
      placeEmbedded(pg, PL, embedded[i], m, m, Math.max(10, tw - m * 2), Math.max(10, th - m * 2), { rot: vs.rot });
    });
    const blob = await api.savePdfBlob(out);
    api.downloadBlob(blob, api.baseName(files[0]) + "-" + o.size + ".pdf");
    return "Resized " + srcPages.length + " page(s) to " + o.size.toUpperCase() + " (" + api.fmtBytes(blob.size) + ").";
  });

  // 8. Crop Margins
  addTool({
    id: "crop-margins", name: "Crop Margins", cat: "organize", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/iron_axe.png", rarity: "#55ffff", ench: "Trim III",
    runLabel: "Crop PDF",
    desc: "Trim blank edges off every page (or chosen pages) in points or percentage.",
    opts: [
      { key: "unit", type: "choice", label: "Unit:", def: "pt", options: [["Points (pt)", "pt"], ["Percent (%)", "pct"]] },
      { cols: [
        { key: "top", type: "number", label: "Top:", def: 24, min: 0, max: 300 },
        { key: "bottom", type: "number", label: "Bottom:", def: 24, min: 0, max: 300 }
      ]},
      { cols: [
        { key: "left", type: "number", label: "Left:", def: 24, min: 0, max: 300 },
        { key: "right", type: "number", label: "Right:", def: 24, min: 0, max: 300 }
      ]},
      { key: "pages", type: "text", label: "Pages (blank = all):", def: "", placeholder: "e.g. 1-3, 5" }
    ]
  }, async (files, o, api) => {
    const doc = await api.openPdfDoc(files[0]);
    const idxs = (o.pages && String(o.pages).trim() && String(o.pages).trim().toLowerCase() !== "all") ? api.parsePageSpec(String(o.pages), doc.getPageCount(), "Pages") : Array.from({length: doc.getPageCount()}, (_,i)=>i);
    if (!idxs.length) throw new Error("No pages matched.");
    for (const i of idxs) {
      const p = doc.getPage(i);
      const mb = p.getMediaBox();
      const l = o.unit === "pct" ? mb.width * ((Number(o.left) || 0) / 100) : (Number(o.left) || 0);
      const r = o.unit === "pct" ? mb.width * ((Number(o.right) || 0) / 100) : (Number(o.right) || 0);
      const t = o.unit === "pct" ? mb.height * ((Number(o.top) || 0) / 100) : (Number(o.top) || 0);
      const b = o.unit === "pct" ? mb.height * ((Number(o.bottom) || 0) / 100) : (Number(o.bottom) || 0);
      const nw = mb.width - l - r, nh = mb.height - t - b;
      if (nw < 20 || nh < 20) throw new Error("Crop values on page " + (i + 1) + " are larger than the page!");
      p.setCropBox(mb.x + l, mb.y + b, nw, nh);
      p.setMediaBox(mb.x + l, mb.y + b, nw, nh);
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, api.baseName(files[0]) + "-cropped.pdf");
    return "Cropped " + idxs.length + " page(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 9. Expand Canvas (Add Margins / Whitespace)
  addTool({
    id: "expand-canvas", name: "Add Page Margins", cat: "organize", min: 1, multi: false,
    accept: ".pdf", icon: MC + "blocks/white_wool.png", rarity: "#ffff55", ench: "Pad II",
    runLabel: "Expand Pages",
    desc: "Add extra white space around each page for annotations, hole-punching, or binding.",
    opts: [
      { cols: [
        { key: "top", type: "number", label: "Top (pt):", def: 36, min: 0, max: 300 },
        { key: "bottom", type: "number", label: "Bottom (pt):", def: 36, min: 0, max: 300 }
      ]},
      { cols: [
        { key: "left", type: "number", label: "Left (pt):", def: 36, min: 0, max: 300 },
        { key: "right", type: "number", label: "Right (pt):", def: 36, min: 0, max: 300 }
      ]},
      { key: "bg", type: "color", label: "Border background color:", def: "#ffffff" }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const src = await api.openPdfDoc(files[0]);
    const out = await PL.PDFDocument.create();
    const pages = src.getPages();
    pages.forEach(ensureStream);
    const emb = await out.embedPages(pages);
    const t = Math.max(0, Number(o.top) || 0), b = Math.max(0, Number(o.bottom) || 0);
    const l = Math.max(0, Number(o.left) || 0), r = Math.max(0, Number(o.right) || 0);
    const bgCol = hexToRgb(PL, o.bg);
    pages.forEach((sp, i) => {
      const vs = getVisualSize(sp);
      const pg = out.addPage([vs.width + l + r, vs.height + t + b]);
      if (o.bg && o.bg.toLowerCase() !== "#ffffff") {
        pg.drawRectangle({ x: 0, y: 0, width: pg.getWidth(), height: pg.getHeight(), color: bgCol });
      }
      placeEmbedded(pg, PL, emb[i], l, b, vs.width, vs.height, { rot: vs.rot, mode: "scale", scale: 1 });
    });
    const blob = await api.savePdfBlob(out);
    api.downloadBlob(blob, api.baseName(files[0]) + "-padded.pdf");
    return "Expanded " + pages.length + " page(s) with padding (" + api.fmtBytes(blob.size) + ").";
  });

  // 10. Duplicate Pages
  addTool({
    id: "duplicate-pages", name: "Duplicate Pages", cat: "organize", min: 1, multi: false,
    accept: ".pdf", icon: MC + "blocks/barrel_side.png", rarity: "#ffff55", ench: "Clone II",
    runLabel: "Duplicate Pages",
    desc: "Repeat chosen pages (or the whole PDF) N times — either grouped or repeated as a full set.",
    opts: [
      { cols: [
        { key: "copies", type: "number", label: "Copies per page:", def: 2, min: 2, max: 20 },
        { key: "mode", type: "select", label: "Order:", def: "grouped", options: [["Together (1,1,2,2)", "grouped"], ["Full set (1,2,1,2)", "set"]] }
      ]},
      { key: "pages", type: "text", label: "Which pages? (blank = all):", def: "", placeholder: "e.g. 1-2" }
    ]
  }, async (files, o, api) => {
    const { PDFDocument } = api.ensurePdfLib();
    const src = await api.openPdfDoc(files[0]);
    const idxs = (o.pages && String(o.pages).trim() && String(o.pages).trim().toLowerCase() !== "all") ? api.parsePageSpec(String(o.pages), src.getPageCount(), "Pages") : Array.from({length: src.getPageCount()}, (_,i)=>i);
    if (!idxs.length) throw new Error("No pages matched.");
    const copies = Math.max(2, Math.min(20, Math.round(Number(o.copies) || 2)));
    const plan = [];
    if (o.mode === "set") {
      for (let c = 0; c < copies; c++) plan.push.apply(plan, idxs);
    } else {
      for (const idx of idxs) for (let c = 0; c < copies; c++) plan.push(idx);
    }
    const out = await PDFDocument.create();
    (await out.copyPages(src, plan)).forEach(p => out.addPage(p));
    const blob = await api.savePdfBlob(out);
    api.downloadBlob(blob, api.baseName(files[0]) + "-duplicated.pdf");
    return "Created " + plan.length + " pages (" + copies + "x of " + idxs.length + " page(s), " + api.fmtBytes(blob.size) + ").";
  });

  // 11. Insert Blank Pages
  addTool({
    id: "insert-blank-pages", name: "Insert Blank Pages", cat: "organize", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/paper.png", rarity: "#ffff55", ench: "Spacer I",
    runLabel: "Insert Blanks",
    desc: "Drop blank note pages after every N pages, or after specific page numbers.",
    opts: [
      { key: "mode", type: "choice", label: "Insert mode:", def: "every", options: [["After every N pages", "every"], ["After listed pages", "after"], ["Before page 1", "start"]] },
      { cols: [
        { key: "everyN", type: "number", label: "Every N pages:", def: 1, min: 1, max: 50 },
        { key: "afterList", type: "text", label: "Or after pages:", def: "", placeholder: "e.g. 1, 3" }
      ]},
      { key: "count", type: "number", label: "Blanks per spot:", def: 1, min: 1, max: 5 }
    ]
  }, async (files, o, api) => {
    const { PDFDocument } = api.ensurePdfLib();
    const src = await api.openPdfDoc(files[0]);
    const total = src.getPageCount();
    const blanksPer = Math.max(1, Math.min(5, Math.round(Number(o.count) || 1)));
    const afterSet = new Set();
    if (o.mode === "every") {
      const step = Math.max(1, Math.round(Number(o.everyN) || 1));
      for (let i = step - 1; i < total; i += step) afterSet.add(i);
    } else if (o.mode === "after") {
      api.parsePageSpec(o.afterList, total, "After pages").forEach(i => afterSet.add(i));
      if (!afterSet.size) throw new Error("Enter page number(s) in 'Or after pages' (e.g. 1, 3).");
    }
    const out = await PDFDocument.create();
    const copied = await out.copyPages(src, src.getPageIndices());
    let added = 0;
    const firstSz = src.getPage(0).getSize();
    if (o.mode === "start") {
      for (let k = 0; k < blanksPer; k++) { out.addPage([firstSz.width, firstSz.height]); added++; }
    }
    copied.forEach((p, i) => {
      out.addPage(p);
      if (afterSet.has(i)) {
        const sz = getVisualSize(src.getPage(i));
        for (let k = 0; k < blanksPer; k++) { out.addPage([sz.width, sz.height]); added++; }
      }
    });
    const blob = await api.savePdfBlob(out);
    api.downloadBlob(blob, api.baseName(files[0]) + "-with-blanks.pdf");
    return "Inserted " + added + " blank page(s) — total " + out.getPageCount() + " pages (" + api.fmtBytes(blob.size) + ").";
  });
  /* =========================================================================
     CATEGORY 2: CONVERT (10 tools)
     ========================================================================= */

  async function exportPdfImages(files, o, api, mime, ext, label) {
    const pdfDoc = await loadPdfJsDoc(api, files[0]);
    const totalP = pdfDoc.numPages; const idxs = (o.pages && String(o.pages).trim() && String(o.pages).trim().toLowerCase() !== "all") ? api.parsePageSpec(String(o.pages), totalP, "Pages") : Array.from({length: totalP}, (_,i)=>i);
    if (!idxs.length) throw new Error("No pages matched.");
    const dpi = Number(o.dpi) || 150;
    const scale = dpi / 72;
    const quality = (Number(o.quality) || 88) / 100;
    const base = api.baseName(files[0]);
    const entries = [];
    let actualExt = ext;
    let fallbackNote = "";

    for (let k = 0; k < idxs.length; k++) {
      const pNum = idxs[k] + 1;
      api.setStatus("Rendering page " + (k + 1) + " of " + idxs.length + " (" + dpi + " DPI)...", "working");
      const { canvas } = await renderPageCanvas(pdfDoc, pNum, scale, mime === "image/png" && o.transparent ? null : "#ffffff");
      const res = await canvasToBytes(canvas, mime, quality);
      if (mime === "image/webp" && res.mime !== "image/webp") {
        actualExt = "png";
        fallbackNote = " (WebP unsupported by this browser — saved as PNG)";
      }
      entries.push({ name: base + "-page-" + String(pNum).padStart(3, "0") + "." + actualExt, bytes: res.bytes, blob: res.blob });
    }
    if (entries.length === 1 && !o.alwaysZip) {
      api.downloadBlob(entries[0].blob, entries[0].name);
      return "Exported 1 " + actualExt.toUpperCase() + " image (" + api.fmtBytes(entries[0].blob.size) + ")" + fallbackNote + ".";
    }
    if (o.asZip !== false) {
      const zip = zipFiles(entries.map(e => ({ name: e.name, data: e.bytes })));
      api.downloadBlob(zip, base + "-" + actualExt + ".zip");
      return "Exported " + entries.length + " " + actualExt.toUpperCase() + " " + label + " inside ZIP (" + api.fmtBytes(zip.size) + ")" + fallbackNote + ".";
    }
    await api.downloadAll(entries.map(e => ({ blob: e.blob, name: e.name })));
    return "Downloaded " + entries.length + " separate " + actualExt.toUpperCase() + " file(s)" + fallbackNote + ".";
  }

  // 12. PDF to PNG
  addTool({
    id: "pdf-to-png", name: "PDF to PNG", cat: "convert", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/painting.png", rarity: "#55ffff", ench: "Render III",
    runLabel: "Export PNGs",
    desc: "Render PDF pages as crisp lossless PNG images (bundled in a ZIP or separate downloads).",
    opts: [
      { cols: [
        { key: "dpi", type: "select", label: "Resolution:", def: 150, options: [["Screen (96 DPI)", 96], ["Crisp (150 DPI)", 150], ["Sharp (200 DPI)", 200], ["Print (300 DPI)", 300]] },
        { key: "pages", type: "text", label: "Pages (blank = all):", def: "", placeholder: "e.g. 1-3" }
      ]},
      { cols: [
        { key: "asZip", type: "checkbox", label: "Bundle multiple into one ZIP", def: true },
        { key: "transparent", type: "checkbox", label: "Keep transparent background", def: false }
      ]},
      { type: "note", text: "Rasterizes pages to bitmap PNGs (text is no longer selectable inside the image)." }
    ]
  }, (files, o, api) => exportPdfImages(files, o, api, "image/png", "png", "page(s)"));

  // 13. PDF to JPG
  addTool({
    id: "pdf-to-jpg", name: "PDF to JPG", cat: "convert", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/filled_map.png", rarity: "#55ffff", ench: "Render II",
    runLabel: "Export JPGs",
    desc: "Turn PDF pages into compact JPEG images with custom resolution and quality.",
    opts: [
      { cols: [
        { key: "dpi", type: "select", label: "Resolution:", def: 150, options: [["Screen (96 DPI)", 96], ["Crisp (150 DPI)", 150], ["Sharp (200 DPI)", 200], ["Print (300 DPI)", 300]] },
        { key: "quality", type: "range", label: "JPEG quality:", def: 86, min: 40, max: 100, suffix: "%" }
      ]},
      { cols: [
        { key: "pages", type: "text", label: "Pages (blank = all):", def: "", placeholder: "e.g. 1-3" },
        { key: "asZip", type: "checkbox", label: "Bundle multiple into one ZIP", def: true }
      ]},
      { type: "note", text: "Rasterizes pages to JPEG photos (smaller files, text not selectable)." }
    ]
  }, (files, o, api) => exportPdfImages(files, o, api, "image/jpeg", "jpg", "page(s)"));

  // 14. PDF to WebP
  addTool({
    id: "pdf-to-webp", name: "PDF to WebP", cat: "convert", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/map.png", rarity: "#55ffff", ench: "Webify II",
    runLabel: "Export WebP",
    desc: "Export PDF pages as modern compact WebP images (falls back to PNG if browser lacks WebP).",
    opts: [
      { cols: [
        { key: "dpi", type: "select", label: "Resolution:", def: 150, options: [["Screen (96 DPI)", 96], ["Crisp (150 DPI)", 150], ["Sharp (200 DPI)", 200]] },
        { key: "quality", type: "range", label: "WebP quality:", def: 84, min: 40, max: 100, suffix: "%" }
      ]},
      { cols: [
        { key: "pages", type: "text", label: "Pages (blank = all):", def: "", placeholder: "e.g. 1-3" },
        { key: "asZip", type: "checkbox", label: "Bundle multiple into one ZIP", def: true }
      ]}
    ]
  }, (files, o, api) => exportPdfImages(files, o, api, "image/webp", "webp", "page(s)"));

  // 15. PDF to TXT
  addTool({
    id: "pdf-to-txt", name: "PDF to Text (.txt)", cat: "convert", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/book.png", rarity: "#ffff55", ench: "Transcribe III",
    runLabel: "Extract Text",
    desc: "Pull selectable text out of a PDF page-by-page into a clean plain-text (.txt) file.",
    opts: [
      { key: "pages", type: "text", label: "Pages (blank = all):", def: "", placeholder: "e.g. 1-5" },
      { key: "pageHeaders", type: "checkbox", label: "Include '=== Page N ===' markers", def: true },
      { type: "note", text: "Works on PDFs with embedded text. Scanned image-only PDFs contain no text layer (OCR is not built in)." }
    ]
  }, async (files, o, api) => {
    const pdfDoc = await loadPdfJsDoc(api, files[0]);
    const totalP = pdfDoc.numPages; const idxs = (o.pages && String(o.pages).trim() && String(o.pages).trim().toLowerCase() !== "all") ? api.parsePageSpec(String(o.pages), totalP, "Pages") : Array.from({length: totalP}, (_,i)=>i);
    if (!idxs.length) throw new Error("No pages matched.");
    const sections = [];
    let totalChars = 0;
    for (let k = 0; k < idxs.length; k++) {
      const pNum = idxs[k] + 1;
      const page = await pdfDoc.getPage(pNum);
      const tc = await page.getTextContent();
      const rows = [];
      for (const item of tc.items) {
        if (!item.str) continue;
        const y = Math.round((item.transform ? item.transform[5] : 0) / 3) * 3;
        const x = item.transform ? item.transform[4] : 0;
        let row = rows.find(r => Math.abs(r.y - y) <= 3);
        if (!row) { row = { y, parts: [] }; rows.push(row); }
        row.parts.push({ x, str: item.str });
      }
      rows.sort((a, b) => b.y - a.y);
      const text = rows.map(r => r.parts.sort((a, b) => a.x - b.x).map(p => p.str).join(" ").replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
      totalChars += text.length;
      sections.push((o.pageHeaders ? "=== Page " + pNum + " ===\n" : "") + text);
    }
    const finalTxt = sections.join("\n\n");
    const blob = new Blob([finalTxt], { type: "text/plain;charset=utf-8" });
    api.downloadBlob(blob, api.baseName(files[0]) + ".txt");
    api.showReport(finalTxt.slice(0, 6000) + (finalTxt.length > 6000 ? "\n\n... (preview truncated; full text downloaded)" : ""));
    if (!totalChars) return "No embedded text found (this may be a scanned/image PDF). Empty .txt saved.";
    return "Extracted " + totalChars + " characters from " + idxs.length + " page(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 16. Markdown to PDF
  addTool({
    id: "markdown-to-pdf", name: "Markdown to PDF", cat: "convert", min: 0, multi: false,
    accept: ".md,.txt,text/markdown,text/plain", acceptLabel: "Markdown / text files",
    dz: "Optional: drop a .md or .txt file — or type/paste Markdown below!",
    icon: MC + "items/feather.png", rarity: "#ff55ff", ench: "Typeset III",
    runLabel: "Build PDF",
    desc: "Convert Markdown (# headings, **bold**, `code`, lists, quotes, fenced code blocks, rules) into a neat PDF.",
    opts: [
      { key: "md", type: "textarea", label: "Markdown (leave empty if you dropped a .md file):", rows: 6, def: "# Hello from doodle-pdf\n\nWrite **bold text**, `inline code`, and lists:\n\n- Zero uploads\n- Runs 100% in your browser\n- Crisp vector PDF output\n\n> Crafted with a local crafting table.\n\n---\n\n```js\nconsole.log(\"enchanted!\");\n```" },
      { cols: [
        { key: "size", type: "select", label: "Page size:", def: "a4", options: [["A4", "a4"], ["US Letter", "letter"]] },
        { key: "fontSize", type: "number", label: "Body font size:", def: 11, min: 8, max: 18 }
      ]},
      { key: "pageNums", type: "checkbox", label: "Add page numbers", def: true }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const mdRaw = files[0] ? await files[0].text() : String(o.md || "");
    if (!mdRaw.trim()) throw new Error("Drop a .md/.txt file or type Markdown text above.");
    const [pw, ph] = getPageSize(o.size, "portrait");
    const m = 54, maxW = pw - m * 2;
    const baseSize = Math.max(8, Math.min(18, Number(o.fontSize) || 11));

    const doc = await PL.PDFDocument.create();
    const fReg = await doc.embedFont(PL.StandardFonts.Helvetica);
    const fBold = await doc.embedFont(PL.StandardFonts.HelveticaBold);
    const fCode = await doc.embedFont(PL.StandardFonts.Courier);
    const fObl = await doc.embedFont(PL.StandardFonts.HelveticaOblique);

    let page = doc.addPage([pw, ph]);
    let y = ph - m;
    const ensureSpace = need => { if (y - need < m) { page = doc.addPage([pw, ph]); y = ph - m; } };

    // Inline token parser for **bold** and `code`
    function drawRichParagraph(text, size, color, xOffset, extraFont) {
      const avail = maxW - (xOffset || 0);
      const tokens = [];
      const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
      let last = 0, match;
      while ((match = re.exec(winAnsiSafe(text))) !== null) {
        if (match.index > last) tokens.push({ s: winAnsiSafe(text).slice(last, match.index), f: extraFont || fReg, bg: false });
        const raw = match[0];
        if (raw.startsWith("**")) tokens.push({ s: raw.slice(2, -2), f: fBold, bg: false });
        else tokens.push({ s: raw.slice(1, -1), f: fCode, bg: true });
        last = match.index + raw.length;
      }
      if (last < winAnsiSafe(text).length) tokens.push({ s: winAnsiSafe(text).slice(last), f: extraFont || fReg, bg: false });

      // Flatten into words preserving style
      const pieces = [];
      for (const tk of tokens) {
        tk.s.split(/(\s+)/).forEach(part => { if (part) pieces.push({ s: part, f: tk.f, bg: tk.bg }); });
      }
      const lineH = size * 1.42;
      let line = [], lineW = 0;
      const flush = () => {
        ensureSpace(lineH);
        let cx = m + (xOffset || 0);
        for (const p of line) {
          const w = p.f.widthOfTextAtSize(p.s, size);
          if (p.bg && p.s.trim()) {
            page.drawRectangle({ x: cx - 1, y: y - size * 0.22, width: w + 2, height: size * 1.15, color: PL.rgb(0.93, 0.93, 0.95) });
          }
          page.drawText(p.s, { x: cx, y: y - size * 0.05, size: p.bg ? size * 0.92 : size, font: p.f, color });
          cx += w;
        }
        y -= lineH;
        line = []; lineW = 0;
      };
      for (const p of pieces) {
        if (!line.length && /^\s+$/.test(p.s)) continue;
        const w = p.f.widthOfTextAtSize(p.s, size);
        if (line.length && lineW + w > avail && !/^\s+$/.test(p.s)) {
          while (line.length && /^\s+$/.test(line[line.length - 1].s)) line.pop();
          flush();
        }
        if (!line.length && /^\s+$/.test(p.s)) continue;
        line.push(p); lineW += w;
      }
      if (line.length) flush();
    }

    const lines = mdRaw.replace(/\r\n/g, "\n").split("\n");
    let inFence = false, fenceLines = [];
    const flushFence = () => {
      if (!fenceLines.length) return;
      const cSize = Math.max(7.5, baseSize - 1.5);
      const lH = cSize * 1.38;
      const pad = 8;
      const wrapped = [];
      for (const fl of fenceLines) {
        wrapText(fl, fCode, cSize, maxW - pad * 2).forEach(w => wrapped.push(w));
        if (!fl.trim()) wrapped.push("");
      }
      ensureSpace(wrapped.length * lH + pad * 2);
      const boxH = Math.min(ph - m * 2, wrapped.length * lH + pad * 2);
      let idx = 0;
      while (idx < wrapped.length) {
        const fit = Math.max(1, Math.floor((y - m - pad * 2) / lH));
        const chunk = wrapped.slice(idx, idx + fit);
        const h = chunk.length * lH + pad * 2;
        page.drawRectangle({ x: m, y: y - h, width: maxW, height: h, color: PL.rgb(0.95, 0.95, 0.97), borderWidth: 0.6, borderColor: PL.rgb(0.8, 0.8, 0.85) });
        let cy = y - pad - cSize * 0.8;
        for (const cl of chunk) {
          if (cl) page.drawText(cl, { x: m + pad, y: cy, size: cSize, font: fCode, color: PL.rgb(0.15, 0.15, 0.2) });
          cy -= lH;
        }
        y -= h + 8;
        idx += fit;
        if (idx < wrapped.length) { page = doc.addPage([pw, ph]); y = ph - m; }
      }
      fenceLines = [];
      void boxH;
    };

    for (const raw of lines) {
      if (/^```/.test(raw.trim())) {
        if (inFence) { inFence = false; flushFence(); }
        else inFence = true;
        continue;
      }
      if (inFence) { fenceLines.push(raw); continue; }
      if (!raw.trim()) { y -= baseSize * 0.7; continue; }
      if (/^---+$/.test(raw.trim()) || /^\*\*\*+$/.test(raw.trim())) {
        ensureSpace(16);
        y -= 6;
        page.drawLine({ start: { x: m, y }, end: { x: pw - m, y }, thickness: 0.8, color: PL.rgb(0.7, 0.7, 0.7) });
        y -= 10;
        continue;
      }
      const hMatch = raw.match(/^(#{1,3})\s+(.*)$/);
      if (hMatch) {
        const lvl = hMatch[1].length;
        const sz = lvl === 1 ? baseSize * 1.9 : lvl === 2 ? baseSize * 1.45 : baseSize * 1.2;
        y -= lvl === 1 ? 6 : 4;
        ensureSpace(sz * 1.6);
        for (const wl of wrapText(hMatch[2], fBold, sz, maxW)) {
          ensureSpace(sz * 1.3);
          page.drawText(wl, { x: m, y: y - sz * 0.1, size: sz, font: fBold, color: PL.rgb(0.08, 0.08, 0.12) });
          y -= sz * 1.3;
        }
        if (lvl === 1) {
          page.drawLine({ start: { x: m, y: y + 4 }, end: { x: pw - m, y: y + 4 }, thickness: 1.2, color: PL.rgb(0.25, 0.25, 0.35) });
        }
        y -= 5;
        continue;
      }
      if (/^>\s*/.test(raw)) {
        const qt = raw.replace(/^>\s*/, "");
        const startY = y;
        drawRichParagraph(qt, baseSize, PL.rgb(0.32, 0.32, 0.38), 16, fObl);
        if (startY > y) {
          page.drawLine({ start: { x: m + 5, y: startY + baseSize * 0.4 }, end: { x: m + 5, y: y + baseSize * 0.5 }, thickness: 2.5, color: PL.rgb(0.55, 0.55, 0.65) });
        }
        y -= 3;
        continue;
      }
      const bMatch = raw.match(/^\s*[-*]\s+(.*)$/);
      if (bMatch) {
        ensureSpace(baseSize * 1.4);
        page.drawText("•", { x: m + 4, y: y - baseSize * 0.05, size: baseSize, font: fBold, color: PL.rgb(0.15, 0.15, 0.18) });
        drawRichParagraph(bMatch[1], baseSize, PL.rgb(0.12, 0.12, 0.14), 16);
        continue;
      }
      const nMatch = raw.match(/^\s*(\d+[.)])\s+(.*)$/);
      if (nMatch) {
        ensureSpace(baseSize * 1.4);
        page.drawText(nMatch[1], { x: m + 2, y: y - baseSize * 0.05, size: baseSize, font: fBold, color: PL.rgb(0.15, 0.15, 0.18) });
        drawRichParagraph(nMatch[2], baseSize, PL.rgb(0.12, 0.12, 0.14), 22);
        continue;
      }
      drawRichParagraph(raw, baseSize, PL.rgb(0.1, 0.1, 0.12), 0);
    }
    if (inFence) flushFence();

    if (o.pageNums) {
      const pgs = doc.getPages();
      pgs.forEach((p, idx) => {
        const s = (idx + 1) + " / " + pgs.length;
        p.drawText(s, { x: pw / 2 - fReg.widthOfTextAtSize(s, 9) / 2, y: 24, size: 9, font: fReg, color: PL.rgb(0.45, 0.45, 0.45) });
      });
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, (files[0] ? api.baseName(files[0]).replace(/\.md$|\.txt$/i, "") : "markdown-note") + ".pdf");
    return "Built " + doc.getPageCount() + "-page Markdown PDF (" + api.fmtBytes(blob.size) + ").";
  });

  // 17. Plain Text to PDF
  addTool({
    id: "text-to-pdf", name: "Text to PDF", cat: "convert", min: 0, multi: false,
    accept: ".txt,text/plain", acceptLabel: "Text files (.txt)",
    dz: "Optional: drop a .txt file — or type/paste text below!",
    icon: MC + "items/writable_book.png", rarity: "#ffff55", ench: "Scribe II",
    runLabel: "Build PDF",
    desc: "Turn plain text or a .txt file into a cleanly formatted PDF with your font, size, margins & page numbers.",
    opts: [
      { key: "text", type: "textarea", label: "Text content (optional if dropping a .txt file):", rows: 6, def: "Your text goes here!\n\nDrop any .txt file above or paste notes right into this box to craft a clean vector PDF." },
      { cols: [
        { key: "font", type: "select", label: "Font:", def: "Helvetica", options: [["Helvetica (sans)", "Helvetica"], ["Times Roman (serif)", "TimesRoman"], ["Courier (mono)", "Courier"]] },
        { key: "fontSize", type: "number", label: "Font size (pt):", def: 11, min: 7, max: 24 }
      ]},
      { cols: [
        { key: "size", type: "select", label: "Page size:", def: "a4", options: [["A4", "a4"], ["US Letter", "letter"]] },
        { key: "margin", type: "number", label: "Margin (pt):", def: 50, min: 18, max: 120 }
      ]},
      { key: "pageNums", type: "checkbox", label: "Show page numbers at bottom", def: true }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const text = files[0] ? await files[0].text() : String(o.text || "");
    if (!text.trim()) throw new Error("Drop a .txt file or enter text above.");
    const [pw, ph] = getPageSize(o.size, "portrait");
    const m = Math.max(18, Math.min(120, Number(o.margin) || 50));
    const fs = Math.max(7, Math.min(24, Number(o.fontSize) || 11));
    const lh = fs * 1.45;
    const doc = await PL.PDFDocument.create();
    const font = await doc.embedFont(PL.StandardFonts[o.font] || PL.StandardFonts.Helvetica);
    const wrapped = wrapText(text, font, fs, pw - m * 2);
    let page = doc.addPage([pw, ph]), y = ph - m - fs;
    for (const line of wrapped) {
      if (y < m) { page = doc.addPage([pw, ph]); y = ph - m - fs; }
      if (line) page.drawText(line, { x: m, y, size: fs, font, color: PL.rgb(0.08, 0.08, 0.1) });
      y -= lh;
    }
    if (o.pageNums) {
      doc.getPages().forEach((p, idx, arr) => {
        const s = "Page " + (idx + 1) + " of " + arr.length;
        p.drawText(s, { x: pw / 2 - font.widthOfTextAtSize(s, 9) / 2, y: Math.max(16, m / 2 - 4), size: 9, font, color: PL.rgb(0.45, 0.45, 0.45) });
      });
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, (files[0] ? api.baseName(files[0]).replace(/\.txt$/i, "") : "notes") + ".pdf");
    return "Converted " + wrapped.length + " lines into " + doc.getPageCount() + " PDF page(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 18. CSV to PDF
  function parseCsv(text, delim) {
    const rows = [];
    let row = [], cur = "", inQ = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i], next = text[i + 1];
      if (inQ) {
        if (ch === '"' && next === '"') { cur += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cur += ch;
      } else {
        if (ch === '"') inQ = true;
        else if (ch === delim) { row.push(cur); cur = ""; }
        else if (ch === "\r" && next === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; i++; }
        else if (ch === "\n" || ch === "\r") { row.push(cur); rows.push(row); row = []; cur = ""; }
        else cur += ch;
      }
    }
    if (cur.length || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(r => r.some(c => String(c).trim() !== ""));
  }

  addTool({
    id: "csv-to-pdf", name: "CSV Table to PDF", cat: "convert", min: 0, multi: false,
    accept: ".csv,.tsv,text/csv", acceptLabel: "CSV / TSV files",
    dz: "Optional: drop a .csv/.tsv file — or paste CSV rows below!",
    icon: MC + "blocks/bookshelf.png", rarity: "#55ffff", ench: "Tabulate III",
    runLabel: "Build Table PDF",
    desc: "Auto-detects comma/semicolon/tab CSV and renders crisp bordered tables with header repeat & page breaks.",
    opts: [
      { key: "csv", type: "textarea", label: "CSV data (optional if dropping a file):", rows: 5, def: "Item,Category,Stack,Enchanted\nChain,Organize,64,Yes\nShears,Organize,1,Yes\nPainting,Convert,64,Yes\nCompass,Organize,64,Yes" },
      { cols: [
        { key: "orient", type: "select", label: "Orientation:", def: "auto", options: [["Auto (wide=landscape)", "auto"], ["Portrait", "portrait"], ["Landscape", "landscape"]] },
        { key: "fontSize", type: "number", label: "Font size (pt):", def: 9, min: 6, max: 14 }
      ]},
      { key: "headerColor", type: "color", label: "Header fill color:", def: "#2f4f4f" }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const raw = files[0] ? await files[0].text() : String(o.csv || "");
    if (!raw.trim()) throw new Error("Drop a .csv file or paste CSV data above.");
    const firstLine = raw.split(/\r?\n/)[0] || "";
    const counts = { ",": (firstLine.match(/,/g) || []).length, ";": (firstLine.match(/;/g) || []).length, "\t": (firstLine.match(/\t/g) || []).length };
    const delim = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || ",";
    const rows = parseCsv(raw, delim);
    if (!rows.length) throw new Error("No rows found in CSV.");
    const colCount = Math.max.apply(null, rows.map(r => r.length));
    const orient = o.orient === "auto" ? (colCount > 5 ? "landscape" : "portrait") : o.orient;
    const [pw, ph] = getPageSize("a4", orient);
    const m = 36, availW = pw - m * 2, colW = availW / colCount;
    const fs = Math.max(6, Math.min(14, Number(o.fontSize) || 9));
    const lh = fs * 1.32, pad = 4;

    const doc = await PL.PDFDocument.create();
    const fReg = await doc.embedFont(PL.StandardFonts.Helvetica);
    const fBold = await doc.embedFont(PL.StandardFonts.HelveticaBold);
    const hdrCol = hexToRgb(PL, o.headerColor);

    const drawRow = (pg, cells, yTop, isHdr) => {
      const f = isHdr ? fBold : fReg;
      const wrappedCols = [];
      let maxLines = 1;
      for (let c = 0; c < colCount; c++) {
        const wl = wrapText(cells[c] || "", f, fs, Math.max(8, colW - pad * 2));
        wrappedCols.push(wl.length ? wl : [""]);
        if (wl.length > maxLines) maxLines = wl.length;
      }
      const rowH = maxLines * lh + pad * 2;
      pg.drawRectangle({ x: m, y: yTop - rowH, width: availW, height: rowH, color: isHdr ? hdrCol : PL.rgb(1, 1, 1), borderWidth: 0.5, borderColor: PL.rgb(0.65, 0.65, 0.65) });
      for (let c = 0; c < colCount; c++) {
        const x = m + c * colW;
        if (c > 0) pg.drawLine({ start: { x, y: yTop }, end: { x, y: yTop - rowH }, thickness: 0.4, color: PL.rgb(0.75, 0.75, 0.75) });
        let cy = yTop - pad - fs * 0.85;
        for (const line of wrappedCols[c]) {
          if (line) pg.drawText(line, { x: x + pad, y: cy, size: fs, font: f, color: isHdr ? PL.rgb(1, 1, 1) : PL.rgb(0.1, 0.1, 0.12) });
          cy -= lh;
        }
      }
      return rowH;
    };

    const header = rows[0];
    let page = doc.addPage([pw, ph]);
    let y = ph - m;
    const hdrHeight = drawRow(page, header, y, true);
    y -= hdrHeight;

    for (let r = 1; r < rows.length; r++) {
      const estLines = Math.max.apply(null, Array.from({ length: colCount }, (_, c) => wrapText(rows[r][c] || "", fReg, fs, Math.max(8, colW - pad * 2)).length || 1));
      const estH = estLines * lh + pad * 2;
      if (y - estH < m) {
        page = doc.addPage([pw, ph]);
        y = ph - m;
        y -= drawRow(page, header, y, true);
      }
      y -= drawRow(page, rows[r], y, false);
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, (files[0] ? api.baseName(files[0]).replace(/\.csv$|\.tsv$/i, "") : "table") + ".pdf");
    return "Rendered " + rows.length + " row(s) x " + colCount + " col(s) into " + doc.getPageCount() + " page(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 19. Convert & Resize Images
  addTool({
    id: "convert-images", name: "Convert & Resize Images", cat: "convert", min: 1, multi: true,
    accept: "image/png,image/jpeg,image/webp,image/*", acceptLabel: "images (PNG/JPG/WebP)",
    icon: MC + "blocks/furnace_front.png", rarity: "#55ffff", ench: "Smelt III",
    runLabel: "Convert Images",
    desc: "Batch-convert PNG, JPG or WebP images to another format, optionally cap max size, and download as ZIP.",
    opts: [
      { cols: [
        { key: "format", type: "select", label: "Output format:", def: "image/webp", options: [["WebP", "image/webp"], ["PNG", "image/png"], ["JPG", "image/jpeg"]] },
        { key: "quality", type: "range", label: "Quality (JPG/WebP):", def: 86, min: 30, max: 100, suffix: "%" }
      ]},
      { cols: [
        { key: "maxDim", type: "number", label: "Max width/height px (0 = keep):", def: 0, min: 0, max: 8000 },
        { key: "asZip", type: "checkbox", label: "Bundle multiple into ZIP", def: true }
      ]}
    ]
  }, async (files, o, api) => {
    const extMap = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
    const entries = [];
    const maxDim = Math.max(0, Number(o.maxDim) || 0);
    let actualExt = extMap[o.format] || "png";
    let note = "";
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const img = await fileToImage(f);
      let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      if (maxDim > 0 && (w > maxDim || h > maxDim)) {
        const s = maxDim / Math.max(w, h);
        w = Math.max(1, Math.round(w * s)); h = Math.max(1, Math.round(h * s));
      }
      const cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      const ctx = cv.getContext("2d");
      if (o.format === "image/jpeg") { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, h); }
      ctx.drawImage(img, 0, 0, w, h);
      const res = await canvasToBytes(cv, o.format, (Number(o.quality) || 86) / 100);
      if (o.format === "image/webp" && res.mime !== "image/webp") {
        actualExt = "png";
        note = " (browser fell back to PNG)";
      }
      const nm = f.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "-") || ("img-" + (i + 1));
      entries.push({ name: nm + "." + actualExt, bytes: res.bytes, blob: res.blob });
    }
    if (entries.length === 1) {
      api.downloadBlob(entries[0].blob, entries[0].name);
      return "Converted 1 image to " + actualExt.toUpperCase() + " (" + api.fmtBytes(entries[0].blob.size) + ")" + note + ".";
    }
    if (o.asZip !== false) {
      const zip = zipFiles(entries.map(e => ({ name: e.name, data: e.bytes })));
      api.downloadBlob(zip, "converted-images-" + actualExt + ".zip");
      return "Converted " + entries.length + " image(s) to " + actualExt.toUpperCase() + " ZIP (" + api.fmtBytes(zip.size) + ")" + note + ".";
    }
    await api.downloadAll(entries.map(e => ({ blob: e.blob, name: e.name })));
    return "Downloaded " + entries.length + " converted " + actualExt.toUpperCase() + " file(s)" + note + ".";
  });

  // 20. PDF to Tall Vertical Image
  addTool({
    id: "pdf-tall-image", name: "PDF to Tall Strip", cat: "convert", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/lead.png", rarity: "#ffff55", ench: "Stitch II",
    runLabel: "Build Tall PNG",
    desc: "Stitch every PDF page vertically into one long scrollable PNG (auto-caps at 16,000px height safely).",
    opts: [
      { cols: [
        { key: "width", type: "select", label: "Strip width:", def: 1000, options: [["800 px", 800], ["1000 px", 1000], ["1280 px", 1280]] },
        { key: "gap", type: "number", label: "Gap between pages (px):", def: 12, min: 0, max: 60 }
      ]},
      { key: "bg", type: "color", label: "Background gap color:", def: "#d4d4d4" },
      { type: "note", text: "Outputs a single PNG image (pages are rasterized — text not selectable)." }
    ]
  }, async (files, o, api) => {
    const pdfDoc = await loadPdfJsDoc(api, files[0]);
    const targetW = Number(o.width) || 1000;
    const gap = Math.max(0, Number(o.gap) || 0);
    const MAX_H = 16000;
    const dims = [];
    let rawH = 0;
    for (let i = 1; i <= pdfDoc.numPages; i++) {
      const p = await pdfDoc.getPage(i);
      const vp = p.getViewport({ scale: 1 });
      const sc = targetW / vp.width;
      const h = Math.round(vp.height * sc);
      dims.push({ i, sc, w: targetW, h });
      rawH += h + (i < pdfDoc.numPages ? gap : 0);
    }
    const down = rawH > MAX_H ? (MAX_H / rawH) : 1;
    const outW = Math.max(1, Math.round(targetW * down));
    const outH = Math.max(1, Math.round(rawH * down));
    const outGap = Math.round(gap * down);
    const cv = document.createElement("canvas");
    cv.width = outW; cv.height = outH;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = o.bg || "#d4d4d4";
    ctx.fillRect(0, 0, outW, outH);
    let cy = 0;
    for (const d of dims) {
      api.setStatus("Stitching page " + d.i + " of " + pdfDoc.numPages + "...", "working");
      const rendered = await renderPageCanvas(pdfDoc, d.i, d.sc * down, "#ffffff");
      ctx.drawImage(rendered.canvas, 0, cy, outW, rendered.canvas.height);
      cy += rendered.canvas.height + outGap;
    }
    const blob = await canvasToBlob(cv, "image/png");
    api.downloadBlob(blob, api.baseName(files[0]) + "-strip.png");
    const capNote = down < 1 ? " (auto-scaled to stay within 16,000px canvas limit)" : "";
    return "Stitched " + pdfDoc.numPages + " page(s) into " + outW + "×" + outH + "px PNG (" + api.fmtBytes(blob.size) + ")" + capNote + ".";
  });

  // 21. Contact Sheet PDF
  addTool({
    id: "contact-sheet", name: "Contact Sheet PDF", cat: "convert", min: 1, multi: false,
    accept: ".pdf", icon: MC + "blocks/glowstone.png", rarity: "#ff55ff", ench: "Gallery II",
    runLabel: "Build Contact Sheet",
    desc: "Generate a thumbnail overview sheet of every PDF page with page numbers underneath.",
    opts: [
      { cols: [
        { key: "cols", type: "select", label: "Columns per row:", def: 4, options: [["3", 3], ["4", 4], ["5", 5], ["6", 6]] },
        { key: "rows", type: "select", label: "Rows per sheet:", def: 5, options: [["3", 3], ["4", 4], ["5", 5], ["6", 6]] }
      ]},
      { key: "size", type: "select", label: "Sheet size:", def: "a4", options: [["A4 Portrait", "a4"], ["US Letter", "letter"]] }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const pdfDoc = await loadPdfJsDoc(api, files[0]);
    const cols = Number(o.cols) || 4, rows = Number(o.rows) || 5;
    const perPage = cols * rows;
    const [sw, sh] = getPageSize(o.size, "portrait");
    const m = 28, gap = 10, labelH = 14, hdrH = 26;
    const cellW = (sw - m * 2 - gap * (cols - 1)) / cols;
    const cellH = (sh - m * 2 - hdrH - gap * (rows - 1)) / rows;

    const out = await PL.PDFDocument.create();
    const font = await out.embedFont(PL.StandardFonts.HelveticaBold);
    const fSmall = await out.embedFont(PL.StandardFonts.Helvetica);

    let pg = null;
    for (let i = 0; i < pdfDoc.numPages; i++) {
      if (i % perPage === 0) {
        pg = out.addPage([sw, sh]);
        pg.drawText(winAnsiSafe(files[0].name) + " — Contact Sheet", { x: m, y: sh - m - 12, size: 11, font, color: PL.rgb(0.15, 0.15, 0.18) });
      }
      const pos = i % perPage;
      const c = pos % cols, r = Math.floor(pos / cols);
      const x = m + c * (cellW + gap);
      const y = sh - m - hdrH - (r + 1) * cellH - r * gap;
      const { canvas } = await renderPageCanvas(pdfDoc, i + 1, 0.55, "#ffffff");
      const jpg = await canvasToBytes(canvas, "image/jpeg", 0.78);
      const img = await out.embedJpg(jpg.bytes);
      const sc = Math.min((cellW - 4) / img.width, (cellH - labelH - 4) / img.height);
      const dw = img.width * sc, dh = img.height * sc;
      pg.drawRectangle({ x, y: y + labelH, width: cellW, height: cellH - labelH, color: PL.rgb(0.95, 0.95, 0.95), borderWidth: 0.5, borderColor: PL.rgb(0.7, 0.7, 0.7) });
      pg.drawImage(img, { x: x + (cellW - dw) / 2, y: y + labelH + (cellH - labelH - dh) / 2, width: dw, height: dh });
      const lbl = "Page " + (i + 1);
      pg.drawText(lbl, { x: x + cellW / 2 - fSmall.widthOfTextAtSize(lbl, 7.5) / 2, y: y + 3, size: 7.5, font: fSmall, color: PL.rgb(0.3, 0.3, 0.3) });
    }
    const blob = await api.savePdfBlob(out);
    api.downloadBlob(blob, api.baseName(files[0]) + "-contact-sheet.pdf");
    return "Built " + out.getPageCount() + "-sheet thumbnail overview for " + pdfDoc.numPages + " page(s) (" + api.fmtBytes(blob.size) + ").";
  });
  /* =========================================================================
     CATEGORY 3: EDIT & STAMP (10 tools)
     ========================================================================= */

  // 22. Watermark Text
  addTool({
    id: "watermark-text", name: "Text Watermark", cat: "edit", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/glow_ink_sac.png", rarity: "#55ffff", ench: "Mark III",
    runLabel: "Add Watermark",
    desc: "Stamp translucent text centered or tiled diagonally across any pages with Multiply or Normal blending.",
    opts: [
      { key: "text", type: "text", label: "Watermark text:", def: "CONFIDENTIAL", placeholder: "e.g. DRAFT" },
      { cols: [
        { key: "layout", type: "choice", label: "Layout:", def: "center", options: [["Center", "center"], ["Tile grid", "tile"]] },
        { key: "blend", type: "select", label: "Blend mode:", def: "Multiply", options: [["Multiply", "Multiply"], ["Normal", "Normal"]] }
      ]},
      { cols: [
        { key: "angle", type: "number", label: "Angle (deg):", def: 35, min: -90, max: 90 },
        { key: "size", type: "number", label: "Font size (0 = auto):", def: 0, min: 0, max: 180 }
      ]},
      { cols: [
        { key: "opacity", type: "range", label: "Opacity:", def: 22, min: 5, max: 95, suffix: "%" },
        { key: "color", type: "color", label: "Color:", def: "#b91c1c" }
      ]},
      { key: "pages", type: "text", label: "Pages (blank = all):", def: "", placeholder: "e.g. 1-3" }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const txt = winAnsiSafe(o.text || "").trim();
    if (!txt) throw new Error("Type watermark text first.");
    const doc = await api.openPdfDoc(files[0]);
    const font = await doc.embedFont(PL.StandardFonts.HelveticaBold);
    const idxs = (o.pages && String(o.pages).trim() && String(o.pages).trim().toLowerCase() !== "all") ? api.parsePageSpec(String(o.pages), doc.getPageCount(), "Pages") : Array.from({length: doc.getPageCount()}, (_,i)=>i);
    const col = hexToRgb(PL, o.color);
    const opacity = Math.max(0.05, Math.min(1, (Number(o.opacity) || 22) / 100));
    const angle = Number(o.angle) || 0;
    const rad = angle * Math.PI / 180;
    const blendMode = PL.BlendMode[o.blend] || PL.BlendMode.Normal;

    for (const i of idxs) {
      const p = doc.getPage(i);
      const { width: W, height: H } = p.getSize();
      const autoSize = o.layout === "tile" ? Math.min(W, H) * 0.055 : Math.max(24, Math.min(96, (Math.min(W, H) * 0.72) / Math.max(3, txt.length * 0.58)));
      const sz = Number(o.size) > 0 ? Number(o.size) : autoSize;
      const tw = font.widthOfTextAtSize(txt, sz);
      if (o.layout === "tile") {
        const stepX = Math.max(tw + 48, 160), stepY = Math.max(sz * 3.4, 120);
        for (let yy = -H * 0.2; yy < H * 1.2; yy += stepY) {
          for (let xx = -W * 0.2; xx < W * 1.2; xx += stepX) {
            p.drawText(txt, { x: xx, y: yy, size: sz, font, color: col, opacity, rotate: PL.degrees(angle), blendMode });
          }
        }
      } else {
        const cx = W / 2 - (tw / 2) * Math.cos(rad) + (sz / 3) * Math.sin(rad);
        const cy = H / 2 - (tw / 2) * Math.sin(rad) - (sz / 3) * Math.cos(rad);
        p.drawText(txt, { x: cx, y: cy, size: sz, font, color: col, opacity, rotate: PL.degrees(angle), blendMode });
      }
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, api.baseName(files[0]) + "-watermarked.pdf");
    return "Added text watermark to " + idxs.length + " page(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 23. Watermark Image / Logo
  addTool({
    id: "watermark-image", name: "Logo Watermark", cat: "edit", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/totem_of_undying.png", rarity: "#ff55ff", ench: "Emblem II",
    runLabel: "Stamp Logo",
    desc: "Overlay a PNG/JPG/WebP logo onto chosen PDF pages with custom position, scale, and opacity.",
    opts: [
      { key: "logo", type: "file", label: "Logo image (PNG / JPG / WebP):", accept: "image/*", buttonLabel: "Pick Logo..." },
      { cols: [
        { key: "pos", type: "select", label: "Position:", def: "center", options: [["Center", "center"], ["Bottom Right", "br"], ["Bottom Left", "bl"], ["Top Right", "tr"], ["Top Left", "tl"]] },
        { key: "widthPct", type: "range", label: "Logo width:", def: 30, min: 5, max: 90, suffix: "%" }
      ]},
      { cols: [
        { key: "opacity", type: "range", label: "Opacity:", def: 35, min: 5, max: 100, suffix: "%" },
        { key: "pages", type: "text", label: "Pages (blank = all):", def: "", placeholder: "e.g. 1-3" }
      ]}
    ]
  }, async (files, o, api) => {
    if (!o.logo) throw new Error("Choose a logo image using the Pick Logo button.");
    const doc = await api.openPdfDoc(files[0]);
    const img = await embedAnyImage(doc, o.logo);
    const idxs = (o.pages && String(o.pages).trim() && String(o.pages).trim().toLowerCase() !== "all") ? api.parsePageSpec(String(o.pages), doc.getPageCount(), "Pages") : Array.from({length: doc.getPageCount()}, (_,i)=>i);
    const pct = Math.max(0.05, Math.min(0.95, (Number(o.widthPct) || 30) / 100));
    const opacity = Math.max(0.05, Math.min(1, (Number(o.opacity) || 35) / 100));
    const m = 28;
    for (const i of idxs) {
      const p = doc.getPage(i);
      const { width: W, height: H } = p.getSize();
      const dw = W * pct, dh = img.height * (dw / img.width);
      let x = (W - dw) / 2, y = (H - dh) / 2;
      if (o.pos === "br") { x = W - dw - m; y = m; }
      else if (o.pos === "bl") { x = m; y = m; }
      else if (o.pos === "tr") { x = W - dw - m; y = H - dh - m; }
      else if (o.pos === "tl") { x = m; y = H - dh - m; }
      p.drawImage(img, { x, y, width: dw, height: dh, opacity });
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, api.baseName(files[0]) + "-logo.pdf");
    return "Stamped logo onto " + idxs.length + " page(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 24. Page Numbers
  addTool({
    id: "page-numbers", name: "Page Numbers", cat: "edit", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/iron_nugget.png", rarity: "#ffff55", ench: "Count III",
    runLabel: "Number Pages",
    desc: "Stamp clean page numbers in any corner or center using custom formats and starting number.",
    opts: [
      { cols: [
        { key: "pos", type: "select", label: "Position:", def: "bottom-center", options: [["Bottom center", "bottom-center"], ["Bottom right", "bottom-right"], ["Bottom left", "bottom-left"], ["Top center", "top-center"], ["Top right", "top-right"], ["Top left", "top-left"]] },
        { key: "format", type: "select", label: "Format:", def: "Page {n} of {total}", options: [["Page 1 of N", "Page {n} of {total}"], ["1 / N", "{n} / {total}"], ["1", "{n}"], ["- 1 -", "- {n} -"]] }
      ]},
      { cols: [
        { key: "start", type: "number", label: "Start numbering at:", def: 1, min: 0, max: 9999 },
        { key: "size", type: "number", label: "Font size (pt):", def: 10, min: 6, max: 24 }
      ]},
      { cols: [
        { key: "color", type: "color", label: "Color:", def: "#333333" },
        { key: "pages", type: "text", label: "Pages (blank = all):", def: "", placeholder: "e.g. 2-10" }
      ]}
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const doc = await api.openPdfDoc(files[0]);
    const font = await doc.embedFont(PL.StandardFonts.Helvetica);
    const idxs = (o.pages && String(o.pages).trim() && String(o.pages).trim().toLowerCase() !== "all") ? api.parsePageSpec(String(o.pages), doc.getPageCount(), "Pages") : Array.from({length: doc.getPageCount()}, (_,i)=>i);
    const col = hexToRgb(PL, o.color);
    const sz = Math.max(6, Math.min(24, Number(o.size) || 10));
    const start = Number(o.start ?? o.startAt ?? 1) || 1;
    const totalCount = doc.getPageCount();
    const pos = String(o.pos || o.position || "bottom-center");
    const fmt = String(o.format || "Page {n} of {total}");
    idxs.forEach((pi, k) => {
      const p = doc.getPage(pi);
      const { width: W, height: H } = p.getSize();
      const n = start + k;
      const label = winAnsiSafe(fmt.replace(/\{n\}/g, String(n)).replace(/\{total\}/g, String(totalCount)).replace(/n_of_total/g, n + " / " + totalCount).replace(/^n$/g, String(n)));
      const tw = font.widthOfTextAtSize(label, sz);
      const x = pos.includes("left") ? 28 : pos.includes("right") ? W - tw - 28 : (W - tw) / 2;
      const y = pos.startsWith("top") ? H - 24 : 20;
      p.drawText(label, { x, y, size: sz, font, color: col });
    });
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, api.baseName(files[0]) + "-numbered.pdf");
    return "Numbered " + idxs.length + " page(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 25. Header & Footer
  addTool({
    id: "header-footer", name: "Header & Footer", cat: "edit", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/gold_ingot.png", rarity: "#ffff55", ench: "Margin II",
    runLabel: "Add Header/Footer",
    desc: "Add running headers and footers with {page}, {pages}, {date}, and {title} placeholders.",
    opts: [
      { key: "header", type: "text", label: "Header text:", def: "{title}", placeholder: "e.g. {title} — {date}" },
      { key: "footer", type: "text", label: "Footer text:", def: "Page {page} of {pages} · {date}", placeholder: "e.g. Confidential" },
      { cols: [
        { key: "align", type: "choice", label: "Align:", def: "center", options: [["Left", "left"], ["Center", "center"], ["Right", "right"]] },
        { key: "size", type: "number", label: "Size (pt):", def: 9, min: 6, max: 18 }
      ]},
      { key: "color", type: "color", label: "Color:", def: "#444444" }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const doc = await api.openPdfDoc(files[0]);
    const font = await doc.embedFont(PL.StandardFonts.Helvetica);
    const col = hexToRgb(PL, o.color);
    const sz = Math.max(6, Math.min(18, Number(o.size) || 9));
    const total = doc.getPageCount();
    const title = doc.getTitle() || api.baseName(files[0]);
    const date = todayStr();
    const fill = (tpl, n) => winAnsiSafe(String(tpl || "").replace(/\{page\}/g, n).replace(/\{pages\}/g, total).replace(/\{date\}/g, date).replace(/\{title\}/g, title));
    for (let i = 0; i < total; i++) {
      const p = doc.getPage(i);
      const { width: W, height: H } = p.getSize();
      const ht = fill(o.header, i + 1), ft = fill(o.footer, i + 1);
      if (ht) {
        const tw = font.widthOfTextAtSize(ht, sz);
        const x = o.align === "left" ? 28 : o.align === "right" ? W - tw - 28 : (W - tw) / 2;
        p.drawText(ht, { x, y: H - 22, size: sz, font, color: col });
      }
      if (ft) {
        const tw = font.widthOfTextAtSize(ft, sz);
        const x = o.align === "left" ? 28 : o.align === "right" ? W - tw - 28 : (W - tw) / 2;
        p.drawText(ft, { x, y: 18, size: sz, font, color: col });
      }
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, api.baseName(files[0]) + "-hf.pdf");
    return "Applied header & footer to " + total + " page(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 26. Bates Numbering
  addTool({
    id: "bates-number", name: "Bates Numbering", cat: "edit", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/blaze_rod.png", rarity: "#55ffff", ench: "Archive IV",
    runLabel: "Apply Bates Stamp",
    desc: "Stamp legal/archival Bates IDs (e.g. DOC-000101) with zero-padding across every page.",
    opts: [
      { cols: [
        { key: "prefix", type: "text", label: "Prefix:", def: "DOC-", placeholder: "e.g. EXH-" },
        { key: "suffix", type: "text", label: "Suffix:", def: "", placeholder: "optional" }
      ]},
      { cols: [
        { key: "start", type: "number", label: "Start #:", def: 1, min: 0, max: 9999999 },
        { key: "digits", type: "number", label: "Zero-pad digits:", def: 6, min: 1, max: 10 }
      ]},
      { cols: [
        { key: "pos", type: "select", label: "Corner:", def: "bottom-right", options: [["Bottom right", "bottom-right"], ["Bottom left", "bottom-left"], ["Top right", "top-right"], ["Top left", "top-left"]] },
        { key: "size", type: "number", label: "Font size:", def: 10, min: 7, max: 18 }
      ]}
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const doc = await api.openPdfDoc(files[0]);
    const font = await doc.embedFont(PL.StandardFonts.CourierBold);
    const start = Math.max(0, Math.round(Number(o.start) || 1));
    const digits = Math.max(1, Math.min(10, Math.round(Number(o.digits) || 6)));
    const sz = Math.max(7, Math.min(18, Number(o.size) || 10));
    const total = doc.getPageCount();
    const fmt = n => winAnsiSafe((o.prefix || "") + String(n).padStart(digits, "0") + (o.suffix || ""));
    for (let i = 0; i < total; i++) {
      const p = doc.getPage(i);
      const { width: W, height: H } = p.getSize();
      const s = fmt(start + i);
      const tw = font.widthOfTextAtSize(s, sz);
      const x = o.pos.includes("right") ? W - tw - 24 : 24;
      const y = o.pos.startsWith("top") ? H - 24 : 18;
      p.drawRectangle({ x: x - 3, y: y - 2, width: tw + 6, height: sz + 5, color: PL.rgb(1, 1, 1), opacity: 0.85 });
      p.drawText(s, { x, y, size: sz, font, color: PL.rgb(0.05, 0.05, 0.1) });
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, api.baseName(files[0]) + "-bates.pdf");
    return "Stamped " + fmt(start) + " -> " + fmt(start + total - 1) + " (" + api.fmtBytes(blob.size) + ").";
  });

  // 27. Rubber Stamp Label
  addTool({
    id: "stamp-label", name: "Rubber Stamp", cat: "edit", min: 1, multi: false,
    accept: ".pdf", icon: MC + "blocks/target_side.png", rarity: "#ff55ff", ench: "Seal II",
    runLabel: "Stamp Pages",
    desc: "Drop a bold boxed rubber stamp (DRAFT, APPROVED, CONFIDENTIAL, etc.) onto chosen pages.",
    opts: [
      { key: "preset", type: "select", label: "Preset label:", def: "APPROVED", options: [["APPROVED", "APPROVED"], ["DRAFT", "DRAFT"], ["CONFIDENTIAL", "CONFIDENTIAL"], ["REJECTED", "REJECTED"], ["COPY", "COPY"], ["VOID", "VOID"], ["FINAL", "FINAL"]] },
      { key: "custom", type: "text", label: "Or custom stamp text:", def: "", placeholder: "overrides preset if filled" },
      { cols: [
        { key: "pos", type: "select", label: "Position:", def: "top-right", options: [["Top right", "top-right"], ["Top left", "top-left"], ["Center", "center"], ["Bottom right", "bottom-right"], ["Bottom left", "bottom-left"]] },
        { key: "angle", type: "number", label: "Tilt angle (deg):", def: -12, min: -45, max: 45 }
      ]},
      { cols: [
        { key: "color", type: "color", label: "Ink color:", def: "#b91c1c" },
        { key: "opacity", type: "range", label: "Opacity:", def: 82, min: 20, max: 100, suffix: "%" }
      ]},
      { key: "pages", type: "text", label: "Pages (blank = all):", def: "", placeholder: "e.g. 1" }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const label = winAnsiSafe((o.custom || "").trim() || o.preset || "APPROVED").toUpperCase();
    const doc = await api.openPdfDoc(files[0]);
    const font = await doc.embedFont(PL.StandardFonts.HelveticaBold);
    const col = hexToRgb(PL, o.color);
    const op = Math.max(0.2, Math.min(1, (Number(o.opacity) || 82) / 100));
    const ang = Number(o.angle) || 0;
    const rad = ang * Math.PI / 180;
    const idxs = (o.pages && String(o.pages).trim() && String(o.pages).trim().toLowerCase() !== "all") ? api.parsePageSpec(String(o.pages), doc.getPageCount(), "Pages") : Array.from({length: doc.getPageCount()}, (_,i)=>i);
    const sz = 24, padX = 14, padY = 8;
    const tw = font.widthOfTextAtSize(label, sz);
    const bw = tw + padX * 2, bh = sz + padY * 2;
    for (const i of idxs) {
      const p = doc.getPage(i);
      const { width: W, height: H } = p.getSize();
      let cx = W / 2, cy = H / 2;
      if (o.pos === "top-right") { cx = W - bw / 2 - 36; cy = H - bh / 2 - 42; }
      else if (o.pos === "top-left") { cx = bw / 2 + 36; cy = H - bh / 2 - 42; }
      else if (o.pos === "bottom-right") { cx = W - bw / 2 - 36; cy = bh / 2 + 42; }
      else if (o.pos === "bottom-left") { cx = bw / 2 + 36; cy = bh / 2 + 42; }
      const rx = cx - (bw / 2) * Math.cos(rad) + (bh / 2) * Math.sin(rad);
      const ry = cy - (bw / 2) * Math.sin(rad) - (bh / 2) * Math.cos(rad);
      p.drawRectangle({ x: rx, y: ry, width: bw, height: bh, borderWidth: 3, borderColor: col, borderOpacity: op, rotate: PL.degrees(ang) });
      const tx = cx - (tw / 2) * Math.cos(rad) + (sz * 0.34) * Math.sin(rad);
      const ty = cy - (tw / 2) * Math.sin(rad) - (sz * 0.34) * Math.cos(rad);
      p.drawText(label, { x: tx, y: ty, size: sz, font, color: col, opacity: op, rotate: PL.degrees(ang) });
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, api.baseName(files[0]) + "-stamped.pdf");
    return 'Stamped "' + label + '" on ' + idxs.length + " page(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 28. Freehand Draw / Annotate on PDF
  addTool({
    id: "draw-on-pdf", name: "Draw on PDF", cat: "edit", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/stick.png", rarity: "#ff55ff", ench: "Sketch III",
    runLabel: "Save Annotated PDF",
    desc: "Preview your PDF page right inside the modal, draw crisp vector ink strokes, and burn them onto chosen pages.",
    opts: [
      { key: "strokes", type: "custom", render: (wrap, o, t, api) => {
        if (!Array.isArray(o.strokes)) o.strokes = [];
        o.penColor = o.penColor || "#dc2626";
        o.penWidth = o.penWidth || 3;
        o.previewPage = o.previewPage || 1;

        const bar = document.createElement("div");
        bar.className = "draw-toolbar";
        const loadBtn = document.createElement("button");
        loadBtn.type = "button"; loadBtn.className = "mc-btn"; loadBtn.textContent = "Load Preview";
        const colInp = document.createElement("input");
        colInp.type = "color"; colInp.value = o.penColor; colInp.className = "opt-color";
        colInp.style.width = "44px"; colInp.style.height = "36px";
        colInp.addEventListener("input", () => { o.penColor = colInp.value; });
        const wSel = document.createElement("select");
        wSel.className = "mc-field mc-select"; wSel.style.width = "auto";
        [[2, "Thin"], [3, "Medium"], [6, "Thick"], [10, "Marker"]].forEach(([v, l]) => {
          const op = document.createElement("option"); op.value = v; op.textContent = l; if (v === o.penWidth) op.selected = true; wSel.appendChild(op);
        });
        wSel.addEventListener("change", () => { o.penWidth = Number(wSel.value) || 3; });
        const undoBtn = document.createElement("button");
        undoBtn.type = "button"; undoBtn.className = "mc-btn"; undoBtn.textContent = "Undo";
        const clearBtn = document.createElement("button");
        clearBtn.type = "button"; clearBtn.className = "mc-btn"; clearBtn.textContent = "Clear";
        bar.append(loadBtn, colInp, wSel, undoBtn, clearBtn);

        const stageWrap = document.createElement("div");
        stageWrap.className = "draw-preview-wrap";
        const stage = document.createElement("div");
        stage.className = "draw-stage";
        const bgCanvas = document.createElement("canvas");
        bgCanvas.width = 420; bgCanvas.height = 540;
        const bgCtx = bgCanvas.getContext("2d");
        bgCtx.fillStyle = "#ffffff"; bgCtx.fillRect(0, 0, bgCanvas.width, bgCanvas.height);
        bgCtx.fillStyle = "#888"; bgCtx.font = "14px sans-serif";
        bgCtx.fillText("Drop a PDF above, then click Load Preview (or draw here)", 24, 260);
        const inkCanvas = document.createElement("canvas");
        inkCanvas.className = "draw-canvas";
        inkCanvas.width = 420; inkCanvas.height = 540;
        inkCanvas.style.position = "absolute"; inkCanvas.style.inset = "0";
        inkCanvas.style.width = "100%"; inkCanvas.style.height = "100%";
        stage.append(bgCanvas, inkCanvas);
        stageWrap.appendChild(stage);

        const status = document.createElement("div");
        status.className = "draw-status";
        const updateStatus = () => { status.textContent = o.strokes.length + " stroke(s) ready to stamp."; };
        updateStatus();

        const redraw = () => {
          const ctx = inkCanvas.getContext("2d");
          ctx.clearRect(0, 0, inkCanvas.width, inkCanvas.height);
          for (const st of o.strokes) {
            if (!st.pts.length) continue;
            ctx.strokeStyle = st.color; ctx.lineWidth = st.width; ctx.lineCap = "round"; ctx.lineJoin = "round";
            ctx.beginPath();
            ctx.moveTo(st.pts[0][0] * inkCanvas.width, st.pts[0][1] * inkCanvas.height);
            for (let i = 1; i < st.pts.length; i++) ctx.lineTo(st.pts[i][0] * inkCanvas.width, st.pts[i][1] * inkCanvas.height);
            ctx.stroke();
          }
          updateStatus();
        };
        redraw();

        let drawing = false, cur = null;
        const ptOf = e => {
          const r = inkCanvas.getBoundingClientRect();
          return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))];
        };
        inkCanvas.addEventListener("pointerdown", e => {
          e.preventDefault(); e.stopPropagation();
          try { inkCanvas.setPointerCapture(e.pointerId); } catch {}
          drawing = true;
          const p = ptOf(e);
          cur = { color: o.penColor, width: o.penWidth, pts: [p, p] };
          o.strokes.push(cur);
          redraw();
        });
        inkCanvas.addEventListener("pointermove", e => {
          if (!drawing || !cur) return;
          e.preventDefault();
          cur.pts.push(ptOf(e));
          redraw();
        });
        const stop = () => { drawing = false; cur = null; };
        inkCanvas.addEventListener("pointerup", stop);
        inkCanvas.addEventListener("pointercancel", stop);

        undoBtn.onclick = () => { o.strokes.pop(); redraw(); };
        clearBtn.onclick = () => { o.strokes.length = 0; redraw(); };
        loadBtn.onclick = async () => {
          const inp = document.getElementById("file-input");
          const filesObj = (api && api.getFiles ? api.getFiles() : []);
          const f = filesObj[0] || (inp && inp.files && inp.files[0]);
          if (!f) { status.textContent = "Drop a PDF file in the dropzone above first!"; return; }
          try {
            status.textContent = "Rendering page preview...";
            const pdfjsLib = window.pdfjsLib;
            pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("vendor/pdf.worker.min.js", window.location.href).href;
            const raw = new Uint8Array(await f.arrayBuffer());
            const pd = await pdfjsLib.getDocument({ data: raw.slice() }).promise;
            const pNum = Math.max(1, Math.min(pd.numPages, Number(o.previewPage) || 1));
            const pg = await pd.getPage(pNum);
            const baseVp = pg.getViewport({ scale: 1 });
            const scale = Math.min(1.4, 520 / baseVp.width);
            const vp = pg.getViewport({ scale });
            bgCanvas.width = inkCanvas.width = Math.round(vp.width);
            bgCanvas.height = inkCanvas.height = Math.round(vp.height);
            bgCtx.fillStyle = "#ffffff"; bgCtx.fillRect(0, 0, bgCanvas.width, bgCanvas.height);
            await pg.render({ canvasContext: bgCtx, viewport: vp }).promise;
            redraw();
            status.textContent = "Loaded page " + pNum + " of " + pd.numPages + ". Draw right on top!";
          } catch (err) {
            status.textContent = "Could not load preview: " + (err.message || err);
          }
        };

        wrap.append(bar, stageWrap, status);
      }},
      { cols: [
        { key: "previewPage", type: "number", label: "Preview page #:", def: 1, min: 1, max: 999 },
        { key: "applyTo", type: "text", label: "Stamp onto pages (blank = 1):", def: "1", placeholder: "e.g. 1 or 1-3" }
      ]}
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    if (!o.strokes || !o.strokes.length) throw new Error("Draw at least one stroke on the canvas first.");
    const doc = await api.openPdfDoc(files[0]);
    const idxs = o.applyTo && o.applyTo.trim() ? api.parsePageSpec(o.applyTo, doc.getPageCount(), "Pages") : [0];
    for (const pi of idxs) {
      const p = doc.getPage(pi);
      for (const st of o.strokes) {
        const col = hexToRgb(PL, st.color);
        const thick = Math.max(1, Number(st.width) || 3);
        for (let i = 1; i < st.pts.length; i++) {
          const a = normCanvasToPdf(p, st.pts[i - 1][0], st.pts[i - 1][1]);
          const b = normCanvasToPdf(p, st.pts[i][0], st.pts[i][1]);
          p.drawLine({ start: a, end: b, thickness: thick, color: col, lineCap: PL.LineCapStyle.Round });
        }
      }
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, api.baseName(files[0]) + "-drawn.pdf");
    return "Added " + o.strokes.length + " vector stroke(s) onto " + idxs.length + " page(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 29. True Burn-In Redact Keyword (Rasterizes PDF so text is permanently unrecoverable!)
  addTool({
    id: "redact-keyword", name: "Redact Keywords", cat: "edit", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/ink_sac.png", rarity: "#ff55ff", ench: "Erase V",
    runLabel: "Permanently Redact",
    desc: "Finds keywords and permanently burns opaque redaction bars into rasterized pages — text underneath is gone forever.",
    opts: [
      { key: "keywords", type: "text", label: "Keywords to redact (comma-separated):", def: "", placeholder: "e.g. secret, SSN, 555-0199" },
      { cols: [
        { key: "caseSensitive", type: "checkbox", label: "Case sensitive", def: false },
        { key: "boxColor", type: "color", label: "Redaction bar color:", def: "#000000" }
      ]},
      { cols: [
        { key: "pages", type: "text", label: "Pages (blank = all):", def: "", placeholder: "e.g. 1-4" },
        { key: "dpi", type: "select", label: "Output DPI:", def: 180, options: [["150 DPI", 150], ["180 DPI", 180], ["220 DPI", 220]] }
      ]},
      { type: "note", text: "Honest trade-off: rebuilds a brand-new PDF from flattened images so redacted text cannot be copied or recovered — but text on the whole output PDF is no longer selectable." }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const kws = String(o.keywords || "").split(",").map(s => s.trim()).filter(Boolean);
    if (!kws.length) throw new Error("Enter at least one keyword to redact (comma-separated).");
    const pdfjsLib = api.ensurePdfJs();
    const pdfDoc = await loadPdfJsDoc(api, files[0]);
    const totalP = pdfDoc.numPages; const idxs = (o.pages && String(o.pages).trim() && String(o.pages).trim().toLowerCase() !== "all") ? api.parsePageSpec(String(o.pages), totalP, "Pages") : Array.from({length: totalP}, (_,i)=>i);
    const idxSet = new Set(idxs);
    const scale = (Number(o.dpi) || 180) / 72;
    const out = await PL.PDFDocument.create();
    let totalHits = 0;

    for (let pNum = 1; pNum <= pdfDoc.numPages; pNum++) {
      api.setStatus("Redacting page " + pNum + " of " + pdfDoc.numPages + "...", "working");
      const page = await pdfDoc.getPage(pNum);
      const baseVp = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale });
      const cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.floor(vp.width));
      cv.height = Math.max(1, Math.floor(vp.height));
      const ctx = cv.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;

      if (idxSet.has(pNum - 1)) {
        const tc = await page.getTextContent();
        ctx.fillStyle = o.boxColor || "#000000";
        for (const item of tc.items) {
          if (!item.str || !item.str.trim()) continue;
          const hay = o.caseSensitive ? item.str : item.str.toLowerCase();
          for (const kw of kws) {
            const needle = o.caseSensitive ? kw : kw.toLowerCase();
            let pos = 0;
            while ((pos = hay.indexOf(needle, pos)) !== -1) {
              const tx = pdfjsLib.Util.transform(vp.transform, item.transform);
              const fontH = Math.hypot(tx[2], tx[3]) || Math.abs(tx[0]) || 12;
              const fullW = (item.width || 0) * scale;
              const fracStart = pos / item.str.length;
              const fracLen = needle.length / item.str.length;
              const rx = tx[4] + fullW * fracStart - 2;
              const rw = Math.max(6, fullW * fracLen + 4);
              const ry = tx[5] - fontH * 0.92;
              const rh = fontH * 1.18;
              ctx.fillRect(rx, ry, rw, rh);
              totalHits++;
              pos += needle.length;
            }
          }
        }
      }
      const jpg = await canvasToBytes(cv, "image/jpeg", 0.9);
      const img = await out.embedJpg(jpg.bytes);
      const outPage = out.addPage([baseVp.width, baseVp.height]);
      outPage.drawImage(img, { x: 0, y: 0, width: baseVp.width, height: baseVp.height });
    }
    const blob = await api.savePdfBlob(out);
    api.downloadBlob(blob, api.baseName(files[0]) + "-redacted.pdf");
    return "Permanently redacted " + totalHits + " match(es) across " + pdfDoc.numPages + " flattened page(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 30. PDF Overlay / Stamp PDF onto PDF
  addTool({
    id: "pdf-overlay", name: "Overlay PDF", cat: "edit", min: 2, multi: true,
    accept: ".pdf", icon: MC + "blocks/glass.png", rarity: "#55ffff", ench: "Layer III",
    runLabel: "Overlay PDFs",
    desc: "Layer PDF #2 (letterhead, watermark, or grid) cleanly on top of PDF #1 with vector sharpness & opacity.",
    opts: [
      { key: "mode", type: "choice", label: "Overlay mode:", def: "first-on-all", options: [["PDF #2 page 1 on all pages", "first-on-all"], ["Page-by-page (1->1, 2->2)", "all"]] },
      { key: "opacity", type: "range", label: "Overlay opacity:", def: 65, min: 10, max: 100, suffix: "%" },
      { type: "note", text: "Uses PDF #1 as base and PDF #2 as overlay. Reorder with ↑ ↓ above." }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const base = await api.openPdfDoc(files[0]);
    const ov = await api.openPdfDoc(files[1]);
    const ovPages = ov.getPages();
    ovPages.forEach(ensureStream);
    const out = await PL.PDFDocument.create();
    const basePages = await out.copyPages(base, base.getPageIndices());
    const embOv = await out.embedPages(ovPages);
    const ovRots = ovPages.map(p => normRot(p.getRotation().angle));
    const op = Math.max(0.1, Math.min(1, (Number(o.opacity) || 65) / 100));

    basePages.forEach((p, i) => {
      out.addPage(p);
      const ovIdx = o.mode === "all" ? i : 0;
      if (ovIdx < embOv.length) {
        const { width: W, height: H } = p.getSize();
        placeEmbedded(p, PL, embOv[ovIdx], 0, 0, W, H, { rot: ovRots[ovIdx], opacity: op });
      }
    });
    const blob = await api.savePdfBlob(out);
    api.downloadBlob(blob, api.baseName(files[0]) + "-overlaid.pdf");
    return "Overlaid " + files[1].name + " onto " + basePages.length + " page(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 31. Visual PDF Diff
  addTool({
    id: "pdf-diff", name: "Visual PDF Diff", cat: "edit", min: 2, multi: true,
    accept: ".pdf", icon: MC + "items/spyglass.png", rarity: "#ff55ff", ench: "Compare IV",
    runLabel: "Compare PDFs",
    desc: "Compare two PDFs pixel-by-pixel and generate a visual report PDF highlighting every difference in magenta.",
    opts: [
      { cols: [
        { key: "dpi", type: "select", label: "Scan DPI:", def: 100, options: [["Fast (80 DPI)", 80], ["Standard (100 DPI)", 100], ["Fine (130 DPI)", 130]] },
        { key: "threshold", type: "range", label: "Sensitivity:", def: 28, min: 5, max: 80 }
      ]},
      { type: "note", text: "Compares PDF #1 (A) vs PDF #2 (B). Outputs a side-by-side summary PDF with changed-pixel % per page." }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const docA = await loadPdfJsDoc(api, files[0]);
    const docB = await loadPdfJsDoc(api, files[1]);
    const maxP = Math.max(docA.numPages, docB.numPages);
    const scale = (Number(o.dpi) || 100) / 72;
    const thresh = Number(o.threshold) || 28;
    const out = await PL.PDFDocument.create();
    const fBold = await out.embedFont(PL.StandardFonts.HelveticaBold);
    const fReg = await out.embedFont(PL.StandardFonts.Helvetica);

    const summaryLines = [];
    const pageEntries = [];
    for (let i = 1; i <= maxP; i++) {
      api.setStatus("Diffing page " + i + " of " + maxP + "...", "working");
      const rA = i <= docA.numPages ? await renderPageCanvas(docA, i, scale, "#ffffff") : null;
      const rB = i <= docB.numPages ? await renderPageCanvas(docB, i, scale, "#ffffff") : null;
      const W = Math.max(rA ? rA.canvas.width : 1, rB ? rB.canvas.width : 1);
      const H = Math.max(rA ? rA.canvas.height : 1, rB ? rB.canvas.height : 1);
      const cA = document.createElement("canvas"); cA.width = W; cA.height = H;
      const xA = cA.getContext("2d"); xA.fillStyle = "#fff"; xA.fillRect(0, 0, W, H);
      if (rA) xA.drawImage(rA.canvas, 0, 0);
      const cB = document.createElement("canvas"); cB.width = W; cB.height = H;
      const xB = cB.getContext("2d"); xB.fillStyle = "#fff"; xB.fillRect(0, 0, W, H);
      if (rB) xB.drawImage(rB.canvas, 0, 0);
      const dA = xA.getImageData(0, 0, W, H).data;
      const dB = xB.getImageData(0, 0, W, H).data;
      const cD = document.createElement("canvas"); cD.width = W; cD.height = H;
      const xD = cD.getContext("2d");
      const outImg = xD.createImageData(W, H);
      let diffPx = 0;
      for (let p = 0; p < dA.length; p += 4) {
        const delta = Math.abs(dA[p] - dB[p]) + Math.abs(dA[p + 1] - dB[p + 1]) + Math.abs(dA[p + 2] - dB[p + 2]);
        if (delta > thresh) {
          outImg.data[p] = 235; outImg.data[p + 1] = 20; outImg.data[p + 2] = 140; outImg.data[p + 3] = 255;
          diffPx++;
        } else {
          const g = Math.round((dA[p] + dA[p + 1] + dA[p + 2]) / 3);
          const f = 190 + Math.round(g * 0.25);
          outImg.data[p] = f; outImg.data[p + 1] = f; outImg.data[p + 2] = f; outImg.data[p + 3] = 255;
        }
      }
      xD.putImageData(outImg, 0, 0);
      const pct = ((diffPx / (W * H)) * 100);
      summaryLines.push("Page " + i + ": " + pct.toFixed(2) + "% changed" + (!rA ? " (only in B)" : !rB ? " (only in A)" : pct < 0.01 ? " (identical)" : ""));

      // Build combined side-by-side canvas A | B | Diff
      const gap = 12, comb = document.createElement("canvas");
      comb.width = W * 3 + gap * 2; comb.height = H;
      const cx = comb.getContext("2d");
      cx.fillStyle = "#e5e7eb"; cx.fillRect(0, 0, comb.width, comb.height);
      cx.drawImage(cA, 0, 0); cx.drawImage(cB, W + gap, 0); cx.drawImage(cD, W * 2 + gap * 2, 0);
      const jpg = await canvasToBytes(comb, "image/jpeg", 0.85);
      pageEntries.push({ i, pct, jpg, w: comb.width, h: comb.height });
    }

    // Summary page
    const sum = out.addPage([841.89, 595.28]);
    sum.drawText("Visual PDF Diff Report", { x: 42, y: 540, size: 22, font: fBold, color: PL.rgb(0.1, 0.1, 0.14) });
    sum.drawText("A: " + winAnsiSafe(files[0].name) + " (" + docA.numPages + " pg)", { x: 42, y: 512, size: 11, font: fReg, color: PL.rgb(0.25, 0.25, 0.3) });
    sum.drawText("B: " + winAnsiSafe(files[1].name) + " (" + docB.numPages + " pg)", { x: 42, y: 496, size: 11, font: fReg, color: PL.rgb(0.25, 0.25, 0.3) });
    let sy = 462;
    for (const ln of summaryLines.slice(0, 26)) {
      sum.drawText(ln, { x: 42, y: sy, size: 11, font: fReg, color: ln.includes("identical") ? PL.rgb(0.1, 0.5, 0.2) : PL.rgb(0.75, 0.08, 0.45) });
      sy -= 16;
    }

    for (const pe of pageEntries) {
      const pg = out.addPage([841.89, 595.28]);
      pg.drawText("Page " + pe.i + "  |  A (left)   ·   B (middle)   ·   Diff highlighted (right)  —  " + pe.pct.toFixed(2) + "% changed", { x: 24, y: 568, size: 11, font: fBold, color: PL.rgb(0.1, 0.1, 0.14) });
      const img = await out.embedJpg(pe.jpg.bytes);
      const sc = Math.min(794 / img.width, 530 / img.height);
      const dw = img.width * sc, dh = img.height * sc;
      pg.drawImage(img, { x: (841.89 - dw) / 2, y: 24 + (530 - dh) / 2, width: dw, height: dh });
    }
    const report = "PDF Diff Summary\nA: " + files[0].name + "\nB: " + files[1].name + "\n\n" + summaryLines.join("\n");
    api.showReport(report);
    const blob = await api.savePdfBlob(out);
    api.downloadBlob(blob, api.baseName(files[0]) + "-vs-" + api.baseName(files[1]) + "-diff.pdf");
    return "Compared " + maxP + " page(s) — report PDF saved (" + api.fmtBytes(blob.size) + ").";
  });
  /* =========================================================================
     CATEGORY 4: FORMS, METADATA & SECURITY (9 tools)
     ========================================================================= */

  // 32. Edit Metadata
  addTool({
    id: "edit-metadata", name: "Edit Metadata", cat: "forms", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/name_tag.png", rarity: "#55ffff", ench: "Rename II",
    runLabel: "Save Metadata",
    desc: "Set PDF Title, Author, Subject, Keywords, and Creator metadata fields cleanly.",
    opts: [
      { key: "title", type: "text", label: "Title:", def: "", placeholder: "leave blank to clear / keep unset" },
      { cols: [
        { key: "author", type: "text", label: "Author:", def: "", placeholder: "e.g. Alex" },
        { key: "creator", type: "text", label: "Creator app:", def: "", placeholder: "e.g. doodle-pdf" }
      ]},
      { key: "subject", type: "text", label: "Subject:", def: "", placeholder: "optional summary" },
      { key: "keywords", type: "text", label: "Keywords (comma-separated):", def: "", placeholder: "e.g. invoice, 2027, draft" },
      { key: "touchDates", type: "checkbox", label: "Update Modification Date to now", def: true }
    ]
  }, async (files, o, api) => {
    const doc = await api.openPdfDoc(files[0], { updateMetadata: false });
    if (o.title.trim()) doc.setTitle(o.title.trim());
    if (o.author.trim()) doc.setAuthor(o.author.trim());
    if (o.subject.trim()) doc.setSubject(o.subject.trim());
    if (o.creator.trim()) doc.setCreator(o.creator.trim());
    if (o.keywords.trim()) doc.setKeywords(o.keywords.split(",").map(s => s.trim()).filter(Boolean));
    if (o.touchDates) doc.setModificationDate(new Date());
    const bytes = await doc.save({ useObjectStreams: true, updateMetadata: false });
    const blob = new Blob([bytes], { type: "application/pdf" });
    api.downloadBlob(blob, api.baseName(files[0]) + "-meta.pdf");
    return "Updated metadata on " + files[0].name + " (" + api.fmtBytes(blob.size) + ").";
  });

  // 33. Strip Metadata / Sanitize
  addTool({
    id: "strip-metadata", name: "Strip Metadata", cat: "forms", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/milk_bucket.png", rarity: "#55ffff", ench: "Cleanse IV",
    runLabel: "Sanitize PDF",
    desc: "Scrub Info fields, XMP XML metadata, and optionally embedded attachments or form fields for privacy.",
    opts: [
      { key: "stripAttachments", type: "checkbox", label: "Remove embedded file attachments", def: true },
      { key: "flattenForms", type: "checkbox", label: "Flatten interactive form fields", def: false },
      { type: "note", text: "Note: pdf-lib writes its own default Producer/Creator tag on save unless external tools strip it; all original Title, Author, Subject, Keywords & XMP metadata are removed." }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const doc = await api.openPdfDoc(files[0], { updateMetadata: false });
    const infoRef = doc.context.trailerInfo.Info;
    if (infoRef) {
      const infoDict = doc.context.lookup(infoRef, PL.PDFDict);
      for (const k of infoDict.keys()) infoDict.delete(k);
    }
    const metaRef = doc.catalog.get(PL.PDFName.of("Metadata"));
    let hadXmp = false;
    if (metaRef) {
      hadXmp = true;
      const ms = doc.context.lookup(metaRef);
      if (ms && ms.dict) {
        for (const k of ms.dict.keys()) ms.dict.delete(k);
        if (ms.contents) ms.contents = new Uint8Array(0);
      }
      doc.catalog.delete(PL.PDFName.of("Metadata"));
    }
    let removedFiles = 0;
    if (o.stripAttachments) {
      const namesRef = doc.catalog.get(PL.PDFName.of("Names"));
      if (namesRef) {
        const namesDict = doc.context.lookup(namesRef, PL.PDFDict);
        if (namesDict.get(PL.PDFName.of("EmbeddedFiles"))) {
          removedFiles = 1;
          namesDict.delete(PL.PDFName.of("EmbeddedFiles"));
        }
      }
    }
    let flatCount = 0;
    if (o.flattenForms) {
      try {
        const form = doc.getForm();
        flatCount = form.getFields().length;
        if (flatCount) form.flatten();
      } catch { /* no form */ }
    }
    const bytes = await doc.save({ useObjectStreams: true, updateMetadata: false });
    const blob = new Blob([bytes], { type: "application/pdf" });
    api.downloadBlob(blob, api.baseName(files[0]) + "-clean.pdf");
    return "Scrubbed metadata" + (hadXmp ? " + XMP" : "") + (removedFiles ? " + attachments" : "") + (flatCount ? " + flattened " + flatCount + " field(s)" : "") + " (" + api.fmtBytes(blob.size) + ").";
  });

  // 34. Inspect PDF Info & Report
  addTool({
    id: "pdf-inspect", name: "Inspect PDF", cat: "forms", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/compass.png", rarity: "#ffff55", ench: "Analyze III",
    runLabel: "Inspect File",
    desc: "View PDF version, page sizes & rotations, metadata, form fields, attachments, and embedded image count.",
    opts: [
      { key: "saveTxt", type: "checkbox", label: "Also download report as .txt", def: true }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const raw = new Uint8Array(await files[0].arrayBuffer());
    const header = new TextDecoder("latin1").decode(raw.subarray(0, 10)).split(/[\r\n]/)[0];
    const doc = await PL.PDFDocument.load(raw, { ignoreEncryption: true, updateMetadata: false });
    const lines = [
      "=== doodle-pdf Inspector Report ===",
      "File:        " + files[0].name,
      "Size:        " + api.fmtBytes(files[0].size) + " (" + files[0].size + " bytes)",
      "Header:      " + header,
      "Encrypted:   " + (doc.isEncrypted ? "YES" : "No"),
      "Pages:       " + doc.getPageCount(),
      "",
      "--- Metadata ---",
      "Title:       " + (doc.getTitle() || "(none)"),
      "Author:      " + (doc.getAuthor() || "(none)"),
      "Subject:     " + (doc.getSubject() || "(none)"),
      "Keywords:    " + (doc.getKeywords() || "(none)"),
      "Creator:     " + (doc.getCreator() || "(none)"),
      "Producer:    " + (doc.getProducer() || "(none)"),
      "Created:     " + (doc.getCreationDate() ? doc.getCreationDate().toISOString() : "(none)"),
      "Modified:    " + (doc.getModificationDate() ? doc.getModificationDate().toISOString() : "(none)"),
      "",
      "--- Pages ---"
    ];
    doc.getPages().forEach((p, idx) => {
      const sz = p.getSize();
      const rot = normRot(p.getRotation().angle);
      lines.push("  #" + String(idx + 1).padStart(3, " ") + ": " + sz.width.toFixed(1) + " × " + sz.height.toFixed(1) + " pt  (" + (sz.width / 72).toFixed(2) + "×" + (sz.height / 72).toFixed(2) + " in)  rot=" + rot + "°");
    });

    let imgCount = 0;
    for (const [, obj] of doc.context.enumerateIndirectObjects()) {
      if (obj && obj.dict) {
        const sub = obj.dict.get(PL.PDFName.of("Subtype"));
        if (sub && String(sub) === "/Image") imgCount++;
      }
    }
    lines.push("", "--- Embedded Objects ---");
    lines.push("Image XObjects: " + imgCount);

    let atts = [];
    try { atts = await extractEmbeddedFiles(doc, PL); } catch { /* ignore */ }
    lines.push("Attachments:    " + atts.length + (atts.length ? " (" + atts.map(a => a.name).join(", ") + ")" : ""));

    let fields = [];
    try { fields = doc.getForm().getFields(); } catch { /* ignore */ }
    lines.push("Form fields:    " + fields.length);
    fields.slice(0, 60).forEach(f => {
      const kind = f instanceof PL.PDFTextField ? "Text" : f instanceof PL.PDFCheckBox ? "CheckBox" : f instanceof PL.PDFDropdown ? "Dropdown" : f instanceof PL.PDFRadioGroup ? "Radio" : f instanceof PL.PDFOptionList ? "List" : "Field";
      lines.push("  - [" + kind + "] " + f.getName());
    });
    if (fields.length > 60) lines.push("  ... and " + (fields.length - 60) + " more");

    const text = lines.join("\n");
    api.showReport(text);
    if (o.saveTxt) {
      api.downloadBlob(new Blob([text], { type: "text/plain;charset=utf-8" }), api.baseName(files[0]) + "-inspect.txt");
    }
    return "Inspected " + doc.getPageCount() + " page(s), " + imgCount + " image(s), " + fields.length + " field(s), " + atts.length + " attachment(s).";
  });

  // 35. Flatten Form Fields
  addTool({
    id: "flatten-forms", name: "Flatten Forms", cat: "forms", min: 1, multi: false,
    accept: ".pdf", icon: MC + "blocks/anvil_top.png", rarity: "#55ffff", ench: "Forge III",
    runLabel: "Flatten Fields",
    desc: "Lock interactive text boxes, checkboxes, and dropdowns directly into permanent page graphics.",
    opts: [{ type: "note", text: "After flattening, form fields can no longer be edited by recipients." }]
  }, async (files, o, api) => {
    const doc = await api.openPdfDoc(files[0]);
    let count = 0;
    try {
      const form = doc.getForm();
      count = form.getFields().length;
      if (!count) return "No interactive form fields were found in this PDF (saved unchanged copy not needed).";
      try { form.updateFieldAppearances(); } catch { /* ignore custom font warnings */ }
      form.flatten();
    } catch {
      return "This PDF has no fillable AcroForm fields.";
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, api.baseName(files[0]) + "-flattened.pdf");
    return "Flattened " + count + " form field(s) permanently (" + api.fmtBytes(blob.size) + ").";
  });

  // 36. Fill Form Fields
  addTool({
    id: "fill-forms", name: "Fill Form Fields", cat: "forms", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/glowstone_dust.png", rarity: "#ff55ff", ench: "Autofill III",
    runLabel: "Fill & Save",
    desc: "Populate fillable PDF forms using 'field = value' lines or JSON — matches exact or case-insensitive names.",
    opts: [
      { key: "data", type: "textarea", label: "Field values (name = value lines OR JSON object):", rows: 6, def: "Name = Alex Craft\nAgree = true", placeholder: "field_name = value\ncheckbox_name = true" },
      { key: "flattenAfter", type: "checkbox", label: "Flatten fields after filling", def: false },
      { type: "note", text: "Tip: run Inspect PDF first to see exact field names inside your form." }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const raw = String(o.data || "").trim();
    if (!raw) throw new Error("Enter field values as 'name = value' lines or a JSON object.");
    let map = {};
    if (raw.startsWith("{")) {
      try { map = JSON.parse(raw); } catch { throw new Error("Invalid JSON syntax."); }
    } else {
      for (const line of raw.split(/\r?\n/)) {
        const idx = line.indexOf("=");
        if (idx === -1) continue;
        const k = line.slice(0, idx).trim();
        const v = line.slice(idx + 1).trim();
        if (k) map[k] = v;
      }
    }
    const entries = Object.entries(map);
    if (!entries.length) throw new Error("No field = value pairs found.");

    const doc = await api.openPdfDoc(files[0]);
    const form = doc.getForm();
    const fields = form.getFields();
    if (!fields.length) throw new Error("This PDF contains no fillable form fields.");

    const filled = [], missing = [];
    for (const [k, rawVal] of entries) {
      const val = String(rawVal);
      let field = fields.find(f => f.getName() === k) || fields.find(f => f.getName().toLowerCase() === k.toLowerCase());
      if (!field) { missing.push(k); continue; }
      try {
        if (field instanceof PL.PDFTextField) {
          field.setText(val);
        } else if (field instanceof PL.PDFCheckBox) {
          const yes = /^(true|yes|1|on|checked|x)$/i.test(val.trim());
          if (yes) field.check(); else field.uncheck();
        } else if (field instanceof PL.PDFDropdown || field instanceof PL.PDFRadioGroup) {
          field.select(val);
        } else if (field instanceof PL.PDFOptionList) {
          field.select(val);
        } else if (field.setText) {
          field.setText(val);
        }
        filled.push(field.getName());
      } catch (err) {
        missing.push(k + " (" + (err.message || "incompatible value") + ")");
      }
    }
    if (o.flattenAfter && filled.length) {
      try { form.updateFieldAppearances(); } catch { /* ignore */ }
      form.flatten();
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, api.baseName(files[0]) + "-filled.pdf");
    api.showReport("Filled (" + filled.length + "):\n" + (filled.join("\n") || "(none)") + "\n\nUnmatched / skipped (" + missing.length + "):\n" + (missing.join("\n") || "(none)"));
    return "Filled " + filled.length + " field(s)" + (missing.length ? ", " + missing.length + " unmatched" : "") + " (" + api.fmtBytes(blob.size) + ").";
  });

  // 37. Add Fillable Form Fields
  addTool({
    id: "add-form-fields", name: "Add Form Fields", cat: "forms", min: 1, multi: false,
    accept: ".pdf", icon: MC + "blocks/dispenser_front.png", rarity: "#ff55ff", ench: "Builder II",
    runLabel: "Add Fields",
    desc: "Place a neat grid of fillable text boxes or checkboxes onto chosen PDF pages.",
    opts: [
      { cols: [
        { key: "kind", type: "choice", label: "Field type:", def: "text", options: [["Text box", "text"], ["Checkbox", "checkbox"]] },
        { key: "prefix", type: "text", label: "Field name prefix:", def: "field", placeholder: "e.g. field" }
      ]},
      { cols: [
        { key: "rows", type: "number", label: "Rows:", def: 3, min: 1, max: 12 },
        { key: "cols", type: "number", label: "Columns:", def: 2, min: 1, max: 4 }
      ]},
      { cols: [
        { key: "startY", type: "range", label: "Start Y (% from top):", def: 20, min: 5, max: 85, suffix: "%" },
        { key: "pages", type: "text", label: "Pages (blank = 1):", def: "1", placeholder: "e.g. 1" }
      ]},
      { key: "labels", type: "text", label: "Optional labels (comma-separated):", def: "Name, Email, Date, Phone, Notes, Signature" }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const doc = await api.openPdfDoc(files[0]);
    const font = await doc.embedFont(PL.StandardFonts.Helvetica);
    const form = doc.getForm();
    const idxs = o.pages && o.pages.trim() ? api.parsePageSpec(o.pages, doc.getPageCount(), "Pages") : [0];
    const rows = Math.max(1, Math.min(12, Math.round(Number(o.rows) || 3)));
    const cols = Math.max(1, Math.min(4, Math.round(Number(o.cols) || 2)));
    const labels = String(o.labels || "").split(",").map(s => s.trim());
    const prefix = (o.prefix || "field").replace(/[^a-zA-Z0-9_-]/g, "") || "field";
    let created = 0;

    for (const pi of idxs) {
      const p = doc.getPage(pi);
      const { width: W, height: H } = p.getSize();
      const mx = 42, gapX = 18, gapY = 38;
      const cellW = (W - mx * 2 - gapX * (cols - 1)) / cols;
      const topY = H * (1 - (Number(o.startY) || 20) / 100);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          created++;
          const idx0 = r * cols + c;
          const lbl = winAnsiSafe(labels[idx0] || (prefix + " " + created));
          const x = mx + c * (cellW + gapX);
          const y = topY - r * gapY - 22;
          if (y < 24) continue;
          const fname = prefix + "_p" + (pi + 1) + "_" + created;
          if (o.kind === "checkbox") {
            const cb = form.createCheckBox(fname);
            cb.addToPage(p, { x, y, width: 16, height: 16, borderWidth: 1, borderColor: PL.rgb(0.25, 0.25, 0.25) });
            p.drawText(lbl, { x: x + 22, y: y + 4, size: 10, font, color: PL.rgb(0.15, 0.15, 0.18) });
          } else {
            p.drawText(lbl, { x, y: y + 24, size: 8.5, font, color: PL.rgb(0.3, 0.3, 0.35) });
            const tf = form.createTextField(fname);
            tf.addToPage(p, { x, y, width: cellW, height: 20, font, borderWidth: 1, borderColor: PL.rgb(0.3, 0.3, 0.35), backgroundColor: PL.rgb(0.97, 0.98, 1) });
          }
        }
      }
    }
    try { form.updateFieldAppearances(font); } catch { /* ignore */ }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, api.baseName(files[0]) + "-form.pdf");
    return "Added " + created + " fillable " + o.kind + " field(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 38. Extract Embedded Attachments
  addTool({
    id: "extract-attachments", name: "Extract Attachments", cat: "forms", min: 1, multi: false,
    accept: ".pdf", icon: MC + "blocks/shulker_box.png", rarity: "#55ffff", ench: "Loot III",
    runLabel: "Extract Files",
    desc: "Pull embedded files out of a PDF (downloads single file directly or bundles multiple in a ZIP).",
    opts: [{ type: "note", text: "Supports uncompressed & FlateDecode embedded files inside standard PDFs." }]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const doc = await api.openPdfDoc(files[0], { updateMetadata: false });
    const list = await extractEmbeddedFiles(doc, PL);
    if (!list.length) throw new Error("No embedded attachments found in this PDF.");
    if (list.length === 1) {
      const f = list[0];
      api.downloadBlob(new Blob([f.data], { type: f.mime || "application/octet-stream" }), f.name);
      return 'Extracted "' + f.name + '" (' + api.fmtBytes(f.data.length) + ").";
    }
    const zip = zipFiles(list.map(f => ({ name: f.name, data: f.data })));
    api.downloadBlob(zip, api.baseName(files[0]) + "-attachments.zip");
    api.showReport("Extracted " + list.length + " attachment(s):\n" + list.map(f => "- " + f.name + " (" + api.fmtBytes(f.data.length) + ")").join("\n"));
    return "Bundled " + list.length + " attachment(s) into ZIP (" + api.fmtBytes(zip.size) + ").";
  });

  // 39. Attach Files to PDF
  addTool({
    id: "attach-files", name: "Attach Files to PDF", cat: "forms", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/paper.png", rarity: "#55ffff", ench: "Bundle II",
    runLabel: "Embed Attachments",
    desc: "Embed up to 3 extra files (images, CSV, TXT, ZIP, etc.) directly inside a PDF document.",
    opts: [
      { key: "file1", type: "file", label: "Attachment #1 (required):", accept: "*/*", buttonLabel: "Pick File 1..." },
      { key: "file2", type: "file", label: "Attachment #2 (optional):", accept: "*/*", buttonLabel: "Pick File 2..." },
      { key: "file3", type: "file", label: "Attachment #3 (optional):", accept: "*/*", buttonLabel: "Pick File 3..." }
    ]
  }, async (files, o, api) => {
    const extra = [o.file1, o.file2, o.file3].filter(Boolean);
    if (!extra.length) throw new Error("Choose at least one file to attach below.");
    const doc = await api.openPdfDoc(files[0]);
    for (const f of extra) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      await doc.attach(bytes, f.name, {
        mimeType: f.type || "application/octet-stream",
        description: "Embedded with doodle-pdf",
        modificationDate: new Date()
      });
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, api.baseName(files[0]) + "-attached.pdf");
    return "Attached " + extra.length + " file(s): " + extra.map(f => f.name).join(", ") + " (" + api.fmtBytes(blob.size) + ").";
  });

  // 40. Remove Owner Restrictions (Unlock printable/copyable RC4 PDFs)
  addTool({
    id: "remove-restrictions", name: "Remove Restrictions", cat: "forms", min: 1, multi: false,
    accept: ".pdf", icon: MC + "items/nether_star.png", rarity: "#ff55ff", ench: "Unlock V",
    runLabel: "Unlock PDF",
    desc: "Strip print/copy owner restrictions from RC4-encrypted PDFs that open without a password.",
    opts: [
      { type: "note", text: "Honest limit: only removes owner/permission locks (print, copy, edit) on RC4 (R=2–4) PDFs that already open without a password. It does NOT crack open-passwords or AES-256 encryption." }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const raw = new Uint8Array(await files[0].arrayBuffer());
    const res = await unlockOwnerPdfBytes(raw, PL);
    const bytes = await res.doc.save({ useObjectStreams: true, updateFieldAppearances: false });
    const blob = new Blob([bytes], { type: "application/pdf" });
    api.downloadBlob(blob, api.baseName(files[0]) + "-unlocked.pdf");
    return res.note + " Saved " + api.fmtBytes(blob.size) + ".";
  });
  /* =========================================================================
     CATEGORY 5: PAPER CRAFT GENERATORS (8 tools, all min: 0)
     ========================================================================= */

  // 41. Lined Notebook Paper
  addTool({
    id: "lined-paper", name: "Lined Paper", cat: "craft", min: 0, multi: false,
    accept: "", icon: MC + "items/leather.png", rarity: "#ffff55", ench: "Ruled II",
    runLabel: "Generate PDF",
    desc: "Printable ruled notebook paper with custom line spacing, margin line, color, and page count.",
    opts: [
      { cols: [
        { key: "size", type: "select", label: "Paper size:", def: "a4", options: [["A4", "a4"], ["US Letter", "letter"], ["A5", "a5"]] },
        { key: "spacing", type: "number", label: "Line spacing (pt):", def: 24, min: 10, max: 60 }
      ]},
      { cols: [
        { key: "pages", type: "number", label: "Pages:", def: 1, min: 1, max: 20 },
        { key: "marginLine", type: "checkbox", label: "Red left margin rule", def: true }
      ]},
      { key: "lineColor", type: "color", label: "Line color:", def: "#8aa8d6" }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const [pw, ph] = getPageSize(o.size, "portrait");
    const spacing = Math.max(10, Math.min(60, Number(o.spacing) || 24));
    const count = Math.max(1, Math.min(20, Math.round(Number(o.pages) || 1)));
    const col = hexToRgb(PL, o.lineColor);
    const doc = await PL.PDFDocument.create();
    for (let i = 0; i < count; i++) {
      const p = doc.addPage([pw, ph]);
      for (let y = ph - 64; y >= 36; y -= spacing) {
        p.drawLine({ start: { x: 24, y }, end: { x: pw - 24, y }, thickness: 0.6, color: col });
      }
      if (o.marginLine) {
        p.drawLine({ start: { x: 72, y: ph - 20 }, end: { x: 72, y: 20 }, thickness: 0.85, color: PL.rgb(0.86, 0.36, 0.36) });
      }
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, "lined-paper.pdf");
    return "Generated " + count + " lined page(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 42. Graph / Grid Paper
  addTool({
    id: "graph-paper", name: "Graph Paper", cat: "craft", min: 0, multi: false,
    accept: "", icon: MC + "blocks/crafting_table_front.png", rarity: "#ffff55", ench: "Grid III",
    runLabel: "Generate PDF",
    desc: "Crisp vector square graph paper with optional bold major lines every 5 squares.",
    opts: [
      { cols: [
        { key: "size", type: "select", label: "Paper size:", def: "a4", options: [["A4", "a4"], ["US Letter", "letter"], ["A3", "a3"]] },
        { key: "step", type: "number", label: "Grid size (pt, 14≈5mm):", def: 14, min: 6, max: 72 }
      ]},
      { cols: [
        { key: "major", type: "checkbox", label: "Bold major lines every 5 cells", def: true },
        { key: "color", type: "color", label: "Grid color:", def: "#88a8c8" }
      ]},
      { key: "pages", type: "number", label: "Pages:", def: 1, min: 1, max: 10 }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const [pw, ph] = getPageSize(o.size, "portrait");
    const step = Math.max(6, Math.min(72, Number(o.step) || 14));
    const count = Math.max(1, Math.min(10, Math.round(Number(o.pages) || 1)));
    const col = hexToRgb(PL, o.color);
    const m = 24;
    const doc = await PL.PDFDocument.create();
    for (let k = 0; k < count; k++) {
      const p = doc.addPage([pw, ph]);
      const cols = Math.floor((pw - m * 2) / step);
      const rows = Math.floor((ph - m * 2) / step);
      const maxX = m + cols * step, maxY = ph - m - rows * step;
      for (let i = 0; i <= cols; i++) {
        const x = m + i * step;
        const maj = o.major && i % 5 === 0;
        p.drawLine({ start: { x, y: ph - m }, end: { x, y: maxY }, thickness: maj ? 0.9 : 0.4, color: col, opacity: maj ? 0.95 : 0.6 });
      }
      for (let j = 0; j <= rows; j++) {
        const y = ph - m - j * step;
        const maj = o.major && j % 5 === 0;
        p.drawLine({ start: { x: m, y }, end: { x: maxX, y }, thickness: maj ? 0.9 : 0.4, color: col, opacity: maj ? 0.95 : 0.6 });
      }
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, "graph-paper.pdf");
    return "Generated " + count + " graph paper page(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 43. Dot Grid Paper
  addTool({
    id: "dot-grid-paper", name: "Dot Grid Paper", cat: "craft", min: 0, multi: false,
    accept: "", icon: MC + "items/snowball.png", rarity: "#ffff55", ench: "Bullet II",
    runLabel: "Generate PDF",
    desc: "Minimal bullet-journal dot grid paper with custom dot spacing, radius, and color.",
    opts: [
      { cols: [
        { key: "size", type: "select", label: "Paper size:", def: "a4", options: [["A4", "a4"], ["US Letter", "letter"], ["A5", "a5"]] },
        { key: "step", type: "number", label: "Dot spacing (pt):", def: 14, min: 8, max: 50 }
      ]},
      { cols: [
        { key: "radius", type: "number", label: "Dot radius (pt):", def: 0.9, min: 0.4, max: 3, step: 0.1 },
        { key: "color", type: "color", label: "Dot color:", def: "#888888" }
      ]},
      { key: "pages", type: "number", label: "Pages:", def: 1, min: 1, max: 10 }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const [pw, ph] = getPageSize(o.size, "portrait");
    const step = Math.max(8, Math.min(50, Number(o.step) || 14));
    const r = Math.max(0.4, Math.min(3, Number(o.radius) || 0.9));
    const col = hexToRgb(PL, o.color);
    const count = Math.max(1, Math.min(10, Math.round(Number(o.pages) || 1)));
    const m = 28;
    const doc = await PL.PDFDocument.create();
    for (let k = 0; k < count; k++) {
      const p = doc.addPage([pw, ph]);
      for (let x = m; x <= pw - m; x += step) {
        for (let y = m; y <= ph - m; y += step) {
          p.drawCircle({ x, y, size: r, color: col });
        }
      }
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, "dot-grid.pdf");
    return "Generated " + count + " dot-grid page(s) (" + api.fmtBytes(blob.size) + ").";
  });

  // 44. Music Staff Paper
  addTool({
    id: "music-staff-paper", name: "Music Staff Paper", cat: "craft", min: 0, multi: false,
    accept: "", icon: MC + "blocks/note_block.png", rarity: "#55ffff", ench: "Melody II",
    runLabel: "Generate PDF",
    desc: "Clean 5-line blank sheet music staves with optional measure bar lines and title.",
    opts: [
      { key: "title", type: "text", label: "Sheet title (optional):", def: "", placeholder: "e.g. Song Sketch" },
      { cols: [
        { key: "staves", type: "number", label: "Staves per page:", def: 10, min: 4, max: 16 },
        { key: "lineGap", type: "number", label: "Space between lines (pt):", def: 6, min: 4, max: 12 }
      ]},
      { cols: [
        { key: "orient", type: "choice", label: "Orientation:", def: "portrait", options: [["Portrait", "portrait"], ["Landscape", "landscape"]] },
        { key: "bars", type: "checkbox", label: "Add bar lines (4 bars)", def: true }
      ]}
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const [pw, ph] = getPageSize("a4", o.orient || "portrait");
    const staves = Math.max(4, Math.min(16, Math.round(Number(o.staves) || 10)));
    const gap = Math.max(4, Math.min(12, Number(o.lineGap) || 6));
    const doc = await PL.PDFDocument.create();
    const font = await doc.embedFont(PL.StandardFonts.TimesRomanBold);
    const p = doc.addPage([pw, ph]);
    const mx = 42, top = ph - (o.title.trim() ? 78 : 50), bot = 42;
    if (o.title.trim()) {
      const t = winAnsiSafe(o.title.trim());
      p.drawText(t, { x: pw / 2 - font.widthOfTextAtSize(t, 20) / 2, y: ph - 48, size: 20, font, color: PL.rgb(0.1, 0.1, 0.1) });
    }
    const staffH = gap * 4;
    const step = staves > 1 ? (top - bot - staffH) / (staves - 1) : 0;
    for (let s = 0; s < staves; s++) {
      const yTop = top - s * step;
      for (let l = 0; l < 5; l++) {
        p.drawLine({ start: { x: mx, y: yTop - l * gap }, end: { x: pw - mx, y: yTop - l * gap }, thickness: 0.55, color: PL.rgb(0.15, 0.15, 0.15) });
      }
      if (o.bars) {
        const bw = (pw - mx * 2) / 4;
        for (let b = 0; b <= 4; b++) {
          const bx = mx + b * bw;
          p.drawLine({ start: { x: bx, y: yTop }, end: { x: bx, y: yTop - staffH }, thickness: b === 0 || b === 4 ? 1.1 : 0.55, color: PL.rgb(0.15, 0.15, 0.15) });
        }
      }
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, "music-staff.pdf");
    return "Generated music staff sheet (" + staves + " staves, " + api.fmtBytes(blob.size) + ").";
  });

  // 45. Isometric Grid Paper
  addTool({
    id: "isometric-paper", name: "Isometric Paper", cat: "craft", min: 0, multi: false,
    accept: "", icon: MC + "blocks/redstone_ore.png", rarity: "#55ffff", ench: "Ortho II",
    runLabel: "Generate PDF",
    desc: "30° isometric triangle grid for 3D sketching, architecture, and Minecraft voxel builds!",
    opts: [
      { cols: [
        { key: "size", type: "select", label: "Paper size:", def: "a4", options: [["A4", "a4"], ["US Letter", "letter"], ["A3", "a3"]] },
        { key: "spacing", type: "number", label: "Triangle spacing (pt):", def: 20, min: 10, max: 50 }
      ]},
      { key: "color", type: "color", label: "Line color:", def: "#88a4b8" }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const [pw, ph] = getPageSize(o.size, "portrait");
    const step = Math.max(10, Math.min(50, Number(o.spacing) || 20));
    const col = hexToRgb(PL, o.color);
    const dx = step, dy = step * Math.tan(Math.PI / 6); // 30 deg slope
    const doc = await PL.PDFDocument.create();
    const p = doc.addPage([pw, ph]);
    // Vertical lines
    for (let x = 0; x <= pw; x += dx) {
      p.drawLine({ start: { x, y: 0 }, end: { x, y: ph }, thickness: 0.4, color: col, opacity: 0.7 });
    }
    const slope = Math.tan(Math.PI / 6);
    const vStep = dy * 2;
    for (let y0 = -pw * slope - vStep; y0 <= ph + pw * slope + vStep; y0 += vStep) {
      p.drawLine({ start: { x: 0, y: y0 }, end: { x: pw, y: y0 + pw * slope }, thickness: 0.4, color: col, opacity: 0.7 });
      p.drawLine({ start: { x: 0, y: y0 }, end: { x: pw, y: y0 - pw * slope }, thickness: 0.4, color: col, opacity: 0.7 });
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, "isometric-paper.pdf");
    return "Generated 30° isometric grid PDF (" + api.fmtBytes(blob.size) + ").";
  });

  // 46. Printable Calendar PDF
  addTool({
    id: "calendar-pdf", name: "Calendar Maker", cat: "craft", min: 0, multi: false,
    accept: "", icon: MC + "items/gold_nugget.png", rarity: "#55ffff", ench: "Schedule II",
    runLabel: "Build Calendar",
    desc: "Generate a clean printable month page or full 12-month calendar with Monday or Sunday start.",
    opts: [
      { cols: [
        { key: "mode", type: "choice", label: "Mode:", def: "month", options: [["Single month", "month"], ["Full year (12 pg)", "year"]] },
        { key: "weekStart", type: "choice", label: "Week starts:", def: "mon", options: [["Monday", "mon"], ["Sunday", "sun"]] }
      ]},
      { cols: [
        { key: "month", type: "select", label: "Month:", def: new Date().getMonth() + 1, options: [["January", 1], ["February", 2], ["March", 3], ["April", 4], ["May", 5], ["June", 6], ["July", 7], ["August", 8], ["September", 9], ["October", 10], ["November", 11], ["December", 12]] },
        { key: "year", type: "number", label: "Year:", def: new Date().getFullYear(), min: 1970, max: 2100 }
      ]},
      { key: "accent", type: "color", label: "Header accent:", def: "#2563eb" }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const year = Math.max(1970, Math.min(2100, Math.round(Number(o.year) || new Date().getFullYear())));
    const months = o.mode === "year" ? [1,2,3,4,5,6,7,8,9,10,11,12] : [Math.max(1, Math.min(12, Math.round(Number(o.month) || 1)))];
    const mNames = ["January","February","March","April","May","June","July","August","September","October","November","December"];
    const dNames = o.weekStart === "sun" ? ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"] : ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
    const [pw, ph] = getPageSize("a4", "landscape");
    const doc = await PL.PDFDocument.create();
    const fBold = await doc.embedFont(PL.StandardFonts.HelveticaBold);
    const fReg = await doc.embedFont(PL.StandardFonts.Helvetica);
    const acc = hexToRgb(PL, o.accent);

    for (const mNum of months) {
      const p = doc.addPage([pw, ph]);
      const mx = 36, top = ph - 76, bot = 36, hdrH = 26;
      p.drawText(mNames[mNum - 1] + " " + year, { x: mx, y: ph - 48, size: 28, font: fBold, color: acc });
      const gridW = pw - mx * 2, cellW = gridW / 7;
      for (let c = 0; c < 7; c++) {
        p.drawRectangle({ x: mx + c * cellW, y: top - hdrH, width: cellW, height: hdrH, color: acc });
        const dn = dNames[c];
        p.drawText(dn, { x: mx + c * cellW + cellW / 2 - fBold.widthOfTextAtSize(dn, 11) / 2, y: top - hdrH + 8, size: 11, font: fBold, color: PL.rgb(1, 1, 1) });
      }
      const firstDay = new Date(year, mNum - 1, 1).getDay();
      const offset = o.weekStart === "sun" ? firstDay : (firstDay + 6) % 7;
      const daysInMonth = new Date(year, mNum, 0).getDate();
      const rows = Math.ceil((offset + daysInMonth) / 7);
      const cellH = (top - hdrH - bot) / rows;
      let day = 1;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < 7; c++) {
          const x = mx + c * cellW, y = top - hdrH - (r + 1) * cellH;
          const active = (r * 7 + c) >= offset && day <= daysInMonth;
          p.drawRectangle({ x, y, width: cellW, height: cellH, color: active ? PL.rgb(1, 1, 1) : PL.rgb(0.95, 0.95, 0.96), borderWidth: 0.7, borderColor: PL.rgb(0.7, 0.7, 0.75) });
          if (active) {
            p.drawText(String(day), { x: x + 6, y: y + cellH - 16, size: 12, font: fBold, color: PL.rgb(0.15, 0.15, 0.18) });
            day++;
          }
        }
      }
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, "calendar-" + year + (o.mode === "year" ? "" : "-" + String(months[0]).padStart(2, "0")) + ".pdf");
    return "Generated " + months.length + "-page calendar PDF (" + api.fmtBytes(blob.size) + ").";
  });

  // 47. Daily / Weekly Planner PDF
  addTool({
    id: "planner-pdf", name: "Planner / To-Do", cat: "craft", min: 0, multi: false,
    accept: "", icon: MC + "items/carrot.png", rarity: "#ffff55", ench: "Focus II",
    runLabel: "Build Planner",
    desc: "Printable daily to-do checklist, hourly 6am–10pm schedule, or 7-day weekly spread.",
    opts: [
      { key: "mode", type: "choice", label: "Template:", def: "todo", options: [["To-Do list", "todo"], ["Hourly day", "hourly"], ["Weekly 7-day", "weekly"]] },
      { cols: [
        { key: "title", type: "text", label: "Title:", def: "Daily Plan", placeholder: "e.g. Study Plan" },
        { key: "accent", type: "color", label: "Accent color:", def: "#15803d" }
      ]}
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const doc = await PL.PDFDocument.create();
    const fBold = await doc.embedFont(PL.StandardFonts.HelveticaBold);
    const fReg = await doc.embedFont(PL.StandardFonts.Helvetica);
    const acc = hexToRgb(PL, o.accent);
    const title = winAnsiSafe(o.title || "Daily Plan");

    if (o.mode === "weekly") {
      const [pw, ph] = getPageSize("a4", "landscape");
      const p = doc.addPage([pw, ph]);
      p.drawText(title, { x: 36, y: ph - 48, size: 24, font: fBold, color: acc });
      const days = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday","Notes"];
      const mx = 36, gap = 10, cw = (pw - mx * 2 - gap * 3) / 4, ch = (ph - 96 - gap) / 2;
      days.forEach((d, i) => {
        const c = i % 4, r = Math.floor(i / 4);
        const x = mx + c * (cw + gap), y = ph - 72 - (r + 1) * ch - r * gap;
        p.drawRectangle({ x, y, width: cw, height: ch, borderWidth: 1, borderColor: PL.rgb(0.65, 0.65, 0.7) });
        p.drawRectangle({ x, y: y + ch - 24, width: cw, height: 24, color: acc });
        p.drawText(d, { x: x + 8, y: y + ch - 16, size: 11, font: fBold, color: PL.rgb(1, 1, 1) });
        for (let ly = y + ch - 46; ly > y + 10; ly -= 20) {
          p.drawLine({ start: { x: x + 8, y: ly }, end: { x: x + cw - 8, y: ly }, thickness: 0.4, color: PL.rgb(0.8, 0.8, 0.84) });
        }
      });
    } else if (o.mode === "hourly") {
      const [pw, ph] = getPageSize("a4", "portrait");
      const p = doc.addPage([pw, ph]);
      p.drawText(title, { x: 42, y: ph - 52, size: 24, font: fBold, color: acc });
      p.drawText("Date: ___________________", { x: pw - 210, y: ph - 48, size: 11, font: fReg, color: PL.rgb(0.3, 0.3, 0.3) });
      let y = ph - 92;
      const step = (ph - 190) / 17;
      for (let h = 6; h <= 22; h++) {
        const lbl = (h % 12 === 0 ? 12 : h % 12) + (h < 12 ? " AM" : " PM");
        p.drawText(lbl, { x: 42, y: y - 4, size: 9, font: fBold, color: PL.rgb(0.35, 0.35, 0.4) });
        p.drawLine({ start: { x: 96, y }, end: { x: pw - 42, y }, thickness: 0.6, color: PL.rgb(0.75, 0.75, 0.8) });
        y -= step;
      }
      p.drawRectangle({ x: 42, y: 36, width: pw - 84, height: 60, borderWidth: 0.8, borderColor: acc });
      p.drawText("Notes", { x: 50, y: 82, size: 9, font: fBold, color: acc });
    } else {
      const [pw, ph] = getPageSize("a4", "portrait");
      const p = doc.addPage([pw, ph]);
      p.drawText(title, { x: 42, y: ph - 54, size: 26, font: fBold, color: acc });
      p.drawText("Date: ___________________", { x: pw - 210, y: ph - 48, size: 11, font: fReg, color: PL.rgb(0.3, 0.3, 0.3) });
      p.drawText("Top Priorities", { x: 42, y: ph - 88, size: 12, font: fBold, color: acc });
      for (let i = 0; i < 3; i++) {
        const y = ph - 114 - i * 26;
        p.drawRectangle({ x: 42, y, width: 14, height: 14, borderWidth: 1.2, borderColor: acc });
        p.drawLine({ start: { x: 64, y }, end: { x: pw - 42, y }, thickness: 0.8, color: PL.rgb(0.65, 0.65, 0.7) });
      }
      p.drawText("Tasks", { x: 42, y: ph - 208, size: 12, font: fBold, color: acc });
      for (let y = ph - 234; y >= 120; y -= 26) {
        p.drawRectangle({ x: 42, y, width: 12, height: 12, borderWidth: 0.9, borderColor: PL.rgb(0.45, 0.45, 0.5) });
        p.drawLine({ start: { x: 62, y }, end: { x: pw - 42, y }, thickness: 0.5, color: PL.rgb(0.78, 0.78, 0.82) });
      }
      p.drawRectangle({ x: 42, y: 36, width: pw - 84, height: 68, borderWidth: 0.8, borderColor: acc });
      p.drawText("Notes", { x: 50, y: 90, size: 9, font: fBold, color: acc });
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, "planner-" + o.mode + ".pdf");
    return "Generated " + o.mode + " planner PDF (" + api.fmtBytes(blob.size) + ").";
  });

  // 48. Printable Label Sheet PDF
  addTool({
    id: "labels-pdf", name: "Label Sheet PDF", cat: "craft", min: 0, multi: false,
    accept: "", icon: MC + "items/saddle.png", rarity: "#ffff55", ench: "Sticker II",
    runLabel: "Build Labels",
    desc: "Generate printable sticker/address label sheets with dashed cut guides (2×5, 3×8, 4×10, 2×7).",
    opts: [
      { cols: [
        { key: "grid", type: "select", label: "Grid layout:", def: "3x8", options: [["2 × 5 (10 large)", "2x5"], ["2 × 7 (14 wide)", "2x7"], ["3 × 8 (24 std)", "3x8"], ["4 × 10 (40 mini)", "4x10"]] },
        { key: "cutGuides", type: "checkbox", label: "Dashed cut borders", def: true }
      ]},
      { key: "labels", type: "textarea", label: "Label texts (one label per line — use ' / ' for line breaks):", rows: 5, def: "FRAGILE / Handle with care\nDOODLE-PDF / 100% Local\nSTORAGE / Redstone" },
      { key: "repeat", type: "checkbox", label: "Repeat text(s) to fill entire sheet", def: true }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const [cols, rows] = String(o.grid || "3x8").split("x").map(Number);
    const [pw, ph] = getPageSize("a4", "portrait");
    const mx = 24, my = 28, gapX = 6, gapY = 6;
    const cw = (pw - mx * 2 - gapX * (cols - 1)) / cols;
    const ch = (ph - my * 2 - gapY * (rows - 1)) / rows;
    const items = String(o.labels || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (!items.length) throw new Error("Type at least one label line.");
    const doc = await PL.PDFDocument.create();
    const font = await doc.embedFont(PL.StandardFonts.HelveticaBold);
    const p = doc.addPage([pw, ph]);
    const total = cols * rows;
    for (let i = 0; i < total; i++) {
      const c = i % cols, r = Math.floor(i / cols);
      const x = mx + c * (cw + gapX), y = ph - my - (r + 1) * ch - r * gapY;
      if (o.cutGuides) p.drawRectangle({ x, y, width: cw, height: ch, borderWidth: 0.5, borderDashArray: [3, 3], borderColor: PL.rgb(0.65, 0.65, 0.65) });
      const raw = o.repeat ? items[i % items.length] : (items[i] || "");
      if (!raw) continue;
      const lines = raw.split(/\s*\/\s*/).map(winAnsiSafe);
      const fs = Math.max(7, Math.min(13, ch / (lines.length * 1.9 + 1.2)));
      const lh = fs * 1.28;
      let ly = y + ch / 2 + ((lines.length - 1) * lh) / 2 - fs * 0.35;
      for (const ln of lines) {
        const tw = font.widthOfTextAtSize(ln, fs);
        const safeFs = tw > cw - 10 ? fs * ((cw - 10) / tw) : fs;
        const sw = font.widthOfTextAtSize(ln, safeFs);
        p.drawText(ln, { x: x + (cw - sw) / 2, y: ly, size: safeFs, font, color: PL.rgb(0.1, 0.1, 0.14) });
        ly -= lh;
      }
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, "labels-" + cols + "x" + rows + ".pdf");
    return "Generated " + total + "-label sheet (" + cols + "×" + rows + ", " + api.fmtBytes(blob.size) + ").";
  });

  /* =========================================================================
     CATEGORY 6: PUZZLE & FUN GENERATORS (8 tools)
     ========================================================================= */

  // 49. Word Search Puzzle
  addTool({
    id: "word-search", name: "Word Search", cat: "puzzle", min: 0, multi: false,
    accept: "", icon: MC + "items/map.png", rarity: "#55ffff", ench: "Seek III",
    runLabel: "Generate Puzzle",
    desc: "Create a printable word-search puzzle PDF with hidden words placed in 8 directions plus an answer key page.",
    opts: [
      { key: "title", type: "text", label: "Puzzle title:", def: "Minecraft Word Search", placeholder: "e.g. Minecraft Word Search" },
      { key: "words", type: "textarea", label: "Words (comma / space / line separated):", rows: 4, def: "CREEPER, DIAMOND, PICKAXE, REDSTONE, VILLAGER, PORTAL, ENDER, BIOME, SWORD, SHIELD" },
      { cols: [
        { key: "size", type: "number", label: "Grid size:", def: 14, min: 8, max: 20 },
        { key: "includeAnswer", type: "checkbox", label: "Include answer key page", def: true }
      ]},
      { type: "note", text: "Words are placed horizontally, vertically, and diagonally (forward or backward). Letters A?Z only." }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const title = winAnsiSafe(o.title || "Word Search");
    const rawWords = String(o.words || "").toUpperCase().replace(/[^A-Z,\s\n]/g, " ").split(/[\s,\n]+/).map(s => s.trim()).filter(s => s.length >= 2);
    const words = Array.from(new Set(rawWords)).slice(0, 30);
    if (!words.length) throw new Error("Enter at least one word (letters A?Z).");
    const N = Math.max(8, Math.min(20, Math.round(Number(o.size) || 14)));
    const grid = Array.from({ length: N }, () => Array(N).fill(""));
    const placed = [];
    const dirs = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]];
    const canPlace = (w, r, c, dr, dc) => {
      for (let i = 0; i < w.length; i++) {
        const rr = r + dr * i, cc = c + dc * i;
        if (rr < 0 || rr >= N || cc < 0 || cc >= N) return false;
        const ch = grid[rr][cc];
        if (ch && ch !== w[i]) return false;
      }
      return true;
    };
    for (const w of words.sort((a,b)=>b.length-a.length)) {
      let ok = false;
      for (let tries = 0; tries < 220 && !ok; tries++) {
        const [dr, dc] = dirs[Math.floor(Math.random() * dirs.length)];
        const r = Math.floor(Math.random() * N);
        const c = Math.floor(Math.random() * N);
        if (!canPlace(w, r, c, dr, dc)) continue;
        for (let i = 0; i < w.length; i++) grid[r + dr * i][c + dc * i] = w[i];
        placed.push(w); ok = true;
      }
    }
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (!grid[r][c]) grid[r][c] = letters[Math.floor(Math.random() * 26)];

    const doc = await PL.PDFDocument.create();
    const fBold = await doc.embedFont(PL.StandardFonts.HelveticaBold);
    const fReg = await doc.embedFont(PL.StandardFonts.Helvetica);
    const fMono = await doc.embedFont(PL.StandardFonts.CourierBold);

    function drawPage(showSolution) {
      const page = doc.addPage([595.28, 841.89]); // A4 portrait
      const { width: W, height: H } = page.getSize();
      page.drawText(title + (showSolution ? " (Answer Key)" : ""), { x: 42, y: H - 54, size: 22, font: fBold, color: PL.rgb(0.1, 0.12, 0.2) });
      const cell = Math.min(26, (W - 84) / N);
      const gridW = cell * N;
      const startX = (W - gridW) / 2;
      const startY = H - 96;
      // grid
      for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
          const x = startX + c * cell;
          const y = startY - (r + 1) * cell;
          page.drawRectangle({ x, y, width: cell, height: cell, borderWidth: 0.6, borderColor: PL.rgb(0.35, 0.38, 0.45) });
          const ch = grid[r][c];
          const fs = Math.max(8, cell * 0.52);
          page.drawText(ch, { x: x + cell / 2 - fMono.widthOfTextAtSize(ch, fs) / 2, y: y + cell / 2 - fs * 0.32, size: fs, font: fMono, color: PL.rgb(0.1, 0.1, 0.14) });
        }
      }
      // word list
      const listY = startY - N * cell - 34;
      page.drawText("Find these words:", { x: 42, y: listY, size: 12, font: fBold, color: PL.rgb(0.2, 0.2, 0.25) });
      const cols = 3;
      const colW = (W - 84) / cols;
      placed.forEach((w, i) => {
        const col = i % cols; const row = Math.floor(i / cols);
        page.drawText("- " + w, { x: 42 + col * colW, y: listY - 18 - row * 16, size: 9.5, font: fReg, color: PL.rgb(0.15, 0.15, 0.18) });
      });
      if (!showSolution) {
        page.drawText("Placed " + placed.length + "/" + words.length + " words.", { x: 42, y: 34, size: 9, font: fReg, color: PL.rgb(0.4, 0.4, 0.45) });
      } else {
        // highlight placed words by drawing faint circles? Simpler: list note
        page.drawText("Answer key: all words are placed in the grid (8 directions).", { x: 42, y: 34, size: 9, font: fReg, color: PL.rgb(0.35, 0.35, 0.4) });
      }
    }
    drawPage(false);
    if (o.includeAnswer) drawPage(true);

    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, "word-search.pdf");
    return "Generated word search (" + N + "x" + N + ", " + placed.length + "/" + words.length + " words placed)" + (o.includeAnswer ? " + answer key" : "") + ".";
  });

  // 50. Sudoku PDF
  addTool({
    id: "sudoku-pdf", name: "Sudoku PDF", cat: "puzzle", min: 0, multi: false,
    accept: "", icon: MC + "items/book.png", rarity: "#ff55ff", ench: "Logic IV",
    runLabel: "Generate Sudoku",
    desc: "Generate a real, solvable Sudoku puzzle PDF with a unique-solution puzzle and a separate answer key page.",
    opts: [
      { cols: [
        { key: "difficulty", type: "choice", label: "Difficulty:", def: "medium", options: [["Easy", "easy"], ["Medium", "medium"], ["Hard", "hard"]] },
        { key: "count", type: "number", label: "Puzzles:", def: 1, min: 1, max: 4 }
      ]},
      { key: "includeAnswer", type: "checkbox", label: "Include answer key page(s)", def: true }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const cluesByDiff = { easy: 40, medium: 32, hard: 26 };
    const clueTarget = cluesByDiff[o.difficulty] || 32;
    const count = Math.max(1, Math.min(4, Math.round(Number(o.count) || 1)));

    function makeSolved() {
      const base = [1,2,3,4,5,6,7,8,9];
      const shuffle = (a) => { for (let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; };
      const rows = [0,1,2].map(b => shuffle([0,1,2]).map(x => b*3+x)).flat();
      const cols = [0,1,2].map(b => shuffle([0,1,2]).map(x => b*3+x)).flat();
      const nums = shuffle(base.slice());
      const g = Array.from({length:9}, ()=>Array(9).fill(0));
      for (let r=0;r<9;r++) for (let c=0;c<9;c++) g[r][c] = nums[(r*3 + Math.floor(r/3) + c) % 9];
      // remap by row/col permutation
      const out = Array.from({length:9}, ()=>Array(9).fill(0));
      for (let r=0;r<9;r++) for (let c=0;c<9;c++) out[r][c] = g[rows[r]][cols[c]];
      return out;
    }
    function clone(g){ return g.map(r=>r.slice()); }
    function isValid(g,r,c,n){
      for(let i=0;i<9;i++){ if(g[r][i]===n || g[i][c]===n) return false; }
      const br=Math.floor(r/3)*3, bc=Math.floor(c/3)*3;
      for(let rr=br;rr<br+3;rr++) for(let cc=bc;cc<bc+3;cc++) if(g[rr][cc]===n) return false;
      return true;
    }
    function solveCount(g, limit){
      // find empty
      let br=-1,bc=-1;
      for(let r=0;r<9;r++){ for(let c=0;c<9;c++){ if(g[r][c]===0){ br=r; bc=c; break; } } if(br!==-1) break; }
      if(br===-1) return 1;
      let countSol=0;
      for(let n=1;n<=9;n++){
        if(!isValid(g,br,bc,n)) continue;
        g[br][bc]=n;
        countSol += solveCount(g, limit - countSol);
        g[br][bc]=0;
        if(countSol>=limit) return countSol;
      }
      return countSol;
    }
    function makePuzzle(){
      const solved = makeSolved();
      const puzzle = clone(solved);
      const cells = [];
      for(let r=0;r<9;r++) for(let c=0;c<9;c++) cells.push([r,c]);
      for(let i=cells.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [cells[i],cells[j]]=[cells[j],cells[i]]; }
      let removed = 0;
      const targetRemove = 81 - clueTarget;
      for(const [r,c] of cells){
        if(removed >= targetRemove) break;
        const backup = puzzle[r][c];
        puzzle[r][c] = 0;
        const copy = clone(puzzle);
        const sols = solveCount(copy, 2);
        if (sols !== 1) { puzzle[r][c] = backup; }
        else removed++;
      }
      return { puzzle, solved };
    }

    const puzzles = [];
    for (let i=0;i<count;i++) puzzles.push(makePuzzle());

    const doc = await PL.PDFDocument.create();
    const fBold = await doc.embedFont(PL.StandardFonts.HelveticaBold);
    const fReg = await doc.embedFont(PL.StandardFonts.Helvetica);

    function drawSudoku(grid, title, subtitle) {
      const page = doc.addPage([595.28, 841.89]);
      const { width: W, height: H } = page.getSize();
      page.drawText(title, { x: 42, y: H - 56, size: 24, font: fBold, color: PL.rgb(0.12,0.12,0.16) });
      page.drawText(subtitle, { x: 42, y: H - 76, size: 11, font: fReg, color: PL.rgb(0.35,0.35,0.4) });
      const size = 396; // 9*44
      const cell = size / 9;
      const sx = (W - size) / 2;
      const sy = H - 120 - size;
      // light grid
      for(let i=0;i<=9;i++){
        const thick = (i % 3 === 0) ? 2 : 0.7;
        const col = (i % 3 === 0) ? PL.rgb(0.1,0.1,0.12) : PL.rgb(0.55,0.55,0.6);
        const x = sx + i * cell;
        page.drawLine({ start:{x, y:sy}, end:{x, y:sy+size}, thickness:thick, color:col });
        const y = sy + i * cell;
        page.drawLine({ start:{x:sx, y}, end:{x:sx+size, y}, thickness:thick, color:col });
      }
      for(let r=0;r<9;r++){
        for(let c=0;c<9;c++){
          const v = grid[r][c];
          if(!v) continue;
          const t = String(v);
          const fs = 20;
          const x = sx + c*cell + cell/2 - fBold.widthOfTextAtSize(t, fs)/2;
          const y = sy + (8-r)*cell + cell/2 - fs*0.35;
          page.drawText(t, { x, y, size: fs, font: fBold, color: PL.rgb(0.08,0.1,0.16) });
        }
      }
      page.drawText("doodle-pdf ? 100% local", { x: 42, y: 34, size: 9, font: fReg, color: PL.rgb(0.45,0.45,0.5) });
    }

    puzzles.forEach((puz, idx) => {
      const label = puzzles.length > 1 ? (" #" + (idx+1)) : "";
      drawSudoku(puz.puzzle, "Sudoku" + label, "Difficulty: " + (o.difficulty || "medium") + "  ?  Fill every row, column, and 3?3 box with 1?9.");
    });
    if (o.includeAnswer) {
      puzzles.forEach((puz, idx) => {
        const label = puzzles.length > 1 ? (" #" + (idx+1)) : "";
        drawSudoku(puz.solved, "Sudoku Answer Key" + label, "Solution");
      });
    }

    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, "sudoku.pdf");
    return "Generated " + puzzles.length + " Sudoku puzzle(s) (" + o.difficulty + ")" + (o.includeAnswer ? " with answer key" : "") + ".";
  });

  // 51. Maze PDF
  addTool({
    id: "maze-pdf", name: "Maze PDF", cat: "puzzle", min: 0, multi: false,
    accept: "", icon: MC + "blocks/mossy_cobblestone.png", rarity: "#ffff55", ench: "Pathfinder II",
    runLabel: "Generate Maze",
    desc: "Generate a printable maze puzzle with Start/Goal markers and an optional solution path page.",
    opts: [
      { cols: [
        { key: "cols", type: "number", label: "Columns:", def: 18, min: 8, max: 36 },
        { key: "rows", type: "number", label: "Rows:", def: 24, min: 8, max: 48 }
      ]},
      { cols: [
        { key: "cell", type: "number", label: "Cell size (pt):", def: 18, min: 10, max: 30 },
        { key: "solution", type: "checkbox", label: "Include solution page", def: true }
      ]}
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const cols = Math.max(8, Math.min(36, Math.round(Number(o.cols) || 18)));
    const rows = Math.max(8, Math.min(48, Math.round(Number(o.rows) || 24)));
    const cell = Math.max(10, Math.min(30, Math.round(Number(o.cell) || 18)));

    // grid of cells with walls [top,right,bottom,left]
    const W = Array.from({length: rows}, () => Array.from({length: cols}, () => [true,true,true,true]));
    const seen = Array.from({length: rows}, () => Array(cols).fill(false));
    const stack = [[0,0]]; seen[0][0] = true;
    const dirs = [[-1,0,0,2],[0,1,1,3],[1,0,2,0],[0,-1,3,1]]; // dr,dc, wall, opposite
    while (stack.length) {
      const [r,c] = stack[stack.length-1];
      const neigh = [];
      for (const [dr,dc,w,ow] of dirs) {
        const nr=r+dr, nc=c+dc;
        if (nr>=0&&nr<rows&&nc>=0&&nc<cols&&!seen[nr][nc]) neigh.push([nr,nc,w,ow]);
      }
      if (!neigh.length) { stack.pop(); continue; }
      const [nr,nc,w,ow] = neigh[Math.floor(Math.random()*neigh.length)];
      W[r][c][w] = false; W[nr][nc][ow] = false;
      seen[nr][nc] = true; stack.push([nr,nc]);
    }
    // solve BFS for solution path
    const prev = Array.from({length: rows}, () => Array(cols).fill(null));
    const q = [[0,0]]; prev[0][0] = [-1,-1];
    for (let qi=0; qi<q.length; qi++) {
      const [r,c] = q[qi];
      if (r===rows-1 && c===cols-1) break;
      const moves = [[-1,0,0],[0,1,1],[1,0,2],[0,-1,3]];
      for (const [dr,dc,wall] of moves) {
        if (W[r][c][wall]) continue;
        const nr=r+dr,nc=c+dc;
        if (nr<0||nr>=rows||nc<0||nc>=cols||prev[nr][nc]) continue;
        prev[nr][nc] = [r,c]; q.push([nr,nc]);
      }
    }
    const pathSet = new Set();
    let cur = [rows-1, cols-1];
    while (cur && !(cur[0]===-1 && cur[1]===-1)) {
      pathSet.add(cur[0]+","+cur[1]);
      cur = prev[cur[0]][cur[1]];
    }

    const doc = await PL.PDFDocument.create();
    const fBold = await doc.embedFont(PL.StandardFonts.HelveticaBold);
    const fReg = await doc.embedFont(PL.StandardFonts.Helvetica);

    function drawMaze(showSolution) {
      const page = doc.addPage([595.28, 841.89]);
      const { width: PW, height: PH } = page.getSize();
      page.drawText(showSolution ? "Maze (Solution)" : "Maze Challenge", { x: 42, y: PH - 52, size: 24, font: fBold, color: PL.rgb(0.12,0.12,0.16) });
      page.drawText("Start: top-left  ?  Goal: bottom-right", { x: 42, y: PH - 72, size: 10, font: fReg, color: PL.rgb(0.35,0.35,0.4) });
      const gridW = cols*cell, gridH = rows*cell;
      const sx = (PW - gridW) / 2;
      const sy = (PH - 100 - gridH) / 2 + 10;
      // markers
      page.drawRectangle({ x: sx+2, y: sy + (rows-1)*cell + 2, width: cell-4, height: cell-4, color: PL.rgb(0.7, 0.95, 0.7) });
      page.drawRectangle({ x: sx + (cols-1)*cell + 2, y: sy + 2, width: cell-4, height: cell-4, color: PL.rgb(0.95, 0.75, 0.75) });
      page.drawText("S", { x: sx + cell*0.3, y: sy + (rows-1)*cell + cell*0.28, size: cell*0.45, font: fBold, color: PL.rgb(0.1,0.45,0.1) });
      page.drawText("G", { x: sx + (cols-1)*cell + cell*0.28, y: sy + cell*0.28, size: cell*0.45, font: fBold, color: PL.rgb(0.6,0.1,0.1) });
      if (showSolution) {
        for (let r=0;r<rows;r++) for (let c=0;c<cols;c++) {
          if (!pathSet.has(r+","+c)) continue;
          const x = sx + c*cell + cell*0.3;
          const y = sy + (rows-1-r)*cell + cell*0.3;
          page.drawRectangle({ x, y, width: cell*0.4, height: cell*0.4, color: PL.rgb(0.35, 0.6, 1) });
        }
      }
      // walls
      const lineC = PL.rgb(0.1,0.1,0.14);
      for (let r=0;r<rows;r++) for (let c=0;c<cols;c++) {
        const x = sx + c*cell;
        const yTop = sy + (rows-r)*cell; // top edge of this cell in PDF coords
        const yBot = yTop - cell;
        const walls = W[r][c];
        if (walls[0]) page.drawLine({ start:{x, y:yTop}, end:{x:x+cell, y:yTop}, thickness:1.2, color:lineC }); // top
        if (walls[1]) page.drawLine({ start:{x:x+cell, y:yTop}, end:{x:x+cell, y:yBot}, thickness:1.2, color:lineC }); // right
        if (walls[2]) page.drawLine({ start:{x, y:yBot}, end:{x:x+cell, y:yBot}, thickness:1.2, color:lineC }); // bottom
        if (walls[3]) page.drawLine({ start:{x, y:yTop}, end:{x, y:yBot}, thickness:1.2, color:lineC }); // left
      }
      page.drawText("doodle-pdf maze generator", { x: 42, y: 30, size: 9, font: fReg, color: PL.rgb(0.45,0.45,0.5) });
    }

    drawMaze(false);
    if (o.solution) drawMaze(true);
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, "maze.pdf");
    return "Generated " + cols + "x" + rows + " maze" + (o.solution ? " + solution page" : "") + " (" + api.fmtBytes(blob.size) + ").";
  });


  // 52. Bingo Card PDF
  addTool({
    id: "bingo-pdf", name: "Bingo Cards", cat: "puzzle", min: 0, multi: false,
    accept: "", icon: MC + "items/paper.png", rarity: "#55ffff", ench: "Lucky II",
    runLabel: "Generate Bingo",
    desc: "Generate printable bingo cards (number or custom-word mode) with a free center space.",
    opts: [
      { cols: [
        { key: "mode", type: "choice", label: "Mode:", def: "numbers", options: [["Numbers 1-75 (BINGO)", "numbers"], ["Custom words", "words"]] },
        { key: "count", type: "number", label: "Cards:", def: 2, min: 1, max: 12 }
      ]},
      { key: "title", type: "text", label: "Card title:", def: "BINGO", placeholder: "BINGO" },
      { key: "words", type: "textarea", label: "Custom words (for word mode, 24+ recommended):", rows: 3, def: "CREEPER, DIAMOND, SWORD, PICKAXE, ZOMBIE, VILLAGER, PORTAL, ENDER, SHEEP, WOLF, TNT, APPLE, TORCH, MAP, BOAT, CHEST, GOLD, IRON, SLIME, GHAST, FARM, MINE, CAVE, BIOME" },
      { key: "free", type: "checkbox", label: "Free center space", def: true }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const count = Math.max(1, Math.min(12, Math.round(Number(o.count) || 2)));
    const title = winAnsiSafe(o.title || "BINGO").slice(0, 24) || "BINGO";
    const mode = o.mode === "words" ? "words" : "numbers";
    const wordPool = String(o.words || "").split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
    const doc = await PL.PDFDocument.create();
    const fBold = await doc.embedFont(PL.StandardFonts.HelveticaBold);
    const fReg = await doc.embedFont(PL.StandardFonts.Helvetica);

    function shuffle(a){ for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; }
    function makeCard() {
      const grid = Array.from({length:5}, ()=>Array(5).fill(""));
      if (mode === "numbers") {
        const ranges = [[1,15],[16,30],[31,45],[46,60],[61,75]];
        for (let c=0;c<5;c++) {
          const nums = [];
          for(let n=ranges[c][0]; n<=ranges[c][1]; n++) nums.push(n);
          shuffle(nums);
          for (let r=0;r<5;r++) grid[r][c] = String(nums[r]);
        }
      } else {
        const pool = shuffle((wordPool.length ? wordPool.slice() : ["APPLE","BOOK","CAT","DOG","EGG","FISH","GEM","HAT","ICE","JAR","KEY","LOG","MAP","NUT","OWL","PIE","SUN","TOY","URN","VAN","WEB","YAK","ZIP","ART","BOX"]).slice());
        let k=0;
        for (let r=0;r<5;r++) for (let c=0;c<5;c++) { grid[r][c] = winAnsiSafe(pool[k % pool.length] || "-").slice(0, 10); k++; }
      }
      if (o.free) grid[2][2] = "FREE";
      return grid;
    }

    for (let i=0;i<count;i++) {
      const page = doc.addPage([595.28, 841.89]);
      const { width: W, height: H } = page.getSize();
      const grid = makeCard();
      const size = 420;
      const cell = size / 5;
      const sx = (W - size) / 2;
      const sy = H - 150 - size;
      const head = title.length === 5 ? title.split("") : ["B","I","N","G","O"];
      for (let c=0;c<5;c++) {
        const letter = head[c] || " ";
        page.drawRectangle({ x: sx + c*cell, y: sy + size, width: cell, height: 44, color: PL.rgb(0.18,0.35,0.75) });
        const fs = 28;
        page.drawText(letter, { x: sx + c*cell + cell/2 - fBold.widthOfTextAtSize(letter, fs)/2, y: sy + size + 10, size: fs, font: fBold, color: PL.rgb(1,1,1) });
      }
      for (let r=0;r<5;r++) for (let c=0;c<5;c++) {
        const x = sx + c*cell;
        const y = sy + (4-r)*cell;
        const isFree = grid[r][c] === "FREE";
        page.drawRectangle({ x, y, width: cell, height: cell, color: isFree ? PL.rgb(1,0.96,0.75) : PL.rgb(1,1,1), borderWidth: 1.2, borderColor: PL.rgb(0.15,0.15,0.2) });
        const t = String(grid[r][c]);
        let fs = mode === "numbers" ? 20 : 10;
        let tw = fBold.widthOfTextAtSize(t, fs);
        if (tw > cell - 10) { fs = Math.max(7, fs * ((cell - 10) / tw)); tw = fBold.widthOfTextAtSize(t, fs); }
        const font = isFree ? fBold : (mode === "numbers" ? fBold : fReg);
        page.drawText(t, { x: x + cell/2 - font.widthOfTextAtSize(t, fs)/2, y: y + cell/2 - fs*0.35, size: fs, font, color: isFree ? PL.rgb(0.7,0.35,0) : PL.rgb(0.1,0.1,0.14) });
      }
      page.drawText("Card " + (i+1) + " of " + count, { x: 42, y: 34, size: 9, font: fReg, color: PL.rgb(0.45,0.45,0.5) });
    }
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, "bingo-cards.pdf");
    return "Generated " + count + " bingo card(s) (" + mode + ").";
  });

  // 53. Flashcards PDF
  addTool({
    id: "flashcards-pdf", name: "Flashcards PDF", cat: "puzzle", min: 0, multi: false,
    accept: "", icon: MC + "items/writable_book.png", rarity: "#ffff55", ench: "Study II",
    runLabel: "Build Flashcards",
    desc: "Turn 'term : definition' lines into printable cut-out flashcards (front/back or same-page pairs).",
    opts: [
      { key: "cards", type: "textarea", label: "Cards (one per line as 'Front : Back'):", rows: 6, def: "Creeper : Explodes when close\nDiamond : Rare blue gem\nRedstone : Used for circuits\nPortal : Travel to the Nether" },
      { cols: [
        { key: "layout", type: "choice", label: "Layout:", def: "pairs", options: [["Front + Back pairs (same page)", "pairs"], ["Fronts then Backs (double-sided)", "sides"]] },
        { key: "perPage", type: "select", label: "Cards per page:", def: 6, options: [["4 per page", 4], ["6 per page", 6], ["8 per page", 8]] }
      ]}
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const lines = String(o.cards || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const cards = lines.map(line => {
      const idx = line.indexOf(":");
      if (idx === -1) return { front: line, back: "" };
      return { front: line.slice(0, idx).trim(), back: line.slice(idx+1).trim() };
    }).filter(c => c.front);
    if (!cards.length) throw new Error("Enter at least one card as 'Front : Back'.");
    const perPage = Math.max(4, Math.min(8, Number(o.perPage) || 6));
    const cols = 2;
    const rows = Math.ceil(perPage / cols);
    const doc = await PL.PDFDocument.create();
    const fBold = await doc.embedFont(PL.StandardFonts.HelveticaBold);
    const fReg = await doc.embedFont(PL.StandardFonts.Helvetica);

    function drawCard(page, x, y, w, h, label, text, tint) {
      page.drawRectangle({ x, y, width: w, height: h, borderWidth: 1, borderColor: PL.rgb(0.45,0.45,0.5), color: tint });
      page.drawText(label, { x: x + 8, y: y + h - 16, size: 8, font: fBold, color: PL.rgb(0.45,0.45,0.5) });
      const linesWrap = [];
      const words = String(text || "").split(/\s+/);
      let line = "";
      const fs = 13;
      for (const w of words) {
        const test = line ? (line + " " + w) : w;
        if (fBold.widthOfTextAtSize(test, fs) > w - 24 && line) { linesWrap.push(line); line = w; }
        else line = test;
      }
      if (line) linesWrap.push(line);
      const lh = fs * 1.35;
      let ly = y + h/2 + ((linesWrap.length-1)*lh)/2 - fs*0.25;
      for (const ln of linesWrap.slice(0,6)) {
        const tw = fBold.widthOfTextAtSize(ln, fs);
        page.drawText(ln, { x: x + (w - tw)/2, y: ly, size: fs, font: fBold, color: PL.rgb(0.1,0.1,0.14) });
        ly -= lh;
      }
    }

    const pageW = 595.28, pageH = 841.89;
    const margin = 28, gap = 10;
    const cw = (pageW - margin*2 - gap*(cols-1)) / cols;
    const ch = (pageH - margin*2 - gap*(rows-1)) / rows;

    if (o.layout === "sides") {
      // fronts
      for (let i=0; i<cards.length; i+=perPage) {
        const page = doc.addPage([pageW, pageH]);
        for (let j=0; j<perPage && i+j < cards.length; j++) {
          const c = Math.floor(j % cols), r = Math.floor(j / cols);
          const x = margin + c*(cw+gap), y = pageH - margin - (r+1)*ch - r*gap;
          drawCard(page, x, y, cw, ch, "FRONT", cards[i+j].front, PL.rgb(0.98,0.99,1));
        }
      }
      // backs
      for (let i=0; i<cards.length; i+=perPage) {
        const page = doc.addPage([pageW, pageH]);
        for (let j=0; j<perPage && i+j < cards.length; j++) {
          // mirror horizontally for double-sided print
          const c = (cols - 1) - Math.floor(j % cols), r = Math.floor(j / cols);
          const x = margin + c*(cw+gap), y = pageH - margin - (r+1)*ch - r*gap;
          drawCard(page, x, y, cw, ch, "BACK", cards[i+j].back || "(no answer)", PL.rgb(1,0.99,0.95));
        }
      }
    } else {
      // pairs: each card slot shows front and back stacked
      const pairH = (pageH - margin*2 - gap*(rows-1)) / rows;
      for (let i=0; i<cards.length; i+=perPage) {
        const page = doc.addPage([pageW, pageH]);
        for (let j=0; j<perPage && i+j < cards.length; j++) {
          const c = Math.floor(j % cols), r = Math.floor(j / cols);
          const x = margin + c*(cw+gap), y = pageH - margin - (r+1)*pairH - r*gap;
          const half = (pairH - 6) / 2;
          drawCard(page, x, y + half + 6, cw, half, "FRONT", cards[i+j].front, PL.rgb(0.98,0.99,1));
          drawCard(page, x, y, cw, half, "BACK", cards[i+j].back || "(no answer)", PL.rgb(1,0.99,0.94));
        }
      }
    }

    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, "flashcards.pdf");
    return "Generated " + cards.length + " flashcard(s) (" + o.layout + " layout, " + api.fmtBytes(blob.size) + ").";
  });

  // 54. Certificate PDF
  addTool({
    id: "certificate-pdf", name: "Certificate Maker", cat: "puzzle", min: 0, multi: false,
    accept: "", icon: MC + "items/gold_ingot.png", rarity: "#ff55ff", ench: "Legendary II",
    runLabel: "Make Certificate",
    desc: "Generate a polished printable certificate PDF with custom recipient, award title, presenter, and date.",
    opts: [
      { key: "title", type: "text", label: "Certificate title:", def: "Certificate of Achievement", placeholder: "Certificate of Achievement" },
      { key: "recipient", type: "text", label: "Recipient name:", def: "Alex Crafter", placeholder: "Recipient name" },
      { key: "line", type: "text", label: "Award line:", def: "For outstanding creativity and building skill.", placeholder: "What is this for?" },
      { cols: [
        { key: "presenter", type: "text", label: "Presented by:", def: "doodle-pdf", placeholder: "Presenter / org" },
        { key: "date", type: "text", label: "Date:", def: new Date().toISOString().slice(0,10), placeholder: "YYYY-MM-DD" }
      ]},
      { key: "accent", type: "color", label: "Accent color:", def: "#b8860b" }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const doc = await PL.PDFDocument.create();
    const page = doc.addPage([841.89, 595.28]); // A4 landscape
    const { width: W, height: H } = page.getSize();
    const fBold = await doc.embedFont(PL.StandardFonts.TimesRomanBold);
    const fReg = await doc.embedFont(PL.StandardFonts.TimesRoman);
    const fIt = await doc.embedFont(PL.StandardFonts.TimesRomanItalic);
    const acc = hexToRgb(PL, o.accent);
    const gold = PL.rgb(0.83, 0.66, 0.2);

    // border
    page.drawRectangle({ x: 24, y: 24, width: W-48, height: H-48, borderWidth: 3, borderColor: acc });
    page.drawRectangle({ x: 36, y: 36, width: W-72, height: H-72, borderWidth: 1, borderColor: gold });
    // corner ornaments
    const corners = [[48,48],[W-48,48],[48,H-48],[W-48,H-48]];
    for (const [cx,cy] of corners) {
      page.drawCircle({ x:cx, y:cy, size: 6, color: gold });
      page.drawCircle({ x:cx, y:cy, size: 3, color: acc });
    }

    const center = (text, y, size, font, color) => {
      const t = winAnsiSafe(String(text||""));
      const tw = font.widthOfTextAtSize(t, size);
      page.drawText(t, { x: (W - tw)/2, y, size, font, color });
    };

    center(o.title || "Certificate of Achievement", H - 120, 34, fBold, acc);
    center("This certificate is proudly presented to", H - 175, 14, fIt, PL.rgb(0.25,0.25,0.28));
    const name = String(o.recipient || "Recipient Name");
    center(name, H - 235, 40, fBold, PL.rgb(0.12,0.12,0.16));
    // underline
    const nameW = fBold.widthOfTextAtSize(winAnsiSafe(name), 40);
    page.drawLine({ start:{x:(W-nameW)/2 - 20, y:H-248}, end:{x:(W+nameW)/2 + 20, y:H-248}, thickness:1.2, color: gold });

    center(o.line || "For outstanding achievement.", H - 300, 16, fIt, PL.rgb(0.22,0.22,0.26));

    // date / presenter
    const yBase = 120;
    const leftX = W * 0.28, rightX = W * 0.72;
    const dateStr = winAnsiSafe(String(o.date || ""));
    const pres = winAnsiSafe(String(o.presenter || ""));
    const dateW = fReg.widthOfTextAtSize(dateStr, 14);
    const presW = fReg.widthOfTextAtSize(pres, 14);
    page.drawLine({ start:{x:leftX-90, y:yBase+18}, end:{x:leftX+90, y:yBase+18}, thickness:0.8, color: PL.rgb(0.35,0.35,0.4) });
    page.drawLine({ start:{x:rightX-90, y:yBase+18}, end:{x:rightX+90, y:yBase+18}, thickness:0.8, color: PL.rgb(0.35,0.35,0.4) });
    page.drawText(dateStr, { x:leftX - dateW/2, y:yBase+24, size:14, font:fReg, color:PL.rgb(0.15,0.15,0.18) });
    page.drawText(pres, { x:rightX - presW/2, y:yBase+24, size:14, font:fReg, color:PL.rgb(0.15,0.15,0.18) });
    center("Date", yBase, 9, fReg, PL.rgb(0.4,0.4,0.45));
    page.drawText("Presented by", { x: rightX - fReg.widthOfTextAtSize("Presented by", 9)/2, y: yBase, size: 9, font: fReg, color: PL.rgb(0.4,0.4,0.45) });

    // seal
    page.drawCircle({ x: W/2, y: yBase+24, size: 34, borderWidth: 2, borderColor: gold, color: PL.rgb(1,0.97,0.86) });
    page.drawCircle({ x: W/2, y: yBase+24, size: 26, borderWidth: 0.8, borderColor: acc });
    center("AWARD", yBase+20, 10, fBold, acc);

    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, "certificate.pdf");
    return "Generated certificate for " + (o.recipient || "recipient") + ".";
  });

  // 55. Pixel Art Mosaic PDF
  addTool({
    id: "pixel-mosaic", name: "Pixel Art Mosaic", cat: "puzzle", min: 0, multi: false,
    accept: ".png,.jpg,.jpeg,.webp", icon: MC + "blocks/diamond_ore.png", rarity: "#ff55ff", ench: "Mosaic V",
    runLabel: "Craft Mosaic",
    desc: "Convert an image into a Minecraft block mosaic PDF using real local block textures (pixelated, fun & printable).",
    opts: [
      { cols: [
        { key: "cols", type: "number", label: "Blocks wide:", def: 32, min: 8, max: 64 },
        { key: "cell", type: "number", label: "Block size (pt):", def: 12, min: 6, max: 24 }
      ]},
      { key: "showGrid", type: "checkbox", label: "Show faint grid lines", def: false },
      { type: "note", text: "Uses real local Minecraft block textures from assets/mc/blocks. Output is a PDF mosaic (rasterized look by design)." }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    // Curated local textures (verified to exist in assets/mc/blocks)
    const available = ["stone.png","cobblestone.png","dirt.png","grass_top.png","oak_log.png","oak_leaves.png","sand.png","bricks.png","stone_bricks.png","obsidian.png","diamond_ore.png","redstone_ore.png","glowstone.png","end_stone.png","soul_sand.png","crying_obsidian.png","mossy_cobblestone.png"];

    function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Missing texture: " + src)); i.src = src; }); }
    function avgColor(img) {
      const c = document.createElement("canvas"); c.width = 8; c.height = 8;
      const x = c.getContext("2d"); x.drawImage(img,0,0,8,8);
      const d = x.getImageData(0,0,8,8).data; let r=0,g=0,b=0,n=0;
      for(let i=0;i<d.length;i+=4){ r+=d[i]; g+=d[i+1]; b+=d[i+2]; n++; }
      return [r/n,g/n,b/n];
    }
    const palette = [];
    for (const name of available) {
      try {
        const img = await loadImg(MC + "blocks/" + name);
        palette.push({ name, img, avg: avgColor(img) });
      } catch { /* skip missing */ }
    }
    if (palette.length < 6) throw new Error("Block textures missing; cannot build mosaic.");

    // load source image and sample
    const srcUrl = URL.createObjectURL(files[0]);
    let srcImg;
    try { srcImg = await loadImg(srcUrl); } finally { /* revoke later */ }
    const colsCount = Math.max(8, Math.min(64, Math.round(Number(o.cols) || 32)));
    const aspect = srcImg.naturalHeight / srcImg.naturalWidth;
    const rowsCount = Math.max(4, Math.min(96, Math.round(colsCount * aspect)));
    const samp = document.createElement("canvas"); samp.width = colsCount; samp.height = rowsCount;
    const sctx = samp.getContext("2d"); sctx.imageSmoothingEnabled = false;
    sctx.drawImage(srcImg, 0, 0, colsCount, rowsCount);
    const data = sctx.getImageData(0,0,colsCount,rowsCount).data;
    URL.revokeObjectURL(srcUrl);

    function nearest(r,g,b) {
      let best = palette[0], bestD = Infinity;
      for (const p of palette) {
        const dr=r-p.avg[0], dg=g-p.avg[1], db=b-p.avg[2];
        const d = dr*dr + dg*dg + db*db;
        if (d < bestD) { bestD = d; best = p; }
      }
      return best;
    }

    const cell = Math.max(6, Math.min(24, Math.round(Number(o.cell) || 12)));
    const pageW = Math.max(200, colsCount * cell + 48);
    const pageH = Math.max(200, rowsCount * cell + 72);
    const doc = await PL.PDFDocument.create();
    const page = doc.addPage([pageW, pageH]);
    const font = await doc.embedFont(PL.StandardFonts.HelveticaBold);

    // embed unique textures used
    const embedCache = new Map();
    async function embedTex(pal) {
      if (embedCache.has(pal.name)) return embedCache.get(pal.name);
      const c = document.createElement("canvas"); c.width = 16; c.height = 16;
      const x = c.getContext("2d"); x.imageSmoothingEnabled = false; x.drawImage(pal.img,0,0,16,16);
      const png = await canvasToPngBytes(c);
      const em = await doc.embedPng(png);
      embedCache.set(pal.name, em); return em;
    }

    const startX = (pageW - colsCount*cell)/2;
    const startY = pageH - 48 - rowsCount*cell;
    // draw tiles
    // To keep size reasonable, embed each palette texture once and draw repeatedly.
    // pre-embed all palette (small set)
    for (const pal of palette) await embedTex(pal);

    for (let y=0; y<rowsCount; y++) {
      for (let x=0; x<colsCount; x++) {
        const i = (y*colsCount + x) * 4;
        const pal = nearest(data[i], data[i+1], data[i+2]);
        const em = embedCache.get(pal.name);
        const px = startX + x*cell;
        const py = startY + (rowsCount - 1 - y)*cell;
        page.drawImage(em, { x: px, y: py, width: cell, height: cell });
        if (o.showGrid) page.drawRectangle({ x:px, y:py, width:cell, height:cell, borderWidth:0.2, borderColor: PL.rgb(0,0,0), opacity:0.35 });
      }
    }
    page.drawText("Pixel Mosaic (" + colsCount + "x" + rowsCount + " blocks)", { x: startX, y: pageH - 28, size: 10, font, color: PL.rgb(0.2,0.2,0.24) });

    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, api.baseName(files[0]) + "-mosaic.pdf");
    return "Built " + colsCount + "?" + rowsCount + " block mosaic using " + palette.length + " local textures (" + api.fmtBytes(blob.size) + ").";
  });

  // 56. Math Worksheet PDF
  addTool({
    id: "math-worksheet", name: "Math Worksheet", cat: "puzzle", min: 0, multi: false,
    accept: "", icon: MC + "items/experience_bottle.png", rarity: "#ffff55", ench: "Smarty II",
    runLabel: "Generate Worksheet",
    desc: "Generate a printable math practice worksheet (addition/subtraction/multiplication/division/mixed) with answer key.",
    opts: [
      { cols: [
        { key: "mode", type: "choice", label: "Operation:", def: "mixed", options: [["Addition", "add"], ["Subtraction", "sub"], ["Multiplication", "mul"], ["Division (exact)", "div"], ["Mixed", "mixed"]] },
        { key: "difficulty", type: "choice", label: "Difficulty:", def: "easy", options: [["Easy", "easy"], ["Medium", "medium"], ["Hard", "hard"]] }
      ]},
      { cols: [
        { key: "count", type: "number", label: "Problems:", def: 20, min: 6, max: 60 },
        { key: "answers", type: "checkbox", label: "Include answer key page", def: true }
      ]},
      { key: "title", type: "text", label: "Worksheet title:", def: "Math Practice", placeholder: "Math Practice" }
    ]
  }, async (files, o, api) => {
    const PL = api.ensurePdfLib();
    const count = Math.max(6, Math.min(60, Math.round(Number(o.count) || 20)));
    const diff = o.difficulty || "easy";
    const mode = o.mode || "mixed";
    const ranges = { easy: [1, 10], medium: [10, 50], hard: [25, 150] };
    const [lo, hi] = ranges[diff] || ranges.easy;
    const rnd = (a,b) => Math.floor(Math.random()*(b-a+1))+a;
    function makeOne(kind) {
      let a=rnd(lo,hi), b=rnd(lo,hi), op, ans;
      if (kind === "add") { op = "+"; ans = a+b; }
      else if (kind === "sub") { if (b>a) [a,b]=[b,a]; op = "-"; ans = a-b; }
      else if (kind === "mul") { const mHi = diff==="easy"?10:diff==="medium"?12:20; a=rnd(2,mHi); b=rnd(2,mHi); op = "?"; ans = a*b; }
      else if (kind === "div") { const mHi = diff==="easy"?10:diff==="medium"?12:20; b=rnd(2,mHi); ans=rnd(2,mHi); a=b*ans; op = "?"; }
      else { const kinds=["add","sub","mul","div"]; return makeOne(kinds[Math.floor(Math.random()*kinds.length)]); }
      return { text: a + " " + op + " " + b + " = ______", ansText: a + " " + op + " " + b + " = " + ans, ans };
    }
    const problems = [];
    for (let i=0;i<count;i++) problems.push(makeOne(mode));

    const doc = await PL.PDFDocument.create();
    const fBold = await doc.embedFont(PL.StandardFonts.HelveticaBold);
    const fReg = await doc.embedFont(PL.StandardFonts.Helvetica);

    function drawSheet(showAnswers) {
      const page = doc.addPage([595.28, 841.89]);
      const { width: W, height: H } = page.getSize();
      const title = winAnsiSafe((o.title || "Math Practice") + (showAnswers ? " ? Answer Key" : ""));
      page.drawText(title, { x: 42, y: H - 54, size: 22, font: fBold, color: PL.rgb(0.1,0.12,0.2) });
      page.drawText("Name: ____________________________    Date: ____________", { x: 42, y: H - 78, size: 10, font: fReg, color: PL.rgb(0.3,0.3,0.35) });
      const colsN = 2;
      const colW = (W - 84) / colsN;
      const rowsPerCol = Math.ceil(problems.length / colsN);
      const lineH = Math.min(28, (H - 140) / rowsPerCol);
      for (let i=0;i<problems.length;i++) {
        const col = Math.floor(i / rowsPerCol);
        const row = i % rowsPerCol;
        const x = 42 + col * colW;
        const y = H - 110 - row * lineH;
        const label = String(i+1) + "). ";
        page.drawText(label, { x, y, size: 11, font: fBold, color: PL.rgb(0.25,0.25,0.3) });
        const txt = showAnswers ? problems[i].ansText : problems[i].text;
        page.drawText(txt, { x: x + 22, y, size: 11, font: fReg, color: PL.rgb(0.1,0.1,0.14) });
      }
      page.drawText("doodle-pdf ? " + problems.length + " problems ? " + mode + " (" + diff + ")", { x: 42, y: 30, size: 9, font: fReg, color: PL.rgb(0.45,0.45,0.5) });
    }

    drawSheet(false);
    if (o.answers) drawSheet(true);
    const blob = await api.savePdfBlob(doc);
    api.downloadBlob(blob, "math-worksheet.pdf");
    return "Generated " + problems.length + " math problems (" + mode + ", " + diff + ")" + (o.answers ? " + answer key" : "") + ".";
  });

  // FINAL EXPORT
  window.DOODLE_EXTRA = { tools: EXTRA_TOOLS, runners: EXTRA_RUNNERS, zipFiles };

})();
