import { error } from '../../../../server/http';

// Runs after the admin middleware (auth + CSRF). Fails clearly if D1 isn't bound yet.
export async function onRequest({ env, next }) {
  if (!env.CRM_DB) return error('מסד הנתונים CRM_DB (D1) אינו מחובר. ראו docs/crm.md', 500);
  return next();
}
