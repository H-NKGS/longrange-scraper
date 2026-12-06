// lr-quota-cron: Cloudflare Workers 예약 실행(Cron Trigger)으로
// GitHub Actions의 scrape-quota.yml 을 10분마다 workflow_dispatch 한다.
// 토큰은 Worker 비밀값 env.GH_DISPATCH_TOKEN (코드/로그에 남기지 않는다).

const DISPATCH_URL =
  'https://api.github.com/repos/H-NKGS/longrange-scraper/actions/workflows/scrape-quota.yml/dispatches';

async function dispatchScrape(env) {
  if (!env.GH_DISPATCH_TOKEN) {
    console.error('GH_DISPATCH_TOKEN 비밀값이 설정되지 않았습니다.');
    throw new Error('GH_DISPATCH_TOKEN missing');
  }

  const res = await fetch(DISPATCH_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${env.GH_DISPATCH_TOKEN}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'lr-quota-cron',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ref: 'main' }),
  });

  if (res.status !== 204) {
    const body = (await res.text().catch(() => '')).slice(0, 500);
    console.error(`workflow_dispatch 실패: HTTP ${res.status} ${body}`);
    throw new Error(`workflow_dispatch failed: HTTP ${res.status}`);
  }

  console.log('workflow_dispatch 성공 (204): scrape-quota.yml @ main');
}

export default {
  async scheduled(controller, env, ctx) {
    await dispatchScrape(env);
  },

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/') {
      return new Response('lr-quota-cron: ok (scheduled */10 * * * *)\n', {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
    return new Response('Not Found\n', { status: 404 });
  },
};
