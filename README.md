# longrange-scraper
EV subsidy auto-scraping

## 예약 실행

### 구조

```
Cloudflare Worker "lr-quota-cron" (cron-worker/, Cron Trigger */10 * * * * UTC)
  └─ POST https://api.github.com/repos/H-NKGS/longrange-scraper/actions/workflows/scrape-quota.yml/dispatches
       body {"ref":"main"}, Authorization: Bearer <GH_DISPATCH_TOKEN>
         └─ GitHub Actions "EV Quota Scraper" (scrape-quota.yml) 실행
```

- Worker 코드: `cron-worker/src/index.js` — `scheduled` 핸들러가 dispatch API를 호출하고, 응답이 204가 아니면 상태코드·본문 앞부분을 로그로 남기고 실패로 끝난다.
- `GET /` 는 상태 문자열만 돌려준다. 수동 실행 엔드포인트는 없다. `workers_dev = false` 라 공개 주소도 없다.
- 배포: `.github/workflows/deploy-cron-worker.yml` — `main` 에 `cron-worker/**` 또는 이 워크플로 파일이 바뀌어 푸시되면 자동 배포.
- 이전에는 cron-job.org가 같은 API를 호출했다(외부에 무기한 PAT 보관 문제로 이전).

### 비밀값 (저장소 Settings → Secrets and variables → Actions)

| 이름 | 용도 |
|------|------|
| `CLOUDFLARE_API_TOKEN` | wrangler 배포용 Cloudflare API 토큰 (Workers Scripts 편집 권한) |
| `CLOUDFLARE_ACCOUNT_ID` | 배포 대상 Cloudflare 계정 ID |
| `GH_DISPATCH_TOKEN` | Worker가 `scrape-quota.yml` 을 dispatch할 때 쓰는 GitHub 토큰 (이 저장소 Actions: Read and write). 배포 때 Worker secret으로 함께 등록된다 |

### 수동 재배포

- GitHub → Actions → "Deploy Cron Worker (lr-quota-cron)" → **Run workflow** (main).
- 로컬에서: `cd cron-worker && npm ci && npx wrangler deploy` (Cloudflare 로그인 필요, 토큰은 `npx wrangler secret put GH_DISPATCH_TOKEN` 으로 별도 등록).
- 배포 전 점검: `cd cron-worker && npm ci && npx wrangler deploy --dry-run`.
- wrangler 버전은 `cron-worker/package.json` 에 고정돼 있다(4.171.0). 올릴 때는 `deploy-cron-worker.yml` 의 `wranglerVersion` 도 같은 값으로 바꾼다.

### 멈췄을 때 확인 순서

1. GitHub Actions에서 "EV Quota Scraper" 최근 실행 시각 확인 (10분 넘게 비었는지).
2. Cloudflare 대시보드 → Workers & Pages → `lr-quota-cron` → Settings → Triggers 에 `*/10 * * * *` 가 있는지, Logs(또는 `npx wrangler tail lr-quota-cron`)에 실행·오류가 찍히는지 확인.
3. 로그에 `workflow_dispatch 실패: HTTP 401/403` → `GH_DISPATCH_TOKEN` 만료·권한 부족. 토큰 재발급 후 Actions 비밀값 갱신 → 수동 재배포.
4. `HTTP 404` → 저장소 이름·워크플로 파일명이 바뀌었는지 확인하고 `cron-worker/src/index.js` 의 URL 수정.
5. 로그에 아무것도 없음 → "Deploy Cron Worker" 워크플로 마지막 실행이 성공했는지, `CLOUDFLARE_API_TOKEN` 이 유효한지 확인 후 수동 재배포.
