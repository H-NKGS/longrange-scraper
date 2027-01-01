/**
 * 연도 문지기 — 새해 엑셀이 지난해 전국 자료를 덮어쓰지 못하게 막는다. (2027-01-01, VW-K #1433)
 *
 * ★왜 필요한가
 *   해가 바뀌면 환경부 엑셀은 먼저 **비고**, 그다음 지자체 공고가 올라온 곳부터 **몇 곳씩** 찬다.
 *   2026년 실측(quota.json 커밋 이력, 공고대수 > 0 인 지역): 1/14 1곳 → 1/23 25곳 → 1/31 94곳
 *   → 2/13 160곳 → 2/24 161곳. 여섯 주 동안은 '받기는 했지만 전국 자료가 아닌' 상태다.
 *   그리고 그때 표에는 공고 전 지역도 **0 으로 채워져 161행**이 있었다 — 행 수로는 완전한지 알 수 없다.
 *
 * ★규칙 — 쓰는 해는 data/years.json 의 currentYear 하나로 정한다(vw-k.com 도 이 값을 읽는다).
 *   엑셀의 해(관리번호 앞자리)가 그보다 뒤면 지역이 몇 곳이든 **보류**한다. 자동으로 넘어가지 않는다.
 *   언제 넘어갈지는 사람이 정하고, 정해지면 currentYear 를 바꾼다.
 */
const fs = require('fs').promises;

const STATUS_FILE = 'data/collection-status.json';
const HELD_FILE = 'held-quota.json';            // data/ 밖 — 커밋·Pages 에 안 실린다(런 아티팩트로만 남는다)

const kstYear = (d = new Date()) =>
  Number(d.toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 4));

/** 「요약」 시트 관리번호("2026-1100…")에서 연도들을 뽑는다. */
function excelYears(sheets) {
  const s = (sheets && sheets['요약']) || [];
  const i = (s[0] || []).findIndex((h) => (h || '').replace(/\s/g, '') === '관리번호');
  if (i < 0) return [];
  const ys = new Set();
  for (const r of s.slice(1)) {
    const m = /^(20\d\d)-/.exec(String(r[i] || '').trim());
    if (m) ys.add(Number(m[1]));
  }
  return [...ys].sort();
}

const regionKeys = (rows) => new Set(rows.map((r) => `${r.sido || ''}\t${r.region || ''}`));
/** 공고가 실제로 난 지역 = 공고대수가 1대라도 있는 곳. 0 으로 채워진 자리표시 행은 세지 않는다. */
const openRegions = (rows) => regionKeys(rows.filter((r) => (r.quota_total || 0) > 0)).size;

/**
 * @returns {{state:'ok'|'waiting'|'held'|'failed', dataYear?:number}}
 *   ok      쓰는 해의 자료 — 평소대로 저장
 *   waiting 엑셀은 정상인데 행이 0 이고 해가 바뀌었다 — 새해 공고 대기(장애 아님)
 *   held    새해 자료가 왔다 — 전국 자료를 지키려고 보류
 *   failed  진짜 수집 실패 — 평소대로 실패 처리
 */
function judge({ activeYear, nowYear, rows = [], years = [], emptyExcel = false }) {
  if (!rows.length) return { state: emptyExcel && nowYear > activeYear ? 'waiting' : 'failed' };
  /* 관리번호에서 해를 못 읽으면 달력의 해로 본다 — 해가 바뀐 뒤면 보류 쪽(안전한 쪽)으로 떨어진다. */
  const dataYear = years.length ? Math.max(...years) : nowYear;
  return { state: dataYear > activeYear ? 'held' : 'ok', dataYear };
}

const readJson = async (p) => { try { return JSON.parse(await fs.readFile(p, 'utf8')); } catch { return null; } };

/**
 * 판정하고, 대기·보류면 상태 파일만 남긴다. **기존 자료 파일은 하나도 건드리지 않는다.**
 * @returns {Promise<'ok'|'waiting'|'held'|'failed'>}
 */
async function applyYearGate(result, now = new Date()) {
  const quota = await readJson('data/quota.json');
  const activeYear = (await readJson('data/years.json'))?.currentYear
    || (quota?.timestamp ? kstYear(new Date(quota.timestamp)) : kstYear(now));
  const rows = result.quotaData || [];
  const { state, dataYear } = judge({
    activeYear, nowYear: kstYear(now), rows, years: result.years, emptyExcel: result.emptyExcel,
  });
  if (state === 'failed') return state;         // 상태 파일도 그대로 — 대기 중이던 사실을 지우지 않는다

  const prev = await readJson(STATUS_FILE);
  if (state === 'ok') {
    if (prev && prev.state !== 'ok') await fs.writeFile(STATUS_FILE, JSON.stringify({ state: 'ok', activeYear }, null, 2));
    return state;
  }

  const kept = quota?.data?.[0]?.quotaData || [];
  const status = {
    state,
    activeYear,                                 // 지금 사이트에 나가는 자료의 해
    keptDataAt: quota?.timestamp || null,       // 지키고 있는 마지막 정상 자료의 시각
    keptOpenRegions: openRegions(kept),
    checkedAt: now.toISOString(),               // 마지막으로 정상 확인한 시각 — 낡으면 수집이 멈춘 것이다
    ...(state === 'held' ? {
      newYear: dataYear,
      newRegions: regionKeys(rows).size,
      newOpenRegions: openRegions(rows),
    } : {}),
  };
  await fs.writeFile(STATUS_FILE, JSON.stringify(status, null, 2));

  if (state === 'waiting') {
    console.log(`::notice title=새해 공고 대기::엑셀은 정상이나 새해 공고가 아직 없다 — ${activeYear}년 자료(${status.keptDataAt})를 유지한다`);
    return state;
  }
  await fs.writeFile(HELD_FILE, JSON.stringify({ timestamp: status.checkedAt, year: dataYear, quotaData: rows }));
  console.log(`::notice title=${dataYear}년 자료 보류::공고가 난 지역 ${status.newOpenRegions}곳(지금 자료는 ${status.keptOpenRegions}곳) — ${activeYear}년 전국 자료를 유지한다`);
  /* 첫 게시 때 한 번만 알린다 — 전환 시점은 사람이 정해야 하는데, 보류는 초록불이라 아무도 모를 수 있다. */
  if (status.newOpenRegions > 0 && !(prev?.newOpenRegions > 0)) {
    await fs.writeFile('data/notice-alert.json', JSON.stringify({
      ts: status.checkedAt, added: status.newOpenRegions, changed: 0, removed: 0,
      text: `🆕 ${dataYear}년 공고 첫 게시 ${status.newOpenRegions}곳\n사이트는 ${activeYear}년 전국 자료 유지 중 — 전환 시점 결정 필요`,
    }));
  }
  return state;
}

module.exports = { applyYearGate, judge, excelYears, openRegions, kstYear, STATUS_FILE, HELD_FILE };
