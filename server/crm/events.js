// Timeline (business history), audit log (security trail), notifications, integration log.
import { nowIso, uuid } from './db.js';

/**
 * Timeline entry statement — include it in the same batch as the change it describes.
 * Also bumps the case's last_activity_at so "cases without recent activity" stays accurate.
 */
export function activityStmts(db, { customer_id = null, lead_id = null, case_id = null, entity_type, entity_id, type, summary }) {
  const now = nowIso();
  const statements = [
    db.stmt(
      `INSERT INTO activity_events (id, customer_id, lead_id, case_id, entity_type, entity_id, type, summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      uuid(), customer_id, lead_id, case_id, entity_type, entity_id, type, summary.slice(0, 300), now
    ),
  ];
  if (case_id) statements.push(db.stmt('UPDATE cases SET last_activity_at = ? WHERE id = ?', now, case_id));
  return statements;
}

export const recordActivity = (db, entry) => db.batch(activityStmts(db, entry));

/**
 * Audit statement. `details` must hold ids / enums / amounts only — never names, phones,
 * emails, ID digits or document contents.
 */
export const auditStmt = (ctx, action, entity_type, entity_id = null, details = {}) =>
  ctx.db.stmt(
    `INSERT INTO audit_log (id, action, entity_type, entity_id, ip, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    uuid(), action, entity_type, entity_id, ctx.ip ?? '', JSON.stringify(details), nowIso()
  );

export const audit = (ctx, ...args) => auditStmt(ctx, ...args).run();

export const notifyStmt = (db, message, entity_type = null, entity_id = null) =>
  db.stmt(
    'INSERT INTO notifications (id, message, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)',
    uuid(), message.slice(0, 300), entity_type, entity_id, nowIso()
  );

export async function logIntegration(db, { provider, operation, entity_id = null, ok, http_status = null, error = null, started }) {
  try {
    await db.run(
      `INSERT INTO integration_log (id, provider, operation, entity_id, ok, http_status, error, duration_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      uuid(), provider, operation, entity_id, ok ? 1 : 0, http_status, error ? String(error).slice(0, 300) : null,
      started ? Date.now() - started : null, nowIso()
    );
  } catch (err) {
    console.error('integration_log write failed:', err?.message);
  }
}
