// Ferramentas de teste: roda uma ROM no motor do site, aperta botões, lê memória, salva fotos PNG.
const fs = require("fs"), zlib = require("zlib"), path = require("path");
const SITE = path.join(__dirname, "..", "..", "..");
const KnCore = require(path.join(SITE, "kncore.js"));

const K = { A: 1, B: 2, SELECT: 4, START: 8, RIGHT: 16, LEFT: 32, UP: 64, DOWN: 128, R: 256, L: 512 };

async function open(romBytes, save) {
  const eng = await KnCore.load(fs.readFileSync(path.join(SITE, "kncore.wasm")));
  const s = eng.create(1, romBytes, save ? [save] : []);
  const g = {
    s, frame: 0,
    run(n, keys = 0) { for (let i = 0; i < n; i++) { s.runFrame([keys]); g.frame++; } },
    press(key, hold = 4, after = 20) { g.run(hold, key); g.run(after); },
    r16: (a) => s.read16(0, a) & 0xFFFF,
    r8: (a) => (s.read16(0, a & ~1) >> ((a & 1) * 8)) & 0xFF,
    r32: (a) => ((s.read16(0, a) & 0xFFFF) | ((s.read16(0, a + 2) & 0xFFFF) << 16)) >>> 0,
    dump(base, len) { const b = Buffer.alloc(len); for (let i = 0; i < len; i += 2) b.writeUInt16LE(g.r16(base + i), i); return b; },
    shot(file) {
      const px = new Uint8ClampedArray(240 * 160 * 4); s.video(0, px);
      fs.writeFileSync(file, png(240, 160, px, 3));
    },
    save() { return s.save(0); },
  };
  return g;
}

function png(w, h, rgba, scale = 1) {
  const W = w * scale, H = h * scale, raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    for (let x = 0; x < W; x++) {
      const si = ((y / scale | 0) * w + (x / scale | 0)) * 4, di = y * (W * 3 + 1) + 1 + x * 3;
      raw[di] = rgba[si]; raw[di + 1] = rgba[si + 1]; raw[di + 2] = rgba[si + 2];
    }
  }
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = (b) => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

module.exports = { open, png, K };
