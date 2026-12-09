// Minimal MessagePack codec for Neovim's RPC (ints, floats, str, bin, arrays, maps, ext).
const te = new TextEncoder();
const td = new TextDecoder();

export function encode(v) {
  const b = [];
  put(b, v);
  return Uint8Array.from(b);
}

const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

function put(b, v) {
  if (v === null || v === undefined) b.push(0xc0);
  else if (v === true) b.push(0xc3);
  else if (v === false) b.push(0xc2);
  else if (typeof v === 'number') {
    if (Number.isInteger(v)) {
      if (v >= 0) {
        if (v < 128) b.push(v);
        else if (v < 256) b.push(0xcc, v);
        else if (v < 65536) b.push(0xcd, v >> 8, v & 255);
        else b.push(0xce, ...u32(v));
      } else if (v >= -32) b.push(v & 255);
      else if (v >= -128) b.push(0xd0, v & 255);
      else if (v >= -32768) b.push(0xd1, (v >> 8) & 255, v & 255);
      else b.push(0xd2, ...u32(v));
    } else {
      const d = new DataView(new ArrayBuffer(8));
      d.setFloat64(0, v);
      b.push(0xcb, ...new Uint8Array(d.buffer));
    }
  } else if (typeof v === 'string') {
    const s = te.encode(v), n = s.length;
    if (n < 32) b.push(0xa0 | n);
    else if (n < 256) b.push(0xd9, n);
    else if (n < 65536) b.push(0xda, n >> 8, n & 255);
    else b.push(0xdb, ...u32(n));
    for (let i = 0; i < n; i++) b.push(s[i]);
  } else if (Array.isArray(v)) {
    const n = v.length;
    if (n < 16) b.push(0x90 | n);
    else if (n < 65536) b.push(0xdc, n >> 8, n & 255);
    else b.push(0xdd, ...u32(n));
    for (const x of v) put(b, x);
  } else {
    const k = Object.keys(v), n = k.length;
    if (n < 16) b.push(0x80 | n);
    else if (n < 65536) b.push(0xde, n >> 8, n & 255);
    else b.push(0xdf, ...u32(n));
    for (const key of k) { put(b, key); put(b, v[key]); }
  }
}

const NEED = {};

// Reads one value starting at `start`; returns {v, pos} or null when the buffer ends mid-value.
function readOne(buf, start) {
  let p = start;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const need = (n) => { if (p + n > buf.length) throw NEED; };
  const u8 = () => { need(1); return buf[p++]; };
  const u16 = () => { need(2); const x = dv.getUint16(p); p += 2; return x; };
  const u32r = () => { need(4); const x = dv.getUint32(p); p += 4; return x; };
  const str = (n) => { need(n); const s = td.decode(buf.subarray(p, p + n)); p += n; return s; };
  const bin = (n) => { need(n); const r = buf.slice(p, p + n); p += n; return r; };
  const ext = (n) => { const type = u8(); return { ext: type, data: bin(n) }; };
  const arr = (n) => { const a = new Array(n); for (let i = 0; i < n; i++) a[i] = val(); return a; };
  const map = (n) => { const o = {}; for (let i = 0; i < n; i++) { const k = val(); o[k] = val(); } return o; };
  const val = () => {
    const t = u8();
    if (t < 0x80) return t;
    if (t >= 0xe0) return t - 256;
    if (t >= 0xa0 && t <= 0xbf) return str(t & 31);
    if (t >= 0x90 && t <= 0x9f) return arr(t & 15);
    if (t >= 0x80 && t <= 0x8f) return map(t & 15);
    switch (t) {
      case 0xc0: return null;
      case 0xc2: return false;
      case 0xc3: return true;
      case 0xc4: return bin(u8());
      case 0xc5: return bin(u16());
      case 0xc6: return bin(u32r());
      case 0xc7: return ext(u8());
      case 0xc8: return ext(u16());
      case 0xc9: return ext(u32r());
      case 0xca: { need(4); const x = dv.getFloat32(p); p += 4; return x; }
      case 0xcb: { need(8); const x = dv.getFloat64(p); p += 8; return x; }
      case 0xcc: return u8();
      case 0xcd: return u16();
      case 0xce: return u32r();
      case 0xcf: { need(8); const x = dv.getUint32(p) * 4294967296 + dv.getUint32(p + 4); p += 8; return x; }
      case 0xd0: { need(1); const x = dv.getInt8(p); p += 1; return x; }
      case 0xd1: { need(2); const x = dv.getInt16(p); p += 2; return x; }
      case 0xd2: { need(4); const x = dv.getInt32(p); p += 4; return x; }
      case 0xd3: { need(8); const x = dv.getInt32(p) * 4294967296 + dv.getUint32(p + 4); p += 8; return x; }
      case 0xd4: return ext(1);
      case 0xd5: return ext(2);
      case 0xd6: return ext(4);
      case 0xd7: return ext(8);
      case 0xd8: return ext(16);
      case 0xd9: return str(u8());
      case 0xda: return str(u16());
      case 0xdb: return str(u32r());
      case 0xdc: return arr(u16());
      case 0xdd: return arr(u32r());
      case 0xde: return map(u16());
      case 0xdf: return map(u32r());
      default: throw new Error('bad msgpack byte ' + t);
    }
  };
  try {
    const v = val();
    return { v, pos: p };
  } catch (e) {
    if (e === NEED) return null;
    throw e;
  }
}

// Collects stream chunks (which can split a message anywhere) and yields complete values.
export class Decoder {
  constructor() { this.buf = new Uint8Array(0); }
  push(chunk) {
    const n = new Uint8Array(this.buf.length + chunk.length);
    n.set(this.buf);
    n.set(chunk, this.buf.length);
    this.buf = n;
  }
  drain() {
    const out = [];
    let pos = 0;
    while (pos < this.buf.length) {
      const r = readOne(this.buf, pos);
      if (!r) break;
      out.push(r.v);
      pos = r.pos;
    }
    this.buf = this.buf.slice(pos);
    return out;
  }
}

// Decodes one value from a byte array (used for Neovim's buffer/window handles).
export function decodeOne(bytes) {
  const r = readOne(bytes, 0);
  return r ? r.v : null;
}
