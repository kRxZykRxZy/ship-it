/** Public application URL router. The opaque per-app token is the capability. */
import { Hono } from 'hono';
import { AppEnv } from '../middleware/auth.js';
export const previewRoutes=new Hono<AppEnv>();
const forward=async(c:any)=>c.get('providers').runtime.proxyPublicRequest(c.req.param('token'),c.req.raw);
previewRoutes.all('/:token',forward);
previewRoutes.all('/:token/*',forward);
