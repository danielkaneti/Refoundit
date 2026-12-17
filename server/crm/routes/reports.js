// Dashboard (actionable lists) + reports (aggregates) + CSV export.
// Revenue always separates EXPECTED (payment requests) from RECEIVED (confirmed transactions).
import {
  CASE_STATUS_KEYS,
  CUSTOMER_TYPES,
  LEAD_SOURCES,
  LEAD_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_REQUEST_STATUSES,
  RECEIPT_STATUSES,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from '../../../shared/crm/constants.js';
import { addDays, agorotToShekelString, formatDate, isValidDateKey, israelDayStartIso, todayKey } from '../../../shared/crm/format.js';
import { toCsv } from '../../../shared/crm/templates.js';
import { HttpError } from '../db.js';
import { audit } from '../events.js';

const STALE_DAYS = 14;

/** from/to date keys (inclusive) → ISO bounds for timestamp columns. Defaults: this month. */
function range(query) {
  const today = todayKey();
  const from = isValidDateKey(query.get('from')) ? query.get('from') : `${today.slice(0, 8)}01`;
  const to = isValidDateKey(query.get('to')) ? query.get('to') : today;
  if (from > to) throw new HttpError('תאריך ההתחלה מאוחר מתאריך הסיום');
  return { from, to, fromIso: israelDayStartIso(from), toIso: israelDayStartIso(addDays(to, 1)) };
}

export function register(r) {
  r.get('dashboard', async ({ db, query }) => {
    const today = todayKey();
    const { from, to } = range(query);
    const typeId = query.get('case_type_id') ?? '';
    const status = query.get('status') ?? '';
    const staleBefore = new Date(Date.now() - STALE_DAYS * 86_400_000).toISOString();
    const caseFilter = `(? = '' OR k.case_type_id = ?) AND (? = '' OR k.status = ?)`;
    const caseParams = [typeId, typeId, status, status];
    const OPEN_TASK = "t.status NOT IN ('completed','cancelled')";
    const TASK_COLS = `t.id, t.title, t.due_date, t.priority, t.status, t.customer_id, t.case_id, t.lead_id,
      cu.full_name AS customer_name, l.full_name AS lead_name`;
    const TASK_FROM = 'FROM tasks t LEFT JOIN customers cu ON cu.id = t.customer_id LEFT JOIN leads l ON l.id = t.lead_id';
    const CASE_COLS = `k.id, k.customer_id, k.tax_year, k.status, k.target_date, k.status_changed_at, k.last_activity_at,
      cu.full_name AS customer_name, ct.name AS case_type_name, s.label AS status_label, s.tone AS status_tone`;
    const CASE_FROM = `FROM cases k JOIN customers cu ON cu.id = k.customer_id JOIN case_types ct ON ct.id = k.case_type_id
      JOIN case_statuses s ON s.key = k.status`;

    const [
      tasksToday, tasksOverdue, tasksUpcoming, deadlines, statusCounts, waitingDocs, toReview, stale,
      outstanding, receiptsPending, expected, received, recent, notifications, leadFollowUps, docsToReview,
    ] = await Promise.all([
      db.all(`SELECT ${TASK_COLS} ${TASK_FROM} WHERE ${OPEN_TASK} AND t.due_date = ? ORDER BY t.priority = 'urgent' DESC, t.priority = 'high' DESC LIMIT 50`, today),
      db.all(`SELECT ${TASK_COLS} ${TASK_FROM} WHERE ${OPEN_TASK} AND t.due_date < ? ORDER BY t.due_date LIMIT 50`, today),
      db.all(`SELECT ${TASK_COLS} ${TASK_FROM} WHERE ${OPEN_TASK} AND t.due_date > ? AND t.due_date <= ? ORDER BY t.due_date LIMIT 30`, today, addDays(today, 7)),
      db.all(`SELECT ${CASE_COLS} ${CASE_FROM} WHERE s.is_closed = 0 AND k.target_date IS NOT NULL AND k.target_date <= ? AND ${caseFilter} ORDER BY k.target_date LIMIT 30`,
        addDays(today, 14), ...caseParams),
      db.all(`SELECT k.status, s.label, s.tone, COUNT(*) AS count ${CASE_FROM} WHERE s.is_closed = 0 AND ${caseFilter} GROUP BY k.status ORDER BY s.sort_order`, ...caseParams),
      db.all(`SELECT ${CASE_COLS},
                (SELECT COUNT(*) FROM crm_documents d WHERE d.case_id = k.id AND d.required = 1 AND d.status IN ('requested','missing','rejected','expired')) AS missing_docs
              ${CASE_FROM} WHERE k.status = ? AND ${caseFilter} ORDER BY k.status_changed_at LIMIT 50`, CASE_STATUS_KEYS.waitingDocs, ...caseParams),
      db.all(`SELECT ${CASE_COLS} ${CASE_FROM} WHERE k.status IN (?, ?) AND ${caseFilter} ORDER BY k.status_changed_at LIMIT 50`,
        CASE_STATUS_KEYS.docsReceived, CASE_STATUS_KEYS.underReview, ...caseParams),
      db.all(`SELECT ${CASE_COLS} ${CASE_FROM} WHERE s.is_closed = 0 AND k.last_activity_at < ? AND ${caseFilter} ORDER BY k.last_activity_at LIMIT 50`, staleBefore, ...caseParams),
      db.all(`SELECT p.id, p.customer_id, p.description, p.amount_agorot, p.request_date, p.status, cu.full_name AS customer_name,
                (SELECT COALESCE(SUM(t.amount_agorot),0) FROM payment_transactions t WHERE t.payment_request_id = p.id) AS paid
              FROM payment_requests p JOIN customers cu ON cu.id = p.customer_id
              WHERE p.status IN ('open','partial') ORDER BY p.request_date LIMIT 100`),
      db.all(`SELECT r.id, r.status, r.last_error, r.outcome_unknown, t.amount_agorot, t.paid_date, p.id AS payment_request_id,
                cu.id AS customer_id, cu.full_name AS customer_name
              FROM receipts r JOIN payment_transactions t ON t.id = r.transaction_id
              JOIN payment_requests p ON p.id = t.payment_request_id JOIN customers cu ON cu.id = p.customer_id
              WHERE r.status != 'issued' ORDER BY t.paid_date LIMIT 50`),
      db.first(`SELECT COALESCE(SUM(amount_agorot),0) AS total, COUNT(*) AS count FROM payment_requests
                WHERE status != 'cancelled' AND request_date BETWEEN ? AND ?`, from, to),
      db.first(`SELECT COALESCE(SUM(amount_agorot),0) AS total, COUNT(*) AS count FROM payment_transactions WHERE paid_date BETWEEN ? AND ?`, from, to),
      db.all(`SELECT a.*, cu.full_name AS customer_name, l.full_name AS lead_name FROM activity_events a
              LEFT JOIN customers cu ON cu.id = a.customer_id LEFT JOIN leads l ON l.id = a.lead_id
              ORDER BY a.created_at DESC LIMIT 20`),
      db.all('SELECT * FROM notifications WHERE read_at IS NULL ORDER BY created_at DESC LIMIT 20'),
      db.all(`SELECT id, full_name, phone, status, source, next_follow_up FROM leads
              WHERE next_follow_up IS NOT NULL AND next_follow_up <= ? AND status NOT IN ('converted','not_interested','closed')
              ORDER BY next_follow_up LIMIT 30`, today),
      db.first(`SELECT COUNT(*) AS count FROM crm_documents WHERE status IN ('uploaded','under_review')`),
    ]);

    const outstandingTotal = outstanding.reduce((s, p) => s + Math.max(0, p.amount_agorot - p.paid), 0);
    return {
      today, from, to, staleDays: STALE_DAYS,
      tasks: { today: tasksToday, overdue: tasksOverdue, upcoming: tasksUpcoming },
      deadlines,
      cases: {
        open: statusCounts.reduce((s, c) => s + c.count, 0),
        byStatus: statusCounts,
        waitingDocs,
        toReview,
        stale,
      },
      payments: {
        outstanding: outstanding.map((p) => ({ ...p, remaining: Math.max(0, p.amount_agorot - p.paid) })),
        outstandingTotal,
        receiptsPending,
        expected,
        received,
      },
      leadFollowUps,
      docsToReview: docsToReview?.count ?? 0,
      recent,
      notifications,
    };
  });

  r.get('reports', async ({ db, query }) => {
    const { from, to, fromIso, toIso } = range(query);
    const [
      totalCustomers, newCustomers, newCustomersByMonth, leadsBySource, casesByType, casesByStatus, openClosed,
      completedInRange, expectedByMonth, receivedByMonth, outstanding, receipts, overdue, workload,
    ] = await Promise.all([
      db.first('SELECT COUNT(*) AS count FROM customers'),
      db.first('SELECT COUNT(*) AS count FROM customers WHERE created_at >= ? AND created_at < ?', fromIso, toIso),
      db.all(`SELECT substr(created_at, 1, 7) AS month, COUNT(*) AS count FROM customers
              WHERE created_at >= ? AND created_at < ? GROUP BY month ORDER BY month`, fromIso, toIso),
      db.all(`SELECT source, COUNT(*) AS total, SUM(CASE WHEN status = 'converted' THEN 1 ELSE 0 END) AS converted
              FROM leads WHERE created_at >= ? AND created_at < ? GROUP BY source ORDER BY total DESC`, fromIso, toIso),
      db.all(`SELECT ct.name, COUNT(*) AS total, SUM(CASE WHEN s.is_closed = 0 THEN 1 ELSE 0 END) AS open
              FROM cases k JOIN case_types ct ON ct.id = k.case_type_id JOIN case_statuses s ON s.key = k.status
              WHERE k.created_at >= ? AND k.created_at < ? GROUP BY ct.id ORDER BY total DESC`, fromIso, toIso),
      db.all(`SELECT s.label, s.tone, COUNT(*) AS count FROM cases k JOIN case_statuses s ON s.key = k.status
              GROUP BY k.status ORDER BY s.sort_order`),
      db.first(`SELECT SUM(CASE WHEN s.is_closed = 0 THEN 1 ELSE 0 END) AS open,
                       SUM(CASE WHEN k.status = 'completed' THEN 1 ELSE 0 END) AS completed
                FROM cases k JOIN case_statuses s ON s.key = k.status`),
      db.first(`SELECT COUNT(*) AS count FROM cases WHERE status = 'completed' AND closed_at >= ? AND closed_at < ?`, fromIso, toIso),
      db.all(`SELECT substr(request_date, 1, 7) AS month, SUM(amount_agorot) AS total FROM payment_requests
              WHERE status != 'cancelled' AND request_date BETWEEN ? AND ? GROUP BY month ORDER BY month`, from, to),
      db.all(`SELECT substr(paid_date, 1, 7) AS month, SUM(amount_agorot) AS total FROM payment_transactions
              WHERE paid_date BETWEEN ? AND ? GROUP BY month ORDER BY month`, from, to),
      db.first(`SELECT COALESCE(SUM(p.amount_agorot - (SELECT COALESCE(SUM(t.amount_agorot),0) FROM payment_transactions t WHERE t.payment_request_id = p.id)),0) AS total,
                       COUNT(*) AS count
                FROM payment_requests p WHERE p.status IN ('open','partial')`),
      db.first(`SELECT COUNT(*) AS issued, SUM(is_mock) AS mock,
                       (SELECT COUNT(*) FROM receipts WHERE status != 'issued') AS not_issued
                FROM receipts WHERE status = 'issued' AND issued_at >= ? AND issued_at < ?`, fromIso, toIso),
      db.first(`SELECT COUNT(*) AS count FROM tasks WHERE status NOT IN ('completed','cancelled') AND due_date < ?`, todayKey()),
      db.all(`SELECT priority, COUNT(*) AS open,
                     SUM(CASE WHEN due_date < ? THEN 1 ELSE 0 END) AS overdue
              FROM tasks WHERE status NOT IN ('completed','cancelled') GROUP BY priority`, todayKey()),
    ]);

    const leadsTotal = leadsBySource.reduce((s, l) => s + l.total, 0);
    const leadsConverted = leadsBySource.reduce((s, l) => s + l.converted, 0);
    const months = [...new Set([...expectedByMonth, ...receivedByMonth].map((m) => m.month))].sort();
    return {
      from, to,
      customers: { total: totalCustomers.count, newInRange: newCustomers.count, byMonth: newCustomersByMonth },
      leads: {
        total: leadsTotal,
        converted: leadsConverted,
        conversionRate: leadsTotal ? leadsConverted / leadsTotal : 0,
        bySource: leadsBySource.map((l) => ({ ...l, label: LEAD_SOURCES[l.source] ?? l.source })),
      },
      cases: { open: openClosed?.open ?? 0, completed: openClosed?.completed ?? 0, completedInRange: completedInRange.count, byType: casesByType, byStatus: casesByStatus },
      revenue: {
        expected: expectedByMonth.reduce((s, m) => s + m.total, 0),
        received: receivedByMonth.reduce((s, m) => s + m.total, 0),
        byMonth: months.map((month) => ({
          month,
          expected: expectedByMonth.find((m) => m.month === month)?.total ?? 0,
          received: receivedByMonth.find((m) => m.month === month)?.total ?? 0,
        })),
        outstanding: outstanding.total,
        outstandingCount: outstanding.count,
      },
      receipts: { issued: receipts?.issued ?? 0, mock: receipts?.mock ?? 0, notIssued: receipts?.not_issued ?? 0 },
      tasks: {
        overdue: overdue.count,
        workload: workload.map((w) => ({ ...w, label: TASK_PRIORITIES[w.priority] ?? w.priority })),
      },
    };
  });

  /** CSV download. Contains personal data — every export is audited. */
  r.get('reports/export', async (ctx) => {
    const { db, query } = ctx;
    const dataset = query.get('dataset');
    const { from, to, fromIso, toIso } = range(query);
    const exporters = {
      customers: async () => ({
        rows: await db.all('SELECT * FROM customers WHERE created_at >= ? AND created_at < ? ORDER BY created_at', fromIso, toIso),
        columns: [
          { key: 'full_name', label: 'שם מלא' }, { key: 'id_last4', label: '4 ספרות ת.ז.' }, { key: 'phone', label: 'טלפון' },
          { key: 'email', label: 'מייל' }, { key: 'customer_type', label: 'סוג', value: (r) => CUSTOMER_TYPES[r.customer_type] },
          { key: 'source', label: 'מקור', value: (r) => LEAD_SOURCES[r.source] }, { key: 'status', label: 'סטטוס' },
          { key: 'created_at', label: 'נוצר', value: (r) => formatDate(r.created_at) },
        ],
      }),
      leads: async () => ({
        rows: await db.all('SELECT * FROM leads WHERE created_at >= ? AND created_at < ? ORDER BY created_at', fromIso, toIso),
        columns: [
          { key: 'full_name', label: 'שם' }, { key: 'phone', label: 'טלפון' }, { key: 'email', label: 'מייל' },
          { key: 'source', label: 'מקור', value: (r) => LEAD_SOURCES[r.source] },
          { key: 'status', label: 'סטטוס', value: (r) => LEAD_STATUSES[r.status] },
          { key: 'created_at', label: 'נוצר', value: (r) => formatDate(r.created_at) },
          { key: 'converted_at', label: 'הומר', value: (r) => (r.converted_at ? formatDate(r.converted_at) : '') },
        ],
      }),
      cases: async () => ({
        rows: await db.all(
          `SELECT k.*, cu.full_name, ct.name AS type_name, s.label AS status_label FROM cases k
           JOIN customers cu ON cu.id = k.customer_id JOIN case_types ct ON ct.id = k.case_type_id JOIN case_statuses s ON s.key = k.status
           WHERE k.created_at >= ? AND k.created_at < ? ORDER BY k.created_at`, fromIso, toIso),
        columns: [
          { key: 'full_name', label: 'לקוח' }, { key: 'type_name', label: 'סוג תיק' }, { key: 'tax_year', label: 'שנת מס' },
          { key: 'status_label', label: 'סטטוס' }, { key: 'created_at', label: 'נפתח', value: (r) => formatDate(r.created_at) },
          { key: 'target_date', label: 'יעד', value: (r) => (r.target_date ? formatDate(r.target_date) : '') },
          { key: 'closed_at', label: 'נסגר', value: (r) => (r.closed_at ? formatDate(r.closed_at) : '') },
        ],
      }),
      tasks: async () => ({
        rows: await db.all(
          `SELECT t.*, cu.full_name FROM tasks t LEFT JOIN customers cu ON cu.id = t.customer_id
           WHERE t.created_at >= ? AND t.created_at < ? ORDER BY t.due_date`, fromIso, toIso),
        columns: [
          { key: 'title', label: 'משימה' }, { key: 'full_name', label: 'לקוח' },
          { key: 'due_date', label: 'יעד', value: (r) => (r.due_date ? formatDate(r.due_date) : '') },
          { key: 'priority', label: 'עדיפות', value: (r) => TASK_PRIORITIES[r.priority] },
          { key: 'status', label: 'סטטוס', value: (r) => TASK_STATUSES[r.status] },
        ],
      }),
      payment_requests: async () => ({
        rows: await db.all(
          `SELECT p.*, cu.full_name, (SELECT COALESCE(SUM(t.amount_agorot),0) FROM payment_transactions t WHERE t.payment_request_id = p.id) AS paid
           FROM payment_requests p JOIN customers cu ON cu.id = p.customer_id
           WHERE p.request_date BETWEEN ? AND ? ORDER BY p.request_date`, from, to),
        columns: [
          { key: 'request_date', label: 'תאריך דרישה', value: (r) => formatDate(r.request_date) },
          { key: 'full_name', label: 'לקוח' }, { key: 'description', label: 'תיאור' },
          { key: 'amount_agorot', label: 'סכום צפוי (₪)', value: (r) => agorotToShekelString(r.amount_agorot) },
          { key: 'paid', label: 'התקבל בפועל (₪)', value: (r) => agorotToShekelString(r.paid) },
          { key: 'remaining', label: 'יתרה (₪)', value: (r) => agorotToShekelString(Math.max(0, r.amount_agorot - r.paid)) },
          { key: 'status', label: 'סטטוס', value: (r) => PAYMENT_REQUEST_STATUSES[r.status] },
        ],
      }),
      transactions: async () => ({
        rows: await db.all(
          `SELECT t.*, cu.full_name, p.description, r.status AS receipt_status, r.receipt_number, r.is_mock
           FROM payment_transactions t JOIN payment_requests p ON p.id = t.payment_request_id
           JOIN customers cu ON cu.id = p.customer_id LEFT JOIN receipts r ON r.transaction_id = t.id
           WHERE t.paid_date BETWEEN ? AND ? ORDER BY t.paid_date`, from, to),
        columns: [
          { key: 'paid_date', label: 'תאריך תשלום', value: (r) => formatDate(r.paid_date) },
          { key: 'full_name', label: 'לקוח' }, { key: 'description', label: 'עבור' },
          { key: 'amount_agorot', label: 'סכום שהתקבל (₪)', value: (r) => agorotToShekelString(r.amount_agorot) },
          { key: 'method', label: 'אמצעי', value: (r) => PAYMENT_METHODS[r.method] },
          { key: 'bank_reference', label: 'אסמכתא' },
          { key: 'receipt_status', label: 'קבלה', value: (r) => RECEIPT_STATUSES[r.receipt_status] ?? '' },
          { key: 'receipt_number', label: 'מספר קבלה', value: (r) => (r.is_mock ? `${r.receipt_number} (הדמה)` : r.receipt_number ?? '') },
        ],
      }),
    };
    if (!Object.hasOwn(exporters, dataset)) throw new HttpError('סוג דוח לא מוכר');
    const { rows, columns } = await exporters[dataset]();
    await audit(ctx, 'report.export', 'report', dataset, { rows: rows.length, from, to });
    return new Response(toCsv(rows, columns), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="refoundit-${dataset}-${from}_${to}.csv"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });
}
