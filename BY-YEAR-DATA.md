# 연도별 자료 약속 (`data/by-year/`)

사이트가 2027년 지역별 전환과 2026년 기록 화면을 만들 때 읽는 자료다. 이 문서가 기준이다.

- 주소: `https://h-nkgs.github.io/longrange-scraper/by-year/<연도>/…`
- 기존 경로(`quota.json`, `quota-history/` 등)와 `years.json` 은 그대로다. 여기는 **더해진** 자료다.
- 연도 폴더 안의 파일 이름과 모양은 기존 경로와 같다. 다른 점만 아래에 적는다.

## 폴더 둘

| | `by-year/2027/` | `by-year/2026/` |
|---|---|---|
| 성격 | 수집 때마다(약 10분) 갱신 | 고정 기록. 바뀌지 않는다 |
| 담긴 지역 | **공고가 난 지역만** | 161곳 전부 |
| 기준 시각 | `status.json` 의 `checkedAt`, 지역별 `unconfirmedSince` | 2026-12-31 23:51 KST |
| `status.json` | 있음 | 없음(전부 최종) |

2027 폴더는 이 기능이 병합된 뒤 첫 수집에서 생긴다. 공고가 0곳이어도 전국 파일은 빈 목록으로 있다.

## 파일

| 파일 | 내용 | 키 |
|---|---|---|
| `status.json` | 지역별 공고 상태. **먼저 읽는다**(2027만) | 지역 코드 |
| `quota.json` | 대수. `data[0].quotaData[]` | 2027은 행마다 `code` 가 있다. 2026은 없으니 `quota-detail.json` 의 `sido`+`region` 으로 잇는다 |
| `quota-detail.json` | 접수상태·마감일·소진율·접수안내 | `regions[코드]` |
| `notice-schedule.json` | 공고 차수별 일정 | `items["코드\|차수"]` |
| `notice-links.json` | 공고문 첨부 주소 | `regions[코드].files` |
| `change-history.json` | 환경부가 기록한 일정 변경 | `regions[코드].items` |
| `quota-history/<코드>.json` | 일별 추이. 지역 하나에 최대 약 112KB(2026) | 지역별 파일 |
| `note-history/<코드>.json` | 접수안내 변경 이력(최근 15건) | 지역별 파일 |
| `detail-history/<코드>.json` | 상태·마감일 등 변경 이력(최근 30건) | 지역별 파일 |

지역별 파일은 기록이 없으면 **없다(404)**. 공고 전 지역은 2027 폴더에 추이 파일이 없고, 2026도 `note-history` 157곳·`detail-history` 153곳만 있다.
2026 추이는 2026-02-14 ~ 12-31(301일)이다. 선정 대수(`selected`, `selectedRemaining`)는 2026-08-23부터 있다.

## `status.json` (2027)

```json
{
 "year": 2027,
 "checkedAt": "2027-01-20T01:00:12.000Z",
 "regionCount": 161,
 "openCount": 4,
 "regions": {
  "1100": { "sido": "서울", "name": "서울특별시", "state": "before", "openedAt": null, "unconfirmedSince": null }
 }
}
```

| 값 | 뜻 |
|---|---|
| `state: "before"` | 공고 전. 대수는 어디에도 싣지 않는다. 0대로 보여 주면 안 된다 |
| `state: "open"` | 2027 공고가 났다. 2027 폴더의 값을 쓴다 |
| `openedAt` | 수집기가 공고를 처음 확인한 시각(지자체 게시일이 아니다) |
| `unconfirmedSince` | `null` 이면 `checkedAt` 에 확인된 값. 시각이 있으면 그때부터 원본에서 안 보여 **마지막 값을 유지 중** |
| `checkedAt` | 원본을 마지막으로 정상 확인한 시각. 낡으면 수집이 멈춘 것이다 |

시각은 UTC(`…Z`)다. 단 `quota-history` 의 `lastChangedAt` 과 `detail-history` 의 `date` 는 기존처럼 표기 없는 KST다.
`quota.json` 의 `timestamp` 는 마지막으로 한 곳이라도 확인한 시각이다. 지역별 기준 시각은 `status.json` 으로 말한다.

## 판정 기준

- **공고가 났다** = 그 해 관리번호(`2027-…`) 행의 공고·접수·선정·출고 대수 중 하나라도 1대 이상. 행이 있는지는 보지 않는다.
  공고 전 지역도 0으로 채워져 161행이 오기 때문이다(2026-01-01 ~ 02-23 실측).
- **되돌리지 않는다.** 빈 응답, 행 누락, 0으로 온 경우 모두 `open` 을 유지하고 `unconfirmedSince` 만 찍는다.
- **섞지 않는다.** 행마다 관리번호의 연도로 가른다. 2027의 추이와 이력은 빈 상태에서 시작하고, 첨부는 주소의 `year=` 로 고른다.

## 아직 없는 것

- **차종별 금액**: 2027 폴더에 없다. 사이트와 견적기는 계속 `years.json` 의 `currentYear`(2026)를 쓴다. 2026 금액은 `2026/subsidies.json`·`2026/vehicles.json` 에 있다.
- **변경 통보(웹훅)**: 보류 중에는 2027 자료가 바뀌어도 사이트에 알리지 않는다. 사이트가 이 폴더를 읽기 시작할 때 함께 켠다. 그 전에는 사이트 캐시 시간만큼 늦게 보인다.
