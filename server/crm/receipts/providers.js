// ============================================================
// Receipt providers (official receipts / קבלות).
//
// Selected by env RECEIPT_PROVIDER: 'finbot' | 'mock' (default 'mock').
//
// Provider interface:
//   name, isMock, configured, supportsIdempotency, supportsEmail
//   createReceipt({ idempotencyKey, customer, amountAgorot, paidDate, method, description, bankReference })
//     → { receiptNumber, providerRef }
//   sendReceiptEmail({ providerRef, email }) → void
// Errors: throw ProviderError (retryable / outcomeUnknown flags drive safe retries).
// ============================================================
import { sha256Hex } from '../../crypto.js';

export class ProviderError extends Error {
  /**
   * @param {string} message safe to show in the UI (no customer data)
   * @param {{ retryable?: boolean, outcomeUnknown?: boolean, httpStatus?: number }} flags
   *   outcomeUnknown: the provider might have created the receipt (timeout, network drop, 5xx)
   */
  constructor(message, { retryable = false, outcomeUnknown = false, httpStatus = null } = {}) {
    super(message);
    this.retryable = retryable;
    this.outcomeUnknown = outcomeUnknown;
    this.httpStatus = httpStatus;
  }
}

/**
 * Development / demo provider. Receipt numbers are derived from the idempotency key,
 * so retrying the same payment always yields the same number. Never an official receipt.
 * Set MOCK_RECEIPT_FAIL=true to simulate a provider outage.
 */
export function mockProvider(env) {
  const fail = env.MOCK_RECEIPT_FAIL === 'true';
  return {
    name: 'mock',
    isMock: true,
    configured: true,
    supportsIdempotency: true,
    supportsEmail: true,
    async createReceipt({ idempotencyKey }) {
      if (fail) throw new ProviderError('ספק הדמה: כשל מדומה (MOCK_RECEIPT_FAIL)', { retryable: true });
      const digest = await sha256Hex(idempotencyKey);
      const number = String(parseInt(digest.slice(0, 8), 16) % 1_000_000).padStart(6, '0');
      return { receiptNumber: `MOCK-${number}`, providerRef: `mock_${digest.slice(0, 16)}` };
    },
    async sendReceiptEmail() {
      if (fail) throw new ProviderError('ספק הדמה: כשל מדומה בשליחת מייל', { retryable: true });
    },
  };
}

/**
 * Finbot adapter — NOT IMPLEMENTED YET.
 *
 * No public Finbot API documentation was available when this was written, so no
 * endpoint, auth scheme, or request schema has been assumed. Credentials are read from
 * Cloudflare secrets only (never the frontend):
 *   FINBOT_API_KEY   — secret
 *   FINBOT_API_URL   — base URL from Finbot's documentation
 * To finish: implement createReceipt / sendReceiptEmail from the official docs, set
 * supportsIdempotency / supportsEmail to what the API really offers, and map HTTP
 * errors to ProviderError (timeouts and 5xx → outcomeUnknown: true unless idempotent).
 */
export function finbotProvider(env) {
  const configured = Boolean(env.FINBOT_API_KEY && env.FINBOT_API_URL);
  const notImplemented = () => {
    throw new ProviderError(
      configured
        ? 'החיבור ל-Finbot עדיין לא מומש בקוד: נדרש תיעוד ה-API הרשמי. לא הופקה קבלה'
        : 'Finbot לא מוגדר (FINBOT_API_KEY / FINBOT_API_URL). לא הופקה קבלה',
      { retryable: false, outcomeUnknown: false }
    );
  };
  return {
    name: 'finbot',
    isMock: false,
    configured,
    implemented: false,
    supportsIdempotency: false,
    supportsEmail: false,
    createReceipt: async () => notImplemented(),
    sendReceiptEmail: async () => notImplemented(),
  };
}

export function getReceiptProvider(env) {
  return env.RECEIPT_PROVIDER === 'finbot' ? finbotProvider(env) : mockProvider(env);
}

/** Safe summary for the settings screen (booleans only, no secrets). */
export function providerInfo(env) {
  const provider = getReceiptProvider(env);
  return {
    name: provider.name,
    isMock: provider.isMock,
    configured: provider.configured,
    implemented: provider.implemented !== false,
    supportsEmail: provider.supportsEmail,
    supportsIdempotency: provider.supportsIdempotency,
  };
}
