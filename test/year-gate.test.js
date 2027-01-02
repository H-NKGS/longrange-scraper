#!/usr/bin/env node
/**
 * 연도 문지기 회귀 테스트 (VW-K #1433)
 *
 * ★지키는 것: 새해 엑셀이 비었거나 일부 지역만 왔을 때 지난해 전국 자료가 **한 바이트도** 안 바뀐다.
 * ★본체(src/scraper-quota.js)와 검증(src/validate-data.js)을 **그대로** 실행한다. 브라우저·네트워크·
 *   다운로드만 가짜다. 엑셀은 HEAD 의 실제 지역 이름으로 만들어 진짜 파서를 태운다.
 * ★'새해' 는 날짜로 흉내내지 않는다 — years.json 을 작년으로 두면 지금이 곧 새해다.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { judge, excelYears } = require('../src/year-gate');
const { sandbox, book, xlsx, REGIONS, NOW, LAST } = require('./sandbox');

const onlyStatusAdded = (before, after) => {
  /* 새해 폴더(data/by-year/)는 새로 더해지는 자료라 뺀다 — 그쪽은 by-year.test.js 가 본다. */
  const a = Object.fromEntries(Object.entries(after).filter(([f]) => !f.startsWith('by-year'))); delete a['collection-status.json']; delete a['notice-alert.json'];
  const b = { ...before }; delete b['collection-status.json'];
  assert.deepStrictEqual(a, b, '지난해 자료 파일이 바뀌었다');
};

let pass = 0, fail = 0;
function t(name, year, fn) {
  const box = year ? sandbox(year) : null;
  try { fn(box); console.log(`  ✅ ${name}`); pass++; }
  catch (e) { console.log(`  ❌ ${name}\n       ${e.message}`); fail++; }
  finally { box?.done(); }
}

console.log('■ 연도 문지기');
t('★새해 빈 엑셀 → 대기: 지난해 자료 그대로, 실패 아님, 알림 없음', LAST, (b) => {
  const before = b.hash();
  const r = b.run(book(NOW, []));
  onlyStatusAdded(before, b.hash());
  assert.strictEqual(r.status.state, 'waiting');
  assert.strictEqual(r.status.keptOpenRegions, REGIONS.length);
  assert.ok(r.valid && !r.has('data/notice-alert.json') && !r.has('changed-codes.json'));
});
t('★3곳만 먼저 게시 → 보류: 지난해 자료 그대로, 처음 한 번만 알림', LAST, (b) => {
  const before = b.hash();
  const r = b.run(book(NOW, REGIONS.slice(0, 3)));
  onlyStatusAdded(before, b.hash());
  assert.deepStrictEqual([r.status.state, r.status.newYear, r.status.newOpenRegions], ['held', NOW, 3]);
  assert.ok(r.valid && r.has('data/notice-alert.json') && r.has('held-quota.json'));
  const again = b.run(book(NOW, REGIONS.slice(0, 5)));
  onlyStatusAdded(before, b.hash());
  assert.strictEqual(again.status.newOpenRegions, 5);
  assert.ok(!again.has('data/notice-alert.json'), '두 번째에도 알렸다');
});
t('★161행이 다 와도 공고는 4곳뿐(2026년 1월 실제 모습) → 보류, 4곳으로 센다', LAST, (b) => {
  const before = b.hash();
  const r = b.run(book(NOW, REGIONS, 4));
  onlyStatusAdded(before, b.hash());
  assert.deepStrictEqual([r.status.state, r.status.newRegions, r.status.newOpenRegions], ['held', REGIONS.length, 4]);
});
t('★새해 전 지역이 다 와도 자동으로 넘어가지 않는다(전환은 사람이 정한다)', LAST, (b) => {
  const before = b.hash();
  assert.strictEqual(b.run(book(NOW, REGIONS)).status.state, 'held');
  onlyStatusAdded(before, b.hash());
});
t('해가 바뀐 뒤 지난해 표가 계속 오면 평소대로 저장한다', LAST, (b) => {
  const r = b.run(book(LAST, REGIONS));
  assert.strictEqual(r.quota.data[0].quotaData[0].quota_total, 100);
  assert.ok(r.valid && !r.status);
  assert.ok(!('years' in r.quota.data[0]) && !('emptyExcel' in r.quota.data[0]), 'quota.json 모양이 바뀌었다');
});
t('쓰는 해를 올리면 새해 자료가 저장되고 상태가 ok 로 돌아온다', LAST, (b) => {
  b.run(book(NOW, []));
  fs.writeFileSync(path.join(b.dir, 'data/years.json'), JSON.stringify({ years: [NOW, LAST], currentYear: NOW }));
  const r = b.run(book(NOW, REGIONS));
  assert.strictEqual(r.quota.data[0].quotaData[0].quota_total, 100);
  assert.strictEqual(r.status.state, 'ok');
  assert.ok(r.has(`data/quota-history-${LAST}.json`), '지난해 추이가 따로 보관되지 않았다');
});
t('같은 해의 빈 엑셀은 여전히 실패다', NOW, (b) => {
  const r = b.run(book(NOW, []));
  assert.ok(!r.valid && !r.status);
});
t('새해라도 엑셀 모양이 깨졌으면 대기가 아니라 실패다', LAST, (b) => {
  const r = b.run(xlsx({ 안내: [['점검 중']] }));
  assert.ok(!r.valid && !r.status);
});
t('판정 경계 — 해를 못 읽은 새해 자료는 보류, 섞여 있어도 보류', null, () => {
  const rows = [{}];
  assert.strictEqual(judge({ activeYear: LAST, nowYear: NOW, rows, years: [] }).state, 'held');
  assert.strictEqual(judge({ activeYear: LAST, nowYear: NOW, rows, years: [LAST, NOW] }).state, 'held');
  assert.strictEqual(judge({ activeYear: NOW, nowYear: NOW, rows, years: [] }).state, 'ok');
  assert.deepStrictEqual(excelYears({ 요약: [['시도', '관리번호'], ['서울', `${NOW}-1100`], ['', '']] }), [NOW]);
});

console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
