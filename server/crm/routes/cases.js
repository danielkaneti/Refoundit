import { DEFAULT_CASE_STATUS } from '../../../shared/crm/constants.js';
import { summarizePayment } from '../../../shared/crm/payments.js';
import { caseSpec, validate } from '../../../shared/crm/validate.js';
import { json } from '../../http.js';
import { emit } from '../automation.js';
import { casePayload, changeCaseStatus, getStatus } from '../cases.js';
import { HttpError, likePattern, mustGet, nowIso, uuid } from '../db.js';
import { activityStmts, auditStmt } from '../events.js';
import { serializeCustomer } from './customers.js';

const invalid = (errors) => new HttpError(Object.values(errors)[0], 400, { fields: errors });

const CASE_SELECT = `
  SELECT k.*, t.name AS case_type_name, t.key AS case_type_key, s.label AS status_label, s.tone AS status_tone,
         s.is_closed, cu.full_name AS customer_name, cu.phone AS customer_phone,
         (SELECT COUNT(*) FROM crm_documents d WHERE d.case_id = k.id AND d.required = 1
            AND d.status IN ('requested','missing','rejected','expired')) AS missing_docs,
         (SELECT COUNT(*) FROM tasks x WHERE x.case_id = k.id AND x.status NOT IN ('completed','cancelled')) AS open_tasks
  FROM cases k
  JOIN case_types t ON t.id = k.case_type_id
  JOIN case_statuses s ON s.key = k.status
  JOIN customers cu ON cu.id = k.customer_id`;

export function register(r) {
  r.get('cases', async ({ db, query }) => {
    const q = (query.get('q') ?? '').trim();
    const status = query.get('status') ?? '';
    const typeId = query.get('case_type_id') ?? '';
    const year = query.get('tax_year') ?? '';
    const scope = query.get('scope') ?? 'open'; // open | closed | all
    return db.all(
      `${CASE_SELECT}
       WHERE (? = '' OR cu.full_name LIKE ? ESCAPE '\\')
         AND (? = '' OR k.status = ?)
         AND (? = '' OR k.case_type_id = ?)
         AND (? = '' OR k.tax_year = CAST(? AS INTEGER))
         AND (? = 'all' OR (? = 'open' AND s.is_closed = 0) OR (? = 'closed' AND s.is_closed = 1))
       ORDER BY k.last_activity_at DESC LIMIT 500`,
      q, likePattern(q), status, status, typeId, typeId, year, year, scope, scope, scope
    );
  });

  r.post('cases', async (ctx) => {
    const { db } = ctx;
    const { value, errors } = validate(caseSpec, await ctx.body());
    if (errors) throw invalid(errors);
    const customer = await mustGet(db, 'customers', value.customer_id, 'הלקוח');
    const type = await mustGet(db, 'case_types', value.case_type_id, 'סוג התיק');
    if (!type.active) throw new HttpError('סוג התיק אינו פעיל');
    const statusKey = value.status || DEFAULT_CASE_STATUS;
    const status = await getStatus(db, statusKey);
    if (!status?.active) throw new HttpError('סטטוס לא תקין');

    const id = uuid();
    const now = nowIso();
    const requirements = await db.all(
      'SELECT * FROM document_requirements WHERE case_type_id = ? ORDER BY sort_order, created_at', type.id
    );
    await db.batch([
      db.stmt(
        `INSERT INTO cases (id, customer_id, case_type_id, tax_year, status, target_date, notes, created_at, updated_at,
           status_changed_at, last_activity_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, customer.id, type.id, value.tax_year, statusKey, value.target_date, value.notes ?? '', now, now, now, now
      ),
      // The case type's checklist becomes "requested" documents, so missing ones are visible from day one.
      ...requirements.map((req) =>
        db.stmt(
          `INSERT INTO crm_documents (id, customer_id, case_id, requirement_id, name, category, status, required, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'requested', ?, ?, ?)`,
          uuid(), customer.id, id, req.id, req.name, req.category, req.required, now, now
        )
      ),
      ...activityStmts(db, {
        customer_id: customer.id, case_id: id, entity_type: 'case', entity_id: id, type: 'case.created',
        summary: `נפתח תיק: ${type.name}${value.tax_year ? ` ${value.tax_year}` : ''}`,
      }),
      auditStmt(ctx, 'case.create', 'case', id),
    ]);
    await emit(ctx, 'case.created', id, await casePayload(db, id));
    return json(await db.first(`${CASE_SELECT} WHERE k.id = ?`, id), 201);
  });

  r.get('cases/:id', async ({ db, params }) => {
    const item = await db.first(`${CASE_SELECT} WHERE k.id = ?`, params.id);
    if (!item) throw new HttpError('התיק לא נמצא', 404);
    const [customer, documents, tasks, requests, transactions, receipts, communications, timeline] = await Promise.all([
      db.first('SELECT * FROM customers WHERE id = ?', item.customer_id),
      db.all('SELECT * FROM crm_documents WHERE case_id = ? ORDER BY required DESC, created_at', item.id),
      db.all(`SELECT * FROM tasks WHERE case_id = ? ORDER BY status IN ('completed','cancelled'), due_date IS NULL, due_date`, item.id),
      db.all('SELECT * FROM payment_requests WHERE case_id = ? ORDER BY request_date DESC', item.id),
      db.all(
        `SELECT t.* FROM payment_transactions t JOIN payment_requests p ON p.id = t.payment_request_id
         WHERE p.case_id = ? ORDER BY t.paid_date DESC`, item.id),
      db.all(
        `SELECT r.*, t.amount_agorot, t.paid_date, t.payment_request_id FROM receipts r
         JOIN payment_transactions t ON t.id = r.transaction_id JOIN payment_requests p ON p.id = t.payment_request_id
         WHERE p.case_id = ? ORDER BY r.created_at DESC`, item.id),
      db.all('SELECT * FROM communications WHERE case_id = ? ORDER BY created_at DESC', item.id),
      db.all('SELECT * FROM activity_events WHERE case_id = ? ORDER BY created_at DESC LIMIT 200', item.id),
    ]);
    const payments = requests.map((p) => {
      const own = transactions.filter((t) => t.payment_request_id === p.id);
      return { ...p, ...summarizePayment(p, own), transactions: own };
    });
    return { case: item, customer: serializeCustomer(customer), documents, tasks, payments, receipts, communications, timeline };
  });

  r.patch('cases/:id', async (ctx) => {
    const { db, params } = ctx;
    const existing = await mustGet(db, 'cases', params.id, 'התיק');
    const body = await ctx.body();
    const { value, errors } = validate(
      { tax_year: caseSpec.tax_year, target_date: caseSpec.target_date, notes: caseSpec.notes },
      body,
      { partial: true }
    );
    if (errors) throw invalid(errors);
    const next = { ...existing, ...value };
    await db.batch([
      db.stmt('UPDATE cases SET tax_year = ?, target_date = ?, notes = ?, updated_at = ? WHERE id = ?',
        next.tax_year, next.target_date, next.notes, nowIso(), existing.id),
      ...activityStmts(db, {
        customer_id: existing.customer_id, case_id: existing.id, entity_type: 'case', entity_id: existing.id,
        type: 'case.updated', summary: 'פרטי התיק עודכנו',
      }),
    ]);
    return db.first(`${CASE_SELECT} WHERE k.id = ?`, existing.id);
  });

  r.post('cases/:id/status', async (ctx) => {
    const { db, params } = ctx;
    const body = await ctx.body();
    if (typeof body.status !== 'string') throw new HttpError('יש לבחור סטטוס');
    await changeCaseStatus(ctx, params.id, body.status);
    await auditStmt(ctx, 'case.status', 'case', params.id, { status: body.status }).run();
    return db.first(`${CASE_SELECT} WHERE k.id = ?`, params.id);
  });
}
