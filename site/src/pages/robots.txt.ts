// robots.txt：正式版開放收錄並指到 sitemap；預覽版整站不給爬（頁面本身也有 noindex）。
import type { APIRoute } from 'astro';
import brand from '../data/brand.json';
import { stage } from '../lib/i18n';

export const GET: APIRoute = () => {
  const body = stage === 'production'
    ? `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${brand.url}/sitemap-index.xml\n`
    : 'User-agent: *\nDisallow: /\n';
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
