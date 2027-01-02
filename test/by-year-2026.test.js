#!/usr/bin/env node
/** data/by-year/2026/ 이 동결본(archive/2026-final)과 바이트까지 같은가 — 사이트의 2026 기록 화면이 읽는다. */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const REC = path.join(ROOT, 'data/by-year/2026');
const WANT = /^data\/((quota|quota-detail|notice-schedule|notice-links|change-history)\.json|(quota-history|note-history|detail-history)\/\d+\.json)$/;

const tar = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'archive/2026-final/data-2026-12-31T2351KST.tar.gz')));
const frozen = new Map();
for (let o = 0; o + 512 <= tar.length;) {
  const name = tar.toString('utf8', o, o + 100).replace(/\0.*$/s, '');
  if (!name) break;
  const size = parseInt(tar.toString('utf8', o + 124, o + 136), 8) || 0;
  const m = WANT.exec(name);
  if (m) frozen.set(m[1], tar.subarray(o + 512, o + 512 + size));
  o += 512 + Math.ceil(size / 512) * 512;
}
const have = fs.readdirSync(REC, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
  .map((e) => path.relative(REC, path.join(e.parentPath || e.path, e.name)));
assert.deepStrictEqual(have.sort(), [...frozen.keys()].sort(), '2026 기록의 파일 목록이 동결본과 다르다');
for (const [f, buf] of frozen) assert.ok(fs.readFileSync(path.join(REC, f)).equals(buf), `2026 기록이 동결본과 다르다: ${f}`);

const trends = have.filter((f) => f.startsWith('quota-history/'));
assert.strictEqual(trends.length, 161);
const largest = Math.max(...trends.map((f) => frozen.get(f).length));
assert.ok(largest < 200 * 1024, `지역 하나의 추이가 너무 크다: ${largest}B`);
console.log(`✅ 2026 기록 — 파일 ${have.length}개 동결본과 일치 · 지역별 추이 161개(가장 큰 것 ${Math.round(largest / 1024)}KB)`);
