// 本機預覽：用目前的 dist（通常是預覽階段建置）跑 wrangler dev。
// 設 ALLOW_PREVIEW_DIST=1 讓 wrangler.jsonc build.command（check-deploy-stage.mjs）放行；這個變數只在這裡設，不要在部署時設。
import { spawn } from 'node:child_process';

const child = spawn('npx wrangler dev --ip 127.0.0.1 --port 8788', {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, ALLOW_PREVIEW_DIST: '1' },
});
child.on('exit', (code) => process.exit(code ?? 0));
