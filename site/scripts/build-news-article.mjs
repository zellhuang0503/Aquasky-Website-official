// 新文章（客戶直接交稿、舊站沒有）：把 ../translation/<資料夾>/ 的六語原稿套成新聞明細檔，並把 slug 加到各語系列表最前面。
// 舊站已在 2026-12-03 下線，新文章不再從舊站匯入（import-news.mjs 只管封存裡有的文章）。
// 原稿資料夾：meta.json（slug、日期、圖、表格數字、各語系 status）＋ <lang>.json（title、description、lead、blocks、table、links）。
//   blocks：["p",文字]、["h2",文字]、["fig",圖代號,圖說,(來源連結代號,來源文字)]、["tableTitle",文字]、["table"]、["links"]
//   sourceLabel 自己帶結尾空白（en "Source: "、zh "資料來源："），腳本不補。
// 產出：src/content/news/<lang>/<CAT>/<slug>.json（textSource 指回原稿資料夾，verify 改成跟原稿比，不跟封存比）
//       src/data/news/<lang>-<CAT>.json 的 order 最前面加 slug、pageCount 重算
// 可重跑：改了原稿就再跑一次。用法（site/）：node scripts/build-news-article.mjs news-2026-12-06-epa-watersense
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://aquaskyplus.com';
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
/** meta description 上限：中文 80 字，其餘 155 字（同 2026-11-26 縮短 meta 的標準） */
const descMax = (lang) => (lang === 'zh' ? 80 : 155);
/** 阿拉伯文（RTL）段落裡的「90°C (194°F)」「7–10 PSI」這類左到右片段包起來，不然括號和單位會被甩到另一邊 */
const ltrRuns = (html, lang) => (lang === 'ar' ? html.replace(/(\d+°C \(\d+°F\)|\d+[–-]\d+ PSI|\d+ PSI)/g, '<span dir="ltr">$1</span>') : html);

/** 原稿裡會出現在內文（#ImgAutoResponsive）的每一段純文字，依頁面順序（verify 用它確認沒有漏段、也沒有多出來的字） */
export function articleTexts(meta, d, lang) {
  const out = [d.lead];
  for (const b of d.blocks) {
    if (b[0] === 'p' || b[0] === 'h2' || b[0] === 'tableTitle') out.push(b[1]);
    else if (b[0] === 'fig') { out.push(b[2]); if (b[4]) out.push(d.sourceLabel.trim(), b[4]); }
    else if (b[0] === 'table') {
      out.push(...d.table.head);
      for (const r of meta.tableRows) out.push(...r.map((c, i) => (i === 2 ? d.table[c] : c)));
    } else if (b[0] === 'links') out.push(d.links.website, d.links.websiteUrl, d.links.product, `${SITE}/${lang}/RO-PLUS`, d.links.sales, meta.links.email);
    else throw new Error(`unknown block ${b[0]}`);
  }
  return out;
}

function bodyHtml(meta, d, lang) {
  const img = (key) => { const v = meta.images[key]; if (!v) throw new Error(`unknown image ${key}`); return typeof v === 'string' ? v : (v[lang] ?? v.default); };
  const parts = [
    `<p>${ltrRuns(esc(d.lead), lang)}</p>`,
    `<p><img class="img-responsive" src="${meta.cover}" alt="${esc(d.title)}" /></p>`,
  ];
  for (const b of d.blocks) {
    if (b[0] === 'p') parts.push(`<p>${ltrRuns(esc(b[1]), lang)}</p>`);
    else if (b[0] === 'h2') parts.push(`<h2>${esc(b[1])}</h2>`);
    else if (b[0] === 'tableTitle') parts.push(`<p><strong>${esc(b[1])}</strong></p>`);
    else if (b[0] === 'fig') {
      const [, key, cap, linkKey, linkText] = b;
      if (linkKey && !meta.links[linkKey]) throw new Error(`unknown link ${linkKey}`);
      const source = linkKey ? `<br />${esc(d.sourceLabel)}<a href="${meta.links[linkKey]}">${esc(linkText)}</a>` : '';
      // 原圖很大但客戶稿裡排得小的圖（WaterSense 標章）：限制最大寬度
      const max = meta.imageMaxWidth?.[key];
      parts.push(`<p><img class="img-responsive" src="${img(key)}" alt="${esc(cap)}"${max ? ` style="max-width:${max}px"` : ''} /></p>`, `<p><strong>${esc(cap)}</strong>${source}</p>`);
    } else if (b[0] === 'table') {
      // 型號與接頭尺寸（1/4" NPT）固定左到右，阿拉伯文頁才不會變成「NPT "1/4」
      const cell = (c, i) => `<td${i === 0 || i === 5 ? ' dir="ltr"' : ''}>${esc(i === 2 ? d.table[c] : c)}</td>`;
      const head = d.table.head.map((h) => `<th>${esc(h)}</th>`).join('');
      const rows = meta.tableRows.map((r) => `\t\t<tr>${r.map(cell).join('')}</tr>`).join('\n');
      parts.push(`<table class="news-spec-table">\n\t<thead>\n\t\t<tr>${head}</tr>\n\t</thead>\n\t<tbody>\n${rows}\n\t</tbody>\n</table>`);
    } else if (b[0] === 'links') {
      const product = `${SITE}/${lang}/RO-PLUS`;
      // 連結去掉語系首頁結尾的斜線（/zh/ 會多一次轉址），顯示文字照原稿；網址與信箱固定左到右
      const home = d.links.websiteUrl.replace(/(\/[a-z]{2})\/$/, '$1');
      parts.push(
        `<p><strong>${esc(d.links.website)}</strong> <a dir="ltr" href="${home}">${d.links.websiteUrl}</a><br />`
        + `<strong>${esc(d.links.product)}</strong> <a dir="ltr" href="${product}">${product}</a><br />`
        + `<strong>${esc(d.links.sales)}</strong> <a dir="ltr" href="mailto:${meta.links.email}">${meta.links.email}</a></p>`,
      );
    } else throw new Error(`unknown block ${b[0]}`);
  }
  return parts.join('\n\n');
}

function main() {
  const dirName = process.argv[2];
  if (!dirName) throw new Error('用法：node scripts/build-news-article.mjs <translation 底下的資料夾名>');
  const srcDir = resolve(root, '../translation', dirName);
  const meta = readJson(resolve(srcDir, 'meta.json'));
  // 先全部讀進來檢查，都過了才寫檔
  const sources = Object.entries(meta.slugs).map(([lang, slug]) => {
    const d = readJson(resolve(srcDir, `${lang}.json`));
    if (d.description.length > descMax(lang)) throw new Error(`${lang}: description ${d.description.length} 字，超過 ${descMax(lang)}`);
    return { lang, slug, d };
  });
  for (const { lang, slug, d } of sources) {
    const title = d.title + d.titleSuffix;
    const path = `/news-detail/${meta.category}/${slug}`;
    const url = `${SITE}/${lang}${path}`;
    const imgs = Object.values(meta.images).map((v) => (typeof v === 'string' ? v : (v[lang] ?? v.default)));
    const article = {
      _note: `新文章（${meta.source}）。改字改 ../translation/${dirName}/${lang}.json，再跑 node scripts/build-news-article.mjs ${dirName}；不要直接改 bodyHtml。`,
      kind: 'news',
      lang,
      category: meta.category,
      slug,
      path,
      status: meta.status[lang],
      textSource: `translation/${dirName}`,
      dateText: meta.dateText,
      datePublished: meta.datePublished,
      title,
      cover: meta.cover,
      excerptHtml: `<p>${esc(d.lead)}</p>`,
      seo: { title, description: d.description },
      legacyJsonLd: [{
        '@type': 'NewsArticle',
        '@id': `${url}#article`,
        mainEntityOfPage: { '@type': 'WebPage', '@id': url },
        headline: title,
        image: SITE + meta.cover,
        description: d.description,
        author: { '@type': 'Organization', name: 'Aquasky', url: `${SITE}/` },
        datePublished: meta.datePublished,
      }],
      bodyHtml: bodyHtml(meta, d, lang),
      assets: [meta.cover, ...imgs],
    };
    writeFileSync(resolve(root, `src/content/news/${lang}/${meta.category}/${slug}.json`), JSON.stringify(article, null, 2) + '\n');
    const listFile = resolve(root, `src/data/news/${lang}-${meta.category}.json`);
    const list = readJson(listFile);
    if (!list.order.includes(slug)) list.order.unshift(slug);
    list.pageCount = Math.ceil(list.order.length / list.perPage);
    writeFileSync(listFile, JSON.stringify(list, null, 2) + '\n');
    console.log(`${lang}: ${slug}（列表 ${list.order.length} 篇、${list.pageCount} 頁；description ${d.description.length} 字）`);
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
