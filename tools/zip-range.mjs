// zip-range.mjs — 不下载整个 zip，只用 HTTP Range 读 central directory + 解压单个条目
// 用途：HF 上 CMU BVH 数据集是一个 1.1 GB 的 zip，我们只要 subject 02 的 3 个 bvh（共 ~1.2 MB）。
//
// 后端二选一：
//   * curl（推荐；本机 https 走企业代理，node fetch 会 UNABLE_TO_VERIFY_LEAF_SIGNATURE）
//   * fetch（无 curl 时兜底；需要 node --use-system-ca 或 NODE_EXTRA_CA_CERTS）

import { inflateRawSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EOCD_SIG = 0x06054b50;
const EOCD64_SIG = 0x06064b50;
const EOCD64_LOC_SIG = 0x07064b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

let _curlBin = null;

/** 找可用的 curl（Windows 自带 curl.exe） */
export function curlBinary() {
  if (_curlBin !== null) return _curlBin;
  for (const name of ['curl.exe', 'curl']) {
    try {
      execFileSync(name, ['--version'], { stdio: 'ignore', timeout: 5000 });
      _curlBin = name;
      return _curlBin;
    } catch { /* try next */ }
  }
  _curlBin = false;
  return _curlBin;
}

function parseHeaders(raw) {
  const blocks = raw.split(/\r?\n\r?\n/).filter((b) => /^HTTP\//i.test(b.trim()));
  const last = blocks.length ? blocks[blocks.length - 1] : raw;
  const hdrs = {};
  for (const line of last.split(/\r?\n/)) {
    const m = /^([A-Za-z0-9-]+):\s*(.*)$/.exec(line);
    if (m) hdrs[m[1].toLowerCase()] = m[2].trim();
  }
  return hdrs;
}

/**
 * 一次 HTTP 请求 → { status, headers, body:Buffer }
 * @param {string} url
 * @param {{method?:string, headers?:Record<string,string>, range?:[number,number], maxTime?:number}} opts
 */
export async function httpRequest(url, opts = {}) {
  const { method = 'GET', headers = {}, range, maxTime = 180 } = opts;
  const curl = curlBinary();
  if (curl) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-http-'));
    const bodyFile = path.join(tmp, 'body.bin');
    const headFile = path.join(tmp, 'head.txt');
    const args = ['-sS', '-L', '--max-time', String(maxTime), '-o', bodyFile, '-D', headFile, '-w', '%{http_code}'];
    if (method === 'HEAD') {
      // 注意：curl 的 -X HEAD 与重定向配合会出错（会拿到重定向页的 content-length），必须用 -I
      args.push('-I');
    } else if (method !== 'GET') {
      args.push('-X', method);
    }
    if (range) args.push('-r', `${range[0]}-${range[1]}`);
    for (const [k, v] of Object.entries(headers)) args.push('-H', `${k}: ${v}`);
    args.push(url);
    let code = '0';
    try {
      code = execFileSync(curl, args, { encoding: 'utf8', timeout: (maxTime + 60) * 1000 }).trim();
    } catch (e) {
      // curl 非零退出：仍尽量把已写下的东西读出来
      code = String(e.status ?? 0);
    }
    const body = fs.existsSync(bodyFile) ? fs.readFileSync(bodyFile) : Buffer.alloc(0);
    const rawHead = fs.existsSync(headFile) ? fs.readFileSync(headFile, 'utf8') : '';
    fs.rmSync(tmp, { recursive: true, force: true });
    return { status: parseInt(code, 10) || 0, headers: parseHeaders(rawHead), body };
  }
  const h = { ...headers };
  if (range) h.Range = `bytes=${range[0]}-${range[1]}`;
  const res = await fetch(url, { method, headers: h, redirect: 'follow' });
  const ab = await res.arrayBuffer();
  const hdrs = {};
  res.headers.forEach((v, k) => (hdrs[k.toLowerCase()] = v));
  return { status: res.status, headers: hdrs, body: Buffer.from(ab) };
}

export class HttpRangeFile {
  constructor(url, { headers = {}, log = console.log } = {}) {
    this.url = url;
    this.headers = headers;
    this.log = log;
    this.size = null;
  }

  async open() {
    const r = await httpRequest(this.url, { method: 'HEAD', headers: this.headers, maxTime: 60 });
    let size = null;
    const cr = r.headers['content-range'];
    if (cr) size = parseInt(cr.split('/').pop(), 10);
    if (!size && r.headers['content-length']) size = parseInt(r.headers['content-length'], 10);
    if (!size) {
      const r2 = await httpRequest(this.url, { headers: { ...this.headers, Range: 'bytes=0-0' }, range: [0, 0], maxTime: 60 });
      const cr2 = r2.headers['content-range'];
      if (cr2) size = parseInt(cr2.split('/').pop(), 10);
    }
    if (!size) throw new Error(`cannot determine remote size for ${this.url}`);
    this.size = size;
    return size;
  }

  async range(start, end) {
    if (start < 0) start = Math.max(0, this.size + start);
    if (end >= this.size) end = this.size - 1;
    // 注意：只在 range 参数里给一次区间，别再往 headers 里塞 Range（curl 会拿到两个区间）
    const r = await httpRequest(this.url, {
      headers: this.headers,
      range: [start, end],
    });
    if (!(r.status === 200 || r.status === 206)) throw new Error(`range ${start}-${end} -> HTTP ${r.status}`);
    return r.body;
  }
}

/** 读 zip 尾部 → 解析 central directory。返回 { entries, zip64, entryCount } */
export async function readCentralDirectory(zf, { tailBytes = 1 << 20 } = {}) {
  const tail = await zf.range(-tailBytes, zf.size - 1);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('EOCD not found in tail');
  let cdSize = tail.readUInt32LE(eocd + 12);
  let cdOffset = tail.readUInt32LE(eocd + 16);
  let entryCount = tail.readUInt16LE(eocd + 10);
  let zip64 = false;
  const locIdx = eocd - 20;
  if (locIdx >= 0 && tail.readUInt32LE(locIdx) === EOCD64_LOC_SIG) {
    const eocd64Offset = Number(tail.readBigUInt64LE(locIdx + 8));
    const buf = await zf.range(eocd64Offset, eocd64Offset + 56);
    if (buf.readUInt32LE(0) !== EOCD64_SIG) throw new Error('bad zip64 EOCD');
    entryCount = Number(buf.readBigUInt64LE(32));
    cdSize = Number(buf.readBigUInt64LE(40));
    cdOffset = Number(buf.readBigUInt64LE(48));
    zip64 = true;
  }
  let cd;
  const cdInTail = cdOffset >= zf.size - tailBytes;
  if (cdInTail) {
    const off = cdOffset - (zf.size - tailBytes);
    cd = tail.subarray(off, off + cdSize);
  } else {
    cd = await zf.range(cdOffset, cdOffset + cdSize - 1);
  }
  const entries = [];
  let p = 0;
  while (p + 46 <= cd.length && cd.readUInt32LE(p) === CEN_SIG) {
    const method = cd.readUInt16LE(p + 10);
    const compSize = cd.readUInt32LE(p + 20);
    const uncompSize = cd.readUInt32LE(p + 24);
    const nameLen = cd.readUInt16LE(p + 28);
    const extraLen = cd.readUInt16LE(p + 30);
    const commentLen = cd.readUInt16LE(p + 32);
    const localOffset = cd.readUInt32LE(p + 42);
    const name = cd.toString('utf8', p + 46, p + 46 + nameLen);
    let cs = compSize, us = uncompSize, lo = localOffset;
    if (cs === 0xffffffff || us === 0xffffffff || lo === 0xffffffff) {
      let e = p + 46 + nameLen;
      const eEnd = e + extraLen;
      while (e + 6 <= eEnd) {
        const id = cd.readUInt16LE(e);
        const len = cd.readUInt16LE(e + 4);
        if (id === 0x0001) {
          let q = e + 6;
          if (us === 0xffffffff) { us = Number(cd.readBigInt64LE(q)); q += 8; }
          if (cs === 0xffffffff) { cs = Number(cd.readBigInt64LE(q)); q += 8; }
          if (lo === 0xffffffff) { lo = Number(cd.readBigInt64LE(q)); q += 8; }
        }
        e += 6 + len;
      }
    }
    entries.push({ name, method, compressedSize: cs, uncompressedSize: us, localOffset: lo });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { entries, zip64, entryCount };
}

/** 解压单个条目（STORED=0 / DEFLATE=8） */
export async function extractEntry(zf, entry) {
  const head = await zf.range(entry.localOffset, entry.localOffset + 29);
  if (head.readUInt32LE(0) !== LOC_SIG) throw new Error(`bad local header for ${entry.name}`);
  const nameLen = head.readUInt16LE(26);
  const extraLen = head.readUInt16LE(28);
  const dataStart = entry.localOffset + 30 + nameLen + extraLen;
  const raw = await zf.range(dataStart, dataStart + entry.compressedSize - 1);
  if (entry.method === 0) return raw;
  if (entry.method === 8) return inflateRawSync(raw);
  throw new Error(`unsupported compression method ${entry.method} for ${entry.name}`);
}
