// Money (agorot integers), Israeli dates (Asia/Jerusalem) and phone helpers.

export const TIME_ZONE = 'Asia/Jerusalem';

// ---------- money ----------

/** "1,200.50" / "1200" / 1200.5 → 120050 agorot, or null when invalid / non-positive. */
export function parseShekels(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    return Math.round(value * 100);
  }
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[₪,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const agorot = Math.round(Number(cleaned) * 100);
  return agorot > 0 ? agorot : null;
}

const ilsFormatter = new Intl.NumberFormat('he-IL', {
  style: 'currency',
  currency: 'ILS',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** 120050 → "‏1,200.5 ₪" */
export const formatILS = (agorot) => ilsFormatter.format((Number(agorot) || 0) / 100);

/** 120050 → "1200.50" (for inputs / CSV) */
export const agorotToShekelString = (agorot) => ((Number(agorot) || 0) / 100).toFixed(2);

// ---------- dates ----------

const dateKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Calendar date in Israel, 'YYYY-MM-DD'. */
export const dateKey = (date = new Date()) => dateKeyFormatter.format(date);

export const todayKey = () => dateKey(new Date());

export const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDateKey(value) {
  if (typeof value !== 'string' || !DATE_KEY_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** 'YYYY-MM-DD' + n days → 'YYYY-MM-DD' (calendar arithmetic, no time zone drift). */
export function addDays(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

/** 'YYYY-MM-DD' → 'DD/MM/YYYY'; ISO timestamp → Israeli calendar date 'DD/MM/YYYY'. */
export function formatDate(value) {
  if (!value) return '—';
  const key = DATE_KEY_RE.test(value) ? value : dateKey(new Date(value));
  const [y, m, d] = key.split('-');
  return `${d}/${m}/${y}`;
}

const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** ISO timestamp → 'DD/MM/YYYY HH:MM' in Israel time. */
export function formatDateTime(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${formatDate(iso)} ${timeFormatter.format(date)}`;
}

const offsetFormatter = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, timeZoneName: 'shortOffset' });

/** UTC ISO instant at which an Israeli calendar day starts (handles DST). */
export function israelDayStartIso(key) {
  const [y, m, d] = key.split('-').map(Number);
  const noon = new Date(Date.UTC(y, m - 1, d, 12));
  const label = offsetFormatter.formatToParts(noon).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT+2';
  const match = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(label);
  const minutes = match ? (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3] ?? 0)) : 120;
  return new Date(Date.UTC(y, m - 1, d) - minutes * 60_000).toISOString();
}

/** Whole days between two 'YYYY-MM-DD' keys (b − a). */
export function daysBetween(a, b) {
  const toUtc = (key) => {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

// ---------- phone ----------

/**
 * Israeli phone → international digits for wa.me ("0541234567" → "972541234567").
 * Returns '' when it doesn't look like a phone number.
 */
export function normalizePhone(value) {
  if (typeof value !== 'string') return '';
  let digits = value.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  else if (digits.startsWith('00')) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = `972${digits.slice(1)}`;
  digits = digits.replace(/\D/g, '');
  if (digits.startsWith('9720')) digits = `972${digits.slice(4)}`;
  return /^\d{9,15}$/.test(digits) ? digits : '';
}

/** wa.me link that opens a chat with the customer, text pre-filled (never auto-sent). */
export function whatsAppLink(phone, text = '') {
  const number = normalizePhone(phone);
  if (!number) return '';
  return `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

// ---------- Israeli ID ----------

/** Israeli ID check digit (Luhn variant). Accepts up to 9 digits, left-padded. */
export function isValidIsraeliId(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (!digits || digits.length > 9) return false;
  const padded = digits.padStart(9, '0');
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    let n = Number(padded[i]) * ((i % 2) + 1);
    if (n > 9) n -= 9;
    sum += n;
  }
  return sum % 10 === 0;
}
