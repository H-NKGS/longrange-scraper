#!/usr/bin/env node
// cron-worker/package.json 의 wrangler 버전과 deploy-cron-worker.yml 의 wranglerVersion 이 같아야 한다.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'cron-worker/package.json'));
const yml = fs.readFileSync(path.join(root, '.github/workflows/deploy-cron-worker.yml'), 'utf8');

const fromPkg = pkg.devDependencies && pkg.devDependencies.wrangler;
const m = yml.match(/wranglerVersion:\s*['"]?([^'"\s]+)/);
const fromYml = m && m[1];

if (!fromPkg || fromPkg !== fromYml) {
  console.error(`❌ wrangler 버전 불일치: cron-worker/package.json=${fromPkg} deploy-cron-worker.yml=${fromYml}`);
  process.exit(1);
}
console.log(`✅ wrangler 버전 일치 (${fromPkg})`);
