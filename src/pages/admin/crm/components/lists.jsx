// Reusable lists used on the dashboard, customer profile, case page and module pages.
import { useRef, useState } from 'react';
import { HiOutlineCheck, HiOutlineEye, HiOutlinePencil, HiOutlineTrash, HiOutlineUpload } from 'react-icons/hi';
import { DOCUMENT_CATEGORIES, options, PAYMENT_METHODS } from '@shared/crm/constants.js';
import { formatDate, formatILS } from '@shared/crm/format.js';
import { crmApi, openCrmFile, useCrmMutation } from '../api';
import { paths } from '../router';
import {
  Button,
  CrmLink,
  DataTable,
  Dialog,
  EntityForm,
  IconButton,
  Muted,
  Row,
  SmallSelect,
  useAction,
  useFeedback,
} from '../ui';
import { DocStatusBadge, DueDate, OwnerLinks, PaymentStatusBadge, PriorityBadge, ReceiptBadge, TaskStatusBadge } from './common';
import { ConfirmPaymentDialog, PaymentRequestDialog, TaskDialog } from './forms';
import { MessageDialog } from './messaging';

// ---------- tasks ----------
export function TaskTable({ tasks, showOwner = true, empty = 'אין משימות' }) {
  const run = useAction();
  const update = useCrmMutation(({ id, ...body }) => crmApi.patch(`tasks/${id}`, body));
  const remove = useCrmMutation((id) => crmApi.del(`tasks/${id}`));
  const { confirm } = useFeedback();
  const [editing, setEditing] = useState(null);
  const done = (t) => ['completed', 'cancelled'].includes(t.status);

  const columns = [
    {
      key: 'done', label: '', width: '44px',
      render: (t) => (
        <IconButton
          type="button"
          aria-label={done(t) ? `החזרת המשימה "${t.title}" לפתוחה` : `סימון המשימה "${t.title}" כהושלמה`}
          onClick={() => run(() => update.mutateAsync({ id: t.id, status: done(t) ? 'open' : 'completed' }), done(t) ? 'המשימה נפתחה מחדש' : 'המשימה הושלמה')}
          style={done(t) ? { background: '#27AE60', color: '#fff', borderColor: '#27AE60' } : undefined}
        >
          <HiOutlineCheck aria-hidden="true" />
        </IconButton>
      ),
    },
    {
      key: 'title', label: 'משימה',
      render: (t) => (
        <div>
          <strong style={done(t) ? { textDecoration: 'line-through' } : undefined}>{t.title}</strong>
          {t.source === 'automation' && <Muted as="span" style={{ fontSize: 12 }}> · אוטומטית</Muted>}
          {t.description && <Muted style={{ fontSize: 13 }}>{t.description}</Muted>}
        </div>
      ),
    },
    ...(showOwner ? [{ key: 'owner', label: 'שיוך', render: (t) => <OwnerLinks row={t} /> }] : []),
    { key: 'due', label: 'יעד', render: (t) => <DueDate value={t.due_date} done={done(t)} /> },
    { key: 'priority', label: 'עדיפות', render: (t) => <PriorityBadge priority={t.priority} /> },
    {
      key: 'status', label: 'סטטוס',
      render: (t) => (
        <SmallSelect
          aria-label={`סטטוס המשימה ${t.title}`}
          value={t.status}
          onChange={(e) => run(() => update.mutateAsync({ id: t.id, status: e.target.value }), 'הסטטוס עודכן')}
        >
          {options.taskStatuses.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </SmallSelect>
      ),
    },
    {
      key: 'actions', label: 'פעולות',
      render: (t) => (
        <Row style={{ gap: 6 }}>
          <IconButton type="button" aria-label={`עריכת המשימה ${t.title}`} onClick={() => setEditing(t)}>
            <HiOutlinePencil aria-hidden="true" />
          </IconButton>
          <IconButton
            type="button"
            $danger
            aria-label={`מחיקת המשימה ${t.title}`}
            onClick={async () => {
              if (await confirm({ title: 'מחיקת משימה', message: `למחוק את המשימה "${t.title}"?`, confirmLabel: 'מחיקה', danger: true })) {
                run(() => remove.mutateAsync(t.id), 'המשימה נמחקה');
              }
            }}
          >
            <HiOutlineTrash aria-hidden="true" />
          </IconButton>
        </Row>
      ),
    },
  ];
  return (
    <>
      <DataTable columns={columns} rows={tasks} empty={empty} caption="משימות" rowTone={(t) => (done(t) ? 'muted' : undefined)} />
      <TaskDialog open={Boolean(editing)} task={editing} onClose={() => setEditing(null)} />
    </>
  );
}

// ---------- documents ----------
function UploadButton({ doc }) {
  const inputRef = useRef(null);
  const run = useAction();
  const upload = useCrmMutation((file) => {
    const form = new FormData();
    form.append('file', file);
    return crmApi.upload(`documents/${doc.id}/file`, form);
  });
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        hidden
        accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,.heic"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) run(() => upload.mutateAsync(file), 'הקובץ הועלה').finally(() => (e.target.value = ''));
        }}
      />
      <IconButton type="button" onClick={() => inputRef.current?.click()} disabled={upload.isPending} aria-label={`העלאת קובץ למסמך ${doc.name}`}>
        <HiOutlineUpload aria-hidden="true" />
        {upload.isPending ? 'מעלה…' : doc.r2_key ? 'החלפה' : 'העלאה'}
      </IconButton>
    </>
  );
}

export function ReviewDialog({ doc, onClose }) {
  const { toast } = useFeedback();
  const review = useCrmMutation((body) => crmApi.post(`documents/${doc.id}/review`, body));
  if (!doc) return null;
  return (
    <Dialog open={Boolean(doc)} onClose={onClose} title={`בדיקת מסמך: ${doc.name}`} width={560}>
      {doc.r2_key ? (
        <Button size="sm" variant="outline" onClick={() => openCrmFile(`documents/${doc.id}/file`).catch((e) => toast(e.message, 'error'))}>
          פתיחת הקובץ
          <HiOutlineEye aria-hidden="true" />
        </Button>
      ) : (
        <Muted>עדיין לא הועלה קובץ.</Muted>
      )}
      <EntityForm
        fields={[
          {
            name: 'status', label: 'סטטוס', type: 'select',
            options: options.documentStatuses.filter((o) => doc.r2_key || !['approved', 'under_review', 'uploaded'].includes(o.value)),
          },
          { name: 'review_note', label: 'הערה (תופיע ביומן)', type: 'textarea' },
        ]}
        initial={{ status: doc.r2_key ? 'approved' : 'missing', review_note: doc.review_note ?? '' }}
        onCancel={onClose}
        submitLabel="שמירת בדיקה"
        onSubmit={async (values) => {
          await review.mutateAsync(values);
          toast('סטטוס המסמך עודכן');
          onClose();
        }}
      />
    </Dialog>
  );
}

export function DocumentTable({ documents, showOwner = false, empty = 'אין מסמכים' }) {
  const [reviewing, setReviewing] = useState(null);
  const run = useAction();
  const { confirm, toast } = useFeedback();
  const remove = useCrmMutation((id) => crmApi.del(`documents/${id}`));
  const columns = [
    {
      key: 'name', label: 'מסמך',
      render: (d) => (
        <div>
          <strong>{d.name}</strong>
          {Boolean(d.required) && <Muted as="span" style={{ fontSize: 12 }}> · חובה</Muted>}
          <Muted style={{ fontSize: 12 }}>{DOCUMENT_CATEGORIES[d.category]}</Muted>
        </div>
      ),
    },
    ...(showOwner ? [{ key: 'owner', label: 'שיוך', render: (d) => <OwnerLinks row={d} /> }] : []),
    {
      key: 'status', label: 'סטטוס',
      render: (d) => (
        <div>
          <DocStatusBadge status={d.status} />
          {d.review_note && <Muted style={{ fontSize: 12 }}>{d.review_note}</Muted>}
        </div>
      ),
    },
    { key: 'uploaded', label: 'הועלה', render: (d) => (d.uploaded_at ? formatDate(d.uploaded_at) : '—') },
    {
      key: 'actions', label: 'פעולות',
      render: (d) => (
        <Row style={{ gap: 6 }}>
          <UploadButton doc={d} />
          {d.r2_key && (
            <IconButton type="button" aria-label={`צפייה במסמך ${d.name}`}
              onClick={() => openCrmFile(`documents/${d.id}/file`).catch((e) => toast(e.message, 'error'))}>
              <HiOutlineEye aria-hidden="true" />
            </IconButton>
          )}
          <IconButton type="button" onClick={() => setReviewing(d)} aria-label={`בדיקה ועדכון סטטוס של ${d.name}`}>
            בדיקה
          </IconButton>
          <IconButton
            type="button"
            $danger
            aria-label={`מחיקת המסמך ${d.name}`}
            onClick={async () => {
              if (await confirm({ title: 'מחיקת מסמך', message: `למחוק את "${d.name}"${d.r2_key ? ' כולל הקובץ שהועלה' : ''}? הפעולה אינה הפיכה.`, confirmLabel: 'מחיקה', danger: true })) {
                run(() => remove.mutateAsync(d.id), 'המסמך נמחק');
              }
            }}
          >
            <HiOutlineTrash aria-hidden="true" />
          </IconButton>
        </Row>
      ),
    },
  ];
  return (
    <>
      <DataTable columns={columns} rows={documents} empty={empty} caption="מסמכים" />
      <ReviewDialog doc={reviewing} onClose={() => setReviewing(null)} />
    </>
  );
}

/** Add a document (requested or with a file) to a customer / case. */
export function AddDocumentDialog({ open, onClose, customerId, caseId }) {
  const { toast } = useFeedback();
  const [file, setFile] = useState(null);
  const create = useCrmMutation(({ meta }) => {
    const form = new FormData();
    form.append('meta', JSON.stringify(meta));
    if (file) form.append('file', file);
    return crmApi.upload('documents', form);
  });
  return (
    <Dialog open={open} onClose={onClose} title="מסמך חדש" width={560}>
      <EntityForm
        fields={[
          { name: 'name', label: 'שם המסמך', required: true, full: true },
          { name: 'category', label: 'קטגוריה', type: 'select', options: options.documentCategories },
          { name: 'required', label: 'מסמך חובה לתיק', type: 'checkbox', hidden: () => !caseId },
        ]}
        initial={{ category: 'other', required: false }}
        onCancel={onClose}
        submitLabel={file ? 'העלאה' : 'הוספה כמסמך נדרש'}
        onSubmit={async (values) => {
          await create.mutateAsync({ meta: { ...values, customer_id: customerId, case_id: caseId ?? null } });
          toast(file ? 'המסמך הועלה' : 'המסמך נוסף לרשימת המסמכים הנדרשים');
          setFile(null);
          onClose();
        }}
      >
        <div style={{ marginTop: 16 }}>
          <label htmlFor="crm-new-doc-file" style={{ fontSize: 14, fontWeight: 600 }}>קובץ (לא חובה)</label>
          <input
            id="crm-new-doc-file"
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,.heic"
            style={{ display: 'block', marginTop: 6 }}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <Muted style={{ fontSize: 12 }}>PDF או תמונה, עד 15MB. הקבצים נשמרים באחסון פרטי ונפתחים רק מתוך הפורטל.</Muted>
        </div>
      </EntityForm>
    </Dialog>
  );
}

// ---------- receipts ----------
export function ReceiptActions({ receiptId, status, outcomeUnknown, emailStatus }) {
  const run = useAction();
  const { confirm, toast } = useFeedback();
  const issue = useCrmMutation((body) => crmApi.post(`receipts/${receiptId}/issue`, body));
  const email = useCrmMutation(() => crmApi.post(`receipts/${receiptId}/email`));
  if (!receiptId) return null;

  const retry = async () => {
    let confirmUnknown = false;
    if (outcomeUnknown) {
      const ok = await confirm({
        title: 'ניסיון חוזר להפקת קבלה',
        message: 'הניסיון הקודם הסתיים בלי תשובה ברורה, וייתכן שהקבלה כבר נוצרה אצל ספק הקבלות.\n\nבדקו במערכת הספק שאין קבלה לתשלום זה לפני שתמשיכו, כדי למנוע קבלה כפולה.',
        confirmLabel: 'בדקתי, אין קבלה. להפיק',
        danger: true,
      });
      if (!ok) return;
      confirmUnknown = true;
    }
    try {
      const receipt = await issue.mutateAsync({ confirm_unknown: confirmUnknown });
      if (receipt?.status === 'issued') toast(`הקבלה הופקה: ${receipt.receipt_number}`);
      else if (receipt?.status === 'failed') toast(`ההפקה נכשלה: ${receipt.last_error}`, 'error');
      else toast('הבקשה התקבלה. הקבלה בהפקה');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <Row style={{ gap: 6 }}>
      {['pending', 'failed'].includes(status) && (
        <IconButton type="button" onClick={retry} disabled={issue.isPending}>
          {issue.isPending ? 'מפיק…' : status === 'failed' ? 'ניסיון חוזר' : 'הפקת קבלה'}
        </IconButton>
      )}
      {status === 'issued' && ['failed', 'not_sent'].includes(emailStatus) && (
        <IconButton type="button" onClick={() => run(() => email.mutateAsync(), 'בוצע ניסיון שליחה חוזר')} disabled={email.isPending}>
          שליחת הקבלה במייל
        </IconButton>
      )}
    </Row>
  );
}

// ---------- payments ----------
export function PaymentList({ payments, customer, cases = [], caseId }) {
  const [confirming, setConfirming] = useState(null);
  const [editing, setEditing] = useState(null);
  const [creating, setCreating] = useState(false);
  const [reminding, setReminding] = useState(null);
  const run = useAction();
  const { confirm } = useFeedback();
  const cancel = useCrmMutation((id) => crmApi.patch(`payment-requests/${id}`, { cancel: true }));

  return (
    <>
      <Row style={{ justifyContent: 'flex-end', marginBottom: 8 }}>
        <Button size="sm" onClick={() => setCreating(true)}>דרישת תשלום חדשה</Button>
      </Row>
      {!payments?.length && <Muted>אין דרישות תשלום.</Muted>}
      {payments?.map((p) => (
        <div key={p.id} style={{ borderBottom: '1px solid #EEF2F7', padding: '14px 0' }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <div>
              <strong>{p.description}</strong>
              <Muted style={{ fontSize: 13 }}>
                נדרש ב-{formatDate(p.request_date)} · {PAYMENT_METHODS[p.expected_method]}
                {p.case_id && !caseId && (
                  <>
                    {' · '}
                    <CrmLink to={paths.case(p.case_id)}>לתיק</CrmLink>
                  </>
                )}
              </Muted>
            </div>
            <Row>
              <PaymentStatusBadge status={p.status} />
              <span>
                <strong>{formatILS(p.paid)}</strong> / {formatILS(p.requested ?? p.amount_agorot)}
              </span>
              {p.remaining > 0 && p.status !== 'cancelled' && <Muted as="span">יתרה {formatILS(p.remaining)}</Muted>}
            </Row>
          </Row>
          {p.transactions?.length > 0 && (
            <ul style={{ listStyle: 'none', marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {p.transactions.map((t) => {
                const receipt = (p.receipts ?? []).find((r) => r.transaction_id === t.id) ?? null;
                return (
                  <li key={t.id}>
                    <Row style={{ gap: 8 }}>
                      <span>✓ התקבל {formatILS(t.amount_agorot)} ב-{formatDate(t.paid_date)} ({PAYMENT_METHODS[t.method]})</span>
                      {t.bank_reference && <Muted as="span" dir="ltr">#{t.bank_reference}</Muted>}
                      <ReceiptBadge receipt={receipt} />
                      {receipt?.last_error && receipt.status === 'failed' && <Muted as="span" style={{ color: '#E74C3C', fontSize: 12 }}>{receipt.last_error}</Muted>}
                      <ReceiptActions receiptId={receipt?.id} status={receipt?.status} outcomeUnknown={Boolean(receipt?.outcome_unknown)} emailStatus={receipt?.email_status} />
                    </Row>
                  </li>
                );
              })}
            </ul>
          )}
          {p.status !== 'cancelled' && (
            <Row style={{ marginTop: 10, gap: 6 }}>
              {p.remaining > 0 && (
                <Button size="sm" onClick={() => setConfirming({ ...p, customer_name: customer?.full_name ?? p.customer_name })}>
                  התקבל תשלום
                </Button>
              )}
              {p.remaining > 0 && (
                <IconButton type="button" onClick={() => setReminding(p)}>תזכורת בוואטסאפ</IconButton>
              )}
              <IconButton type="button" onClick={() => setEditing(p)}>עריכה</IconButton>
              {p.paid === 0 && (
                <IconButton
                  type="button"
                  $danger
                  onClick={async () => {
                    if (await confirm({ title: 'ביטול דרישת תשלום', message: `לבטל את "${p.description}"?`, confirmLabel: 'ביטול הדרישה', danger: true })) {
                      run(() => cancel.mutateAsync(p.id), 'הדרישה בוטלה');
                    }
                  }}
                >
                  ביטול
                </IconButton>
              )}
            </Row>
          )}
        </div>
      ))}
      <ConfirmPaymentDialog open={Boolean(confirming)} request={confirming} onClose={() => setConfirming(null)} />
      <PaymentRequestDialog open={Boolean(editing)} request={editing} onClose={() => setEditing(null)} />
      {reminding && (
        <MessageDialog
          open
          channel="whatsapp"
          defaultCategory="payment"
          title="תזכורת תשלום"
          target={{ customer_id: reminding.customer_id, case_id: reminding.case_id ?? null, payment_request_id: reminding.id }}
          onClose={() => setReminding(null)}
        />
      )}
      {creating && (
        <PaymentRequestDialog open customer={customer} caseId={caseId} cases={cases} onClose={() => setCreating(false)} />
      )}
    </>
  );
}

/** Attach receipts (from a profile payload) to each payment for PaymentList. */
export const withReceipts = (payments, receipts) =>
  (payments ?? []).map((p) => ({ ...p, receipts: (receipts ?? []).filter((r) => r.payment_request_id === p.id) }));
