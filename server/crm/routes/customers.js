import { normalizePhone } from '../../../shared/crm/format.js';
import { summarizePayment } from '../../../shared/crm/payments.js';
import { customerSpec, validate } from '../../../shared/crm/validate.js';
import { json } from '../../http.js';
import { listMeta } from '../../storage.js';
import { HttpError, likePattern, mustGet, nowIso, parseJson, uuid } from '../db.js';
import { activityStmts, auditStmt } from '../events.js';

export const serializeCustomer = (row) => row && { ...row, tags: parseJson(row.tags, []) };

function invalid(errors) {
  return new HttpError(Object.values(errors)[0], 400, { fields: errors });
}

export async function findDuplicateCustomer(db, { phone, email }, excludeId = null) {
  const phoneNorm = normalizePhone(phone ?? '');
  if (!phoneNorm && !email) return null;
  return db.first(
    `SELECT id, full_name FROM customers
     WHERE id IS NOT ? AND ((? != '' AND phone_norm = ?) OR (? != '' AND email = ?))
     LIMIT 1`,
    excludeId, phoneNorm, phoneNorm, email ?? '', email ?? ''
  );
}

/** Insert statement for a validated customer (also used by lead conversion). */
export function insertCustomerStmt(db, id, value, leadId = null) {
  const now = nowIso();
  return db.stmt(
    `INSERT INTO customers (id, full_name, id_last4, phone, phone_norm, email, address, customer_type, source,
       status, tags, notes, lead_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, value.full_name, value.id_last4 ?? '', value.phone ?? '', normalizePhone(value.phone ?? ''), value.email ?? '',
    value.address ?? '', value.customer_type, value.source, value.status, JSON.stringify(value.tags ?? []),
    value.notes ?? '', leadId, now, now
  );
}

export function register(r) {
  r.get('customers', async ({ db, query }) => {
    const q = (query.get('q') ?? '').trim();
    const status = query.get('status') ?? '';
    const type = query.get('type') ?? '';
    const limit = Math.min(Number(query.get('limit')) || 100, 500);
    const offset = Math.max(Number(query.get('offset')) || 0, 0);
    const qDigits = q.replace(/\D/g, '');
    const rows = await db.all(
      `SELECT c.*,
         (SELECT COUNT(*) FROM cases k JOIN case_statuses s ON s.key = k.status WHERE k.customer_id = c.id AND s.is_closed = 0) AS open_cases,
         (SELECT COUNT(*) FROM tasks t WHERE t.customer_id = c.id AND t.status NOT IN ('completed','cancelled')) AS open_tasks
       FROM customers c
       WHERE (? = '' OR c.full_name LIKE ? ESCAPE '\\' OR c.email LIKE ? ESCAPE '\\'
              OR (? != '' AND (c.phone_norm LIKE ? ESCAPE '\\' OR c.id_last4 = ?)))
         AND (? = '' OR c.status = ?)
         AND (? = '' OR c.customer_type = ?)
       ORDER BY c.created_at DESC
       LIMIT ? OFFSET ?`,
      q, likePattern(q), likePattern(q), qDigits, likePattern(qDigits.replace(/^0/, '')), qDigits,
      status, status, type, type, limit, offset
    );
    return rows.map(serializeCustomer);
  });

  r.post('customers', async (ctx) => {
    const { db } = ctx;
    const body = await ctx.body();
    const { value, errors } = validate(customerSpec, body);
    if (errors) throw invalid(errors);
    if (!body.force) {
      const dup = await findDuplicateCustomer(db, value);
      if (dup) throw new HttpError(`כבר קיים לקוח עם אותו טלפון או מייל: ${dup.full_name}`, 409, { duplicate: dup });
    }
    const id = uuid();
    await db.batch([
      insertCustomerStmt(db, id, value),
      ...activityStmts(db, { customer_id: id, entity_type: 'customer', entity_id: id, type: 'customer.created', summary: 'הלקוח נוצר' }),
      auditStmt(ctx, 'customer.create', 'customer', id),
    ]);
    return json(serializeCustomer(await mustGet(db, 'customers', id)), 201);
  });

  r.get('customers/:id', async ({ db, params }) => {
    const customer = serializeCustomer(await mustGet(db, 'customers', params.id, 'הלקוח'));
    const id = customer.id;
    const [cases, tasks, documents, requests, transactions, receipts, communications, timeline] = await Promise.all([
      db.all(
        `SELECT k.*, t.name AS case_type_name, s.label AS status_label, s.tone AS status_tone, s.is_closed
         FROM cases k JOIN case_types t ON t.id = k.case_type_id JOIN case_statuses s ON s.key = k.status
         WHERE k.customer_id = ? ORDER BY k.created_at DESC`, id),
      db.all(`SELECT * FROM tasks WHERE customer_id = ? ORDER BY status IN ('completed','cancelled'), due_date IS NULL, due_date`, id),
      db.all(`SELECT * FROM crm_documents WHERE customer_id = ? ORDER BY created_at DESC`, id),
      db.all(`SELECT * FROM payment_requests WHERE customer_id = ? ORDER BY request_date DESC, created_at DESC`, id),
      db.all(
        `SELECT t.* FROM payment_transactions t JOIN payment_requests p ON p.id = t.payment_request_id
         WHERE p.customer_id = ? ORDER BY t.paid_date DESC`, id),
      db.all(
        `SELECT r.*, t.amount_agorot, t.paid_date, t.payment_request_id FROM receipts r
         JOIN payment_transactions t ON t.id = r.transaction_id JOIN payment_requests p ON p.id = t.payment_request_id
         WHERE p.customer_id = ? ORDER BY r.created_at DESC`, id),
      db.all(`SELECT * FROM communications WHERE customer_id = ? ORDER BY created_at DESC LIMIT 200`, id),
      db.all(`SELECT * FROM activity_events WHERE customer_id = ? ORDER BY created_at DESC LIMIT 200`, id),
    ]);
    const payments = requests.map((p) => ({
      ...p,
      ...summarizePayment(p, transactions.filter((t) => t.payment_request_id === p.id)),
      transactions: transactions.filter((t) => t.payment_request_id === p.id),
    }));
    return { customer, cases, tasks, documents, payments, receipts, communications, timeline };
  });

  r.patch('customers/:id', async (ctx) => {
    const { db, params } = ctx;
    const existing = await mustGet(db, 'customers', params.id, 'הלקוח');
    const body = await ctx.body();
    const { value, errors } = validate(customerSpec, body, { partial: true });
    if (errors) throw invalid(errors);
    const next = { ...serializeCustomer(existing), ...value };
    if (!body.force && ('phone' in value || 'email' in value)) {
      const dup = await findDuplicateCustomer(db, next, existing.id);
      if (dup) throw new HttpError(`כבר קיים לקוח עם אותו טלפון או מייל: ${dup.full_name}`, 409, { duplicate: dup });
    }
    await db.batch([
      db.stmt(
        `UPDATE customers SET full_name = ?, id_last4 = ?, phone = ?, phone_norm = ?, email = ?, address = ?,
           customer_type = ?, source = ?, status = ?, tags = ?, notes = ?, updated_at = ? WHERE id = ?`,
        next.full_name, next.id_last4, next.phone, normalizePhone(next.phone), next.email, next.address,
        next.customer_type, next.source, next.status, JSON.stringify(next.tags ?? []), next.notes, nowIso(), existing.id
      ),
      ...activityStmts(db, { customer_id: existing.id, entity_type: 'customer', entity_id: existing.id, type: 'customer.updated', summary: 'פרטי הלקוח עודכנו' }),
      auditStmt(ctx, 'customer.update', 'customer', existing.id, { fields: Object.keys(value) }),
    ]);
    return serializeCustomer(await mustGet(db, 'customers', existing.id));
  });

  // Right-to-erasure path. Financial records must be kept, so customers with payments can't be deleted.
  r.delete('customers/:id', async (ctx) => {
    const { db, env, params } = ctx;
    const customer = await mustGet(db, 'customers', params.id, 'הלקוח');
    const hasPayments = await db.first('SELECT 1 AS x FROM payment_requests WHERE customer_id = ? LIMIT 1', customer.id);
    if (hasPayments) throw new HttpError('ללקוח יש רשומות תשלום ולכן לא ניתן למחוק אותו. אפשר להעביר לארכיון', 409);
    const files = await db.all('SELECT r2_key FROM crm_documents WHERE customer_id = ? AND r2_key IS NOT NULL', customer.id);
    await db.batch([
      db.stmt('DELETE FROM communications WHERE customer_id = ?', customer.id),
      db.stmt('DELETE FROM activity_events WHERE customer_id = ?', customer.id),
      db.stmt('DELETE FROM crm_documents WHERE customer_id = ?', customer.id),
      db.stmt('DELETE FROM tasks WHERE customer_id = ?', customer.id),
      db.stmt('DELETE FROM cases WHERE customer_id = ?', customer.id),
      db.stmt('UPDATE leads SET converted_customer_id = NULL WHERE converted_customer_id = ?', customer.id),
      db.stmt('DELETE FROM customers WHERE id = ?', customer.id),
      auditStmt(ctx, 'customer.delete', 'customer', customer.id, { files: files.length }),
    ]);
    if (files.length) await env.DOCS_BUCKET.delete(files.map((f) => f.r2_key));
    return { ok: true };
  });

  // Signing documents (existing /admin docs tab) linked to this customer.
  r.get('customers/:id/signing-docs', async ({ db, env, params }) => {
    await mustGet(db, 'customers', params.id, 'הלקוח');
    const all = await listMeta(env.DOCS_BUCKET, 'docs/');
    return all
      .filter((doc) => doc.customerId === params.id)
      .map(({ token, templateName, status, createdAt, signedAt, expiresAt, caseId }) => ({
        token, templateName, status, createdAt, signedAt: signedAt ?? null, expiresAt, caseId: caseId ?? null,
      }));
  });
}
