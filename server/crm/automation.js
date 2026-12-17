// ============================================================
// Automation engine: event → matching rules → actions.
// Idempotent: each (rule, event_key) runs at most once
// (UNIQUE in automation_executions), and automatic tasks carry a
// UNIQUE dedupe_key, so retries never create duplicates.
// Runs inline in the request so results are visible immediately.
// ============================================================
import { selectRules } from '../../shared/crm/automation.js';
import { addDays, todayKey } from '../../shared/crm/format.js';
import { renderTemplate } from '../../shared/crm/templates.js';
import { nowIso, parseJson, uuid } from './db.js';
import { activityStmts, notifyStmt } from './events.js';

const MAX_DEPTH = 4; // status change → rule → status change … stops here

export async function loadRules(db, trigger) {
  const rows = await db.all(
    'SELECT * FROM automation_rules WHERE trigger = ? AND active = 1 ORDER BY sort_order, created_at',
    trigger
  );
  return rows.map((r) => ({
    ...r,
    active: Boolean(r.active),
    conditions: parseJson(r.conditions, []),
    actions: parseJson(r.actions, []),
  }));
}

/**
 * @param {object} ctx request context (db, env, …)
 * @param {string} trigger e.g. 'case.created'
 * @param {string} eventKey stable identity of this occurrence, e.g. the case id
 * @param {object} payload fields rules can test + ids actions need (customer_id, case_id, …)
 * @returns {Promise<{ruleId: string, status: string, detail: string}[]>}
 */
export async function emit(ctx, trigger, eventKey, payload, depth = 0) {
  if (depth > MAX_DEPTH) return [];
  const { db } = ctx;
  const rules = selectRules(await loadRules(db, trigger), trigger, payload);
  const results = [];

  for (const rule of rules) {
    const executionId = uuid();
    const claimed = await db.run(
      `INSERT OR IGNORE INTO automation_executions (id, rule_id, event_key, status, created_at)
       VALUES (?, ?, ?, 'running', ?)`,
      executionId, rule.id, `${trigger}:${eventKey}`, nowIso()
    );
    if (!claimed) continue; // already executed for this event

    const details = [];
    let status = 'succeeded';
    try {
      for (const [index, action] of rule.actions.entries()) {
        details.push(await runAction(ctx, rule, action, index, `${trigger}:${eventKey}`, payload, depth));
      }
    } catch (err) {
      status = 'failed';
      details.push(`שגיאה: ${err?.message ?? 'unknown'}`);
      console.error(`Automation rule ${rule.id} failed:`, err?.message);
    }
    await db.run(
      'UPDATE automation_executions SET status = ?, detail = ?, finished_at = ? WHERE id = ?',
      status, details.filter(Boolean).join(' · ').slice(0, 1000), nowIso(), executionId
    );
    results.push({ ruleId: rule.id, status, detail: details.join(' · ') });
  }
  return results;
}

async function runAction(ctx, rule, action, index, fullEventKey, payload, depth) {
  const { db } = ctx;
  switch (action.type) {
    case 'create_task': {
      const dedupeKey = `auto:${rule.id}:${fullEventKey}:${index}`;
      const now = nowIso();
      const taskId = uuid();
      const [insert] = await db.batch([
        db.stmt(
          `INSERT OR IGNORE INTO tasks (id, title, description, customer_id, case_id, lead_id, due_date, priority,
             status, source, dedupe_key, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', 'automation', ?, ?, ?)`,
          taskId, action.title, action.description ?? '', payload.customer_id ?? null, payload.case_id ?? null,
          payload.lead_id ?? null, addDays(todayKey(), action.due_in_days ?? 0), action.priority ?? 'normal',
          dedupeKey, now, now
        ),
      ]);
      if (!insert?.meta?.changes) return `משימה "${action.title}" כבר קיימת`;
      await db.batch(
        activityStmts(db, {
          customer_id: payload.customer_id ?? null,
          lead_id: payload.lead_id ?? null,
          case_id: payload.case_id ?? null,
          entity_type: 'task',
          entity_id: taskId,
          type: 'task.auto_created',
          summary: `נוצרה משימה אוטומטית: ${action.title}`,
        })
      );
      return `נוצרה משימה "${action.title}"`;
    }
    case 'set_case_status': {
      if (!payload.case_id) return 'אין תיק לעדכון';
      const { changeCaseStatus } = await import('./cases.js');
      const changed = await changeCaseStatus(ctx, payload.case_id, action.status, { depth: depth + 1, reason: 'automation' });
      return changed ? `סטטוס התיק עודכן` : 'הסטטוס כבר מעודכן';
    }
    case 'notify': {
      const { text } = renderTemplate(action.message, payload);
      await notifyStmt(db, text, payload.case_id ? 'case' : payload.lead_id ? 'lead' : 'customer',
        payload.case_id ?? payload.lead_id ?? payload.customer_id ?? null).run();
      return 'נשלחה התראה';
    }
    case 'issue_receipt': {
      if (!payload.receipt_id) return 'אין קבלה להפקה';
      const { issueReceipt } = await import('./receipts/issue.js');
      const receipt = await issueReceipt(ctx, payload.receipt_id);
      return receipt.status === 'issued' ? 'הקבלה הופקה' : `הפקת הקבלה: ${receipt.status}`;
    }
    default:
      return `פעולה לא מוכרת: ${action.type}`;
  }
}
