// {{placeholder}} rendering for WhatsApp / email templates, and CSV export.

const PLACEHOLDER_RE = /\{\{\s*([a-z_]+)\s*\}\}/g;

/**
 * Replaces {{key}} with vars[key]. Unknown or empty keys become '' and are reported,
 * so the UI can warn before the message is sent.
 */
export function renderTemplate(text, vars = {}) {
  const missing = new Set();
  const output = String(text ?? '').replace(PLACEHOLDER_RE, (_, key) => {
    const value = vars[key];
    if (value === undefined || value === null || value === '') {
      missing.add(key);
      return '';
    }
    return String(value);
  });
  return { text: output.replace(/[ \t]+\n/g, '\n').trim(), missing: [...missing] };
}

export const placeholdersIn = (text) =>
  [...new Set([...String(text ?? '').matchAll(PLACEHOLDER_RE)].map((m) => m[1]))];

export const firstName = (fullName) => String(fullName ?? '').trim().split(/\s+/)[0] ?? '';

/** Bullet list for {{missing_documents}}. */
export const bulletList = (items) => items.filter(Boolean).map((item) => `• ${item}`).join('\n');

// ---------- CSV ----------

/**
 * Cells that start with = + - @ (or tab / CR) are prefixed with ' so spreadsheet
 * apps don't evaluate them as formulas (CSV injection).
 */
function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * @param {object[]} rows
 * @param {{ key: string, label: string, value?: (row: object) => unknown }[]} columns
 * @returns {string} UTF-8 CSV with BOM so Excel shows Hebrew correctly
 */
export function toCsv(rows, columns) {
  const header = columns.map((c) => csvCell(c.label)).join(',');
  const lines = rows.map((row) =>
    columns.map((c) => csvCell(c.value ? c.value(row) : row[c.key])).join(',')
  );
  return `﻿${[header, ...lines].join('\r\n')}\r\n`;
}
