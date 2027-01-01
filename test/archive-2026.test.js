#!/usr/bin/env node
/**
 * 2026년 마지막 정상 전국 자료(동결본)가 그대로인지 확인한다. (VW-K #1433)
 * ★해시를 여기에도 박아 둔다 — 압축 파일과 SHA256SUMS 를 함께 바꾸는 실수까지 잡는다.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const assert = require('assert');

const DIR = path.join(__dirname, '../archive/2026-final');
const FILE = 'data-2026-12-31T2351KST.tar.gz';
const SHA = 'db4f1a9dd355a3a5a285a064e78376a0ae80c1e1a0fb297aba8138916596d8e6';

const buf = fs.readFileSync(path.join(DIR, FILE));
assert.strictEqual(crypto.createHash('sha256').update(buf).digest('hex'), SHA, '동결본이 바뀌었다 — 되돌려야 한다');
assert.strictEqual(fs.readFileSync(path.join(DIR, 'SHA256SUMS'), 'utf8').trim(), `${SHA}  ${FILE}`);

/* tar 는 512바이트 머리말 + 내용. quota.json 하나만 꺼내 실제로 읽히는지 본다. */
const tar = zlib.gunzipSync(buf);
let quota = null;
for (let o = 0; o + 512 <= tar.length;) {
  const name = tar.toString('utf8', o, o + 100).replace(/\0.*$/s, '');
  if (!name) break;
  const size = parseInt(tar.toString('utf8', o + 124, o + 136), 8) || 0;
  if (name === 'data/quota.json') { quota = JSON.parse(tar.toString('utf8', o + 512, o + 512 + size)); break; }
  o += 512 + Math.ceil(size / 512) * 512;
}
assert.ok(quota, '동결본 안에 data/quota.json 이 없다');
assert.strictEqual(quota.timestamp, '2026-12-31T14:51:33.492Z');
assert.strictEqual(new Set(quota.data[0].quotaData.map((r) => `${r.sido}\t${r.region}`)).size, 161);
console.log('✅ 2026 동결본 무결성 — SHA-256 일치 · 161개 지역 · 2026-12-31 23:51 KST');
