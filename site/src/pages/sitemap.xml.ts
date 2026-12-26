import type { APIRoute } from 'astro';
import { articleUrl, sortByDateDesc } from '../lib/core';
import { loadPublishedPosts } from '../lib/posts';
import { getBuildSiteInfo } from '../lib/site-info';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export const GET: APIRoute = async () => {
  const siteInfo = await getBuildSiteInfo();
  const baseUrl = siteInfo.url || 'https://example.invalid';
  const posts = sortByDateDesc(await loadPublishedPosts());
  const entries = [
    { path: '/', lastmod: undefined as string | undefined },
    { path: '/archive.html', lastmod: undefined as string | undefined },
    { path: '/tags.html', lastmod: undefined as string | undefined },
    { path: '/about.html', lastmod: undefined as string | undefined },
    ...posts.map((post) => ({
      path: articleUrl(post.slug),
      lastmod: post.dateLabel as string | undefined,
    })),
  ];
  const urls = entries
    .map((entry) => {
      const loc = new URL(entry.path, baseUrl).href;
      const lastmod = entry.lastmod ? `\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>` : '';
      return `  <url>\n    <loc>${escapeXml(loc)}</loc>${lastmod}\n  </url>`;
    })
    .join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
    },
  });
};
