// Minimal method + path router for the CRM API (one catch-all Pages Function).
import { error, json, readJson } from '../http.js';
import { createDb, HttpError } from './db.js';

export function createRouter() {
  const routes = [];

  const add = (method, pattern, handler) => {
    const names = [];
    const source = pattern
      .split('/')
      .map((part) => {
        if (part.startsWith(':')) {
          names.push(part.slice(1));
          return '([^/]+)';
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('/');
    routes.push({ method, regex: new RegExp(`^${source}$`), names, handler });
  };

  return {
    get: (p, h) => add('GET', p, h),
    post: (p, h) => add('POST', p, h),
    patch: (p, h) => add('PATCH', p, h),
    put: (p, h) => add('PUT', p, h),
    delete: (p, h) => add('DELETE', p, h),
    match(method, path) {
      let pathMatched = false;
      for (const route of routes) {
        const m = route.regex.exec(path);
        if (!m) continue;
        pathMatched = true;
        if (route.method !== method) continue;
        const params = Object.fromEntries(route.names.map((name, i) => [name, decodeURIComponent(m[i + 1])]));
        return { handler: route.handler, params };
      }
      return { handler: null, pathMatched };
    },
  };
}

/** Builds the per-request context handed to every handler. */
export function createContext({ request, env, waitUntil }, params, path) {
  const url = new URL(request.url);
  let bodyPromise;
  return {
    request,
    env,
    params,
    path,
    query: url.searchParams,
    db: createDb(env.CRM_DB),
    ip: request.headers.get('CF-Connecting-IP') || '',
    waitUntil: waitUntil ?? (() => {}),
    body(maxBytes = 200_000) {
      bodyPromise ??= readJson(request, maxBytes).then((b) => {
        if (!b || typeof b !== 'object') throw new HttpError('בקשה לא תקינה');
        return b;
      });
      return bodyPromise;
    },
  };
}

export async function dispatch(router, context, basePath) {
  const { request } = context;
  const url = new URL(request.url);
  const path = url.pathname.slice(basePath.length).replace(/^\/+|\/+$/g, '');
  const { handler, params, pathMatched } = router.match(request.method, path);
  if (!handler) return error(pathMatched ? 'שיטה לא נתמכת' : 'הנתיב לא נמצא', pathMatched ? 405 : 404);

  const ctx = createContext(context, params, path);
  try {
    const result = await handler(ctx);
    return result instanceof Response ? result : json(result ?? { ok: true });
  } catch (err) {
    if (err instanceof HttpError) {
      return json({ error: err.message, ...(err.data && { details: err.data }) }, err.status);
    }
    // Log the error class/message only — never request bodies or customer data.
    console.error(`CRM ${request.method} /${path} failed:`, err?.name, err?.message);
    return error('אירעה שגיאה בשרת. הפעולה לא הושלמה', 500);
  }
}
