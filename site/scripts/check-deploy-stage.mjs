// 部署前檢查：dist/ 必須是正式階段（SITE_STAGE=production）建置的，才准 wrangler deploy。
// wrangler.jsonc 的 build.command 會在每次 `wrangler deploy`／`wrangler dev` 前自動跑這支；也可手動 `npm run check:deploy`。
//
// 為什麼：2026-12-04 晚上有一次部署用了預覽階段的 dist，正式站 robots.txt 變成「Disallow: /」、每頁 noindex、沒有 GA，
// 到 12-06 下午重新部署才恢復；GSC 因此有 62 頁「遭到 robots.txt 封鎖」＋12 頁「已建立索引但遭封鎖」。
//
// 檢查（任一不符就以非 0 結束，wrangler 會停止部署）：
//   1. dist/robots.txt 存在、有 Allow: /、有 Sitemap，且沒有整站 Disallow: /
//   2. 幾個代表頁（/en、/zh、/en/products）沒有 <meta name="robots" content="noindex…">
// 本機預覽（npm run cf:preview）會設 ALLOW_PREVIEW_DIST=1 跳過。
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

if (process.env.ALLOW_PREVIEW_DIST === '1') {
  console.log('check-deploy-stage：ALLOW_PREVIEW_DIST=1，略過正式階段檢查（只限本機預覽）。');
  process.exit(0);
}

const problems = [];
const robotsPath = join(dist, 'robots.txt');
if (!existsSync(robotsPath)) {
  problems.push('dist/robots.txt 不存在（還沒 build？）');
} else {
  const robots = readFileSync(robotsPath, 'utf8');
  if (/^\s*Disallow:\s*\/\s*$/im.test(robots)) problems.push('dist/robots.txt 有整站「Disallow: /」（這是預覽階段的 robots.txt）');
  if (!/^\s*Allow:\s*\/\s*$/im.test(robots)) problems.push('dist/robots.txt 沒有「Allow: /」');
  if (!/^\s*Sitemap:\s*https:\/\/aquaskyplus\.com\/sitemap-index\.xml\s*$/im.test(robots)) problems.push('dist/robots.txt 沒有指到 https://aquaskyplus.com/sitemap-index.xml');
}

for (const page of ['en.html', 'zh.html', 'en/products.html']) {
  const p = join(dist, page);
  if (!existsSync(p)) { problems.push(`dist/${page} 不存在`); continue; }
  const html = readFileSync(p, 'utf8');
  if (/<meta[^>]+name=["']robots["'][^>]*noindex/i.test(html)) problems.push(`dist/${page} 有 noindex（預覽階段建置）`);
}

if (problems.length) {
  console.error('\n✗ 停止部署：dist/ 不是正式階段建置的。');
  for (const m of problems) console.error('  - ' + m);
  console.error('\n請用正式階段重新建置後再部署（PowerShell）：');
  console.error("  $env:SITE_STAGE='production'; npm run build; npm run verify; npx wrangler deploy\n");
  process.exit(1);
}
console.log('✓ check-deploy-stage：dist/ 是正式階段（robots.txt 開放、代表頁沒有 noindex），可以部署。');
