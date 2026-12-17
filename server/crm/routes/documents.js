// CRM documents. Files live in the private R2 bucket under crm/docs/ and are only
// served through this authenticated API — no public or presigned URLs.
import { DOCUMENT_STATUSES } from '../../../shared/crm/constants.js';
import { documentReviewSpec, documentSpec, validate } from '../../../shared/crm/validate.js';
import { json } from '../../http.js';
import { emit } from '../automation.js';
import { casePayload, checkCaseDocuments } from '../cases.js';
import { HttpError, mustGet, nowIso, parseJson, uuid } from '../db.js';
import { activityStmts, auditStmt } from '../events.js';

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const invalid = (errors) => new HttpError(Object.values(errors)[0], 400, { fields: errors });

/** Detects the real file type from magic bytes (the browser-supplied type is not trusted). */
export function sniffFileType(bytes) {
  const ascii = (start, end) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes.length > 5 && ascii(0, 5) === '%PDF-') return { type: 'application/pdf', ext: 'pdf' };
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg' };
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return { type: 'image/png', ext: 'png' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { type: 'image/webp', ext: 'webp' };
  if (ascii(4, 8) === 'ftyp' && ['heic', 'heix', 'mif1', 'msf1'].includes(ascii(8, 12))) return { type: 'image/heic', ext: 'heic' };
  return null;
}

const safeFileName = (name) =>
  String(name ?? 'file').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').trim().slice(0, 120) || 'file';

async function readUpload(file) {
  if (!file || typeof file.arrayBuffer !== 'function') throw new HttpError('לא צורף קובץ');
  if (file.size > MAX_UPLOAD_BYTES) throw new HttpError('הקובץ גדול מ-15MB');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffFileType(bytes);
  if (!kind) throw new HttpError('סוג קובץ לא נתמך. אפשר להעלות PDF, JPG, PNG, WEBP או HEIC');
  return { bytes, kind, name: safeFileName(file.name) };
}

async function readForm(request) {
  try {
    return await request.formData();
  } catch {
    throw new HttpError('בקשה לא תקינה');
  }
}

/** Stores the file, updates the row, records history, and fires automations. */
async function attachFile(ctx, doc, upload) {
  const { db, env } = ctx;
  const key = `crm/docs/${doc.id}/${uuid()}.${upload.kind.ext}`;
  await env.DOCS_BUCKET.put(key, upload.bytes, { httpMetadata: { contentType: upload.kind.type } });
  const now = nowIso();
  try {
    await db.batch([
      db.stmt(
        `UPDATE crm_documents SET r2_key = ?, file_name = ?, content_type = ?, size_bytes = ?, status = 'uploaded',
           uploaded_at = ?, reviewed_at = NULL, review_note = '', updated_at = ? WHERE id = ?`,
        key, upload.name, upload.kind.type, upload.bytes.length, now, now, doc.id
      ),
      ...activityStmts(db, {
        customer_id: doc.customer_id, case_id: doc.case_id, entity_type: 'document', entity_id: doc.id,
        type: 'document.uploaded', summary: `הועלה מסמך: ${doc.name}`,
      }),
      auditStmt(ctx, 'document.upload', 'document', doc.id, { size: upload.bytes.length, type: upload.kind.type }),
    ]);
  } catch (err) {
    await env.DOCS_BUCKET.delete(key);
    throw err;
  }
  if (doc.r2_key) await env.DOCS_BUCKET.delete(doc.r2_key);
  const payload = doc.case_id ? await casePayload(db, doc.case_id) : { customer_id: doc.customer_id };
  await emit(ctx, 'document.uploaded', `${doc.id}:${key}`, { ...payload, category: doc.category, document_id: doc.id });
}

const DOC_SELECT = `
  SELECT d.*, cu.full_name AS customer_name, ct.name AS case_type_name, k.tax_year AS case_tax_year
  FROM crm_documents d
  JOIN customers cu ON cu.id = d.customer_id
  LEFT JOIN cases k ON k.id = d.case_id
  LEFT JOIN case_types ct ON ct.id = k.case_type_id`;

export function register(r) {
  r.get('documents', async ({ db, query }) => {
    const where = [];
    const params = [];
    for (const key of ['customer_id', 'case_id', 'status', 'category']) {
      const v = query.get(key);
      if (v) {
        where.push(`d.${key} = ?`);
        params.push(v);
      }
    }
    if (query.get('outstanding') === '1') where.push("d.status IN ('requested','missing','rejected','expired')");
    if (query.get('to_review') === '1') where.push("d.status IN ('uploaded','under_review')");
    return db.all(
      `${DOC_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY d.updated_at DESC LIMIT 500`,
      ...params
    );
  });

  // multipart: meta (JSON: customer_id, case_id?, name, category, required?) + optional file
  r.post('documents', async (ctx) => {
    const { db } = ctx;
    const form = await readForm(ctx.request);
    const { value, errors } = validate(documentSpec, parseJson(form.get('meta'), {}));
    if (errors) throw invalid(errors);
    await mustGet(db, 'customers', value.customer_id, 'הלקוח');
    if (value.case_id) {
      const item = await mustGet(db, 'cases', value.case_id, 'התיק');
      if (item.customer_id !== value.customer_id) throw new HttpError('התיק אינו שייך ללקוח');
    }
    const file = form.get('file');
    const upload = file && typeof file !== 'string' ? await readUpload(file) : null;
    const id = uuid();
    const now = nowIso();
    await db.batch([
      db.stmt(
        `INSERT INTO crm_documents (id, customer_id, case_id, name, category, status, required, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'requested', ?, ?, ?)`,
        id, value.customer_id, value.case_id, value.name, value.category, value.required ? 1 : 0, now, now
      ),
      ...(upload
        ? []
        : activityStmts(db, {
            customer_id: value.customer_id, case_id: value.case_id, entity_type: 'document', entity_id: id,
            type: 'document.requested', summary: `נדרש מסמך: ${value.name}`,
          })),
    ]);
    if (upload) await attachFile(ctx, await mustGet(db, 'crm_documents', id), upload);
    return json(await db.first(`${DOC_SELECT} WHERE d.id = ?`, id), 201);
  });

  r.post('documents/:id/file', async (ctx) => {
    const { db, params } = ctx;
    const doc = await mustGet(db, 'crm_documents', params.id, 'המסמך');
    const form = await readForm(ctx.request);
    await attachFile(ctx, doc, await readUpload(form.get('file')));
    return db.first(`${DOC_SELECT} WHERE d.id = ?`, doc.id);
  });

  r.get('documents/:id/file', async (ctx) => {
    const { db, env, params } = ctx;
    const doc = await mustGet(db, 'crm_documents', params.id, 'המסמך');
    if (!doc.r2_key) throw new HttpError('לא הועלה קובץ למסמך זה', 404);
    const object = await env.DOCS_BUCKET.get(doc.r2_key);
    if (!object) throw new HttpError('הקובץ לא נמצא באחסון', 404);
    await audit(ctx, doc.id);
    return new Response(object.body, {
      headers: {
        'Content-Type': doc.content_type || 'application/octet-stream',
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(doc.file_name || 'file')}`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'",
      },
    });
  });

  r.patch('documents/:id', async (ctx) => {
    const { db, params } = ctx;
    const doc = await mustGet(db, 'crm_documents', params.id, 'המסמך');
    const { value, errors } = validate(
      { name: documentSpec.name, category: documentSpec.category, required: documentSpec.required },
      await ctx.body(),
      { partial: true }
    );
    if (errors) throw invalid(errors);
    const next = { ...doc, ...value, required: 'required' in value ? (value.required ? 1 : 0) : doc.required };
    await db.run('UPDATE crm_documents SET name = ?, category = ?, required = ?, updated_at = ? WHERE id = ?',
      next.name, next.category, next.required, nowIso(), doc.id);
    await checkCaseDocuments(ctx, doc.case_id);
    return db.first(`${DOC_SELECT} WHERE d.id = ?`, doc.id);
  });

  // Internal review: approve / reject / mark missing / expired.
  r.post('documents/:id/review', async (ctx) => {
    const { db, params } = ctx;
    const doc = await mustGet(db, 'crm_documents', params.id, 'המסמך');
    const { value, errors } = validate(documentReviewSpec, await ctx.body());
    if (errors) throw invalid(errors);
    if (['approved', 'under_review'].includes(value.status) && !doc.r2_key) {
      throw new HttpError('אי אפשר לאשר מסמך שלא הועלה לו קובץ');
    }
    const now = nowIso();
    await db.batch([
      db.stmt('UPDATE crm_documents SET status = ?, review_note = ?, reviewed_at = ?, updated_at = ? WHERE id = ?',
        value.status, value.review_note, now, now, doc.id),
      ...activityStmts(db, {
        customer_id: doc.customer_id, case_id: doc.case_id, entity_type: 'document', entity_id: doc.id,
        type: `document.${value.status}`,
        summary: `מסמך "${doc.name}": ${DOCUMENT_STATUSES[value.status]}${value.review_note ? ` (${value.review_note})` : ''}`,
      }),
      auditStmt(ctx, 'document.review', 'document', doc.id, { status: value.status }),
    ]);
    if (value.status === 'rejected') {
      const payload = doc.case_id ? await casePayload(db, doc.case_id) : { customer_id: doc.customer_id };
      await emit(ctx, 'document.rejected', `${doc.id}:${now}`, { ...payload, category: doc.category, document_id: doc.id });
    }
    if (value.status === 'approved') await checkCaseDocuments(ctx, doc.case_id);
    return db.first(`${DOC_SELECT} WHERE d.id = ?`, doc.id);
  });

  r.delete('documents/:id', async (ctx) => {
    const { db, env, params } = ctx;
    const doc = await mustGet(db, 'crm_documents', params.id, 'המסמך');
    await db.batch([
      db.stmt('DELETE FROM crm_documents WHERE id = ?', doc.id),
      ...activityStmts(db, {
        customer_id: doc.customer_id, case_id: doc.case_id, entity_type: 'document', entity_id: doc.id,
        type: 'document.deleted', summary: `נמחק מסמך: ${doc.name}`,
      }),
      auditStmt(ctx, 'document.delete', 'document', doc.id),
    ]);
    if (doc.r2_key) await env.DOCS_BUCKET.delete(doc.r2_key);
    return { ok: true };
  });
}

const audit = (ctx, id) => auditStmt(ctx, 'document.download', 'document', id).run();
