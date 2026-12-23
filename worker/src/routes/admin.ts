import { Hono } from 'hono';
import { honoHandler, type AppEnv } from '../http';
import {
  handleAdminLinkDelete,
  handleAdminLinks,
  handleAdminLinkStatus,
  handleAdminLogin,
  handleAdminLogout,
  handleAdminLogs,
  handleAdminSite,
  handleAdminStats,
  handleAdminVisitors,
} from '../handlers/admin';

export const adminRoutes = new Hono<AppEnv>();

adminRoutes.all('/login', honoHandler(handleAdminLogin));
adminRoutes.all('/logout', honoHandler(handleAdminLogout));
adminRoutes.all('/logs', honoHandler(handleAdminLogs));
adminRoutes.all('/site', honoHandler(handleAdminSite));
adminRoutes.all('/stats', honoHandler(handleAdminStats));
adminRoutes.all('/visitors', honoHandler(handleAdminVisitors));
adminRoutes.all('/links', honoHandler(handleAdminLinks));
adminRoutes.all('/links/:key/status', honoHandler(handleAdminLinkStatus));
adminRoutes.all('/links/:key', honoHandler(handleAdminLinkDelete));
