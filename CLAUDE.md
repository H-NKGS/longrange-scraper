# longrange-scraper

## 운영에서 코드로 알 수 없는 것
- 10분 주기 실행은 GitHub schedule 이 아니다. Cloudflare Worker `lr-quota-cron`(cron-worker/)이 `scrape-quota.yml` 을 workflow_dispatch 로 깨운다. 멈췄을 때 확인 순서는 README.md.
- 성공 지역이 0개면 `src/validate-data.js` 가 실패를 내고 scrape-quota.yml 이 커밋·Pages 배포를 막는다. 빈 데이터가 덮어쓰지 않게 하는 장치다.
- 새해 엑셀은 `src/year-gate.js` 가 막는다. 비어 있으면 대기, 일부라도 오면 보류하고 지난해 전국 자료를 유지한다(초록불이 정상, 상태는 `data/collection-status.json`).
  새해 자료로 넘어가려면 `data/years.json` 의 `currentYear` 를 바꾼다 — 시점은 환씨가 정한다.
- 공고가 난 지역만 새해로 바뀌는 자료는 `data/by-year/<연도>/` 에 따로 쌓인다(`src/by-year.js`, 약속: BY-YEAR-DATA.md). 위 기존 경로는 그대로다.
  `data/by-year/2026/` 은 동결본에서 꺼낸 기록이라 고치지 않는다(테스트가 막는다).
- `archive/2026-final/` 은 2026년 마지막 전국 자료의 동결본이다. 고치지 않는다(테스트가 막는다).
- GitHub Pages(h-nkgs.github.io/longrange-scraper)가 vw-k.com 의 데이터 원천이다. data/ 형식을 바꾸면 vw-k.com 이 깨진다.
- ev.or.kr 엑셀 다운로드 60초 타임아웃은 일시 실패다. 다음 실행(10분 뒤)에서 자동으로 회복된다.
- data/ 는 봇이 10분마다 커밋한다. 작업 브랜치는 main 에 자주 뒤처진다.

## 대화형 세션
- 답변은 항상 한국어로 쓴다. 컨텍스트 압축·요약 뒤에도 같다.
- 질문으로 끝나는 요청("~할까?", "검토해줘")에는 답만 하고 코드를 바꾸지 않는다.
- 환씨는 터미널·로컬 실행을 쓰지 않는다. 안내는 웹 화면 경로로, 결과는 볼 수 있는 링크로 끝낸다.
- 같은 문제에 3번 시도해도 진전이 없으면 멈추고 원인 후보와 비용을 보고한다.
