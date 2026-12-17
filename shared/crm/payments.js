// Payment request balance — derived only from transactions the owner confirmed manually.

export const PAYMENT_STATUS = {
  open: 'open',
  partial: 'partial',
  paid: 'paid',
  cancelled: 'cancelled',
};

/**
 * @param {{ amount_agorot: number, status?: string }} request
 * @param {{ amount_agorot: number }[]} transactions confirmed transactions of this request
 * @returns {{ requested: number, paid: number, remaining: number, status: string }}
 */
export function summarizePayment(request, transactions = []) {
  const requested = Number(request.amount_agorot) || 0;
  const paid = transactions.reduce((sum, t) => sum + (Number(t.amount_agorot) || 0), 0);
  const remaining = Math.max(0, requested - paid);
  let status;
  if (request.status === PAYMENT_STATUS.cancelled) status = PAYMENT_STATUS.cancelled;
  else if (paid <= 0) status = PAYMENT_STATUS.open;
  else if (paid < requested) status = PAYMENT_STATUS.partial;
  else status = PAYMENT_STATUS.paid;
  return { requested, paid, remaining, status };
}

/**
 * Validates a manual confirmation amount against the outstanding balance.
 * Returns an error message (Hebrew) or null.
 */
export function checkConfirmationAmount(summary, amountAgorot) {
  if (summary.status === PAYMENT_STATUS.cancelled) return 'דרישת התשלום בוטלה';
  if (!Number.isInteger(amountAgorot) || amountAgorot <= 0) return 'יש להזין סכום חיובי';
  if (summary.remaining <= 0) return 'דרישת התשלום כבר שולמה במלואה';
  if (amountAgorot > summary.remaining) {
    return 'הסכום גבוה מהיתרה לתשלום. אם הלקוח שילם יותר, עדכנו קודם את סכום הדרישה';
  }
  return null;
}
