// Case services shared by the API routes and the automation engine.
import { DOCUMENT_OUTSTANDING_STATUSES } from '../../shared/crm/constants.js';
import { HttpError, notFound, nowIso } from './db.js';
import { emit } from './automation.js';
import { activityStmts } from './events.js';

/** Event payload for case.* triggers: fields rules can test + ids actions need. */
export async function casePayload(db, caseId) {
  const row = await db.first(
    `SELECT c.id AS case_id, c.customer_id, c.tax_year, c.status, t.key AS case_type_key, t.name AS case_type,
            cu.full_name AS customer_name
     FROM cases c JOIN case_types t ON t.id = c.case_type_id JOIN customers cu ON cu.id = c.customer_id
     WHERE c.id = ?`,
    caseId
  );
  if (!row) throw notFound('התיק');
  return row;
}

export async function getStatus(db, key) {
  return db.first('SELECT * FROM case_statuses WHERE key = ?', key);
}

/**
 * Moves a case to a new status, records history, and fires case.status_changed.
 * @returns {Promise<boolean>} false when the case already had that status
 */
export async function changeCaseStatus(ctx, caseId, statusKey, { depth = 0, reason = 'manual' } = {}) {
  const { db } = ctx;
  const status = await getStatus(db, statusKey);
  if (!status || !status.active) throw new HttpError('סטטוס לא תקין');
  const current = await db.first('SELECT id, customer_id, status FROM cases WHERE id = ?', caseId);
  if (!current) throw notFound('התיק');
  if (current.status === statusKey) return false;

  const now = nowIso();
  const fromStatus = await getStatus(db, current.status);
  await db.batch([
    db.stmt(
      `UPDATE cases SET status = ?, status_changed_at = ?, updated_at = ?, closed_at = ? WHERE id = ?`,
      statusKey, now, now, status.is_closed ? now : null, caseId
    ),
    ...activityStmts(db, {
      customer_id: current.customer_id,
      case_id: caseId,
      entity_type: 'case',
      entity_id: caseId,
      type: 'case.status_changed',
      summary: `סטטוס התיק עודכן: ${fromStatus?.label ?? current.status} ← ${status.label}${reason === 'automation' ? ' (אוטומטי)' : ''}`,
    }),
  ]);

  const payload = { ...(await casePayload(db, caseId)), from_status: current.status, status: statusKey };
  await emit(ctx, 'case.status_changed', `${caseId}:${current.status}->${statusKey}`, payload, depth);
  return true;
}

/**
 * Called after a document review / upload. When every required document of the case
 * is approved, fires case.documents_approved once per case.
 */
export async function checkCaseDocuments(ctx, caseId) {
  if (!caseId) return;
  const { db } = ctx;
  const counts = await db.first(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved
     FROM crm_documents WHERE case_id = ? AND required = 1`,
    caseId
  );
  if (!counts?.total || counts.approved < counts.total) return;
  await emit(ctx, 'case.documents_approved', caseId, await casePayload(db, caseId));
}

/** Names of the case's required documents still outstanding (for {{missing_documents}}). */
export async function missingDocuments(db, caseId) {
  if (!caseId) return [];
  const placeholders = DOCUMENT_OUTSTANDING_STATUSES.map(() => '?').join(',');
  const rows = await db.all(
    `SELECT name FROM crm_documents WHERE case_id = ? AND required = 1 AND status IN (${placeholders}) ORDER BY created_at`,
    caseId, ...DOCUMENT_OUTSTANDING_STATUSES
  );
  return rows.map((r) => r.name);
}
