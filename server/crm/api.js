// Assembles every CRM route. Mounted at /api/admin/crm/* (see functions/api/admin/crm/[[path]].js),
// so the existing admin middleware (session + CSRF header) protects all of it.
import { createRouter, dispatch } from './router.js';
import { register as cases } from './routes/cases.js';
import { register as communications } from './routes/communications.js';
import { register as customers } from './routes/customers.js';
import { register as documents } from './routes/documents.js';
import { register as leads } from './routes/leads.js';
import { register as payments } from './routes/payments.js';
import { register as reports } from './routes/reports.js';
import { register as settings } from './routes/settings.js';
import { register as tasks } from './routes/tasks.js';

export const CRM_BASE_PATH = '/api/admin/crm';

const router = createRouter();
for (const register of [customers, leads, cases, tasks, documents, payments, communications, settings, reports]) {
  register(router);
}

export const handleCrmRequest = (context) => dispatch(router, context, CRM_BASE_PATH);
