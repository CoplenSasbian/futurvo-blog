import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { postFrontmatterSchema } from './lib/core';

const postsDir = process.env.BLOG_CONTENT_DIR
  ? path.resolve(process.env.BLOG_CONTENT_DIR)
  : path.resolve(process.cwd(), '../content/posts');
const draftsDir = process.env.BLOG_DRAFTS_DIR
  ? path.resolve(process.env.BLOG_DRAFTS_DIR)
  : path.resolve(postsDir, '../drafts');

const posts = defineCollection({
  loader: glob({
    pattern: '*.md',
    base: pathToFileURL(postsDir).href,
  }),
  schema: postFrontmatterSchema,
});

const drafts = defineCollection({
  loader: glob({
    pattern: '*.md',
    base: pathToFileURL(draftsDir).href,
  }),
  schema: postFrontmatterSchema,
});

export const collections = { posts, drafts };
