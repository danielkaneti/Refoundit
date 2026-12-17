// react-query hooks for the CRM API (/api/admin/crm/*). Reuses the admin client, so
// every call carries the session cookie + CSRF header and 401s bring back the login.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminRequest } from '../api/client';

const BASE = 'admin/crm/';
export const CRM_KEY = ['admin', 'crm'];

function withQuery(path, params) {
  if (!params) return path;
  const search = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
  ).toString();
  return search ? `${path}?${search}` : path;
}

export const crmApi = {
  get: (path, params) => adminRequest(BASE + withQuery(path, params)),
  post: (path, json = {}) => adminRequest(BASE + path, { method: 'POST', json }),
  patch: (path, json) => adminRequest(BASE + path, { method: 'PATCH', json }),
  put: (path, json) => adminRequest(BASE + path, { method: 'PUT', json }),
  del: (path) => adminRequest(BASE + path, { method: 'DELETE' }),
  upload: (path, formData) => adminRequest(BASE + path, { method: 'POST', formData }),
  blob: (path, params) => adminRequest(BASE + withQuery(path, params), { responseType: 'blob' }),
};

/** GET with caching keyed by path + params. Pass path = null to disable. */
export function useCrm(path, params, options = {}) {
  return useQuery({
    queryKey: [...CRM_KEY, path, params ?? {}],
    queryFn: () => crmApi.get(path, params),
    enabled: Boolean(path),
    staleTime: 0,
    refetchOnWindowFocus: true,
    ...options,
  });
}

/** Any successful CRM write refreshes all CRM data (single user, small volume: simple and always consistent). */
export function useCrmMutation(mutationFn, options = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    ...options,
    onSuccess: async (data, variables, context) => {
      await queryClient.invalidateQueries({ queryKey: CRM_KEY });
      options.onSuccess?.(data, variables, context);
    },
  });
}

export const useCrmConfig = () => useCrm('config', null, { staleTime: 60_000 });

/** Downloads a server file (CSV / document) through the authenticated API. */
export async function openCrmFile(path, params, { download = false, fileName } = {}) {
  const blob = await crmApi.blob(path, params);
  const url = URL.createObjectURL(blob);
  if (download) {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName ?? 'export.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } else {
    window.open(url, '_blank', 'noopener');
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
