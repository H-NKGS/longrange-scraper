/**
 * 추이·접수안내를 쌓는 규칙 — 기존 경로(scraper-quota.js)와 연도별 폴더(by-year.js)가 같이 쓴다.
 * ★2027-01-02 에 scraper-quota.js 에서 그대로 옮겼다. 한쪽만 고치면 두 화면이 다른 말을 한다.
 */
const fs = require('fs').promises;

/** 표 한 행 → 추이 스냅샷 한 칸(차종별 수치). */
const carSnapshot = (row) => ({
  total: { total: row.quota_total, priority: row.quota_priority, corporate: row.quota_corporate, taxi: row.quota_taxi, general: row.quota_general },
  remaining: { total: row.remaining_total, priority: row.remaining_priority, corporate: row.remaining_corporate, taxi: row.remaining_taxi, general: row.remaining_general },
  registered: { total: row.registered_total, priority: row.registered_priority, corporate: row.registered_corporate, taxi: row.registered_taxi, general: row.registered_general },
  delivered: { total: row.delivered_total, priority: row.delivered_priority, corporate: row.delivered_corporate, taxi: row.delivered_taxi, general: row.delivered_general },
  /* ★선정 대수·선정 잔여 — 2026-08-23 추가.
     화면 **헤드라인**("선정 기준 남은 자리")이 이 값인데 스냅샷에 없었다.
     그래서 신선도 문구가 이 숫자의 변동을 못 봤다 —
     실측: 강릉 4215 가 오늘 486 → 407 로 **58번** 바뀌었는데 화면은 "2일째 변동 없음".
     ★여기 넣으면 사이트 코드를 한 줄도 안 고쳐도 된다. trend.ts 의 sig 가
       `JSON.stringify(car)` 로 기록 전체를 비교하므로 자동으로 판정에 들어온다.
     ★재생성 비용은 안 늘어난다 — regionSignatures 가 이미
       selected_total·selectedRemaining_total 을 보고 있어서, 이 값이 바뀐 지역은
       지금도 changed-codes 에 들어가 재검증된다. 화면 문구가 그 사실을 못 읽었을 뿐이다.
     ⚠️ 과거 스냅샷에는 이 필드가 없다 — 오늘부터 쌓인다. */
  selected: row.selected_total ?? null,
  selectedRemaining: row.selectedRemaining_total ?? null
});

/* ★신선도 판정 — 사이트 trend.ts 의 changedBetween 과 **같은 규칙**이어야 한다.
   한쪽에만 있는 필드는 건너뛴다: '없는 것' 은 '달라진 것' 이 아니다.
   이 규칙이 없으면 스냅샷에 필드가 하나 늘어나는 날 전 지역이 "방금 변동" 이 된다
   (2026-08-23 에 selected·selectedRemaining 을 넣으며 실제로 156/161 이 그렇게 될 뻔했다). */
const SIG_FIELDS = ['total', 'remaining', 'registered', 'delivered', 'selected', 'selectedRemaining'];
const latestCar = (snaps, code) => {
  const days = Object.keys(snaps || {}).sort();
  for (let i = days.length - 1; i >= 0; i--) {
    const car = snaps[days[i]]?.[code]?.['전기승용'];
    if (car) return car;
  }
  return null;
};
const carChanged = (a, b) => {
  if (!a || !b) return false;          /* 비교 상대가 없으면 단언하지 않는다 */
  for (const f of SIG_FIELDS) {
    /* ★null 도 보류 — 스냅샷 writer 가 `?? null` 로 쓴다. 수집 일부 실패로 null 이 되면
       실패한 날과 복구된 날 두 번 전 지역이 "방금 변동" 이 된다(샌드박스 재현됨). */
    if (a[f] === undefined || b[f] === undefined || a[f] === null || b[f] === null) continue;
    if (JSON.stringify(a[f]) !== JSON.stringify(b[f])) return true;
  }
  return false;
};

/**
 * 지역 하나의 추이 파일을 쓴다 — 내용이 같으면 쓰지 않는다. lastChangedAt 도 여기서 찍는다.
 * @returns {Promise<boolean>} 썼으면 true
 */
async function writeSlice(path, slice, code) {
  try {
    const prev = JSON.parse(await fs.readFile(path, 'utf8'));
    prev.lastUpdated = slice.lastUpdated; // 비교에서 제외
    /* ★lastChangedAt — 값이 **실제로 달라진 순간**. 화면의 "N일 N시간째 변동 없음" 이 쓴다.
       ‖ 왜 '파일이 써졌는가' 로 재면 안 되나
         날짜가 넘어가면 스냅샷 키가 하나 늘어 **값이 그대로여도 파일은 달라진다.**
         실측: 매일 00:01 런이 160개 파일을 재기록한다(08-21·08-22·08-23 전부 160).
         표본 4곳(서울·부산·대구·인천) 전부 직전날 값 변화 **없음**.
         파일 기준이면 매일 자정 161곳이 일제히 "방금 변동" 이 된다.
       ‖ 왜 quota.json 의 timestamp(ts) 로 재면 안 되나 — 2026-08-21 에 세 번 틀린 자리다
         ts 는 '읽은 시각' 이라 값이 안 바뀌어도 캐시가 재생성되면 갱신된다
         (함평군 실측 15:01 → 15:51). 그래서 "22시간째 변동 없음" 이 캐시 갱신만으로
         "방금 변동" 으로 뒤집혔다. 여기서는 스크래퍼가 **값을 비교해서** 찍으므로
         사이트 캐시가 몇 번 재생성되든 이 값은 흔들리지 않는다.
       → 기준은 **가장 최근 관측값끼리**. 같은 날 안이면 (직전 런 ↔ 이번 런),
         자정 직후면 (어제 마지막 ↔ 오늘 첫) 이 되어 둘 다 자연스럽다. */
    slice.lastChangedAt = carChanged(latestCar(prev.snapshots, code), latestCar(slice.snapshots, code))
      ? new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).replace(' ', 'T')
      : (prev.lastChangedAt ?? null);
    prev.lastChangedAt = slice.lastChangedAt;   /* ★비교에서 제외 — 아니면 매 런 전 지역 재기록 */
    if (JSON.stringify(prev) === JSON.stringify(slice)) return false;
  } catch (e) {
    /* ★'파일 없음'(최초 생성)만 정상이다. 그 밖의 예외를 여기서 삼키면 위의 return 을 건너뛰어
       **값이 안 바뀌었는데도 매 런 161개를 재기록**하는 상태로 조용히 퇴화한다
       (강제 throw 재현: written 161 / lastChangedAt 0개). 그건 조용한 실패다 — 소리 내게 둔다. */
    if (e.code !== 'ENOENT') throw e;
  }
  await fs.writeFile(path, JSON.stringify(slice));
  return true;
}

/* ★표기만 다른 것은 변경이 아니다.
   2026-08-17 00:03 에 133곳이 일괄 기록됐는데 전부 `&#xa;` 같은 **HTML 엔티티가 삽입된 것**
   뿐이고 글자는 동일했다(원본이 줄바꿈을 이스케이프하기 시작). 이걸 변경으로 세면 화면이
   실제보다 **젊게** 말한다 — "6일째 변동 없음" 인데 진짜 마지막 변경은 4~8일 전(실측 18곳).
   ★공백 정규화만으로는 안 잡힌다. `&#xa;` 는 공백이 아니라 문자열이라 엔티티를 먼저 지워야 한다
     (그래서 처음 검사에서 0건이 나왔다). */
const sameText = (a, b) => {
  const nz = (x) => String(x || '').replace(/&#x?[0-9a-fA-F]+;/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, '').trim();
  return nz(a) === nz(b);
};

module.exports = { carSnapshot, writeSlice, sameText };
