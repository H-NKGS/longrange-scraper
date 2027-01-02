/**
 * 시험용 작은 저장소 — 수집기 본체를 그대로 돌리고 브라우저·네트워크·다운로드만 가짜로 바꾼다.
 * year-gate.test.js 와 by-year.test.js 가 같이 쓴다.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');
const { spawnSync } = require('child_process');
const AdmZip = require('adm-zip');
const { kstYear } = require('../src/year-gate');

const ROOT = path.join(__dirname, '..');
const NOW = kstYear(), LAST = NOW - 1;
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const DETAIL = read(path.join(ROOT, 'data/quota-detail.json')).regions;
const REGIONS = Object.entries(DETAIL).map(([code, d]) => ({ code, sido: d.sido, region: d.region }));

const SUMMARY = ['관리번호', '시도', '지역구분', '세부차종', '비고'];
const COUNTS = ['관리번호', '구분', '전체', '우선순위', '법인·기관', '택시', '일반'];
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function xlsx(sheets) {
  const z = new AdmZip();
  const names = Object.keys(sheets);
  z.addFile('xl/workbook.xml', Buffer.from(names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}"/>`).join('')));
  names.forEach((n, i) => z.addFile(`xl/worksheets/sheet${i + 1}.xml`, Buffer.from(sheets[n].map((r) =>
    `<row>${r.map((v) => `<c t="inlineStr"><is><t>${esc(v)}</t></is></c>`).join('')}</row>`).join(''))));
  return z.toBuffer();
}
/** open 곳에만 공고대수 100, 나머지는 0(2026년 1월 환경부 표가 실제로 이랬다). */
const book = (year, regions, open = regions.length) => xlsx({
  요약: [SUMMARY, ...regions.map((r) => [`${year}-${r.code}`, r.sido, r.region, '전기승용', ''])],
  상세_대수정보: [COUNTS, ...regions.flatMap((r, i) => ['공고대수', '출고잔여'].map((k) =>
    [`${year}-${r.code}`, k, ...(i < open ? [100, 10, 10, 10, 70] : [0, 0, 0, 0, 0])]))],
});

/* 자식 프로세스에 먼저 올라가 바깥 세계만 바꿔치기한다. 재시도 대기(5초·20초)도 줄인다. */
const PRELOAD = `
const path = require('path'), fs = require('fs'), ROOT = ${JSON.stringify(ROOT)};
const stub = (id, exports) => { const f = require.resolve(id, { paths: [ROOT] }); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
const page = { setDefaultNavigationTimeout() {}, setDefaultTimeout() {}, goto: async () => null, close: async () => {} };
stub('puppeteer', { launch: async () => ({ newPage: async () => page, close: async () => {} }) });
stub('axios', { get: async () => ({ data: { regions: ${JSON.stringify(REGIONS.map((r) => ({ localType: r.sido, local: [{ name: r.region, code: r.code }] })))} } }) });
stub(path.join(ROOT, 'src/ev-excel-download.js'), { downloadExcel: async () => fs.readFileSync('in.xlsx') });
const st = global.setTimeout; global.setTimeout = (f, ms, ...a) => st(f, Math.min(ms, 5), ...a);
`;

const hash = (dir) => {
  const out = {};
  for (const e of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const p = path.join(e.parentPath || e.path, e.name);
    out[path.relative(dir, p)] = crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex');
  }
  return out;
};

/** 작은 저장소 하나 — 지난해 전국 자료가 들어 있다. */
function sandbox(activeYear) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yeargate-'));
  fs.writeFileSync(path.join(dir, 'preload.js'), PRELOAD);
  fs.mkdirSync(path.join(dir, `data/${activeYear}`), { recursive: true });
  const put = (f, v) => fs.writeFileSync(path.join(dir, 'data', f), JSON.stringify(v));
  put('years.json', { years: [activeYear], currentYear: activeYear });
  put('quota.json', { timestamp: `${activeYear}-12-31T14:51:33.492Z`, success_count: 1, data: [{ success: true,
    quotaData: REGIONS.map((r) => ({ sido: r.sido, region: r.region, vehicleType: '전기승용', quota_total: 50, remaining_total: 50, delivered_total: 0 })) }] });
  put('quota-detail.json', { available: true, regions: DETAIL });
  put('notice-schedule.json', { available: true, count: 0, items: {} });
  put('quota-history.json', { year: activeYear, regions: {}, snapshots: {} });
  put(`${activeYear}/subsidies.json`, { year: activeYear, regions: {} });
  const run = (buf, { status = 0 } = {}) => {
    fs.writeFileSync(path.join(dir, 'in.xlsx'), buf);
    for (const f of ['changed-codes.json', 'held-quota.json', 'data/notice-alert.json']) fs.rmSync(path.join(dir, f), { force: true });
    const s = spawnSync('node', ['-r', './preload.js', path.join(ROOT, 'src/scraper-quota.js')], { cwd: dir, encoding: 'utf8' });
    assert.strictEqual(s.status, status, s.stdout + s.stderr);
    const v = spawnSync('node', [path.join(ROOT, 'src/validate-data.js'), 'quota'], { cwd: dir, encoding: 'utf8' });
    const has = (f) => fs.existsSync(path.join(dir, f));
    return { code: s.status, log: s.stdout, valid: JSON.parse(v.stdout).valid, has,
      status: has('data/collection-status.json') ? read(path.join(dir, 'data/collection-status.json')) : null,
      quota: read(path.join(dir, 'data/quota.json')) };
  };
  /** 지금 사이트가 읽는 기존 경로만 — 새로 생기는 연도별 폴더와 상태·알림 파일은 뺀다. */
  const rootHash = () => Object.fromEntries(Object.entries(hash(path.join(dir, 'data')))
    .filter(([f]) => !f.startsWith('by-year') && f !== 'collection-status.json' && f !== 'notice-alert.json'));
  return { dir, run, hash: () => hash(path.join(dir, 'data')), rootHash, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

module.exports = { sandbox, book, xlsx, hash, read, REGIONS, DETAIL, NOW, LAST, ROOT };
