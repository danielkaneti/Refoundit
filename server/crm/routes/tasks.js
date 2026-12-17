import { TASK_STATUSES } from '../../../shared/crm/constants.js';
import { addDays, todayKey } from '../../../shared/crm/format.js';
import { taskSpec, validate } from '../../../shared/crm/validate.js';
import { json } from '../../http.js';
import { HttpError, mustGet, nowIso, uuid } from '../db.js';
import { activityStmts } from '../events.js';

const invalid = (errors) => new HttpError(Object.values(errors)[0], 400, { fields: errors });
const OPEN = "t.status NOT IN ('completed','cancelled')";

const TASK_SELECT = `
  SELECT t.*, cu.full_name AS customer_name, l.full_name AS lead_name,
         ct.name AS case_type_name, k.tax_year AS case_tax_year
  FROM tasks t
  LEFT JOIN customers cu ON cu.id = t.customer_id
  LEFT JOIN leads l ON l.id = t.lead_id
  LEFT JOIN cases k ON k.id = t.case_id
  LEFT JOIN case_types ct ON ct.id = k.case_type_id`;

/** Keeps customer/case/lead links consistent: a case implies its customer. */
async function resolveLinks(db, value) {
  const links = { customer_id: value.customer_id ?? null, case_id: value.case_id ?? null, lead_id: value.lead_id ?? null };
  if (links.case_id) {
    const item = await mustGet(db, 'cases', links.case_id, 'התיק');
    if (links.customer_id && links.customer_id !== item.customer_id) throw new HttpError('התיק אינו שייך ללקוח שנבחר');
    links.customer_id = item.customer_id;
  }
  if (links.customer_id) await mustGet(db, 'customers', links.customer_id, 'הלקוח');
  if (links.lead_id) await mustGet(db, 'leads', links.lead_id, 'הליד');
  return links;
}

export function register(r) {
  r.get('tasks', async ({ db, query }) => {
    const view = query.get('view') ?? 'open'; // open | today | overdue | upcoming | all | done
    const today = todayKey();
    const where = [];
    const params = [];
    const views = {
      open: [OPEN],
      today: [`${OPEN} AND t.due_date = ?`, today],
      overdue: [`${OPEN} AND t.due_date < ?`, today],
      upcoming: [`${OPEN} AND t.due_date > ? AND t.due_date <= ?`, today, addDays(today, 14)],
      done: ["t.status IN ('completed','cancelled')"],
    };
    if (views[view]) {
      const [clause, ...values] = views[view];
      where.push(clause);
      params.push(...values);
    }
    for (const key of ['customer_id', 'case_id', 'lead_id', 'priority', 'status']) {
      const v = query.get(key);
      if (v) {
        where.push(`t.${key} = ?`);
        params.push(v);
      }
    }
    return db.all(
      `${TASK_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY t.due_date IS NULL, t.due_date,
         CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END
       LIMIT 500`,
      ...params
    );
  });

  r.post('tasks', async (ctx) => {
    const { db } = ctx;
    const { value, errors } = validate(taskSpec, await ctx.body());
    if (errors) throw invalid(errors);
    const links = await resolveLinks(db, value);
    const id = uuid();
    const now = nowIso();
    await db.batch([
      db.stmt(
        `INSERT INTO tasks (id, title, description, customer_id, case_id, lead_id, due_date, priority, status, source,
           created_at, updated_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?, ?)`,
        id, value.title, value.description, links.customer_id, links.case_id, links.lead_id, value.due_date,
        value.priority, value.status, now, now, value.status === 'completed' ? now : null
      ),
      ...(links.customer_id || links.lead_id
        ? activityStmts(db, { ...links, entity_type: 'task', entity_id: id, type: 'task.created', summary: `נוצרה משימה: ${value.title}` })
        : []),
    ]);
    return json(await db.first(`${TASK_SELECT} WHERE t.id = ?`, id), 201);
  });

  r.patch('tasks/:id', async (ctx) => {
    const { db, params } = ctx;
    const task = await mustGet(db, 'tasks', params.id, 'המשימה');
    const { value, errors } = validate(taskSpec, await ctx.body(), { partial: true });
    if (errors) throw invalid(errors);
    const next = { ...task, ...value };
    if ('customer_id' in value || 'case_id' in value || 'lead_id' in value) Object.assign(next, await resolveLinks(db, next));
    const now = nowIso();
    const becameDone = value.status && value.status !== task.status && ['completed', 'cancelled'].includes(value.status);
    const completedAt = next.status === 'completed' ? task.completed_at ?? now : null;
    await db.batch([
      db.stmt(
        `UPDATE tasks SET title = ?, description = ?, customer_id = ?, case_id = ?, lead_id = ?, due_date = ?, priority = ?,
           status = ?, completed_at = ?, updated_at = ? WHERE id = ?`,
        next.title, next.description, next.customer_id, next.case_id, next.lead_id, next.due_date, next.priority,
        next.status, completedAt, now, task.id
      ),
      ...(becameDone && (next.customer_id || next.lead_id)
        ? activityStmts(db, {
            customer_id: next.customer_id, case_id: next.case_id, lead_id: next.lead_id, entity_type: 'task', entity_id: task.id,
            type: `task.${next.status}`, summary: `משימה ${TASK_STATUSES[next.status]}: ${next.title}`,
          })
        : []),
    ]);
    return db.first(`${TASK_SELECT} WHERE t.id = ?`, task.id);
  });

  r.delete('tasks/:id', async ({ db, params }) => {
    await mustGet(db, 'tasks', params.id, 'המשימה');
    await db.run('DELETE FROM tasks WHERE id = ?', params.id);
    return { ok: true };
  });
}
