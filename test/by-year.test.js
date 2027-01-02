#!/usr/bin/env node
/**
 * 지역별 연도 전환(data/by-year/) 회귀 테스트 — 약속은 BY-YEAR-DATA.md.
 *
 * ★지키는 것
 *   1. 공고가 실제로 난 지역만 새해 자료로 바뀐다. 0 으로 채워진 행은 「공고 전」이다.
 *   2. 한 번 바뀐 지역은 빈 응답·누락·0 으로 되돌아가지 않는다.
 *   3. 새해 폴더에 지난해 추이·접수안내·일정이 한 줄도 섞이지 않는다.
 *   4. 그동안 기존 경로(data/quota.json 등)는 **한 바이트도** 안 바뀐다 — 지금 사이트가 읽는 파일이다.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { sandbox, xlsx, read, REGIONS, NOW, LAST } = require('./sandbox');

const ALL = REGIONS.length;
const ZERO = { 공고대수: 0 };
/** 지역 하나 → 엑셀 재료. n 은 구분별 '전체' 대수, 나머지는 부가 열. */
const R = (i, n = { 공고대수: 100, 출고잔여: 100 }, x = {}) => ({ ...REGIONS[i], n, year: NOW, ...x });
const many = (from, to, n, x) => Array.from({ length: to - from }, (_, k) => R(from + k, n, x));

/** 환경부 엑셀의 네 시트를 그대로 흉내낸다. */
function book(rows) {
  const id = (r) => `${r.year}-${r.code}`;
  return xlsx({
    요약: [['관리번호', '시도', '지역구분', '세부차종', '비고', '접수상태', '최종 신청마감'],
      ...rows.map((r) => [id(r), r.sido, r.region, '전기승용', r.note || '', r.status || '', r.deadline || ''])],
    상세_대수정보: [['관리번호', '구분', '전체', '우선순위', '법인·기관', '택시', '일반'],
      ...rows.flatMap((r) => Object.entries(r.n).map(([k, v]) => [id(r), k, v, 0, 0, 0, v]))],
    공고별_일정: [['관리번호', '시도', '지역구분', '공고종류', '공고명', '게시일', '접수시작', '접수마감'],
      ...rows.filter((r) => r.start).map((r) => [id(r), r.sido, r.region, '본공고', '본공고', `${r.year}-01-10`, r.start, r.end || ''])],
    변경이력: [['관리번호', '지역', '변경일시', '변경 항목', '변경 전', '변경 후'],
      ...rows.filter((r) => r.changed).map((r) => [id(r), r.region, r.changed, '본공고 접수마감', `${r.year}-12-01`, `${r.year}-11-01`])],
  });
}

let pass = 0, fail = 0;
/** 모든 시험은 끝날 때 기존 경로가 그대로인지까지 본다(rootMoves 면 생략). */
function t(name, fn, { rootMoves = false } = {}) {
  const b = sandbox(LAST);
  const before = b.rootHash();
  const Y = path.join(b.dir, 'data/by-year', String(NOW));
  b.file = (f) => path.join(Y, f);
  b.get = (f) => read(b.file(f));
  b.has = (f) => fs.existsSync(b.file(f));
  b.code = (i) => REGIONS[i].code;
  b.region = (i) => b.get('status.json').regions[REGIONS[i].code];
  b.rows = () => b.get('quota.json').data[0].quotaData;
  b.row = (i) => b.rows().find((r) => r.code === REGIONS[i].code);
  try {
    fn(b);
    if (!rootMoves) assert.deepStrictEqual(b.rootHash(), before, '기존 경로 파일이 바뀌었다');
    console.log(`  ✅ ${name}`); pass++;
  } catch (e) { console.log(`  ❌ ${name}\n       ${e.message}`); fail++; }
  finally { b.done(); }
}
const open = (b) => Object.values(b.get('status.json').regions).filter((r) => r.state === 'open').length;

console.log('■ 지역별 연도 전환');
t('빈 자료 → 전 지역 「공고 전」, 대수는 0 으로 채우지 않고 비워 둔다', (b) => {
  b.run(book([]));
  const s = b.get('status.json');
  assert.deepStrictEqual([s.year, s.regionCount, s.openCount, open(b)], [NOW, ALL, 0, 0]);
  assert.deepStrictEqual(b.region(0), { sido: REGIONS[0].sido, name: REGIONS[0].region, state: 'before', openedAt: null, unconfirmedSince: null });
  assert.strictEqual(b.rows().length, 0);
});
t('3곳만 공고 → 그 3곳만 새해 자료', (b) => {
  const r = b.run(book(many(0, 3)));
  assert.strictEqual(open(b), 3);
  assert.deepStrictEqual(b.rows().map((x) => x.code).sort(), REGIONS.slice(0, 3).map((x) => x.code).sort());
  assert.ok(b.region(0).openedAt && b.region(3).state === 'before');
  assert.ok(r.has('data/notice-alert.json'), '첫 공고 알림이 없다');
  b.run(book(many(0, 5)));
  assert.strictEqual(open(b), 5);
});
t('161행이 다 와도 공고대수가 있는 4곳만 바뀐다', (b) => {
  b.run(book([...many(0, 4), ...many(4, ALL, ZERO)]));
  assert.deepStrictEqual([open(b), b.rows().length, b.region(4).state], [4, 4, 'before']);
  assert.strictEqual(Object.keys(b.get('quota-detail.json').regions).length, 4);
  assert.ok(!b.has(`quota-history/${b.code(4)}.json`), '공고 전 지역에 추이가 생겼다');
});
t('전 지역 공고 → 전부 새해 자료', (b) => {
  b.run(book(many(0, ALL)));
  assert.deepStrictEqual([open(b), b.rows().length, b.get('status.json').openCount], [ALL, ALL, ALL]);
});
t('공고대수가 0 이어도 접수·출고가 있으면 공고가 난 곳이다(2026년 진천군 실제 모습)', (b) => {
  b.run(book([R(0, { 공고대수: 0, 접수대수: 671 }), R(1, { 공고대수: 0, 선정대수: 104 }), R(2, ZERO)]));
  assert.deepStrictEqual([0, 1, 2].map((i) => b.region(i).state), ['open', 'open', 'before']);
});
t('전환 뒤 빈 응답 → 마지막 값 유지, 확인 안 된 시각만 표시, 다시 오면 풀린다', (b) => {
  b.run(book(many(0, 3)));
  const opened = b.region(0).openedAt, quota = b.get('quota.json');
  const r = b.run(book([]));
  assert.strictEqual(open(b), 3);
  assert.deepStrictEqual(b.get('quota.json'), quota);
  assert.ok(b.region(0).unconfirmedSince && !b.region(5).unconfirmedSince);
  assert.ok(!r.has('data/notice-alert.json'));
  const since = b.region(0).unconfirmedSince;
  b.run(book([]));
  assert.strictEqual(b.region(0).unconfirmedSince, since, '처음 끊긴 시각이 밀렸다');
  const back = b.run(book(many(0, 3)));
  assert.deepStrictEqual([b.region(0).unconfirmedSince, b.region(0).openedAt], [null, opened]);
  assert.ok(!back.has('data/notice-alert.json'), '돌아온 지역을 첫 공고로 다시 알렸다');
});
t('전환 뒤 일부 누락·0 → 그 지역만 마지막 값 유지, 나머지는 갱신', (b) => {
  b.run(book(many(0, 3, undefined, { note: '첫 안내', start: `${NOW}-01-20 10:00` })));
  b.run(book([R(0, { 공고대수: 200 }), R(2, ZERO)]));          // 1번은 행이 없고 2번은 0
  assert.deepStrictEqual([0, 1, 2].map((i) => b.row(i).quota_total), [200, 100, 100]);
  assert.deepStrictEqual([0, 1, 2].map((i) => !!b.region(i).unconfirmedSince), [false, true, true]);
  assert.ok(b.get('quota-detail.json').regions[b.code(1)] && b.get('notice-schedule.json').items[`${b.code(1)}|본공고`]);
  assert.strictEqual(b.get('quota-detail.json').regions[b.code(2)].note, '첫 안내');
  const last = Object.values(b.get(`quota-history/${b.code(2)}.json`).snapshots).pop();
  assert.strictEqual(last[b.code(2)].전기승용.total.total, 100, '0 이 추이에 찍혔다');
});
t('★추이·접수안내·일정에 지난해가 섞이지 않는다', (b) => {
  const c = b.code(0), old = `${LAST}-06-01`;
  const put = (f, v) => { fs.mkdirSync(path.dirname(path.join(b.dir, 'data', f)), { recursive: true }); fs.writeFileSync(path.join(b.dir, 'data', f), JSON.stringify(v)); };
  put(`quota-history/${c}.json`, { year: LAST, regions: {}, snapshots: { [old]: { [c]: { 전기승용: { remaining: { total: 1 } } } } } });
  put(`note-history/${c}.json`, { code: c, history: [{ date: `${old}T00:00:00Z`, note: '지난해 안내' }] });
  put(`detail-history/${c}.json`, { code: c, history: [{ date: `${old}T00:00:00`, field: 'note', before: 'a', after: 'b' }] });
  put('notice-links.json', { year: NOW, timestamp: 't', regions: { [c]: { files: [
    { gubun: 'A', name: '지난해.pdf', url: `https://ev.or.kr/x?year=${LAST}&local_cd=${c}` },
    { gubun: 'B', name: '새해.pdf', url: `https://ev.or.kr/x?year=${NOW}&local_cd=${c}` }] } } });
  const before = b.rootHash();
  const x = { note: '새해 안내', start: `${NOW}-01-20 10:00`, deadline: `${NOW}-12-01 18:00`, changed: `${NOW}-01-15 09:00` };
  // 같은 엑셀에 지난해 행이 함께 와도 새해 행만 쓴다
  b.run(book([R(0, undefined, x), R(1, { 공고대수: 77 }, { year: LAST, note: '지난해 행', start: `${LAST}-02-01 10:00`, changed: `${LAST}-03-01 09:00` })]));
  assert.deepStrictEqual([b.region(0).state, b.region(1).state], ['open', 'before']);
  const trend = b.get(`quota-history/${c}.json`);
  assert.strictEqual(trend.year, NOW);
  assert.ok(Object.keys(trend.snapshots).length === 1 && Object.keys(trend.snapshots)[0].startsWith(String(NOW)));
  assert.deepStrictEqual(b.get(`note-history/${c}.json`).history.map((h) => h.note), ['새해 안내']);
  assert.ok(!b.has(`detail-history/${c}.json`), '첫 공고는 변경이 아니다');
  for (const f of ['notice-schedule.json', 'change-history.json', 'quota-detail.json', 'quota.json', 'notice-links.json']) {
    const text = JSON.stringify(b.get(f));
    assert.ok(text.includes(REGIONS[0].region) || text.includes(c), `${f} 에 새해 지역이 없다`);
    assert.ok(!text.includes(`${LAST}-`) && !text.includes('지난해') && !text.includes(`year=${LAST}`), `${f} 에 지난해가 섞였다`);
  }
  // 두 번째 수집에서 바뀐 것만 이력으로 남는다
  b.run(book([R(0, { 공고대수: 100, 출고잔여: 90 }, { ...x, note: '바뀐 안내', deadline: `${NOW}-11-01 18:00`, start: `${NOW}-01-25 10:00` })]));
  assert.deepStrictEqual(b.get(`note-history/${c}.json`).history.map((h) => h.note), ['바뀐 안내', '새해 안내']);
  assert.deepStrictEqual(b.get(`detail-history/${c}.json`).history.map((h) => h.field).sort(), ['deadline', 'note', 'notice-schedule']);
  assert.ok(b.get(`quota-history/${c}.json`).lastChangedAt);
  assert.deepStrictEqual(b.rootHash(), before, '기존 경로 파일이 바뀌었다');
}, { rootMoves: true });
t('★2026 기록 폴더와 지난해 폴더는 쓰지 않는다', (b) => {
  const f = path.join(b.dir, 'data/by-year/2026/quota.json');
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '"기록"');
  b.run(book([R(0), ...many(1, 9, undefined, { year: 2026 })]));
  assert.strictEqual(fs.readFileSync(f, 'utf8'), '"기록"');
  assert.deepStrictEqual(fs.readdirSync(path.dirname(f)), ['quota.json']);
});
t('상태 파일이 깨졌으면 「공고 전」으로 되돌리지 않고 실패한다', (b) => {
  b.run(book(many(0, 3)));
  fs.writeFileSync(b.file('status.json'), '{깨짐');
  assert.strictEqual(b.run(book(many(0, 3)), { status: 1 }).code, 1);
  assert.strictEqual(fs.readFileSync(b.file('status.json'), 'utf8'), '{깨짐');
});
t('수집 실패(깨진 엑셀)는 아무것도 안 바꾼다', (b) => {
  b.run(book(many(0, 3)));
  const s = b.get('status.json');
  b.run(xlsx({ 안내: [['점검 중']] }));
  assert.deepStrictEqual(b.get('status.json'), s);
}, { rootMoves: true });
t('쓰는 해(currentYear)를 올린 뒤에도 새해 폴더는 계속 갱신된다', (b) => {
  b.run(book(many(0, 3)));
  fs.writeFileSync(path.join(b.dir, 'data/years.json'), JSON.stringify({ years: [NOW, LAST], currentYear: NOW }));
  b.run(book([...many(0, 3, { 공고대수: 300 }), ...many(3, ALL, ZERO)]));
  assert.deepStrictEqual([b.row(0).quota_total, open(b)], [300, 3]);
}, { rootMoves: true });
t('★새해에 지난해 표가 다시 와도 기존 추이·안내 이력이 새해로 갈리지 않는다', (b) => {
  const c = b.code(0), day = `${LAST}-12-31`;
  fs.writeFileSync(path.join(b.dir, 'data/quota-history.json'), JSON.stringify({ year: LAST, regions: {}, snapshots: { [day]: { [c]: { 전기승용: {} } } } }));
  fs.mkdirSync(path.join(b.dir, 'data/note-history'), { recursive: true });
  fs.writeFileSync(path.join(b.dir, `data/note-history/${c}.json`), JSON.stringify({ code: c, history: [{ date: `${day}T00:00:00Z`, note: '지난해 안내' }] }));
  b.run(book(many(0, ALL, undefined, { year: LAST, note: '늦게 고친 안내' })));
  const h = read(path.join(b.dir, `data/quota-history/${c}.json`));
  assert.strictEqual(h.year, LAST);
  assert.ok(h.snapshots[day], '지난해 추이가 사라졌다');
  assert.deepStrictEqual(read(path.join(b.dir, `data/note-history/${c}.json`)).history.map((x) => x.note), ['늦게 고친 안내', '지난해 안내']);
  assert.strictEqual(open(b), 0);
}, { rootMoves: true });

console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
