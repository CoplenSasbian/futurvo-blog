import { Hono } from 'hono';
import { honoHandler, type AppEnv } from '../http';
import {
  handleHealth,
  handleLinkClicks,
  handleOverview,
  handleSite,
  handleState,
  handleTags,
  handleViews,
  handleVisit,
} from '../handlers/public';

export const publicRoutes = new Hono<AppEnv>();

publicRoutes.all('/health', honoHandler(handleHealth));
publicRoutes.all('/overview', honoHandler(handleOverview));
publicRoutes.all('/state', honoHandler(handleState));
publicRoutes.all('/site', honoHandler(handleSite));
publicRoutes.all('/tags', honoHandler(handleTags));
publicRoutes.all('/views', honoHandler(handleViews));
publicRoutes.all('/visit', honoHandler(handleVisit));
publicRoutes.all('/link-clicks', honoHandler(handleLinkClicks));
