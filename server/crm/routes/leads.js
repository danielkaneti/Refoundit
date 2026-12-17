import { LEAD_STATUSES } from '../../../shared/crm/constants.js';
import { customerSpec, leadSpec, validate } from '../../../shared/crm/validate.js';
import { json } from '../../http.js';
import { emit } from '../automation.js';
import { HttpError, likePattern, mustGet, nowIso, uuid } from '../db.js';
import { activityStmts, auditStmt } from '../events.js';
import { findDuplicateCustomer, insertCustomerStmt, serializeCustomer } from './customers.js';

const invalid = (errors) => new HttpError(Object.values(errors)[0], 400, { fields: errors });

export function register(r) {
  r.get('leads', async ({ db, query }) => {
    const q = (query.get('q') ?? '').trim();
    const status = query.get('status') ?? '';
    const source = query.get('source') ?? '';
    const openOnly = query.get('open') === '1';
    return db.all(
      `SELECT l.*,
         (SELECT COUNT(*) FROM tasks t WHERE t.lead_id = l.id AND t.status NOT IN ('completed','cancelled')) AS open_tasks
       FROM leads l
       WHERE (? = '' OR l.full_name LIKE ? ESCAPE '\\' OR l.phone LIKE ? ESCAPE '\\' OR l.email LIKE ? ESCAPE '\\')
         AND (? = '' OR l.status = ?)
         AND (? = '' OR l.source = ?)
         AND (? = 0 OR l.status NOT IN ('converted','not_interested','closed'))
       ORDER BY l.created_at DESC LIMIT 500`,
      q, likePattern(q), likePattern(q), likePattern(q), status, status, source, source, openOnly ? 1 : 0
    );
  });

  r.post('leads', async (ctx) => {
    const { db } = ctx;
    const { value, errors } = validate(leadSpec, await ctx.body());
    if (errors) throw invalid(errors);
    if (value.status === 'converted') throw new HttpError('המרה ללקוח נעשית דרך הכפתור "המרה ללקוח"');
    const id = uuid();
    const now = nowIso();
    await db.batch([
      db.stmt(
        `INSERT INTO leads (id, full_name, phone, email, source, status, interest, notes, next_follow_up, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, value.full_name, value.phone, value.email, value.source, value.status, value.interest, value.notes,
        value.next_follow_up, now, now
      ),
      ...activityStmts(db, { lead_id: id, entity_type: 'lead', entity_id: id, type: 'lead.created', summary: 'הליד נוצר' }),
      auditStmt(ctx, 'lead.create', 'lead', id),
    ]);
    await emit(ctx, 'lead.created', id, { lead_id: id, source: value.source, status: value.status, customer_name: value.full_name });
    return json(await mustGet(db, 'leads', id), 201);
  });

  r.get('leads/:id', async ({ db, params }) => {
    const lead = await mustGet(db, 'leads', params.id, 'הליד');
    const [tasks, communications, timeline] = await Promise.all([
      db.all(`SELECT * FROM tasks WHERE lead_id = ? ORDER BY status IN ('completed','cancelled'), due_date`, lead.id),
      db.all(`SELECT * FROM communications WHERE lead_id = ? ORDER BY created_at DESC`, lead.id),
      db.all(`SELECT * FROM activity_events WHERE lead_id = ? ORDER BY created_at DESC LIMIT 200`, lead.id),
    ]);
    return { lead, tasks, communications, timeline };
  });

  r.patch('leads/:id', async (ctx) => {
    const { db, params } = ctx;
    const lead = await mustGet(db, 'leads', params.id, 'הליד');
    const { value, errors } = validate(leadSpec, await ctx.body(), { partial: true });
    if (errors) throw invalid(errors);
    if (value.status === 'converted' && lead.status !== 'converted') {
      throw new HttpError('המרה ללקוח נעשית דרך הכפתור "המרה ללקוח"');
    }
    const next = { ...lead, ...value };
    const statusChanged = value.status && value.status !== lead.status;
    await db.batch([
      db.stmt(
        `UPDATE leads SET full_name = ?, phone = ?, email = ?, source = ?, status = ?, interest = ?, notes = ?,
           next_follow_up = ?, updated_at = ? WHERE id = ?`,
        next.full_name, next.phone, next.email, next.source, next.status, next.interest, next.notes,
        next.next_follow_up, nowIso(), lead.id
      ),
      ...activityStmts(db, {
        lead_id: lead.id,
        customer_id: lead.converted_customer_id,
        entity_type: 'lead',
        entity_id: lead.id,
        type: statusChanged ? 'lead.status_changed' : 'lead.updated',
        summary: statusChanged
          ? `סטטוס הליד: ${LEAD_STATUSES[lead.status] ?? lead.status} ← ${LEAD_STATUSES[next.status]}`
          : 'פרטי הליד עודכנו',
      }),
    ]);
    return mustGet(db, 'leads', lead.id);
  });

  r.delete('leads/:id', async (ctx) => {
    const { db, params } = ctx;
    const lead = await mustGet(db, 'leads', params.id, 'הליד');
    if (lead.converted_customer_id) throw new HttpError('ליד שהומר ללקוח נשמר כחלק מההיסטוריה של הלקוח', 409);
    await db.batch([
      db.stmt('DELETE FROM tasks WHERE lead_id = ? AND customer_id IS NULL', lead.id),
      db.stmt('DELETE FROM communications WHERE lead_id = ? AND customer_id IS NULL', lead.id),
      db.stmt('DELETE FROM activity_events WHERE lead_id = ? AND customer_id IS NULL', lead.id),
      db.stmt('DELETE FROM leads WHERE id = ?', lead.id),
      auditStmt(ctx, 'lead.delete', 'lead', lead.id),
    ]);
    return { ok: true };
  });

  /**
   * Convert a lead to a customer, keeping all its history:
   * tasks, communications and timeline entries get the customer id too.
   * body: { existing_customer_id? , ...customer overrides, force? }
   */
  r.post('leads/:id/convert', async (ctx) => {
    const { db, params } = ctx;
    const lead = await mustGet(db, 'leads', params.id, 'הליד');
    if (lead.converted_customer_id) throw new HttpError('הליד כבר הומר ללקוח', 409, { customerId: lead.converted_customer_id });
    const body = await ctx.body();

    let customerId = body.existing_customer_id ?? null;
    const statements = [];
    if (customerId) {
      await mustGet(db, 'customers', customerId, 'הלקוח');
    } else {
      const { value, errors } = validate(customerSpec, {
        full_name: lead.full_name,
        phone: lead.phone,
        email: lead.email,
        source: lead.source,
        notes: lead.notes,
        ...body,
      });
      if (errors) throw invalid(errors);
      if (!body.force) {
        const dup = await findDuplicateCustomer(db, value);
        if (dup) {
          throw new HttpError(`כבר קיים לקוח עם אותו טלפון או מייל: ${dup.full_name}. אפשר לשייך את הליד אליו`, 409, { duplicate: dup });
        }
      }
      customerId = uuid();
      statements.push(insertCustomerStmt(db, customerId, value, lead.id));
    }

    const now = nowIso();
    statements.push(
      db.stmt(`UPDATE leads SET status = 'converted', converted_customer_id = ?, converted_at = ?, updated_at = ? WHERE id = ?`,
        customerId, now, now, lead.id),
      db.stmt('UPDATE tasks SET customer_id = ? WHERE lead_id = ? AND customer_id IS NULL', customerId, lead.id),
      db.stmt('UPDATE communications SET customer_id = ? WHERE lead_id = ? AND customer_id IS NULL', customerId, lead.id),
      db.stmt('UPDATE activity_events SET customer_id = ? WHERE lead_id = ? AND customer_id IS NULL', customerId, lead.id),
      ...activityStmts(db, {
        customer_id: customerId, lead_id: lead.id, entity_type: 'lead', entity_id: lead.id,
        type: 'lead.converted', summary: 'הליד הומר ללקוח',
      }),
      auditStmt(ctx, 'lead.convert', 'lead', lead.id, { customerId }),
    );
    await db.batch(statements);
    await emit(ctx, 'lead.converted', lead.id, { lead_id: lead.id, customer_id: customerId, source: lead.source, customer_name: lead.full_name });
    return { customer: serializeCustomer(await mustGet(db, 'customers', customerId)) };
  });
}
