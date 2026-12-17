import { useState } from 'react';
import { HiOutlinePlus, HiOutlineTrash } from 'react-icons/hi';
import {
  AUTOMATION_ACTIONS,
  AUTOMATION_TRIGGERS,
  DOCUMENT_CATEGORIES,
  MESSAGE_CATEGORIES,
  options,
  TEMPLATE_PLACEHOLDERS,
} from '@shared/crm/constants.js';
import { formatDateTime } from '@shared/crm/format.js';
import { crmApi, useCrm, useCrmConfig, useCrmMutation } from '../api';
import {
  Banner,
  Button,
  Card,
  DataTable,
  Dialog,
  EntityForm,
  ErrorText,
  Field,
  FieldLabel,
  IconButton,
  Input,
  KeyValues,
  Muted,
  PageHeader,
  Panel,
  QueryState,
  Row,
  Select,
  SmallSelect,
  StatusBadge,
  Tabs,
  useAction,
  useFeedback,
} from '../ui';

const SECTIONS = [
  { id: 'types', label: 'סוגי תיקים ומסמכים' },
  { id: 'statuses', label: 'סטטוסים' },
  { id: 'templates', label: 'תבניות הודעה' },
  { id: 'rules', label: 'אוטומציות ותבניות עבודה' },
  { id: 'connections', label: 'חיבורים' },
  { id: 'logs', label: 'יומנים' },
];

export default function Settings() {
  const [section, setSection] = useState('types');
  return (
    <>
      <PageHeader title="הגדרות CRM" />
      <Tabs tabs={SECTIONS} value={section} onChange={setSection} label="אזורי הגדרות" />
      {section === 'types' && <CaseTypes />}
      {section === 'statuses' && <Statuses />}
      {section === 'templates' && <Templates />}
      {section === 'rules' && <Rules />}
      {section === 'connections' && <Connections />}
      {section === 'logs' && <Logs />}
    </>
  );
}

// ---------- case types + document checklists ----------
function CaseTypes() {
  const config = useCrmConfig();
  const run = useAction();
  const [dialog, setDialog] = useState(null);
  const updateType = useCrmMutation(({ id, ...body }) => crmApi.patch(`case-types/${id}`, body));
  const removeReq = useCrmMutation((id) => crmApi.del(`requirements/${id}`));
  const saveReq = useCrmMutation(({ id, ...body }) => (id ? crmApi.patch(`requirements/${id}`, body) : crmApi.post('requirements', body)));
  const createType = useCrmMutation((body) => crmApi.post('case-types', body));
  const { toast } = useFeedback();

  return (
    <QueryState query={config}>
      {(data) => (
        <>
          <Row style={{ justifyContent: 'flex-end', marginBottom: 12 }}>
            <Button size="sm" onClick={() => setDialog({ kind: 'type' })}>
              סוג תיק חדש <HiOutlinePlus aria-hidden="true" />
            </Button>
          </Row>
          {data.caseTypes.map((type) => (
            <div key={type.id} style={{ marginBottom: 20 }}>
              <Panel
                title={type.name}
                actions={
                  <>
                    <StatusBadge tone={type.active ? 'success' : 'neutral'}>{type.active ? 'פעיל' : 'מושבת'}</StatusBadge>
                    <IconButton type="button" onClick={() => run(() => updateType.mutateAsync({ id: type.id, active: !type.active }), 'עודכן')}>
                      {type.active ? 'השבתה' : 'הפעלה'}
                    </IconButton>
                    <IconButton type="button" onClick={() => setDialog({ kind: 'req', typeId: type.id })}>מסמך נדרש +</IconButton>
                  </>
                }
              >
                {type.description && <Muted>{type.description}</Muted>}
                <Muted style={{ fontSize: 12 }}>מזהה לאוטומציות: <code dir="ltr">{type.key}</code></Muted>
                <DataTable
                  rows={type.requirements}
                  empty="אין רשימת מסמכים לסוג תיק זה"
                  columns={[
                    { key: 'name', label: 'מסמך', render: (r) => r.name },
                    { key: 'cat', label: 'קטגוריה', render: (r) => DOCUMENT_CATEGORIES[r.category] },
                    { key: 'req', label: 'חובה', render: (r) => (r.required ? 'כן' : 'לא') },
                    {
                      key: 'act', label: '', render: (r) => (
                        <Row style={{ gap: 6 }}>
                          <IconButton type="button" onClick={() => setDialog({ kind: 'req', typeId: type.id, req: r })}>עריכה</IconButton>
                          <IconButton type="button" $danger aria-label={`הסרת ${r.name}`}
                            onClick={() => run(() => removeReq.mutateAsync(r.id), 'הוסר (תיקים קיימים לא מושפעים)')}>
                            <HiOutlineTrash aria-hidden="true" />
                          </IconButton>
                        </Row>
                      ),
                    },
                  ]}
                />
              </Panel>
            </div>
          ))}
          {dialog?.kind === 'type' && (
            <Dialog open onClose={() => setDialog(null)} title="סוג תיק חדש">
              <EntityForm
                fields={[
                  { name: 'name', label: 'שם', required: true },
                  { name: 'key', label: 'מזהה באנגלית (לאוטומציות)', dir: 'ltr', required: true, hint: 'למשל annual_report_exempt' },
                  { name: 'description', label: 'תיאור', full: true },
                ]}
                initial={{}}
                onCancel={() => setDialog(null)}
                onSubmit={async (v) => {
                  await createType.mutateAsync(v);
                  toast('סוג התיק נוצר');
                  setDialog(null);
                }}
              />
            </Dialog>
          )}
          {dialog?.kind === 'req' && (
            <Dialog open onClose={() => setDialog(null)} title={dialog.req ? 'עריכת מסמך נדרש' : 'מסמך נדרש חדש'}>
              <EntityForm
                fields={[
                  { name: 'name', label: 'שם המסמך', required: true, full: true },
                  { name: 'category', label: 'קטגוריה', type: 'select', options: options.documentCategories },
                  { name: 'required', label: 'חובה', type: 'checkbox' },
                ]}
                initial={dialog.req ? { ...dialog.req, required: Boolean(dialog.req.required) } : { category: 'other', required: true }}
                footerNote="שינויים ברשימה חלים על תיקים חדשים בלבד."
                onCancel={() => setDialog(null)}
                onSubmit={async (v) => {
                  await saveReq.mutateAsync(
                    dialog.req
                      ? { id: dialog.req.id, name: v.name, category: v.category, required: v.required }
                      : { case_type_id: dialog.typeId, name: v.name, category: v.category, required: v.required }
                  );
                  toast('נשמר');
                  setDialog(null);
                }}
              />
            </Dialog>
          )}
        </>
      )}
    </QueryState>
  );
}

// ---------- statuses ----------
const TONES = [
  { value: 'neutral', label: 'אפור' }, { value: 'info', label: 'טורקיז' }, { value: 'warning', label: 'כתום' },
  { value: 'success', label: 'ירוק' }, { value: 'danger', label: 'אדום' },
];

function Statuses() {
  const config = useCrmConfig();
  const [editing, setEditing] = useState(null);
  const save = useCrmMutation(({ key, isNew, ...body }) => (isNew ? crmApi.post('statuses', { key, ...body }) : crmApi.patch(`statuses/${key}`, body)));
  const { toast } = useFeedback();
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <Muted>אפשר לשנות שמות, סדר וצבע, ולהשבית סטטוסים. המזהים קבועים כי האוטומציות נשענות עליהם.</Muted>
        <Button size="sm" onClick={() => setEditing({ isNew: true, tone: 'info', sort_order: 500, active: true })}>סטטוס חדש</Button>
      </Row>
      <QueryState query={config}>
        {(data) => (
          <DataTable
            rows={data.statuses}
            rowKey={(s) => s.key}
            columns={[
              { key: 'label', label: 'שם', render: (s) => <StatusBadge tone={s.tone}>{s.label}</StatusBadge> },
              { key: 'key', label: 'מזהה', render: (s) => <code dir="ltr">{s.key}</code> },
              { key: 'closed', label: 'סוגר תיק', render: (s) => (s.is_closed ? 'כן' : 'לא') },
              { key: 'active', label: 'פעיל', render: (s) => (s.active ? 'כן' : 'לא') },
              { key: 'order', label: 'סדר', render: (s) => s.sort_order },
              { key: 'act', label: '', render: (s) => <IconButton type="button" onClick={() => setEditing({ ...s, is_closed: Boolean(s.is_closed), active: Boolean(s.active) })}>עריכה</IconButton> },
            ]}
          />
        )}
      </QueryState>
      {editing && (
        <Dialog open onClose={() => setEditing(null)} title={editing.isNew ? 'סטטוס חדש' : `עריכת "${editing.label}"`}>
          <EntityForm
            fields={[
              { name: 'label', label: 'שם', required: true },
              ...(editing.isNew ? [{ name: 'key', label: 'מזהה באנגלית', dir: 'ltr', required: true }] : []),
              { name: 'tone', label: 'צבע', type: 'select', options: TONES },
              { name: 'sort_order', label: 'סדר', type: 'number' },
              { name: 'is_closed', label: 'סטטוס סוגר (התיק נחשב סגור)', type: 'checkbox' },
              { name: 'active', label: 'פעיל', type: 'checkbox', hidden: () => editing.isNew },
            ]}
            initial={editing}
            onCancel={() => setEditing(null)}
            onSubmit={async (v) => {
              await save.mutateAsync({
                isNew: editing.isNew, key: editing.isNew ? v.key : editing.key,
                label: v.label, tone: v.tone, sort_order: Number(v.sort_order) || 0, is_closed: v.is_closed,
                ...(editing.isNew ? {} : { active: v.active }),
              });
              toast('הסטטוס נשמר');
              setEditing(null);
            }}
          />
        </Dialog>
      )}
    </Card>
  );
}

// ---------- message templates ----------
function Templates() {
  const config = useCrmConfig();
  const [editing, setEditing] = useState(null);
  const run = useAction();
  const { confirm, toast } = useFeedback();
  const save = useCrmMutation(({ id, ...body }) => (id ? crmApi.patch(`templates/${id}`, body) : crmApi.post('templates', body)));
  const remove = useCrmMutation((id) => crmApi.del(`templates/${id}`));
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <Muted>שדות דינמיים: {Object.entries(TEMPLATE_PLACEHOLDERS).map(([k, label]) => `{{${k}}} ${label}`).join(' · ')}</Muted>
        <Button size="sm" onClick={() => setEditing({ channel: 'whatsapp', category: 'general', active: true })}>תבנית חדשה</Button>
      </Row>
      <QueryState query={config}>
        {(data) => (
          <DataTable
            rows={data.templates}
            columns={[
              { key: 'name', label: 'שם', render: (t) => <strong>{t.name}</strong> },
              { key: 'channel', label: 'ערוץ', render: (t) => (t.channel === 'whatsapp' ? 'וואטסאפ' : 'מייל') },
              { key: 'cat', label: 'קטגוריה', render: (t) => MESSAGE_CATEGORIES[t.category] },
              { key: 'active', label: 'פעילה', render: (t) => (t.active ? 'כן' : 'לא') },
              { key: 'body', label: 'תוכן', render: (t) => <Muted style={{ fontSize: 12, whiteSpace: 'pre-wrap', maxWidth: 360 }}>{t.body.slice(0, 120)}{t.body.length > 120 ? '…' : ''}</Muted> },
              { key: 'act', label: '', render: (t) => (
                <Row style={{ gap: 6 }}>
                  <IconButton type="button" onClick={() => setEditing({ ...t, active: Boolean(t.active) })}>עריכה</IconButton>
                  <IconButton type="button" $danger aria-label={`מחיקת התבנית ${t.name}`} onClick={async () => {
                    if (await confirm({ title: 'מחיקת תבנית', message: `למחוק את "${t.name}"?`, confirmLabel: 'מחיקה', danger: true })) run(() => remove.mutateAsync(t.id), 'התבנית נמחקה');
                  }}>
                    <HiOutlineTrash aria-hidden="true" />
                  </IconButton>
                </Row>
              ) },
            ]}
          />
        )}
      </QueryState>
      {editing && (
        <Dialog open onClose={() => setEditing(null)} title={editing.id ? 'עריכת תבנית' : 'תבנית חדשה'} width={720}>
          <EntityForm
            fields={[
              { name: 'name', label: 'שם התבנית', required: true },
              { name: 'channel', label: 'ערוץ', type: 'select', options: [{ value: 'whatsapp', label: 'וואטסאפ' }, { value: 'email', label: 'מייל' }] },
              { name: 'category', label: 'קטגוריה', type: 'select', options: options.messageCategories },
              { name: 'active', label: 'פעילה', type: 'checkbox' },
              { name: 'subject', label: 'נושא המייל', full: true, hidden: (v) => v.channel !== 'email' },
              { name: 'body', label: 'תוכן', type: 'textarea', required: true },
            ]}
            initial={editing}
            onCancel={() => setEditing(null)}
            onSubmit={async (v) => {
              await save.mutateAsync({ id: editing.id, channel: v.channel, category: v.category, name: v.name, subject: v.subject ?? '', body: v.body, active: v.active });
              toast('התבנית נשמרה');
              setEditing(null);
            }}
          />
        </Dialog>
      )}
    </Card>
  );
}

// ---------- automation rules ----------
const describeAction = (a) => {
  if (a.type === 'create_task') return `משימה: "${a.title}" (תוך ${a.due_in_days} ימים)`;
  if (a.type === 'set_case_status') return `סטטוס ← ${a.status}`;
  if (a.type === 'notify') return `התראה: ${a.message}`;
  return AUTOMATION_ACTIONS[a.type] ?? a.type;
};

function Rules() {
  const rules = useCrm('automation-rules');
  const [editing, setEditing] = useState(null);
  const run = useAction();
  const { confirm } = useFeedback();
  const remove = useCrmMutation((id) => crmApi.del(`automation-rules/${id}`));
  const toggle = useCrmMutation((rule) => crmApi.put(`automation-rules/${rule.id}`, { ...rule, active: !rule.active }));
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <Muted>כל כלל רץ פעם אחת לכל אירוע (ללא כפילויות). התזמונים מבוססי תאריך יעד; תזכורות לפי זמן מוצגות בלוח הבקרה.</Muted>
        <Button size="sm" onClick={() => setEditing({ name: '', trigger: 'case.created', conditions: [], actions: [{ type: 'create_task', title: '', due_in_days: 1, priority: 'normal' }], active: true })}>
          כלל חדש
        </Button>
      </Row>
      <QueryState query={rules}>
        {(rows) => (
          <DataTable
            rows={rows}
            empty="אין כללי אוטומציה"
            columns={[
              { key: 'name', label: 'כלל', render: (r) => <strong>{r.name}</strong> },
              { key: 'trigger', label: 'כאשר', render: (r) => (
                <div>
                  {AUTOMATION_TRIGGERS[r.trigger]}
                  {r.conditions.map((c, i) => <Muted key={i} style={{ fontSize: 12 }}>{c.field} {c.op} {c.value}</Muted>)}
                </div>
              ) },
              { key: 'actions', label: 'אז', render: (r) => <ul style={{ paddingInlineStart: 16 }}>{r.actions.map((a, i) => <li key={i} style={{ fontSize: 13 }}>{describeAction(a)}</li>)}</ul> },
              { key: 'active', label: 'פעיל', render: (r) => (
                <IconButton type="button" onClick={() => run(() => toggle.mutateAsync(r), r.active ? 'הכלל הושבת' : 'הכלל הופעל')}>
                  {r.active ? <StatusBadge tone="success">פעיל</StatusBadge> : <StatusBadge tone="neutral">מושבת</StatusBadge>}
                </IconButton>
              ) },
              { key: 'act', label: '', render: (r) => (
                <Row style={{ gap: 6 }}>
                  <IconButton type="button" onClick={() => setEditing(r)}>עריכה</IconButton>
                  <IconButton type="button" $danger aria-label={`מחיקת הכלל ${r.name}`} onClick={async () => {
                    if (await confirm({ title: 'מחיקת כלל', message: `למחוק את "${r.name}"?`, confirmLabel: 'מחיקה', danger: true })) run(() => remove.mutateAsync(r.id), 'הכלל נמחק');
                  }}>
                    <HiOutlineTrash aria-hidden="true" />
                  </IconButton>
                </Row>
              ) },
            ]}
          />
        )}
      </QueryState>
      {editing && <RuleEditor rule={editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function RuleEditor({ rule, onClose }) {
  const config = useCrmConfig();
  const { toast } = useFeedback();
  const [draft, setDraft] = useState(() => structuredClone(rule));
  const [error, setError] = useState(null);
  const save = useCrmMutation((body) => (rule.id ? crmApi.put(`automation-rules/${rule.id}`, body) : crmApi.post('automation-rules', body)));
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const setItem = (list, i, patch) => set({ [list]: draft[list].map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const removeItem = (list, i) => set({ [list]: draft[list].filter((_, j) => j !== i) });
  const statuses = config.data?.statuses ?? [];

  const submit = async () => {
    setError(null);
    try {
      await save.mutateAsync({ ...draft, actions: draft.actions.map((a) => (a.type === 'create_task' ? { ...a, due_in_days: Number(a.due_in_days) || 0 } : a)) });
      toast('הכלל נשמר');
      onClose();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <Dialog open onClose={onClose} title={rule.id ? 'עריכת כלל' : 'כלל אוטומציה חדש'} width={780}>
      <Input id="rule-name" label="שם הכלל" value={draft.name} onChange={(e) => set({ name: e.target.value })} noMargin />
      <Field field={{ name: 'trigger', label: 'כאשר (טריגר)', type: 'select', options: options.automationTriggers }} value={draft.trigger} onChange={(_, v) => set({ trigger: v })} />

      <FieldLabel as="p" style={{ marginTop: 16 }}>תנאים (כולם חייבים להתקיים)</FieldLabel>
      {draft.conditions.map((c, i) => (
        <Row key={i} style={{ marginBottom: 6 }}>
          <SmallSelect aria-label="שדה" value={c.field} onChange={(e) => setItem('conditions', i, { field: e.target.value })}>
            {options.automationConditionFields.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </SmallSelect>
          <SmallSelect aria-label="השוואה" value={c.op} onChange={(e) => setItem('conditions', i, { op: e.target.value })}>
            {options.automationConditionOps.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </SmallSelect>
          {['status', 'from_status'].includes(c.field) ? (
            <SmallSelect aria-label="ערך" value={c.value} onChange={(e) => setItem('conditions', i, { value: e.target.value })}>
              <option value="">בחרו</option>
              {statuses.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </SmallSelect>
          ) : c.field === 'case_type_key' ? (
            <SmallSelect aria-label="ערך" value={c.value} onChange={(e) => setItem('conditions', i, { value: e.target.value })}>
              <option value="">בחרו</option>
              {config.data?.caseTypes.map((t) => <option key={t.id} value={t.key}>{t.name}</option>)}
            </SmallSelect>
          ) : (
            <input aria-label="ערך" value={c.value} onChange={(e) => setItem('conditions', i, { value: e.target.value })} style={{ padding: 8 }} />
          )}
          <IconButton type="button" $danger aria-label="הסרת תנאי" onClick={() => removeItem('conditions', i)}><HiOutlineTrash aria-hidden="true" /></IconButton>
        </Row>
      ))}
      <IconButton type="button" onClick={() => set({ conditions: [...draft.conditions, { field: 'status', op: 'eq', value: '' }] })}>תנאי +</IconButton>

      <FieldLabel as="p" style={{ marginTop: 16 }}>פעולות (לפי הסדר)</FieldLabel>
      {draft.actions.map((a, i) => (
        <Card key={i} style={{ padding: 12, marginBottom: 8, boxShadow: 'none', border: '1px solid #DDE3ED' }}>
          <Row>
            <SmallSelect aria-label="סוג פעולה" value={a.type} onChange={(e) => setItem('actions', i, { type: e.target.value })}>
              {options.automationActions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </SmallSelect>
            {a.type === 'create_task' && (
              <>
                <input aria-label="כותרת המשימה" placeholder="כותרת המשימה" value={a.title ?? ''} onChange={(e) => setItem('actions', i, { title: e.target.value })} style={{ padding: 8, flex: 1, minWidth: 180 }} />
                <label style={{ fontSize: 13 }}>
                  תוך{' '}
                  <input type="number" min="0" max="365" aria-label="ימים עד היעד" value={a.due_in_days ?? 0} onChange={(e) => setItem('actions', i, { due_in_days: e.target.value })} style={{ padding: 8, width: 70 }} />{' '}
                  ימים
                </label>
                <SmallSelect aria-label="עדיפות" value={a.priority ?? 'normal'} onChange={(e) => setItem('actions', i, { priority: e.target.value })}>
                  {options.taskPriorities.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </SmallSelect>
              </>
            )}
            {a.type === 'set_case_status' && (
              <SmallSelect aria-label="סטטוס יעד" value={a.status ?? ''} onChange={(e) => setItem('actions', i, { status: e.target.value })}>
                <option value="">בחרו סטטוס</option>
                {statuses.filter((s) => s.active).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </SmallSelect>
            )}
            {a.type === 'notify' && (
              <input aria-label="נוסח ההתראה" placeholder="נוסח (אפשר {{customer_name}})" value={a.message ?? ''} onChange={(e) => setItem('actions', i, { message: e.target.value })} style={{ padding: 8, flex: 1, minWidth: 220 }} />
            )}
            <IconButton type="button" $danger aria-label="הסרת פעולה" onClick={() => removeItem('actions', i)}><HiOutlineTrash aria-hidden="true" /></IconButton>
          </Row>
        </Card>
      ))}
      <IconButton type="button" onClick={() => set({ actions: [...draft.actions, { type: 'create_task', title: '', due_in_days: 1, priority: 'normal' }] })}>פעולה +</IconButton>

      <Field field={{ name: 'active', label: 'הכלל פעיל', type: 'checkbox' }} value={draft.active} onChange={(_, v) => set({ active: v })} />
      {error && <ErrorText role="alert">{error}</ErrorText>}
      <Row style={{ justifyContent: 'flex-end', marginTop: 20 }}>
        <Button size="sm" variant="ghost" onClick={onClose}>ביטול</Button>
        <Button size="sm" onClick={submit} disabled={save.isPending}>{save.isPending ? 'שומר…' : 'שמירה'}</Button>
      </Row>
    </Dialog>
  );
}

// ---------- connections ----------
function Connections() {
  const config = useCrmConfig();
  const p = config.data?.receiptProvider;
  return (
    <QueryState query={config}>
      {() => (
        <>
          <Panel title="קבלות רשמיות (Finbot)">
            {p?.isMock && (
              <Banner>
                מצב הדגמה פעיל (RECEIPT_PROVIDER=mock). הקבלות מסומנות MOCK ואינן קבלות רשמיות.
              </Banner>
            )}
            {!p?.isMock && !p?.implemented && (
              <Banner $tone="danger">
                ספק Finbot נבחר, אבל המימוש בקוד ממתין לתיעוד ה-API הרשמי של Finbot. עד אז כל ניסיון הפקה ייכשל בבטחה בלי להפיק קבלה.
              </Banner>
            )}
            <KeyValues>
              <dt>ספק פעיל</dt>
              <dd>{p?.name === 'finbot' ? 'Finbot' : 'הדגמה (Mock)'}</dd>
              <dt>מפתחות מוגדרים בשרת</dt>
              <dd>{p?.configured ? 'כן' : 'לא'}</dd>
              <dt>שליחת קבלה במייל דרך הספק</dt>
              <dd>{p?.supportsEmail ? 'כן' : 'לא'}</dd>
              <dt>הגנה מפני כפילויות אצל הספק</dt>
              <dd>{p?.supportsIdempotency ? 'כן' : 'לא (ניסיון חוזר אחרי תקלה לא ברורה דורש בדיקה ידנית)'}</dd>
            </KeyValues>
            <Muted>
              הגדרה: ב-Cloudflare Pages ← Settings ← Variables and Secrets מוסיפים את FINBOT_API_KEY ו-FINBOT_API_URL כ-Secret, ומשנים את RECEIPT_PROVIDER ל-finbot. המפתחות נשמרים רק בשרת ולעולם לא בדפדפן. פרטים ב-docs/crm.md.
            </Muted>
          </Panel>
          <div style={{ height: 20 }} />
          <Panel title="מייל ללקוחות (Resend)">
            <KeyValues>
              <dt>מוגדר</dt>
              <dd>{config.data.emailConfigured ? 'כן' : 'לא (חסר RESEND_API_KEY / MAIL_FROM)'}</dd>
            </KeyValues>
          </Panel>
          <div style={{ height: 20 }} />
          <Panel title="וואטסאפ">
            <Muted>ללא חיבור API: ה-CRM פותח שיחה בוואטסאפ עם הודעה מוכנה (wa.me), והשליחה נעשית ידנית מהטלפון שלכם.</Muted>
          </Panel>
        </>
      )}
    </QueryState>
  );
}

// ---------- logs ----------
function Logs() {
  const [log, setLog] = useState('automation');
  const query = useCrm(`logs/${log}`);
  const columns = {
    automation: [
      { key: 'time', label: 'זמן', render: (e) => formatDateTime(e.created_at) },
      { key: 'rule', label: 'כלל', render: (e) => e.rule_name ?? '—' },
      { key: 'event', label: 'אירוע', render: (e) => <code dir="ltr" style={{ fontSize: 11 }}>{e.event_key.split(':')[0]}</code> },
      { key: 'status', label: 'תוצאה', render: (e) => <StatusBadge tone={e.status === 'succeeded' ? 'success' : e.status === 'failed' ? 'danger' : 'neutral'}>{e.status}</StatusBadge> },
      { key: 'detail', label: 'פירוט', render: (e) => <Muted style={{ fontSize: 12 }}>{e.detail}</Muted> },
    ],
    integrations: [
      { key: 'time', label: 'זמן', render: (e) => formatDateTime(e.created_at) },
      { key: 'provider', label: 'ספק', render: (e) => e.provider },
      { key: 'op', label: 'פעולה', render: (e) => e.operation },
      { key: 'ok', label: 'תוצאה', render: (e) => <StatusBadge tone={e.ok ? 'success' : 'danger'}>{e.ok ? 'הצליח' : 'נכשל'}</StatusBadge> },
      { key: 'err', label: 'שגיאה', render: (e) => e.error ?? '—' },
      { key: 'ms', label: 'משך', render: (e) => (e.duration_ms != null ? `${e.duration_ms}ms` : '—') },
    ],
    audit: [
      { key: 'time', label: 'זמן', render: (e) => formatDateTime(e.created_at) },
      { key: 'action', label: 'פעולה', render: (e) => <code dir="ltr">{e.action}</code> },
      { key: 'entity', label: 'ישות', render: (e) => `${e.entity_type}${e.entity_id ? ` · ${String(e.entity_id).slice(0, 8)}` : ''}` },
      { key: 'ip', label: 'IP', render: (e) => <span dir="ltr">{e.ip || '—'}</span> },
    ],
  }[log];
  return (
    <Card>
      <Row style={{ marginBottom: 12 }}>
        <Select aria-label="בחירת יומן" value={log} onChange={(e) => setLog(e.target.value)} style={{ maxWidth: 280 }}>
          <option value="automation">הרצות אוטומציה</option>
          <option value="integrations">קריאות לספקים חיצוניים</option>
          <option value="audit">יומן ביקורת</option>
        </Select>
        <Muted>היומנים אינם שומרים פרטים אישיים, רק מזהים ופעולות.</Muted>
      </Row>
      <QueryState query={query}>{(rows) => <DataTable rows={rows} columns={columns} empty="היומן ריק" />}</QueryState>
    </Card>
  );
}
