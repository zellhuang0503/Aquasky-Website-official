// 圖片瘦身（2026-11-30）。在 astro build 之後跑，只動 dist/，不動 public/ 的原圖。
//
// 做法：
//   1. dist 裡每張夠大的 .png／.jpg 另外產一張同名 .webp（太寬的縮到 MAX_WIDTH），原圖留著
//      （og:image、JSON-LD、外部既有連結仍指向原圖，網址不變）。
//   2. webp 比原圖小 MIN_SAVING 以上才採用：把 dist 裡 HTML 的 <img src>、style 的 url()、
//      以及 CSS 檔的 url() 改指到 .webp。
//   3. 內文照抄頁的 <img> 沒寫 loading 的，除了每頁前 EAGER_COUNT 張，其餘補 loading="lazy" decoding="async"。
//
// 轉檔結果快取在 .cache/img/（不進版控），第二次建置只處理新圖。
// 用法：node scripts/optimize-images.mjs（npm run build 會自動跑）；SKIP_IMAGE_OPT=1 可跳過。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const cacheDir = path.join(root, '.cache', 'img');

const SETTINGS = { v: 1, quality: 82, maxWidth: 1920, effort: 4 };
const MIN_BYTES = 30 * 1024;     // 小圖（icon、logo）不處理
const MIN_SAVING = 0.1;          // 至少省 10% 才換
const EAGER_COUNT = 2;           // 每頁前幾張圖不加 lazy（首屏）

if (process.env.SKIP_IMAGE_OPT === '1') { console.log('optimize-images: skipped (SKIP_IMAGE_OPT=1)'); process.exit(0); }
if (!existsSync(dist)) { console.error('optimize-images: dist/ not found, run astro build first'); process.exit(1); }

let sharp;
try { sharp = (await import('sharp')).default; }
catch { console.error('optimize-images: sharp 沒裝，請在 site/ 跑 npm install'); process.exit(1); }

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

const files = walk(dist);
const images = files.filter((f) => /\.(png|jpe?g)$/i.test(f));
mkdirSync(cacheDir, { recursive: true });

// ---------- 1. 產 webp ----------
const adopted = new Set();   // 採用 webp 的原圖絕對路徑
let before = 0, after = 0, converted = 0, cached = 0, failed = 0;
for (const file of images) {
  const size = statSync(file).size;
  if (size < MIN_BYTES) continue;
  const target = file.replace(/\.(png|jpe?g)$/i, '.webp');
  if (existsSync(target)) continue;   // 舊站本來就有同名 webp：不覆蓋、不改參照
  const buf = readFileSync(file);
  const key = createHash('sha1').update(buf).update(JSON.stringify(SETTINGS)).digest('hex');
  const hit = path.join(cacheDir, key + '.webp');
  const skip = path.join(cacheDir, key + '.skip');
  if (existsSync(skip)) continue;
  if (!existsSync(hit)) {
    try {
      const img = sharp(buf, { failOn: 'none' }).rotate();
      const meta = await img.metadata();
      if (meta.pages && meta.pages > 1) { writeFileSync(skip, ''); continue; }
      if (meta.width > SETTINGS.maxWidth) img.resize({ width: SETTINGS.maxWidth, withoutEnlargement: true });
      const out = await img.webp({ quality: SETTINGS.quality, effort: SETTINGS.effort, alphaQuality: 90 }).toBuffer();
      if (out.length > size * (1 - MIN_SAVING)) { writeFileSync(skip, ''); continue; }
      writeFileSync(hit, out);
      converted++;
    } catch (e) {
      failed++;
      console.warn('optimize-images: 轉檔失敗，保留原圖：' + path.relative(dist, file) + '（' + e.message + '）');
      continue;
    }
  } else cached++;
  copyFileSync(hit, target);
  adopted.add(file);
  before += size; after += statSync(target).size;
}

// ---------- 2. 改 HTML／CSS 的參照 ----------
function resolveRef(ref, fromFile) {
  const clean = ref.split(/[?#]/)[0];
  if (!/\.(png|jpe?g)$/i.test(clean) || /^(https?:)?\/\//i.test(clean) || clean.startsWith('data:')) return null;
  let decoded; try { decoded = decodeURIComponent(clean); } catch { decoded = clean; }
  const abs = decoded.startsWith('/') ? path.join(dist, decoded) : path.resolve(path.dirname(fromFile), decoded);
  return adopted.has(abs) ? ref.replace(/\.(png|jpe?g)(?=([?#]|$))/i, '.webp') : null;
}
const swapUrl = (text, fromFile) => text.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, ref) => {
  const r = resolveRef(ref.trim(), fromFile);
  return r ? `url(${q}${r}${q})` : m;
});

let htmlChanged = 0, cssChanged = 0, lazyAdded = 0;
for (const file of files) {
  if (/\.css$/i.test(file)) {
    const src = readFileSync(file, 'utf8');
    const out = swapUrl(src, file);
    if (out !== src) { writeFileSync(file, out); cssChanged++; }
  } else if (/\.html$/i.test(file)) {
    const src = readFileSync(file, 'utf8');
    let n = 0;
    let out = src.replace(/<img\b[^>]*>/gi, (tag) => {
      n++;
      let t = tag.replace(/\b(src|data-src)=(["'])([^"']+)\2/gi, (m, attr, q, ref) => {
        const r = resolveRef(ref, file);
        return r ? `${attr}=${q}${r}${q}` : m;
      });
      if (n > EAGER_COUNT && !/\bloading=/i.test(t)) {
        t = t.replace(/\s*\/?>$/, (end) => ` loading="lazy" decoding="async"${end.includes('/') ? ' />' : '>'}`);
        lazyAdded++;
      }
      return t;
    });
    // style 屬性與 <style> 區塊裡的背景圖
    out = out.replace(/style=(["'])([^"']*url\([^"']*)\1/gi, (m, q, css) => `style=${q}${swapUrl(css, file)}${q}`);
    out = out.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, (block) => swapUrl(block, file));
    if (out !== src) { writeFileSync(file, out); htmlChanged++; }
  }
}

const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
console.log(`optimize-images: ${adopted.size} 張改用 webp（新轉 ${converted}、快取 ${cached}、失敗 ${failed}）：${mb(before)} → ${mb(after)}` +
  `（省 ${before ? Math.round((1 - after / before) * 100) : 0}%）；改了 ${htmlChanged} 個 HTML、${cssChanged} 個 CSS；補 lazy ${lazyAdded} 張`);
