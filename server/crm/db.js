// ============================================================
// Thin wrapper over the D1 binding (env.CRM_DB).
// Every query is a prepared statement with bound parameters —
// never build SQL from user input.
// ============================================================

const bindable = (params) => params.map((p) => (p === undefined ? null : p));

export function createDb(d1) {
  const stmt = (sql, ...params) => d1.prepare(sql).bind(...bindable(params));
  return {
    stmt,
    async all(sql, ...params) {
      const result = await stmt(sql, ...params).all();
      return result.results ?? [];
    },
    async first(sql, ...params) {
      return (await stmt(sql, ...params).first()) ?? null;
    },
    /** @returns {Promise<number>} rows changed */
    async run(sql, ...params) {
      const result = await stmt(sql, ...params).run();
      return result.meta?.changes ?? 0;
    },
    /** Runs statements in one transaction; all succeed or all roll back. */
    batch(statements) {
      return d1.batch(statements.filter(Boolean));
    },
  };
}

export const uuid = () => crypto.randomUUID();
export const nowIso = () => new Date().toISOString();

/** LIKE pattern with % and _ escaped (use with ESCAPE '\'). */
export const likePattern = (text) => `%${String(text).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export function parseJson(text, fallback) {
  try {
    return text ? JSON.parse(text) : fallback;
  } catch {
    return fallback;
  }
}

export class HttpError extends Error {
  constructor(message, status = 400, data = undefined) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export const notFound = (what = 'הרשומה') => new HttpError(`${what} לא נמצאה`, 404);

/** Fetch one row by id or throw 404. `table` is always a literal from our code, never input. */
export async function mustGet(db, table, id, what) {
  const row = await db.first(`SELECT * FROM ${table} WHERE id = ?`, id);
  if (!row) throw notFound(what);
  return row;
}
