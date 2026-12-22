import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { postFrontmatterSchema } from './lib/core';

const postsBase = process.env.BLOG_CONTENT_DIR
  ? pathToFileURL(path.resolve(process.env.BLOG_CONTENT_DIR)).href
  : '../content/posts';

const posts = defineCollection({
  loader: glob({
    pattern: '*.md',
    base: postsBase,
  }),
  schema: postFrontmatterSchema,
});

export const collections = { posts };
