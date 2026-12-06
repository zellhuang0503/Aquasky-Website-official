// 建置後驗收：只讀 dist/ 與資料檔，不連網。用法（site/ 目錄）：npm run build && npm run verify
// 檢查：
//  1. 舊站網址對應的檔案都有產生（/、/en、/zh、/en/LQCOL-PLUS、/zh/LQCOL-PLUS）
//  2. 每頁 <html lang>、唯一 <h1>、title、description、canonical、hreflang、JSON-LD 可解析
//  3. 規格表的每個數字與 src/data/products/lqcol-plus.json 一致（en、zh 都是），JSON-LD 的型號數＝表格列數
//  4. 頁內引用的圖片／PDF 都存在於 dist
//  5. 內部連結：列出指向「還沒搬的頁」的連結（預覽期正常，不算失敗）
//  6. 預覽階段一定有 noindex；production 階段一定沒有
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const product = JSON.parse(readFileSync(join(root, 'src/data/products/lqcol-plus.json'), 'utf8'));
const clientTextEdits = JSON.parse(readFileSync(join(root, 'src/data/client-text-edits.json'), 'utf8')).edits;
const edmSpecs = JSON.parse(readFileSync(join(root, 'src/data/edm-specs.json'), 'utf8'));
import { loadFaq, plainOf as faqPlain, answerPlain as faqAnswerPlain } from './build-faq.mjs';
import { articleTexts } from './build-news-article.mjs';
const faqMeta = JSON.parse(readFileSync(join(root, '../translation/faq-2026-11-26/meta.json'), 'utf8'));
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const stage = process.env.SITE_STAGE === 'production' ? 'production' : 'preview';
// 封存的舊站頁（只讀）：拿來比 DM 張數等「新站自己的資料檔比不出來」的東西
const archiveDir = join(root, '..', 'migration-2026-10-22');
let archiveIndex = null;
function archivedPage(code, path) {
  if (!existsSync(join(archiveDir, 'success.jsonl'))) return null;
  if (!archiveIndex) {
    archiveIndex = new Map();
    for (const line of readFileSync(join(archiveDir, 'success.jsonl'), 'utf8').split('\n')) {
      if (line.trim()) { const r = JSON.parse(line); archiveIndex.set(r.url, r.relative_path); }
    }
  }
  const rel = archiveIndex.get(`https://aquaskyplus.com${code ? '/' + code : ''}${path}`);   // code 空＝沒有語系前綴的頁（/download/<language>）
  return rel ? readFileSync(join(archiveDir, rel), 'utf8') : null;
}

import { readdirSync } from 'node:fs';
// 上線語系照 brand.json（live: true）
const LANGS = JSON.parse(readFileSync(join(root, 'src/data/brand.json'), 'utf8')).languages.filter((l) => l.live).map((l) => [l.code, l.htmlLang]);
const ALL_HREFLANG = [...LANGS.map(([, h]) => h), 'x-default'];
const products = readdirSync(join(root, 'src/data/products')).filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(join(root, 'src/data/products', f), 'utf8')));
const legacyPages = existsSync(join(root, 'src/data/pages'))
  ? readdirSync(join(root, 'src/data/pages')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(root, 'src/data/pages', f), 'utf8')))
  : [];
// 新聞：列表（每語系每分類 pageCount 頁）＋每篇明細；明細只有一個語系，hreflang 只列自己
const newsLists = existsSync(join(root, 'src/data/news'))
  ? readdirSync(join(root, 'src/data/news')).filter((f) => /^[a-z]{2}-[A-Z]+\.json$/.test(f)).map((f) => JSON.parse(readFileSync(join(root, 'src/data/news', f), 'utf8')))
  : [];
const newsArticles = [];
for (const l of newsLists) {
  const dir = join(root, 'src/content/news', l.lang, l.category);
  for (const f of readdirSync(dir)) if (f.endsWith('.json')) newsArticles.push(JSON.parse(readFileSync(join(dir, f), 'utf8')));
}
// 新文章（客戶直接交稿、封存裡沒有）：明細與所在列表不跟封存比（見下面 isNewArticle／listHasNew）
const newArticleSlugs = new Set(newsArticles.filter((a) => a.textSource).map((a) => `${a.lang}/${a.category}/${a.slug}`));
const htmlLangOf = (code) => Object.fromEntries(LANGS)[code];
const NEWS_PAGES = [
  ...newsLists.flatMap((l) => Array.from({ length: l.pageCount }, (_, i) => i + 1).map((n) => {
    const path = n === 1 ? l.path : `${l.path}/page${n}`;
    const langsWithPage = newsLists.filter((o) => o.category === l.category && o.pageCount >= n).map((o) => htmlLangOf(o.lang));
    return { url: `/${l.lang}${path}`, file: `${l.lang}${path}.html`, lang: htmlLangOf(l.lang), code: l.lang, newsList: l, newsPage: n, path, hreflang: [...langsWithPage, 'x-default'] };
  })),
  ...newsArticles.map((a) => ({ url: `/${a.lang}${a.path}`, file: `${a.lang}${a.path}.html`, lang: htmlLangOf(a.lang), code: a.lang, newsArticle: a, path: a.path, hreflang: [htmlLangOf(a.lang), 'x-default'] })),
];
const PAGES = [
  { url: '/', file: 'index.html', lang: 'en' },
  { url: '/en', file: 'en.html', lang: 'en' },
  ...LANGS.filter(([code]) => code !== 'en').map(([code, htmlLang]) => ({ url: `/${code}`, file: `${code}.html`, lang: htmlLang })),
  ...products.flatMap((p) => LANGS.map(([code, htmlLang]) => ({
    url: `/${code}${p.path}`, file: `${code}${p.path}.html`, lang: htmlLang, code,
    series: p.template === 'lqcol', classic: p.template === 'classic' ? p : null,
  }))),
  ...legacyPages.filter((p) => !p.neutral).flatMap((p) => LANGS.filter(([code]) => (p.langs ?? ['en', 'zh']).includes(code)).map(([code, htmlLang]) => ({
    url: `/${code}${p.path}`, file: `${code}${p.path}.html`, lang: htmlLang, code, legacy: p,
    // hreflang 只列這頁真的有的語系（產品明細、配件明細只有 en；認證單頁只有 en／zh）
    hreflang: [...LANGS.filter(([c]) => (p.langs ?? ['en', 'zh']).includes(c)).map(([, h]) => h), 'x-default'],
  }))),
  // 沒有語系前綴的照抄頁（/download/<language>）：英文介面、不輸出 hreflang、內容檔是 en.json
  ...legacyPages.filter((p) => p.neutral).map((p) => ({
    url: p.path, file: `${p.path.slice(1)}.html`, lang: 'en', code: '', contentLang: 'en', legacy: p, hreflang: [],
  })),
  // 貨櫃裝載計算工具（新站新增，src/pages/[lang]/sel_unit_container.astro）
  ...LANGS.map(([code, htmlLang]) => ({ url: `/${code}/sel_unit_container`, file: `${code}/sel_unit_container.html`, lang: htmlLang, code, containerTool: true })),
  ...NEWS_PAGES,
];
const built = new Set(PAGES.map((p) => p.url));
let problems = 0;
const fail = (msg) => { problems++; console.log('✗ ' + msg); };
const pending = new Map();
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

for (const page of PAGES) {
  const path = join(dist, page.file);
  if (!existsSync(path)) { fail(`${page.url}: ${page.file} not built`); continue; }
  const html = readFileSync(path, 'utf8');
  const where = page.url;
  const htmlLang = html.match(/<html[^>]*\slang="([^"]+)"/)?.[1];
  if (htmlLang !== page.lang) fail(`${where}: <html lang="${htmlLang}"> expected ${page.lang}`);
  const h1s = html.match(/<h1[\s>]/g) || [];
  if (h1s.length !== 1) fail(`${where}: ${h1s.length} <h1>`);
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
  if (!title) fail(`${where}: no <title>`);
  const desc = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
  if (!desc || (desc.length < 40 && !page.newsArticle)) fail(`${where}: description missing or short`);   // 舊站新聞 description 照抄，長短不管
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
  const expectCanon = 'https://aquaskyplus.com' + (page.url === '/' ? '/en' : page.url);
  if (canonical !== expectCanon) fail(`${where}: canonical ${canonical} expected ${expectCanon}`);
  const hreflangs = [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)"/g)].map((m) => m[1]);
  const expectHreflang = page.hreflang ?? ALL_HREFLANG;   // 空陣列＝這頁不該有 hreflang
  if ([...hreflangs].sort().join() !== [...expectHreflang].sort().join()) fail(`${where}: hreflang [${hreflangs}] expected [${expectHreflang}]`);
  const noindex = /<meta name="robots" content="noindex/.test(html);
  if (stage === 'preview' && !noindex) fail(`${where}: preview build without noindex`);
  if (stage === 'production' && noindex) fail(`${where}: production build has noindex`);
  if (stage === 'production' && !html.includes('googletagmanager')) fail(`${where}: production build without GA4`);
  if (stage === 'preview' && html.includes('googletagmanager')) fail(`${where}: preview build loads GA4`);

  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  let graph = [];
  for (const m of ld) {
    try { graph = graph.concat(JSON.parse(m[1])['@graph'] || []); } catch (e) { fail(`${where}: JSON-LD parse error ${e.message}`); }
  }
  if (!graph.some((n) => n['@type'] === 'Organization')) fail(`${where}: JSON-LD Organization missing`);

  // 引用資源
  for (const m of html.matchAll(/(?:src|href)="(\/[^"#?]+\.(?:png|jpe?g|webp|gif|svg|pdf|css|js))"/g)) {
    const file = join(dist, decodeURIComponent(m[1]));
    if (!existsSync(file)) fail(`${where}: missing asset ${m[1]}`);
  }
  // 內部頁面連結
  for (const m of html.matchAll(/<a[^>]+href="(\/[^"#]*)"/g)) {
    const target = m[1];   // 含 query（例如舊站 /certification_page.php?sid=4）也列進尚未搬遷
    if (/\.(png|jpe?g|webp|pdf)$/.test(target)) continue;
    if (built.has(target)) continue;
    pending.set(target, (pending.get(target) || 0) + 1);
  }

  if (page.series) {
    // 規格表數字＝產品 JSON
    const tbodies = [...html.matchAll(/<table class="series-spec"[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/g)].map((m) => m[1]);
    const expectRows = [product.specs.carbonSteel, product.specs.stainlessSteel];
    if (tbodies.length !== 2) fail(`${where}: expected 2 spec tables, got ${tbodies.length}`);
    tbodies.forEach((tb, ti) => {
      const trs = [...tb.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => decode(c[1].trim())));
      const exp = expectRows[ti] || [];
      if (trs.length !== exp.length) fail(`${where}: table ${ti + 1} has ${trs.length} rows, data has ${exp.length}`);
      trs.forEach((cells, ri) => {
        const r = exp[ri];
        if (!r) return;
        const want = [r.model, r.volumeL, r.volumeGal, r.diameterCm, r.diameterIn, r.heightCm, r.heightIn, r.boxLengthCm, r.boxLengthIn,
          r.boxWidthCm, r.boxWidthIn, r.boxHeightCm, r.boxHeightIn, r.netWeightKg, r.netWeightLb, r.grossWeightKg, r.grossWeightLb,
          r.shippingVolumeCuf, r.connection];
        want.forEach((w, ci) => {
          const got = cells[ci];
          const ok = got === String(w);   // 字串逐字比（"14" 與 "14.0" 不同）
          if (!ok) fail(`${where}: ${r.model} column ${ci + 1} shows "${got}", data is "${w}"`);
        });
      });
    });
    const group = graph.find((n) => n['@type'] === 'ProductGroup');
    const models = [...product.specs.carbonSteel, ...product.specs.stainlessSteel].map((m) => m.model);
    // 2026-12-04 起不輸出 hasVariant（B2B 無價格，帶型號 Product 會被 GSC 商品摘要判無效）；型號改檢查頁面表格
    if (!group) fail(`${where}: ProductGroup missing`);
    else if (group.hasVariant || group.offers) fail(`${where}: ProductGroup must not have hasVariant/offers`);
    for (const m of models) if (!html.includes(`>${m}<`)) fail(`${where}: model ${m} not on page`);
    if (!graph.some((n) => n['@type'] === 'FAQPage' && n.mainEntity?.length === 7)) fail(`${where}: FAQPage with 7 questions missing`);
    for (const k of ['factoryPrecharge', 'maxWorkingPressure']) {
      if (!html.includes(product.specs.common[k])) fail(`${where}: ${k} "${product.specs.common[k]}" not on page`);
    }
  }
  if (page.classic) {
    // 經典系列頁：en 的型號數＝資料檔；zh 沒型號清單但要有介紹文；ProductGroup 的型號數＝資料檔
    const models = page.classic.groups.flatMap((g) => g.models);
    const h3s = [...html.matchAll(/<h3 class="page_pd_name_p2">([^<]*)<\/h3>/g)].map((m) => decode(m[1]));
    const content = JSON.parse(readFileSync(join(root, `src/content/series/${page.classic.id}/${page.code}.json`), 'utf8'));
    if (content.showModels) {
      if (h3s.join() !== models.map((m) => m.model).join()) fail(`${where}: model list on page ${h3s.length} != data ${models.length}`);
    } else if (h3s.length) fail(`${where}: content says no model grid but page has ${h3s.length}`);
    if (!html.includes('class="pd-about-text')) fail(`${where}: about text block missing`);
    const group = graph.find((n) => n['@type'] === 'ProductGroup');
    if (!group) fail(`${where}: ProductGroup missing`);
    // 2026-12-04 起不輸出 hasVariant（B2B 無價格，帶型號 Product 會被 GSC 商品摘要判無效）
    else if (group.hasVariant || group.offers) fail(`${where}: ProductGroup must not have hasVariant/offers`);
    for (const e of content.edmImages || []) if (!html.includes(`src="${e.src}"`) && !html.includes(`src="${e.src.replace(/\.(png|jpe?g)$/i, '.webp')}"`)) fail(`${where}: DM image ${e.src} not on page`);   // 圖片瘦身後 src 可能已改成同名 webp
    // 產品規格段落（DM 圖文字轉成網頁文字，src/data/edm-specs.json）：每個型號列與每項材質性能都要在頁面上
    const edm = edmSpecs.series[page.classic.id];
    if (edm) {
      if (!html.includes('id="specifications"')) fail(`${where}: specifications section missing`);
      for (const t of edm.tables) for (const r of t.rows) if (!html.includes(`<th scope="row">${r[0]}</th>`)) fail(`${where}: spec row ${r[0]} missing`);
      for (const [k, v] of edm.features[page.code] || []) if (!html.includes(esc(v))) fail(`${where}: spec value "${v}" (${k}) missing`);
    }
    // DM 張數要等於封存裡同一頁 #ImgAutoResponsive 的 <img> 數（不能只比內容檔自己）
    const archived = archivedPage(page.code, page.classic.path);
    if (archived) {
      const block = archived.replace(/<!--[\s\S]*?-->/g, '').match(/<div id="ImgAutoResponsive"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '';
      // 正規化後逐字比結構：<p …>、</p>、&nbsp;、<img src>；舊站 img 的尺寸與 class 由其 JS 改掉，所以只留 src
      const norm = (s) => s.replace(/<img[^>]*src="([^"]+)"[^>]*>/g, (_m, src) => `<img ${(src.startsWith('/') ? src : '/' + src).replace(/\.(png|jpe?g|webp)$/i, '')}>`)   // 不比副檔名：圖片瘦身後新站 src 可能是同名 webp
        .replace(/<p[^>]*>/g, '<p>').replace(/\s+/g, '').trim();
      const gotBlock = html.match(/<div id="ImgAutoResponsive"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '';
      if (norm(block) !== norm(gotBlock)) fail(`${where}: DM block structure differs from archived page\n    old: ${norm(block).slice(0, 160)}\n    new: ${norm(gotBlock).slice(0, 160)}`);
    }
  }
  if (/\/cdn-cgi\/|__cf_email__/.test(html)) fail(`${where}: Cloudflare email obfuscation left in page`);
  if (page.legacy && page.legacy.id === 'faq') {
    const faq = graph.find((n) => n['@type'] === 'FAQPage');
    const onPage = (html.match(/<div class="news-title">/g) || []).length;
    if (!faq) fail(`${where}: FAQPage missing`);
    else if ((faq.mainEntity || []).length !== onPage) fail(`${where}: FAQPage has ${(faq.mainEntity || []).length} questions, page shows ${onPage}`);
  }
  if (page.newsList) {
    // 列表：CollectionPage 指到這一頁的網址；分頁列跟舊站逐字相同；篇數對
    const cp = graph.find((n) => n['@type'] === 'CollectionPage');
    if (!cp || cp.url !== 'https://aquaskyplus.com' + page.url) fail(`${where}: CollectionPage url ${cp?.url}`);
    const items = (html.match(/<div class="row news-item">/g) || []).length;
    const expectItems = Math.min(5, page.newsList.order.length - (page.newsPage - 1) * 5);
    if (items !== expectItems) fail(`${where}: ${items} items, expected ${expectItems}`);
    const archived = archivedPage(page.code, page.path);
    if (!archived) fail(`${where}: archived page not found`);
    else {
      const pager = (s) => (s.match(/<ul class="pagination">([\s\S]*?)<\/ul>/)?.[1] ?? '').replace(/\s+/g, '');
      if (pager(archived) !== pager(html)) fail(`${where}: pagination differs from archived page`);
    }
  }
  if (page.newsArticle) {
    const na = graph.find((n) => ['NewsArticle', 'Article'].includes(n['@type']));
    if (!na || (page.newsArticle.kind === 'news' && !na.datePublished) || na.publisher?.['@id'] !== 'https://aquaskyplus.com/#organization') fail(`${where}: NewsArticle/Article missing or incomplete`);
    if (!html.includes(`id="${page.newsArticle.kind}BackBtn"`)) fail(`${where}: back button missing`);
    if (page.newsArticle.kind === 'videos' && !graph.some((n) => n['@type'] === 'VideoObject')) fail(`${where}: VideoObject missing`);
  }
  if (page.containerTool) {
    // 每個型號一格數量輸入、三種貨櫃、資料與程式都有帶到
    const calc = JSON.parse(readFileSync(join(root, 'src/data/container-calculator.json'), 'utf8'));
    const expectInputs = calc.groups.reduce((a, g) => a + g.models.length, 0);
    const inputs = (html.match(/class="cc-qty"/g) || []).length;
    if (inputs !== expectInputs) fail(`${where}: ${inputs} quantity inputs, expected ${expectInputs}`);
    for (const c of calc.containers) if (!html.includes(`data-key="${c.key}"`)) fail(`${where}: container ${c.key} missing`);
    if (!html.includes('id="container-calc-data"') || !html.includes('/js/container-calculator.js')) fail(`${where}: calculator data/script missing`);
    if (!existsSync(join(dist, 'js/container-calculator.js'))) fail(`${where}: dist/js/container-calculator.js missing`);
    if (!graph.some((n) => n['@type'] === 'WebApplication')) fail(`${where}: WebApplication JSON-LD missing`);
  }
  if (page.legacy?.textSource) {
    // 內文換成客戶新版的照抄頁（目前只有 FAQ 2026-11-26 版）：不跟封存比，改跟翻譯檔比——分類標題、每題題目與答案依序都要在頁面上（比對時去掉所有空白）
    const mainHtml = html.match(/<main id="main">([\s\S]*?)<\/main>/)?.[1] ?? '';
    const flat = decode(mainHtml.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, '');
    const d = loadFaq(page.code);
    const expected = [];
    let n = 0;
    faqMeta.sections.forEach((s, k) => { expected.push(d.headings[k]); for (const it of d.items.slice(n, n + s.count)) expected.push(faqPlain(it.q), faqAnswerPlain(it.a)); n += s.count; });
    let at = 0;
    for (const t of expected) {
      const i = flat.indexOf(t.replace(/\s+/g, ''), at);
      if (i < 0) { fail(`${where}: FAQ text not found in order (${page.legacy.textSource}): ${t.slice(0, 80)}`); break; }
      at = i + 1;
    }
  }
  if (page.legacy?.newPage) {
    if (archivedPage(page.code, page.legacy.path)) fail(`${where}: marked newPage but the archive has this page (compare against the archive instead)`);
    // 新站新增頁（舊站沒有）：封存比不到，改查客戶給的規格字串都在 <main> 純文字裡
    const mainText = (html.match(/<main id="main">([\s\S]*?)<\/main>/)?.[1] ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    for (const t of page.legacy.newPage.mustContain) if (!mainText.includes(t)) fail(`${where}: new page missing required text「${t}」(${page.legacy.newPage.source.slice(0, 40)})`);
  }
  // 新文章（textSource，客戶直接交稿、封存裡沒有）：整個 <main> 改跟原稿比——內文是原稿每一段依序、沒有多出來的字；
  // 內文框外只能是標題帶、h4、日期、標題、返回鈕。
  // 列表含新文章時整個分類的頁都位移一格、封存比不了：改成把「該有的字」依序扣掉——每篇的日期＋標題＋摘要＋more、
  // 右欄、標題帶、兩個 h4——剩下只能是分頁列的頁碼（1…pageCount 都要在）。多一段字、少一篇、分頁列不見都會 fail。
  const isNewArticle = page.newsArticle?.textSource;
  const listHasNew = page.newsList && page.newsList.order.some((s) => newArticleSlugs.has(`${page.newsList.lang}/${page.newsList.category}/${s}`));
  if (isNewArticle || listHasNew) {
    const norm = (s) => decode(s.replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<\/?span[^>]*>/g, '').replace(/<[^>]+>/g, ' ')).replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    const mainHtml = html.match(/<main id="main">([\s\S]*?)<\/main>/)?.[1] ?? '';
    // 依序把 texts 從 rest 扣掉，回傳剩下的字（去空白）；找不到就 fail
    const subtract = (rest, texts, what) => {
      let extra = '';
      for (const t of texts) {
        const n = norm(t);
        const i = rest.indexOf(n);
        if (i < 0) { fail(`${where}: ${what} missing or out of order「${n.slice(0, 50)}」`); continue; }
        extra += rest.slice(0, i) + ' ';
        rest = rest.slice(i + n.length);
      }
      return (extra + rest).replace(/\s+/g, ' ').trim();
    };
    if (isNewArticle) {
      const a = page.newsArticle;
      const dir = join(root, '..', a.textSource);
      const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
      const d = JSON.parse(readFileSync(join(dir, `${page.code}.json`), 'utf8'));
      const l = newsLists.find((x) => x.lang === a.lang && x.category === a.category);
      const bodyRe = /(<div id="ImgAutoResponsive"[^>]*>)([\s\S]*?)(<\/div>)/;
      const extraBody = subtract(norm(mainHtml.match(bodyRe)?.[2] ?? ''), articleTexts(meta, d, page.code), 'new article text');
      if (extraBody) fail(`${where}: new article body has text that is not in the source「${extraBody.slice(0, 80)}」`);
      // 來源標籤與連結之間不能多空白（zh「資料來源：」後直接接連結）
      if (!mainHtml.includes(`${esc(d.sourceLabel)}<a `)) fail(`${where}: source label not directly followed by its link`);
      const extraFrame = subtract(norm(mainHtml.replace(bodyRe, '$1$3')), [a.title, l.titleBand, l.h4Detail, a.dateText, a.title, l.backLabel], 'new article frame text');
      if (extraFrame) fail(`${where}: new article page has unexpected text outside the body「${extraFrame.slice(0, 80)}」`);
    } else {
      const l = page.newsList;
      const texts = [l.titleBand, l.titleBand, l.h4Recent];
      for (const s of l.order.slice((page.newsPage - 1) * 5, page.newsPage * 5)) {
        const a = newsArticles.find((x) => x.lang === l.lang && x.category === l.category && x.slug === s);
        if (!a) { fail(`${where}: list item「${s}」has no article file`); continue; }
        texts.push(a.dateText, a.title, a.excerptHtml, l.moreLabel);
      }
      const afterItems = subtract(norm(mainHtml), texts, 'list text');
      const afterSide = subtract(afterItems, [l.h4Side, ...l.sidebar.flatMap((sb) => [sb.dateText, sb.title])], 'sidebar text');
      // 剩下只能是分頁列（舊站字樣：«Previous 1 2 … N »Next；六語都一樣），一字不差
      const pager = `«Previous ${Array.from({ length: l.pageCount }, (_, i) => i + 1).join(' ')} »Next`;
      const got = afterSide.replace(/&laquo;/g, '«').replace(/&raquo;/g, '»');
      if (got !== pager) fail(`${where}: list page leftover text is not exactly the pagination「${got.slice(0, 80)}」`);
    }
  } else if ((page.legacy && !page.legacy.textSource && !page.legacy.newPage) || page.newsList || page.newsArticle) {
    // 照抄型：<main> 的純文字要跟封存舊頁 </header>…<footer 之間的純文字一字不差
    const archived = archivedPage(page.code, page.legacy ? page.legacy.path : page.path);
    if (!archived) fail(`${where}: archived page not found for text comparison`);
    else {
      // aria-hidden 區塊（舊站聯絡表單的蜜罐欄位）不算內容；新站匯入時已拿掉
      // 舊站產品明細的 <font> 包裝匯入時已拿掉（沒有視覺效果）；比對前兩邊都先去掉，免得標籤變成多一個空格
      const plain = (s) => decode(s.replace(/<\/?font[^>]*>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<div[^>]*aria-hidden="true"[\s\S]*?<\/div>/g, '').replace(/<[^>]+>/g, ' ')).replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
      const decodeCf = (hex) => { const k = parseInt(hex.slice(0, 2), 16); let o = ''; for (let i = 2; i < hex.length; i += 2) o += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ k); return o; };
      const oldBody = archived.slice(archived.indexOf('</header>') + 9, archived.indexOf('<footer'))
        .replace(/<span[^>]*data-cfemail="([0-9a-f]+)"[^>]*>[\s\S]*?<\/span>/g, (_m, h) => decodeCf(h))   // 舊站 CF email 混淆（兩種寫法），比對前先還原
        .replace(/<a[^>]*data-cfemail="([0-9a-f]+)"[^>]*>[\s\S]*?<\/a>/g, (_m, h) => decodeCf(h));
      let oldText = plain(oldBody);
      // 客戶核准的改字（src/data/client-text-edits.json）：先套到舊頁文字上再比；找不到 from 就算清單過期
      for (const e of clientTextEdits.filter((x) => x.pages.includes(where))) {
        for (const r of e.replace) {
          if (!oldText.includes(r.from)) fail(`${where}: client-text-edits.json「${r.from}」not found in archived text (stale entry?)`);
          oldText = oldText.split(r.from).join(r.to);
        }
      }
      const mainHtml = html.match(/<main id="main">([\s\S]*?)<\/main>/)?.[1] ?? '';
      // 補的隱藏 h1 不算（照抄頁：content.h1；新聞列表：標題帶；明細：文章標題）
      const hiddenH1 = page.legacy
        ? (() => { const c = JSON.parse(readFileSync(join(root, `src/content/legacy/${page.legacy.id}/${page.contentLang ?? page.code}.json`), 'utf8')); return c.hasVisibleH1 ? null : c.h1; })()
        : page.newsList ? page.newsList.titleBand : page.newsArticle.title;
      let newText = plain(mainHtml);
      if (hiddenH1) newText = newText.replace(plain(hiddenH1), '').replace(/\s+/g, ' ').trim();
      if (oldText !== newText) {
        let i = 0; while (i < oldText.length && oldText[i] === newText[i]) i++;
        fail(`${where}: body text differs from archived page at char ${i}
    old: …${oldText.slice(Math.max(0, i - 40), i + 80)}
    new: …${newText.slice(Math.max(0, i - 40), i + 80)}`);
      }
    }
  }
  console.log(`✓ ${where}  ${title?.slice(0, 70)}`);
}

// 舊站 CSS 的 url() 圖也要在 dist（文字頁標題帶、about 底圖都靠它；bootstrap 的 glyphicon 字型全站沒用到，不查）
for (const css of ['/css/style.css', '/css/a-hover.css', '/css/series_content.css']) {
  const file = join(dist, css);
  if (!existsSync(file)) { fail(`${css} missing in dist`); continue; }
  const missing = new Set();
  for (const m of readFileSync(file, 'utf8').matchAll(/url\(['"]?([^'")]+)['"]?\)/g)) {
    const u = m[1].split(/[?#]/)[0];
    if (/^(data:|https?:)/.test(u) || !u) continue;
    const p = new URL(u, 'https://x' + css).pathname;   // 相對路徑以 CSS 檔所在目錄解析（../images/x → /images/x，all.min.css → /css/all.min.css）
    if (!existsSync(join(dist, decodeURIComponent(p)))) missing.add(p);
  }
  if (missing.size) fail(`${css} references ${missing.size} missing file(s): ${[...missing].join(', ')}`);
}
const comparedUrls = new Set(PAGES.filter((p) => (p.legacy && !p.legacy.textSource && !p.legacy.newPage) || p.newsList || p.newsArticle).map((p) => p.url));
for (const e of clientTextEdits) for (const u of e.pages) if (!comparedUrls.has(u)) fail(`client-text-edits.json: ${u} is not a text-compared page (typo or stale entry?)`);
if (existsSync(join(dist, 'sitemap-index.xml'))) console.log('✓ sitemap-index.xml');
else fail('sitemap-index.xml missing');

console.log(`\n內部連結指向尚未搬遷的頁（預覽期正常）：${pending.size} 個路徑`);
for (const [p, n] of [...pending].sort()) console.log(`  ${p} (${n})`);
console.log(problems ? `\n${problems} problem(s), stage=${stage}` : `\nOK: ${PAGES.length} pages verified, stage=${stage}`);
process.exit(problems ? 1 : 0);
