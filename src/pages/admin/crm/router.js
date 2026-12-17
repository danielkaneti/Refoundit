// Tiny History-API router for /admin/crm/* (no router dependency, same as the rest of /admin).
import { useEffect, useState } from 'react';

export const CRM_BASE = '/admin/crm';
const NAV_EVENT = 'rf-crm-navigate';

export const isCrmPath = (pathname = window.location.pathname) =>
  pathname === CRM_BASE || pathname.startsWith(`${CRM_BASE}/`);

const UUID_RE = /^[0-9a-f-]{36}$/;

/** '/admin/crm/customers/<id>' → { section: 'customers', id: '<id>' } */
export function parseCrmPath(pathname = window.location.pathname) {
  const rest = isCrmPath(pathname) ? pathname.slice(CRM_BASE.length) : '';
  const [section = '', id = null] = rest.split('/').filter(Boolean);
  return { section: section || 'dashboard', id: id && UUID_RE.test(id) ? id : null };
}

export function navigate(to, { replace = false } = {}) {
  const url = `${CRM_BASE}${to === '/' ? '' : to}`;
  if (window.location.pathname + window.location.search === url) return;
  window.history[replace ? 'replaceState' : 'pushState']({}, '', url);
  window.dispatchEvent(new Event(NAV_EVENT));
  window.scrollTo({ top: 0 });
}

/** Re-renders on CRM navigation and on browser back / forward. */
export function useCrmRoute() {
  const [route, setRoute] = useState(() => parseCrmPath());
  useEffect(() => {
    const update = () => setRoute(parseCrmPath());
    window.addEventListener('popstate', update);
    window.addEventListener(NAV_EVENT, update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener(NAV_EVENT, update);
    };
  }, []);
  return route;
}

export const paths = {
  dashboard: () => '/',
  customers: () => '/customers',
  customer: (id) => `/customers/${id}`,
  leads: () => '/leads',
  lead: (id) => `/leads/${id}`,
  cases: () => '/cases',
  case: (id) => `/cases/${id}`,
  tasks: () => '/tasks',
  documents: () => '/documents',
  payments: () => '/payments',
  reports: () => '/reports',
  settings: () => '/settings',
};
