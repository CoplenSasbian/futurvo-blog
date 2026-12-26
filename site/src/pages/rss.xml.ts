import type { APIRoute } from 'astro';
import { articleUrl, sortLatest } from '../lib/core';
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
  const posts = sortLatest(await loadPublishedPosts());
  const items = posts
    .map((post) => {
      const url = new URL(articleUrl(post.slug), baseUrl).href;
      const categories = post.tags
        .map((tag) => `      <category>${escapeXml(tag)}</category>`)
        .join('\n');
      return [
        '    <item>',
        `      <title>${escapeXml(post.title)}</title>`,
        `      <link>${escapeXml(url)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(url)}</guid>`,
        `      <pubDate>${new Date(post.dateMs).toUTCString()}</pubDate>`,
        `      <description>${escapeXml(post.summary)}</description>`,
        categories,
        '    </item>',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(siteInfo.title)}</title>
    <link>${escapeXml(baseUrl)}/</link>
    <description>${escapeXml(siteInfo.description)}</description>
    <language>zh-cn</language>
    <atom:link href="${escapeXml(baseUrl)}/rss.xml" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
    },
  });
};
