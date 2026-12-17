// CRM tests: pure business logic + end-to-end API flows against the real migrations.
// D1 is emulated with Node's built-in SQLite (node:sqlite), R2 with an in-memory map.
// Run: npm run test:crm
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { matchesConditions, parseRule } from '../shared/crm/automation.js';
import {
  addDays,
  formatDate,
  formatILS,
  isValidDateKey,
  isValidIsraeliId,
  israelDayStartIso,
  normalizePhone,
  parseShekels,
  whatsAppLink,
} from '../shared/crm/format.js';
import { checkConfirmationAmount, summarizePayment } from '../shared/crm/payments.js';
import { renderTemplate, toCsv } from '../shared/crm/templates.js';
import { customerSpec, validate } from '../shared/crm/validate.js';
import { handleCrmRequest } from '../server/crm/api.js';

// ---------------------------------------------------------------- pure logic

test('money: shekel parsing and ILS formatting', () => {
  assert.equal(parseShekels('1,200'), 120000);
  assert.equal(parseShekels('99.9'), 9990);
  assert.equal(parseShekels('₪ 500.25'), 50025);
  assert.equal(parseShekels('0'), null);
  assert.equal(parseShekels('-5'), null);
  assert.equal(parseShekels('1.234'), null);
  assert.equal(parseShekels('abc'), null);
  assert.match(formatILS(120000), /1,200/);
  assert.match(formatILS(120000), /₪/);
});

test('dates: Israeli format, calendar math, DST-aware day start', () => {
  assert.equal(formatDate('2026-03-05'), '05/03/2026');
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(isValidDateKey('2026-02-30'), false);
  assert.equal(isValidDateKey('2026-02-28'), true);
  assert.equal(israelDayStartIso('2026-01-15'), '2026-01-14T22:00:00.000Z'); // winter UTC+2
  assert.equal(israelDayStartIso('2026-07-15'), '2026-07-14T21:00:00.000Z'); // summer UTC+3
});

test('phone + wa.me links', () => {
  assert.equal(normalizePhone('054-123-4567'), '972541234567');
  assert.equal(normalizePhone('+972 54 1234567'), '972541234567');
  assert.equal(normalizePhone('00972541234567'), '972541234567');
  assert.equal(normalizePhone('+9720541234567'), '972541234567');
  assert.equal(normalizePhone('12'), '');
  assert.equal(whatsAppLink('0541234567', 'שלום'), `https://wa.me/972541234567?text=${encodeURIComponent('שלום')}`);
  assert.equal(whatsAppLink('', 'x'), '');
});

test('Israeli ID check digit', () => {
  assert.equal(isValidIsraeliId('000000018'), true);
  assert.equal(isValidIsraeliId('123456782'), true);
  assert.equal(isValidIsraeliId('123456789'), false);
});

test('payments: partial / full / cancelled and confirmation guard', () => {
  const req = { amount_agorot: 120000 };
  assert.deepEqual(summarizePayment(req, []), { requested: 120000, paid: 0, remaining: 120000, status: 'open' });
  assert.equal(summarizePayment(req, [{ amount_agorot: 50000 }]).status, 'partial');
  const full = summarizePayment(req, [{ amount_agorot: 50000 }, { amount_agorot: 70000 }]);
  assert.equal(full.status, 'paid');
  assert.equal(full.remaining, 0);
  assert.equal(summarizePayment({ ...req, status: 'cancelled' }, []).status, 'cancelled');
  const partial = summarizePayment(req, [{ amount_agorot: 50000 }]);
  assert.match(checkConfirmationAmount(partial, 80000), /גבוה מהיתרה/);
  assert.equal(checkConfirmationAmount(partial, 70000), null);
  assert.match(checkConfirmationAmount(full, 100), /כבר שולמה/);
});

test('templates render placeholders and report missing ones', () => {
  const { text, missing } = renderTemplate('שלום {{first_name}}, חסר: {{missing_documents}} {{amount}}', {
    first_name: 'דנה',
    missing_documents: '• 106',
  });
  assert.equal(text, 'שלום דנה, חסר: • 106');
  assert.deepEqual(missing, ['amount']);
});

test('CSV export has BOM, escapes quotes and neutralises formulas', () => {
  const csv = toCsv([{ a: '=HYPERLINK("x")', b: 'שלום, עולם' }], [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }]);
  assert.ok(csv.startsWith('﻿'));
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
  assert.match(csv, /"שלום, עולם"/);
});

test('validation: only last 4 ID digits accepted, emails and phones checked', () => {
  assert.ok(validate(customerSpec, { full_name: 'א', id_last4: '123456789' }).errors.id_last4);
  assert.equal(validate(customerSpec, { full_name: 'א', id_last4: '6789' }).errors, null);
  assert.ok(validate(customerSpec, { full_name: 'א', email: 'not-an-email' }).errors.email);
  assert.ok(validate(customerSpec, { full_name: '' }).errors.full_name);
  assert.equal(validate(customerSpec, { full_name: '  דנה\u0000 ' }).value.full_name, 'דנה');
});

test('automation: conditions and rule validation', () => {
  assert.equal(matchesConditions([{ field: 'status', op: 'eq', value: 'submitted' }], { status: 'submitted' }), true);
  assert.equal(matchesConditions([{ field: 'status', op: 'in', value: 'a, b' }], { status: 'b' }), true);
  assert.equal(matchesConditions([{ field: 'status', op: 'neq', value: 'a' }], { status: 'a' }), false);
  assert.ok(parseRule({ name: 'x', trigger: 'case.created', actions: [{ type: 'issue_receipt' }] }).error);
  assert.ok(parseRule({ name: 'x', trigger: 'case.created', actions: [{ type: 'create_task', title: '' }] }).error);
  const ok = parseRule({ name: 'x', trigger: 'case.created', actions: [{ type: 'create_task', title: 'T', due_in_days: 2 }] });
  assert.equal(ok.value.actions[0].due_in_days, 2);
});

// ---------------------------------------------------------------- D1 / R2 emulation

function createD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  for (const file of readdirSync(new URL('../migrations/', import.meta.url)).sort()) {
    sqlite.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  }
  const bound = (sql, params) => {
    const statement = sqlite.prepare(sql);
    return {
      all: async () => ({ results: statement.all(...params) }),
      first: async () => statement.get(...params) ?? null,
      run: async () => ({ meta: { changes: Number(statement.run(...params).changes) } }),
      _runSync: () => ({ meta: { changes: Number(statement.run(...params).changes) } }),
    };
  };
  return {
    sqlite,
    prepare: (sql) => ({ bind: (...params) => bound(sql, params) }),
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map((s) => s._runSync());
        sqlite.exec('COMMIT');
        return results;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

function createR2() {
  const objects = new Map();
  return {
    objects,
    async put(key, value, options) {
      const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value);
      objects.set(key, { bytes, contentType: options?.httpMetadata?.contentType });
    },
    async get(key) {
      const o = objects.get(key);
      if (!o) return null;
      return {
        body: o.bytes,
        etag: 'x',
        json: async () => JSON.parse(new TextDecoder().decode(o.bytes)),
        arrayBuffer: async () => o.bytes.buffer,
      };
    },
    async delete(keys) {
      for (const k of [].concat(keys)) objects.delete(k);
    },
    async list({ prefix }) {
      return { objects: [...objects.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false };
    },
  };
}

function setup(envOverrides = {}) {
  const env = { CRM_DB: createD1(), DOCS_BUCKET: createR2(), RECEIPT_PROVIDER: 'mock', ...envOverrides };
  const call = async (method, path, body, { form } = {}) => {
    const init = { method, headers: { 'X-RF-Admin': '1' } };
    if (form) init.body = form;
    else if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers['Content-Type'] = 'application/json';
    }
    const response = await handleCrmRequest({ request: new Request(`http://localhost/api/admin/crm/${path}`, init), env });
    const type = response.headers.get('Content-Type') ?? '';
    const data = type.includes('json') ? await response.json() : await response.text();
    return { status: response.status, data, headers: response.headers };
  };
  return { env, call };
}

const PDF = new TextEncoder().encode('%PDF-1.4\n%test\n');
const pdfForm = () => {
  const form = new FormData();
  form.append('file', new Blob([PDF], { type: 'application/pdf' }), 'form106.pdf');
  return form;
};

const silenceConsole = () => {
  const original = console.error;
  console.error = () => {};
  return () => (console.error = original);
};

// ---------------------------------------------------------------- API flows

test('customers: create, duplicate detection, profile', async () => {
  const { call } = setup();
  const created = await call('POST', 'customers', { full_name: 'דנה כהן', phone: '054-1234567', email: 'dana@example.com', id_last4: '1234' });
  assert.equal(created.status, 201);
  assert.equal(created.data.phone_norm, '972541234567');

  const dup = await call('POST', 'customers', { full_name: 'דנה', phone: '+972541234567' });
  assert.equal(dup.status, 409);
  assert.equal(dup.data.details.duplicate.id, created.data.id);

  const forced = await call('POST', 'customers', { full_name: 'דנה ב', phone: '0541234567', force: true });
  assert.equal(forced.status, 201);

  const bad = await call('POST', 'customers', { full_name: 'x', id_last4: '123456789' });
  assert.equal(bad.status, 400);
  assert.ok(bad.data.details.fields.id_last4);

  const profile = await call('GET', `customers/${created.data.id}`);
  assert.equal(profile.status, 200);
  assert.equal(profile.data.customer.full_name, 'דנה כהן');
  assert.equal(profile.data.timeline[0].type, 'customer.created');

  const search = await call('GET', 'search?q=054123');
  assert.equal(search.data.customers.length, 2);
});

test('case workflow: checklist, automatic tasks, all docs approved → review', async () => {
  const { call, env } = setup();
  const customer = (await call('POST', 'customers', { full_name: 'יוסי לוי', phone: '0521112233', email: 'y@example.com' })).data;
  const config = (await call('GET', 'config')).data;
  const type = config.caseTypes.find((t) => t.key === 'tax_refund_employee');

  const created = await call('POST', 'cases', { customer_id: customer.id, case_type_id: type.id, tax_year: 2024 });
  assert.equal(created.status, 201);
  const caseId = created.data.id;

  let detail = (await call('GET', `cases/${caseId}`)).data;
  assert.equal(detail.case.status, 'waiting_docs', 'automation moved the new case to waiting_docs');
  assert.equal(detail.documents.length, 6, 'checklist created from the case type');
  const titles = detail.tasks.map((t) => t.title).sort();
  assert.deepEqual(titles, ['איסוף מסמכים מהלקוח', 'מעקב: מסמכים חסרים מהלקוח'].sort());

  // Moving away and back does not duplicate the follow-up task (same transition = same event).
  await call('POST', `cases/${caseId}/status`, { status: 'new' });
  await call('POST', `cases/${caseId}/status`, { status: 'waiting_docs' });
  detail = (await call('GET', `cases/${caseId}`)).data;
  assert.equal(detail.tasks.filter((t) => t.title.startsWith('מעקב')).length, 1);

  // Upload + approve every required document.
  const required = detail.documents.filter((d) => d.required);
  for (const doc of required) {
    const upload = await call('POST', `documents/${doc.id}/file`, undefined, { form: pdfForm() });
    assert.equal(upload.status, 200, JSON.stringify(upload.data));
    assert.equal(upload.data.status, 'uploaded');
  }
  assert.equal([...env.DOCS_BUCKET.objects.keys()].filter((k) => k.startsWith('crm/docs/')).length, required.length);
  for (const doc of required) {
    const review = await call('POST', `documents/${doc.id}/review`, { status: 'approved' });
    assert.equal(review.status, 200);
  }
  detail = (await call('GET', `cases/${caseId}`)).data;
  assert.equal(detail.case.status, 'under_review');
  assert.ok(detail.tasks.some((t) => t.title === 'בדיקה מקצועית של התיק'));
  const notifications = (await call('GET', 'notifications')).data;
  assert.match(notifications[0].message, /יוסי לוי/);

  // Re-approving doesn't fire the rule again.
  await call('POST', `documents/${required[0].id}/review`, { status: 'approved' });
  detail = (await call('GET', `cases/${caseId}`)).data;
  assert.equal(detail.tasks.filter((t) => t.title === 'בדיקה מקצועית של התיק').length, 1);

  // Downloads are served only via the API, sandboxed.
  const file = await call('GET', `documents/${required[0].id}/file`);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('Content-Type'), 'application/pdf');
  assert.match(file.headers.get('Content-Security-Policy'), /sandbox/);

  // Wrong file types are rejected by magic bytes, not by name.
  const fake = new FormData();
  fake.append('file', new Blob(['<script>alert(1)</script>'], { type: 'application/pdf' }), 'x.pdf');
  assert.equal((await call('POST', `documents/${required[0].id}/file`, undefined, { form: fake })).status, 400);
});

test('payments: partial payments, receipts, overpay guard, no duplicates', async () => {
  const { call } = setup();
  const customer = (await call('POST', 'customers', { full_name: 'רונית', phone: '0501234567', email: 'r@example.com' })).data;
  const request = await call('POST', 'payment-requests', {
    customer_id: customer.id, amount: '1200', description: 'שכר טרחה', request_date: '2026-12-01',
  });
  assert.equal(request.status, 201);
  assert.equal(request.data.status, 'open');
  const id = request.data.id;

  assert.equal((await call('POST', `payment-requests/${id}/confirm`, { amount: '500', paid_date: '2026-12-02', method: 'bit' })).status, 400,
    'explicit confirmation is required');

  const first = await call('POST', `payment-requests/${id}/confirm`, { amount: '500', paid_date: '2026-12-02', method: 'bit', confirm: true });
  assert.equal(first.status, 200);
  assert.equal(first.data.request.status, 'partial');
  assert.equal(first.data.request.remaining, 70000);
  assert.equal(first.data.receipt.status, 'issued');
  assert.match(first.data.receipt.receipt_number, /^MOCK-\d{6}$/);
  assert.equal(first.data.receipt.is_mock, 1);
  assert.equal(first.data.receipt.email_status, 'sent');

  const reminder = await call('POST', 'messages/preview', {
    customer_id: customer.id, payment_request_id: id, template_id: '6f1d2c3a-0003-4000-8000-000000000002',
  });
  assert.match(reminder.data.text, /700/);
  assert.match(reminder.data.text, /שכר טרחה/);
  assert.deepEqual(reminder.data.missing, []);

  const over = await call('POST', `payment-requests/${id}/confirm`, { amount: '800', paid_date: '2026-12-03', method: 'bit', confirm: true });
  assert.equal(over.status, 409);

  const second = await call('POST', `payment-requests/${id}/confirm`, { amount: '700', paid_date: '2026-12-03', method: 'bank_transfer', confirm: true });
  assert.equal(second.data.request.status, 'paid');
  assert.equal(second.data.request.transactions.length, 2);
  assert.notEqual(second.data.receipt.receipt_number, first.data.receipt.receipt_number);

  // Issuing again is a no-op: same receipt, same number.
  const again = await call('POST', `receipts/${first.data.receipt.id}/issue`, {});
  assert.equal(again.data.receipt_number, first.data.receipt.receipt_number);
  assert.equal(again.data.attempts, 1);

  const cancelPaid = await call('PATCH', `payment-requests/${id}`, { cancel: true });
  assert.equal(cancelPaid.status, 400);

  const dashboard = await call('GET', 'dashboard?from=2026-12-01&to=2026-12-31');
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.data.payments.received.total, 120000);
  assert.equal(dashboard.data.payments.expected.total, 120000);
  assert.equal(dashboard.data.payments.receiptsPending.length, 0);
});

test('receipt failure keeps the payment and can be retried safely', async () => {
  const { call, env } = setup({ MOCK_RECEIPT_FAIL: 'true' });
  const restore = silenceConsole();
  try {
    const customer = (await call('POST', 'customers', { full_name: 'משה', email: 'm@example.com' })).data;
    const request = (await call('POST', 'payment-requests', { customer_id: customer.id, amount: '300', description: 'החזר מס', request_date: '2026-12-01' })).data;
    const result = await call('POST', `payment-requests/${request.id}/confirm`, { amount: '300', paid_date: '2026-12-02', method: 'cash', confirm: true });
    assert.equal(result.status, 200);
    assert.equal(result.data.request.status, 'paid', 'payment stays recorded');
    assert.equal(result.data.receipt.status, 'failed');
    assert.match(result.data.receipt.last_error, /כשל מדומה/);

    const pending = (await call('GET', 'dashboard')).data.payments.receiptsPending;
    assert.equal(pending.length, 1);

    env.MOCK_RECEIPT_FAIL = 'false';
    const retried = await call('POST', `receipts/${result.data.receipt.id}/issue`, {});
    assert.equal(retried.data.status, 'issued');
    assert.equal(retried.data.attempts, 2);

    const timeline = (await call('GET', `customers/${customer.id}`)).data.timeline.map((e) => e.type);
    for (const type of ['payment.confirmed', 'receipt.failed', 'receipt.issued', 'receipt.emailed']) {
      assert.ok(timeline.includes(type), `timeline has ${type}`);
    }
    const log = (await call('GET', 'logs/integrations')).data;
    assert.equal(log.filter((l) => l.operation === 'create_receipt').length, 2);
  } finally {
    restore();
  }
});

test('Finbot adapter is a clearly failing placeholder until implemented', async () => {
  const { call } = setup({ RECEIPT_PROVIDER: 'finbot', FINBOT_API_KEY: 'k', FINBOT_API_URL: 'https://example.invalid' });
  const config = (await call('GET', 'config')).data;
  assert.equal(config.receiptProvider.name, 'finbot');
  assert.equal(config.receiptProvider.implemented, false);
  assert.equal(JSON.stringify(config).includes('"k"'), false, 'secrets are never returned');

  const customer = (await call('POST', 'customers', { full_name: 'שרה' })).data;
  const request = (await call('POST', 'payment-requests', { customer_id: customer.id, amount: '100', description: 'x', request_date: '2026-12-01' })).data;
  const result = await call('POST', `payment-requests/${request.id}/confirm`, { amount: '100', paid_date: '2026-12-02', method: 'cash', confirm: true });
  assert.equal(result.data.request.status, 'paid');
  assert.equal(result.data.receipt.status, 'failed');
  assert.equal(result.data.receipt.outcome_unknown, 0);
  assert.match(result.data.receipt.last_error, /Finbot/);
});

test('leads: log WhatsApp, follow-up task, convert keeps history', async () => {
  const { call } = setup();
  const lead = (await call('POST', 'leads', { full_name: 'אבי מזרחי', phone: '0549998877', source: 'instagram' })).data;
  const preview = await call('POST', 'messages/preview', { lead_id: lead.id, template_id: '6f1d2c3a-0003-4000-8000-000000000004' });
  assert.equal(preview.status, 200);
  assert.match(preview.data.text, /שלום אבי/);
  assert.match(preview.data.whatsapp_url, /^https:\/\/wa\.me\/972549998877\?text=/);

  const logged = await call('POST', 'communications', { lead_id: lead.id, channel: 'whatsapp', category: 'lead', body: preview.data.text, follow_up_days: 3 });
  assert.equal(logged.status, 201);
  const leadDetail = (await call('GET', `leads/${lead.id}`)).data;
  assert.equal(leadDetail.lead.status, 'contacted');
  assert.equal(leadDetail.tasks.length, 1);

  const converted = await call('POST', `leads/${lead.id}/convert`, {});
  assert.equal(converted.status, 200);
  const profile = (await call('GET', `customers/${converted.data.customer.id}`)).data;
  assert.equal(profile.customer.source, 'instagram');
  assert.equal(profile.tasks.length, 1, 'lead tasks moved to the customer');
  assert.equal(profile.communications.length, 1, 'lead communication moved to the customer');
  assert.ok(profile.timeline.some((e) => e.type === 'lead.created'), 'lead history kept');

  assert.equal((await call('POST', `leads/${lead.id}/convert`, {})).status, 409);
});

test('reports, CSV export (audited) and audit log hold no personal values', async () => {
  const { call } = setup();
  const customer = (await call('POST', 'customers', { full_name: 'תמר =cmd', phone: '0531231234', email: 'tamar@example.com' })).data;
  await call('POST', 'leads', { full_name: 'ליד', source: 'facebook' });
  const report = await call('GET', 'reports?from=2026-01-01&to=2026-12-31');
  assert.equal(report.status, 200);
  assert.equal(typeof report.data.leads.conversionRate, 'number');

  const csv = await call('GET', 'reports/export?dataset=customers&from=2000-01-01');
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('Content-Disposition'), /attachment/);
  assert.ok(csv.data.includes('תמר =cmd'));

  const audit = (await call('GET', 'logs/audit')).data;
  assert.ok(audit.some((a) => a.action === 'report.export'));
  const serialized = JSON.stringify(audit);
  for (const secret of ['tamar@example.com', '0531231234', 'תמר']) assert.equal(serialized.includes(secret), false);
  assert.ok(customer.id);
});

test('settings: rules validated, statuses configurable, unknown routes 404', async () => {
  const { call } = setup();
  const badRule = await call('POST', 'automation-rules', { name: 'x', trigger: 'lead.created', actions: [{ type: 'issue_receipt' }] });
  assert.equal(badRule.status, 400);
  const rule = await call('POST', 'automation-rules', {
    name: 'ליד חדש: התקשרות', trigger: 'lead.created', conditions: [{ field: 'source', op: 'eq', value: 'facebook' }],
    actions: [{ type: 'create_task', title: 'להתקשר לליד', due_in_days: 0, priority: 'urgent' }],
  });
  assert.equal(rule.status, 201);
  const lead = (await call('POST', 'leads', { full_name: 'פייסבוק', source: 'facebook' })).data;
  assert.equal((await call('GET', `leads/${lead.id}`)).data.tasks[0].title, 'להתקשר לליד');
  const other = (await call('POST', 'leads', { full_name: 'אינסטגרם', source: 'instagram' })).data;
  assert.equal((await call('GET', `leads/${other.id}`)).data.tasks.length, 0);

  const status = await call('PATCH', 'statuses/submitted', { label: 'הוגש לרשות' });
  assert.equal(status.data.label, 'הוגש לרשות');
  assert.equal((await call('PATCH', 'statuses/new', { active: false })).status, 400);

  assert.equal((await call('GET', 'nope')).status, 404);
  assert.equal((await call('DELETE', 'config')).status, 405);
});
