// Payment requests → manually confirmed transactions → receipts.
// Nothing here ever marks money as received without the owner's explicit confirmation.
import { formatILS } from '../../../shared/crm/format.js';
import { checkConfirmationAmount, summarizePayment } from '../../../shared/crm/payments.js';
import { paymentConfirmSpec, paymentRequestSpec, validate } from '../../../shared/crm/validate.js';
import { json } from '../../http.js';
import { emit } from '../automation.js';
import { HttpError, mustGet, nowIso, uuid } from '../db.js';
import { activityStmts, auditStmt } from '../events.js';
import { issueReceipt, sendReceiptEmail } from '../receipts/issue.js';
import { getReceiptProvider } from '../receipts/providers.js';

const invalid = (errors) => new HttpError(Object.values(errors)[0], 400, { fields: errors });

const PAID_SUM = '(SELECT COALESCE(SUM(t.amount_agorot), 0) FROM payment_transactions t WHERE t.payment_request_id = p.id)';

const REQUEST_SELECT = `
  SELECT p.*, cu.full_name AS customer_name, ct.name AS case_type_name, k.tax_year AS case_tax_year,
         ${PAID_SUM} AS paid
  FROM payment_requests p
  JOIN customers cu ON cu.id = p.customer_id
  LEFT JOIN cases k ON k.id = p.case_id
  LEFT JOIN case_types ct ON ct.id = k.case_type_id`;

/** Recomputes the derived status from confirmed transactions (cancelled stays cancelled). */
export const refreshStatusStmt = (db, requestId) =>
  db.stmt(
    `UPDATE payment_requests AS p SET status = CASE
        WHEN p.status = 'cancelled' THEN 'cancelled'
        WHEN ${PAID_SUM} >= p.amount_agorot THEN 'paid'
        WHEN ${PAID_SUM} > 0 THEN 'partial'
        ELSE 'open' END,
      updated_at = ?
     WHERE p.id = ?`,
    nowIso(), requestId
  );

async function loadRequest(db, id) {
  const request = await db.first(`${REQUEST_SELECT} WHERE p.id = ?`, id);
  if (!request) throw new HttpError('דרישת התשלום לא נמצאה', 404);
  const transactions = await db.all(
    `SELECT t.*, r.id AS receipt_id, r.status AS receipt_status, r.receipt_number, r.is_mock, r.last_error AS receipt_error,
            r.outcome_unknown, r.email_status, r.email_error
     FROM payment_transactions t LEFT JOIN receipts r ON r.transaction_id = t.id
     WHERE t.payment_request_id = ? ORDER BY t.paid_date, t.confirmed_at`,
    id
  );
  return { ...request, ...summarizePayment(request, transactions), transactions };
}

export function register(r) {
  r.get('payment-requests', async ({ db, query }) => {
    const status = query.get('status') ?? '';
    const customerId = query.get('customer_id') ?? '';
    const outstanding = query.get('outstanding') === '1';
    const rows = await db.all(
      `${REQUEST_SELECT}
       WHERE (? = '' OR p.status = ?) AND (? = '' OR p.customer_id = ?)
         AND (? = 0 OR p.status IN ('open','partial'))
       ORDER BY p.request_date DESC, p.created_at DESC LIMIT 500`,
      status, status, customerId, customerId, outstanding ? 1 : 0
    );
    return rows.map((row) => ({ ...row, remaining: Math.max(0, row.amount_agorot - row.paid) }));
  });

  r.post('payment-requests', async (ctx) => {
    const { db } = ctx;
    const { value, errors } = validate(paymentRequestSpec, await ctx.body());
    if (errors) throw invalid(errors);
    await mustGet(db, 'customers', value.customer_id, 'הלקוח');
    if (value.case_id) {
      const item = await mustGet(db, 'cases', value.case_id, 'התיק');
      if (item.customer_id !== value.customer_id) throw new HttpError('התיק אינו שייך ללקוח');
    }
    const id = uuid();
    const now = nowIso();
    await db.batch([
      db.stmt(
        `INSERT INTO payment_requests (id, customer_id, case_id, amount_agorot, description, request_date, expected_method,
           status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
        id, value.customer_id, value.case_id, value.amount, value.description, value.request_date,
        value.expected_method, now, now
      ),
      ...activityStmts(db, {
        customer_id: value.customer_id, case_id: value.case_id, entity_type: 'payment_request', entity_id: id,
        type: 'payment.requested', summary: `נוצרה דרישת תשלום: ${formatILS(value.amount)}, ${value.description}`,
      }),
      auditStmt(ctx, 'payment_request.create', 'payment_request', id, { amount: value.amount }),
    ]);
    return json(await loadRequest(db, id), 201);
  });

  r.get('payment-requests/:id', ({ db, params }) => loadRequest(db, params.id));

  r.patch('payment-requests/:id', async (ctx) => {
    const { db, params } = ctx;
    const current = await loadRequest(db, params.id);
    const body = await ctx.body();
    const { value, errors } = validate(
      { amount: paymentRequestSpec.amount, description: paymentRequestSpec.description, expected_method: paymentRequestSpec.expected_method },
      body,
      { partial: true }
    );
    if (errors) throw invalid(errors);
    if (value.amount !== undefined && value.amount < current.paid) {
      throw new HttpError(`הסכום לא יכול להיות נמוך ממה שכבר שולם (${formatILS(current.paid)})`);
    }
    const next = { ...current, ...value, amount_agorot: value.amount ?? current.amount_agorot };
    const statements = [
      db.stmt('UPDATE payment_requests SET amount_agorot = ?, description = ?, expected_method = ?, updated_at = ? WHERE id = ?',
        next.amount_agorot, next.description, next.expected_method, nowIso(), current.id),
    ];
    if (body.cancel === true) {
      if (current.paid > 0) throw new HttpError('אי אפשר לבטל דרישה שכבר התקבל עליה תשלום');
      statements.push(db.stmt("UPDATE payment_requests SET status = 'cancelled' WHERE id = ?", current.id));
    } else {
      statements.push(refreshStatusStmt(db, current.id));
    }
    statements.push(
      ...activityStmts(db, {
        customer_id: current.customer_id, case_id: current.case_id, entity_type: 'payment_request', entity_id: current.id,
        type: body.cancel ? 'payment.cancelled' : 'payment.updated',
        summary: body.cancel ? `דרישת התשלום בוטלה: ${current.description}` : `דרישת התשלום עודכנה: ${formatILS(next.amount_agorot)}`,
      }),
      auditStmt(ctx, body.cancel ? 'payment_request.cancel' : 'payment_request.update', 'payment_request', current.id, { amount: next.amount_agorot })
    );
    await db.batch(statements);
    return loadRequest(db, current.id);
  });

  /**
   * "Confirm Payment Received" — the owner checked the bank and confirms money arrived.
   * body: { amount, paid_date, method, bank_reference?, note?, confirm: true }
   * Records the transaction + a pending receipt atomically, then fires payment.confirmed
   * (whose default rule issues the receipt). Receipt failure never undoes the payment.
   */
  r.post('payment-requests/:id/confirm', async (ctx) => {
    const { db, env, params } = ctx;
    const body = await ctx.body();
    if (body.confirm !== true) throw new HttpError('יש לאשר במפורש שהכסף התקבל בפועל');
    const { value, errors } = validate(paymentConfirmSpec, body);
    if (errors) throw invalid(errors);

    const request = await loadRequest(db, params.id);
    const problem = checkConfirmationAmount(request, value.amount);
    if (problem) throw new HttpError(problem, 409);

    const transactionId = uuid();
    const receiptId = uuid();
    const now = nowIso();
    const provider = getReceiptProvider(env);
    // The guarded INSERT … SELECT adds the row only if it doesn't overpay (protects against a
    // double-click / concurrent confirm). If it inserts nothing, the receipt INSERT below fails
    // its foreign key and the whole batch rolls back.
    try {
      await db.batch([
        db.stmt(
          `INSERT INTO payment_transactions (id, payment_request_id, amount_agorot, paid_date, method, bank_reference, note, confirmed_at)
           SELECT ?, p.id, ?, ?, ?, ?, ?, ? FROM payment_requests p
           WHERE p.id = ? AND p.status != 'cancelled' AND ${PAID_SUM} + ? <= p.amount_agorot`,
          transactionId, value.amount, value.paid_date, value.method, value.bank_reference, value.note, now,
          request.id, value.amount
        ),
        db.stmt(
          `INSERT INTO receipts (id, transaction_id, provider, idempotency_key, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'pending', ?, ?)`,
          receiptId, transactionId, provider.name, `rf-receipt-${transactionId}`, now, now
        ),
        refreshStatusStmt(db, request.id),
        ...activityStmts(db, {
          customer_id: request.customer_id, case_id: request.case_id, entity_type: 'payment_transaction', entity_id: transactionId,
          type: 'payment.confirmed', summary: `התקבל תשלום: ${formatILS(value.amount)} (${request.description})`,
        }),
        auditStmt(ctx, 'payment.confirm', 'payment_transaction', transactionId, { request: request.id, amount: value.amount }),
      ]);
    } catch (err) {
      if (/FOREIGN KEY/i.test(err?.message ?? '')) throw new HttpError('התשלום כבר עודכן בינתיים. רעננו ונסו שוב', 409);
      throw err;
    }

    const automation = await emit(ctx, 'payment.confirmed', transactionId, {
      customer_id: request.customer_id, case_id: request.case_id, transaction_id: transactionId, receipt_id: receiptId,
      customer_name: request.customer_name, amount: value.amount,
    });
    return { request: await loadRequest(db, request.id), receipt: await db.first('SELECT * FROM receipts WHERE id = ?', receiptId), automation };
  });

  r.get('receipts', ({ db, query }) => {
    const status = query.get('status') ?? '';
    return db.all(
      `SELECT r.*, t.amount_agorot, t.paid_date, t.method, p.id AS payment_request_id, p.description,
              cu.id AS customer_id, cu.full_name AS customer_name
       FROM receipts r JOIN payment_transactions t ON t.id = r.transaction_id
       JOIN payment_requests p ON p.id = t.payment_request_id JOIN customers cu ON cu.id = p.customer_id
       WHERE (? = '' OR r.status = ? OR (? = 'not_issued' AND r.status != 'issued'))
       ORDER BY r.created_at DESC LIMIT 500`,
      status, status, status
    );
  });

  // Issue / retry. confirm_unknown: owner verified in the provider that no receipt exists.
  r.post('receipts/:id/issue', async (ctx) => {
    const body = await ctx.body().catch(() => ({}));
    await auditStmt(ctx, 'receipt.issue_request', 'receipt', ctx.params.id, { confirmUnknown: body.confirm_unknown === true }).run();
    return issueReceipt(ctx, ctx.params.id, { confirmUnknown: body.confirm_unknown === true });
  });

  r.post('receipts/:id/email', async (ctx) => {
    await mustGet(ctx.db, 'receipts', ctx.params.id, 'הקבלה');
    return sendReceiptEmail(ctx, ctx.params.id);
  });
}
