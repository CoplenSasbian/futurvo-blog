import { Hono } from 'hono';
import type { AppEnv } from '../http';
import { handleGo } from '../handlers/go';

export const goRoutes = new Hono<AppEnv>();

goRoutes.all('/*', (c) => handleGo(c.req.raw, new URL(c.req.url), c.env));
