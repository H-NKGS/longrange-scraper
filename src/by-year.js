/**
 * 연도별 자료 — data/by-year/<연도>/ (약속: BY-YEAR-DATA.md)
 *
 * ★왜 따로 쌓나
 *   새해 공고는 6주에 걸쳐 몇 곳씩 난다(2026년 실측: 1/15 4곳 → 1/31 94곳 → 2/24 161곳).
 *   2027-01-02 환씨 결정: 공고가 난 지역만 새해 자료로 바꾸고 나머지는 「공고 전」, 지난해는 기록으로 남긴다.
 *   기존 경로(data/quota.json 등)는 지금 사이트와 견적기가 읽으므로 손대지 않고 여기에 **더한다.**
 *
 * ★「공고가 났다」의 기준 = 공고·접수·선정·출고 대수 중 하나라도 1대 이상.
 *   · 행이 있는지로는 모른다 — 공고 전 지역도 0 으로 채워져 161행이 온다(2026-01-01~02-23 실측).
 *   · 공고대수만 보면 놓친다 — 2026년 말 진천군은 공고대수 0 · 접수 671 이었다.
 *   · 대수 시트에 줄이 아예 없는 곳(2026년 말 화천군)은 난 공고로 치지 않는다. 이미 난 곳이면 마지막 값을 지킨다.
 *
 * ★한 번 난 공고는 되돌리지 않는다. 행이 빠지거나 0 으로 와도 마지막 값을 지키고 unconfirmedSince 만 찍는다.
 *   실제로 0 으로 돌아간 일이 2026년 1월에 세 번 있었다(성주 103→0, 여주 509→0·1→0). 잠깐 빈 응답인지
 *   지자체가 거둬들인 것인지 표로는 구분되지 않는다 — 지우지 않고 표시만 한다.
 *
 * ★연도는 관리번호 앞자리로 행마다 가른다. 지난해 행이 같은 엑셀에 섞여 와도 새해 폴더에 들어오지 않는다.
 */
const fs = require('fs').promises;
const path = require('path');
const { parseQuotaSheets } = require('./parse-quota-xlsx');
const { parseQuotaDetail, diffDetail } = require('./parse-quota-detail');
const { parseNoticeSchedule } = require('./parse-notice-schedule');
const { parseChangeHistory } = require('./parse-change-history');
const { auxFingerprint, auxChangedSources, DETAIL_FIELDS } = require('./changed-codes');
const { carSnapshot, writeSlice, sameText } = require('./quota-snapshot');
const { kstYear } = require('./year-gate');

const DIR = 'data/by-year';
/** 이 해까지는 동결본에서 꺼낸 기록이다 — 수집기가 쓰지 않는다. */
const RECORD_YEAR = 2026;
/** 한 번에 이보다 많은 지역의 상세가 바뀌면 원본 열이 바뀐 것으로 본다(scraper-quota.js 와 같은 값). */
const ARTIFACT_REGIONS = 30;

const COUNTS = ['quota_total', 'registered_total', 'selected_total', 'delivered_total'];
const isAnnounced = (rows) => rows.some((r) => COUNTS.some((k) => (r[k] || 0) > 0));

const kstStamp = (d) => d.toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).replace(' ', 'T');

/** ★'파일 없음'만 null 이다. 깨진 파일을 없음으로 읽으면 난 공고가 「공고 전」으로 돌아간다. */
async function readJson(p) {
  let text;
  try { text = await fs.readFile(p, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  return JSON.parse(text);
}

/** 시각만 다르면 쓰지 않는다 — 10분마다 헛 커밋을 만들지 않게. */
async function writeIfChanged(p, prev, next) {
  if (prev && JSON.stringify({ ...prev, timestamp: 0 }) === JSON.stringify({ ...next, timestamp: 0 })) return;
  await fs.writeFile(p, JSON.stringify(next));
}

/** 관리번호("2027-1100…")가 그 해인 행만 남긴다. 관리번호가 없는 시트(안내 등)는 버린다. */
function sheetsOfYear(sheets, year) {
  const out = {};
  for (const [name, rows] of Object.entries(sheets || {})) {
    const i = (rows[0] || []).findIndex((h) => (h || '').replace(/\s/g, '') === '관리번호');
    if (i >= 0) out[name] = [rows[0], ...rows.slice(1).filter((r) => String(r[i] || '').trim().startsWith(`${year}-`))];
  }
  return out;
}

/** 이번에 확인된 지역은 새 값, 공고는 났지만 이번에 안 보인 지역은 마지막 값. 공고 전 지역은 넣지 않는다. */
function merge(openCodes, fresh, prev, next) {
  const out = {};
  for (const code of openCodes) {
    const v = (fresh.has(code) && next?.[code]) || prev?.[code];
    if (v) out[code] = v;
  }
  return out;
}

const groupItems = (items) => {
  const by = {};
  for (const [k, v] of Object.entries(items || {})) (by[v.code] ||= {})[k] = v;
  return by;
};

/** 공고문 첨부는 별도 작업이 data/notice-links.json 하나에 모은다 — 주소의 연도로 그 해 것만 고른다. */
function linksOfYear(all, year) {
  const out = {};
  for (const [code, v] of Object.entries(all?.regions || {})) {
    const files = (v.files || []).filter((f) => new RegExp(`[?&]year=${year}(&|$)`).test(f.url || ''));
    if (files.length) out[code] = { ...v, files };
  }
  return out;
}

async function saveYear(year, allSheets, regions, now) {
  const dir = path.join(DIR, String(year));
  const at = (f) => path.join(dir, f);
  const ts = now.toISOString(), stamp = kstStamp(now), today = stamp.slice(0, 10);
  const NAMES = ['status', 'quota', 'quota-detail', 'notice-schedule', 'change-history', 'notice-links'];
  const prev = Object.fromEntries(await Promise.all(NAMES.map(async (n) => [n, await readJson(at(`${n}.json`))])));
  const rootLinks = await readJson('data/notice-links.json').catch(() => null);   // 첨부는 곁가지 — 못 읽으면 직전 값을 쓴다

  const sheets = sheetsOfYear(allSheets, year);
  const detail = parseQuotaDetail(sheets);
  const rowsByCode = {};
  if (Object.keys(detail.regions).length) {
    const codeOf = Object.fromEntries(Object.entries(detail.regions).map(([c, r]) => [`${r.sido}\t${r.region}`, c]));
    for (const r of parseQuotaSheets(sheets)) {
      const code = codeOf[`${r.sido}\t${r.region}`];
      if (code) (rowsByCode[code] ||= []).push({ code, ...r });
    }
  }

  // ── 지역별 상태 ──
  const known = prev.status?.regions || {};
  const names = Object.fromEntries(Object.entries(known).map(([c, r]) => [c, { sido: r.sido, name: r.name }]));
  for (const r of regions) names[String(r.code)] = { sido: r.parentName || '', name: r.localName };
  for (const [c, r] of Object.entries(detail.regions)) names[c] ||= { sido: r.sido, name: r.region };

  const fresh = new Set(Object.keys(rowsByCode).filter((c) => isAnnounced(rowsByCode[c])));
  const status = {};
  for (const code of Object.keys(names).sort()) {
    const old = known[code];
    const open = fresh.has(code) || old?.state === 'open';
    status[code] = {
      ...names[code],
      state: open ? 'open' : 'before',
      openedAt: open ? old?.openedAt || ts : null,
      unconfirmedSince: open && !fresh.has(code) ? old.unconfirmedSince || ts : null,
    };
  }
  const openCodes = Object.keys(status).filter((c) => status[c].state === 'open');

  // ── 전국 파일(기존 경로와 같은 모양, 공고가 난 지역만) ──
  const prevRows = {};
  for (const r of prev.quota?.data?.[0]?.quotaData || []) (prevRows[r.code] ||= []).push(r);
  const quotaData = Object.values(merge(openCodes, fresh, prevRows, rowsByCode)).flat();

  const dRegions = merge(openCodes, fresh, prev['quota-detail']?.regions, detail.regions);
  const next = {
    'quota-detail': { available: true, timestamp: ts, missing: detail.missing, fields: detail.fields,
      regionCount: Object.keys(dRegions).length, regions: dRegions },
  };
  if (!fresh.size) for (const k of ['missing', 'fields']) next['quota-detail'][k] = prev['quota-detail']?.[k] || [];

  const sch = parseNoticeSchedule(sheets);
  if (fresh.size && !sch.available) console.warn(`   ⚠️ [${year}] 공고 일정을 읽지 못해 직전 값을 유지한다 — ${sch.missing.join(' / ')}`);
  const items = Object.assign({}, ...Object.values(
    merge(openCodes, fresh, groupItems(prev['notice-schedule']?.items), groupItems(sch.items))));
  next['notice-schedule'] = { available: true, timestamp: ts, count: Object.keys(items).length, items };

  const chg = merge(openCodes, fresh, prev['change-history']?.regions, parseChangeHistory(sheets).regions);
  next['change-history'] = { available: true, timestamp: ts, count: Object.values(chg).reduce((n, v) => n + v.items.length, 0), regions: chg };

  const links = merge(openCodes, new Set(openCodes), prev['notice-links']?.regions, linksOfYear(rootLinks, year));
  next['notice-links'] = { year, timestamp: ts, regionCount: Object.keys(links).length, regions: links };

  // ── 지역별 이력(이 폴더의 직전 값과만 비교한다 — 지난해와 비교하지 않는다) ──
  await Promise.all(['quota-history', 'note-history', 'detail-history'].map((d) => fs.mkdir(at(d), { recursive: true })));

  const changes = {};
  const diff = diffDetail(prev['quota-detail'], next['quota-detail'], stamp).filter((c) => DETAIL_FIELDS.includes(c.field));
  if (new Set(diff.map((c) => c.code)).size > ARTIFACT_REGIONS) {
    console.warn(`   ⚠️ [${year}] 한 번에 ${ARTIFACT_REGIONS}곳 넘게 상세가 바뀌었다 — 원본 열 변경으로 보고 이력에 남기지 않는다`);
  } else {
    for (const c of diff) {
      (changes[c.code] ||= []).push({ date: stamp, field: c.field,
        before: String(c.before ?? '').slice(0, 200), after: String(c.after ?? '').slice(0, 200) });
    }
  }
  const { bySource } = auxChangedSources(auxFingerprint(prev), auxFingerprint(next), { artifactLimit: ARTIFACT_REGIONS });
  for (const [code, fields] of Object.entries(bySource)) {
    (changes[code] ||= []).push(...fields.map((field) => ({ date: stamp, field, before: '', after: '' })));
  }
  for (const [code, list] of Object.entries(changes)) {
    const p = at(`detail-history/${code}.json`);
    const history = [...list, ...((await readJson(p))?.history || [])].slice(0, 30);
    await fs.writeFile(p, JSON.stringify({ code, lastUpdated: stamp, history }));
  }

  for (const code of fresh) {
    const tp = at(`quota-history/${code}.json`);
    const snapshots = (await readJson(tp))?.snapshots || {};
    snapshots[today] = { [code]: Object.fromEntries(rowsByCode[code].map((r) => [r.vehicleType || '기타', carSnapshot(r)])) };
    await writeSlice(tp, {
      year,
      lastUpdated: now.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) + ' KST',
      regions: { [code]: { name: status[code].name, sido: status[code].sido } },
      snapshots,
    }, code);

    const note = (rowsByCode[code].map((r) => r.note).find(Boolean) || '').slice(0, 1500);
    if (!note) continue;
    const np = at(`note-history/${code}.json`);
    const history = (await readJson(np))?.history || [];
    if (history.length && sameText(note, history[0].note)) continue;
    await fs.writeFile(np, JSON.stringify({ code, lastUpdated: ts, history: [{ date: ts, note }, ...history].slice(0, 15) }));
  }

  for (const [n, v] of Object.entries(next)) await writeIfChanged(at(`${n}.json`), prev[n], v);
  // ★timestamp = 이 값을 읽은 시각. 이번에 확인된 지역이 하나도 없으면 시각도 그대로 둔다.
  if (fresh.size || !prev.quota) {
    await fs.writeFile(at('quota.json'), JSON.stringify({ timestamp: ts, total_regions: 1, success_count: 1, failed_count: 0,
      data: [{ success: true, quotaData }] }));
  }
  await fs.writeFile(at('status.json'), JSON.stringify({
    year, checkedAt: ts, regionCount: Object.keys(status).length, openCount: openCodes.length, regions: status,
  }, null, 1));

  const opened = openCodes.filter((c) => known[c]?.state !== 'open');
  console.log(`📅 ${year}년 지역별 자료 — 공고 ${openCodes.length}/${Object.keys(status).length}곳`
    + (opened.length ? ` · 새로 난 곳: ${opened.slice(0, 10).map((c) => status[c].name).join(', ')}${opened.length > 10 ? ' …' : ''}` : ''));
  return { year, opened: opened.length, first: opened.length > 0 && opened.length === openCodes.length };
}

/**
 * 이번 엑셀을 연도별 폴더에 반영한다. 기존 경로는 건드리지 않는다.
 * @param {{sheets?:object, years?:number[], emptyExcel?:boolean}} result 수집 결과
 * @returns {Promise<{year:number, opened:number, first:boolean}[]>} first = 그 해 첫 공고
 */
async function saveByYear({ sheets, years = [], emptyExcel }, regions, now = new Date()) {
  if (!emptyExcel && !years.length) throw new Error('관리번호에서 연도를 읽지 못해 지역별 연도 판정을 할 수 없다');
  const targets = [...new Set([...years, kstYear(now)])].filter((y) => y > RECORD_YEAR);
  const out = [];
  for (const y of targets) out.push(await saveYear(y, emptyExcel ? null : sheets, regions, now));
  return out;
}

module.exports = { saveByYear };
