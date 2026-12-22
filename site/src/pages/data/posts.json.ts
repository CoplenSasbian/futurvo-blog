import type { APIRoute } from 'astro';
import { siteConfig } from '../../config';
import { buildManifest } from '../../lib/core';
import { loadPublishedPosts } from '../../lib/posts';

export const GET: APIRoute = async () => {
  const posts = await loadPublishedPosts();
  const manifest = buildManifest(
    posts,
    {
      title: siteConfig.title,
      description: siteConfig.description,
      url: siteConfig.url,
      apiBase: siteConfig.apiBase,
      hotLimit: siteConfig.hotLimit,
    },
    new Date().toISOString(),
  );
  return new Response(JSON.stringify(manifest, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
};
