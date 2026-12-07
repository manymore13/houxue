import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const iconsDir = path.resolve("src-tauri/icons");
fs.mkdirSync(iconsDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function makeRgbaPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const radius = Math.floor(size * 0.18);
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      // Rounded square badge in IntelliJ accent blue (#3574F0) with white inner glyph
      let dx = 0;
      let dy = 0;
      if (x < radius) dx = radius - x;
      else if (x >= size - radius) dx = x - (size - radius - 1);
      if (y < radius) dy = radius - y;
      else if (y >= size - radius) dy = y - (size - radius - 1);
      const outside = dx * dx + dy * dy > radius * radius;

      if (outside) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
      } else {
        // Draw crisp white "I" + "_" underline inside
        const nx = x / size;
        const ny = y / size;
        const isStem = nx >= 0.44 && nx <= 0.56 && ny >= 0.24 && ny <= 0.66;
        const isTop = nx >= 0.34 && nx <= 0.66 && ny >= 0.22 && ny <= 0.30;
        const isBot = nx >= 0.34 && nx <= 0.66 && ny >= 0.60 && ny <= 0.68;
        const isBar = nx >= 0.30 && nx <= 0.70 && ny >= 0.74 && ny <= 0.82;
        if (isStem || isTop || isBot || isBar) {
          raw[idx] = 255;
          raw[idx + 1] = 255;
          raw[idx + 2] = 255;
          raw[idx + 3] = 255;
        } else {
          raw[idx] = 53;
          raw[idx + 1] = 116;
          raw[idx + 2] = 240;
          raw[idx + 3] = 255;
        }
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0))]);
}

function makeIcoFromPngs(pngBuffers) {
  const count = pngBuffers.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);

  const entries = [];
  let offset = 6 + count * 16;
  for (const { size, buf } of pngBuffers) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(buf.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += buf.length;
  }
  return Buffer.concat([header, ...entries, ...pngBuffers.map((p) => p.buf)]);
}

const p32 = makeRgbaPng(32);
const p128 = makeRgbaPng(128);
const p256 = makeRgbaPng(256);

fs.writeFileSync(path.join(iconsDir, "32x32.png"), p32);
fs.writeFileSync(path.join(iconsDir, "128x128.png"), p128);
fs.writeFileSync(path.join(iconsDir, "icon.png"), p256);
fs.writeFileSync(
  path.join(iconsDir, "icon.ico"),
  makeIcoFromPngs([
    { size: 32, buf: p32 },
    { size: 128, buf: p128 },
    { size: 256, buf: p256 },
  ]),
);
console.log("Generated icons in", iconsDir);
