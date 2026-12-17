// ============================================================
// Receipt issuing. Payment confirmation, receipt creation and receipt
// email are separate steps with separate timeline events:
//   1. payment confirmed  → transaction + receipt row (status 'pending')
//   2. issueReceipt       → provider call → 'issued' | 'failed'
//   3. sendReceiptEmail   → provider email → email_status
// A failed receipt never undoes the payment.
//
// Duplicate prevention:
//   • receipts.transaction_id is UNIQUE (one receipt per payment)
//   • the provider gets a stable idempotency key per payment
//   • an atomic status claim stops two concurrent issue attempts
//   • when the provider may have created a receipt but we don't know
//     (timeout, 5xx) and it isn't idempotent, the receipt is flagged
//     outcome_unknown and a retry requires an explicit manual check.
// ============================================================
import { formatILS } from '../../../shared/crm/format.js';
import { HttpError, notFound, nowIso } from '../db.js';
import { activityStmts, auditStmt, logIntegration } from '../events.js';
import { ProviderError, getReceiptProvider } from './providers.js';

const STALE_ISSUING_MS = 5 * 60 * 1000;

async function loadReceiptContext(db, receiptId) {
  const row = await db.first(
    `SELECT r.*, t.amount_agorot, t.paid_date, t.method, t.bank_reference,
            pr.id AS payment_request_id, pr.description, pr.case_id,
            cu.id AS customer_id, cu.full_name, cu.email, cu.phone, cu.address
     FROM receipts r
     JOIN payment_transactions t ON t.id = r.transaction_id
     JOIN payment_requests pr ON pr.id = t.payment_request_id
     JOIN customers cu ON cu.id = pr.customer_id
     WHERE r.id = ?`,
    receiptId
  );
  if (!row) throw notFound('הקבלה');
  return row;
}

const publicReceipt = (db, id) => db.first('SELECT * FROM receipts WHERE id = ?', id);

/**
 * @param {{ confirmUnknown?: boolean }} options confirmUnknown — the owner checked the
 *   provider's dashboard and confirmed no receipt exists for this payment
 */
export async function issueReceipt(ctx, receiptId, { confirmUnknown = false } = {}) {
  const { db, env } = ctx;
  const provider = getReceiptProvider(env);
  let receipt = await loadReceiptContext(db, receiptId);
  if (receipt.status === 'issued') return publicReceipt(db, receiptId);

  // An attempt that never finished (worker died mid-call) — its outcome is unknown.
  if (receipt.status === 'issuing') {
    const since = Date.parse(receipt.issuing_since ?? receipt.updated_at);
    if (Date.now() - since < STALE_ISSUING_MS) return publicReceipt(db, receiptId);
    await db.run(
      `UPDATE receipts SET status = 'failed', outcome_unknown = ?, last_error = ?, updated_at = ? WHERE id = ? AND status = 'issuing'`,
      provider.supportsIdempotency ? 0 : 1, 'ניסיון ההפקה הקודם נקטע', nowIso(), receiptId
    );
    receipt = await loadReceiptContext(db, receiptId);
  }

  if (receipt.outcome_unknown && !provider.supportsIdempotency && !confirmUnknown) {
    throw new HttpError(
      'ייתכן שהקבלה כבר נוצרה אצל ספק הקבלות. בדקו במערכת הספק שלא קיימת קבלה לתשלום זה, ואז אשרו ניסיון חוזר',
      409,
      { needsManualCheck: true }
    );
  }

  // Atomic claim: only one request can move pending/failed → issuing.
  const now = nowIso();
  const claimed = await db.run(
    `UPDATE receipts SET status = 'issuing', attempts = attempts + 1, issuing_since = ?, provider = ?, updated_at = ?
     WHERE id = ? AND status IN ('pending', 'failed')`,
    now, provider.name, now, receiptId
  );
  if (!claimed) return publicReceipt(db, receiptId);

  const started = Date.now();
  const timeline = {
    customer_id: receipt.customer_id,
    case_id: receipt.case_id,
    entity_type: 'receipt',
    entity_id: receiptId,
  };

  try {
    const result = await provider.createReceipt({
      idempotencyKey: receipt.idempotency_key,
      customer: { name: receipt.full_name, email: receipt.email, phone: receipt.phone, address: receipt.address },
      amountAgorot: receipt.amount_agorot,
      paidDate: receipt.paid_date,
      method: receipt.method,
      description: receipt.description,
      bankReference: receipt.bank_reference,
    });
    const issuedAt = nowIso();
    await db.batch([
      db.stmt(
        `UPDATE receipts SET status = 'issued', receipt_number = ?, provider_ref = ?, is_mock = ?, outcome_unknown = 0,
           last_error = NULL, issued_at = ?, issuing_since = NULL, updated_at = ? WHERE id = ?`,
        result.receiptNumber, result.providerRef ?? null, provider.isMock ? 1 : 0, issuedAt, issuedAt, receiptId
      ),
      ...activityStmts(db, {
        ...timeline,
        type: 'receipt.issued',
        summary: `${provider.isMock ? 'קבלת הדמה' : 'קבלה'} ${result.receiptNumber} הופקה על ${formatILS(receipt.amount_agorot)}`,
      }),
      auditStmt(ctx, 'receipt.issued', 'receipt', receiptId, { provider: provider.name, mock: provider.isMock }),
    ]);
    await logIntegration(db, { provider: provider.name, operation: 'create_receipt', entity_id: receiptId, ok: true, started });
  } catch (err) {
    const known = err instanceof ProviderError;
    const message = known ? err.message : 'שגיאה לא צפויה מול ספק הקבלות';
    const outcomeUnknown = known ? err.outcomeUnknown : true;
    await db.batch([
      db.stmt(
        `UPDATE receipts SET status = 'failed', last_error = ?, outcome_unknown = ?, issuing_since = NULL, updated_at = ? WHERE id = ?`,
        message, outcomeUnknown && !provider.supportsIdempotency ? 1 : 0, nowIso(), receiptId
      ),
      ...activityStmts(db, { ...timeline, type: 'receipt.failed', summary: `הפקת הקבלה נכשלה: ${message}` }),
      auditStmt(ctx, 'receipt.failed', 'receipt', receiptId, { provider: provider.name }),
    ]);
    await logIntegration(db, {
      provider: provider.name, operation: 'create_receipt', entity_id: receiptId, ok: false,
      http_status: known ? err.httpStatus : null, error: message, started,
    });
    if (!known) console.error('Receipt provider threw:', err?.name, err?.message);
    return publicReceipt(db, receiptId);
  }

  await sendReceiptEmail(ctx, receiptId);
  return publicReceipt(db, receiptId);
}

/** Sends the issued receipt to the customer through the provider (never our own duplicate email). */
export async function sendReceiptEmail(ctx, receiptId) {
  const { db, env } = ctx;
  const provider = getReceiptProvider(env);
  const receipt = await loadReceiptContext(db, receiptId);
  if (receipt.status !== 'issued' || receipt.email_status === 'sent') return publicReceipt(db, receiptId);

  const timeline = { customer_id: receipt.customer_id, case_id: receipt.case_id, entity_type: 'receipt', entity_id: receiptId };
  const setEmail = (status, error = null) =>
    db.stmt(
      `UPDATE receipts SET email_status = ?, email_error = ?, email_sent_at = ?, updated_at = ? WHERE id = ?`,
      status, error, status === 'sent' ? nowIso() : null, nowIso(), receiptId
    );

  if (!provider.supportsEmail) {
    await setEmail('not_supported', 'הספק אינו שולח קבלות במייל. יש לשלוח ללקוח ידנית').run();
    return publicReceipt(db, receiptId);
  }
  if (!receipt.email) {
    await setEmail('failed', 'ללקוח אין כתובת מייל').run();
    return publicReceipt(db, receiptId);
  }

  const started = Date.now();
  try {
    await provider.sendReceiptEmail({ providerRef: receipt.provider_ref, email: receipt.email });
    await db.batch([
      setEmail('sent'),
      ...activityStmts(db, { ...timeline, type: 'receipt.emailed', summary: `קבלה ${receipt.receipt_number} נשלחה ללקוח במייל` }),
    ]);
    await logIntegration(db, { provider: provider.name, operation: 'send_receipt_email', entity_id: receiptId, ok: true, started });
  } catch (err) {
    const message = err instanceof ProviderError ? err.message : 'שגיאה בשליחת הקבלה במייל';
    await db.batch([
      setEmail('failed', message),
      ...activityStmts(db, { ...timeline, type: 'receipt.email_failed', summary: `שליחת הקבלה במייל נכשלה: ${message}` }),
    ]);
    await logIntegration(db, { provider: provider.name, operation: 'send_receipt_email', entity_id: receiptId, ok: false, error: message, started });
  }
  return publicReceipt(db, receiptId);
}
