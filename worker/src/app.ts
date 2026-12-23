import { Hono } from 'hono';
import { DEFAULT_ALLOWED_ORIGINS } from './constants';
import { apiError, preflightResponse, type AppEnv } from './http';
import { parseAllowedOrigins } from './validation';
import { publicRoutes } from './routes/public';
import { adminRoutes } from './routes/admin';
import { goRoutes } from './routes/go';
import { goServerErrorResponse } from './handlers/go';

const app = new Hono<AppEnv>();

// /api/* 统一做来源校验与 CORS 预检
app.use('/api/*', async (c, next) => {
  const configuredOrigins = parseAllowedOrigins(c.env.ALLOWED_ORIGINS);
  const allowedOrigins = configuredOrigins.length > 0 ? configuredOrigins : DEFAULT_ALLOWED_ORIGINS;
  const origin = c.req.header('Origin') ?? null;
  const originAllowed = origin === null || allowedOrigins.includes(origin);
  if (!originAllowed) return apiError('ORIGIN_NOT_ALLOWED', 403, null, false);
  if (c.req.method === 'OPTIONS') return preflightResponse(origin);
  c.set('origin', origin);
  c.set('originAllowed', originAllowed);
  await next();
});

app.route('/api/v1', publicRoutes);
app.route('/api/v1/admin', adminRoutes);
app.route('/go', goRoutes);

app.notFound((c) => {
  const method = c.req.method.toUpperCase();
  const path = new URL(c.req.url).pathname;
  if (!path.startsWith('/api/') && !['GET', 'POST', 'OPTIONS'].includes(method)) {
    return apiError('METHOD_NOT_ALLOWED', 405, null, false, { Allow: 'GET, POST, OPTIONS' });
  }
  return apiError('NOT_FOUND', 404, null, false);
});

app.onError((_error, c) => {
  const path = new URL(c.req.url).pathname;
  if (path.startsWith('/go/')) return goServerErrorResponse();
  return apiError('INTERNAL_ERROR', 500, null, false);
});

export default app;
