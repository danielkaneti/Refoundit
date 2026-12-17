import { useDeferredValue, useMemo, useState } from 'react';
import { HiOutlinePlus } from 'react-icons/hi';
import { LEAD_CLOSED_STATUSES, LEAD_SOURCES, LEAD_STATUSES, options } from '@shared/crm/constants.js';
import { formatDate, formatDateTime } from '@shared/crm/format.js';
import { crmApi, useCrm, useCrmMutation } from '../api';
import { CommunicationList, CustomerPicker, LeadStatusBadge, Timeline } from '../components/common';
import { LeadDialog, TaskDialog } from '../components/forms';
import { TaskTable } from '../components/lists';
import { LogCommunicationDialog, MessageDialog } from '../components/messaging';
import { navigate, paths } from '../router';
import {
  Banner,
  Button,
  Card,
  CrmLink,
  DataTable,
  Dialog,
  ErrorText,
  Grid,
  IconButton,
  KeyValues,
  Loading,
  Muted,
  Notes,
  PageHeader,
  Panel,
  QueryState,
  Row,
  SearchInput,
  SmallSelect,
  StatusBadge,
  Tabs,
  Toolbar,
  useAction,
  useFeedback,
} from '../ui';

export function Leads() {
  const [status, setStatus] = useState('open');
  const [source, setSource] = useState('');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const deferredQ = useDeferredValue(q);
  const all = useCrm('leads', { q: deferredQ, source });
  const run = useAction();
  const update = useCrmMutation(({ id, ...body }) => crmApi.patch(`leads/${id}`, body));

  const counts = useMemo(() => {
    const c = {};
    for (const lead of all.data ?? []) c[lead.status] = (c[lead.status] ?? 0) + 1;
    return c;
  }, [all.data]);
  const openCount = (all.data ?? []).filter((l) => !LEAD_CLOSED_STATUSES.includes(l.status)).length;
  const rows = (all.data ?? []).filter((l) =>
    status === 'open' ? !LEAD_CLOSED_STATUSES.includes(l.status) : status === 'all' ? true : l.status === status
  );

  return (
    <>
      <PageHeader
        title="לידים"
        subtitle="פניות של לקוחות פוטנציאליים, עד להמרה ללקוח"
        actions={
          <Button size="sm" onClick={() => setCreating(true)}>
            ליד חדש <HiOutlinePlus aria-hidden="true" />
          </Button>
        }
      />
      <Tabs
        label="שלבי הליד"
        value={status}
        onChange={setStatus}
        tabs={[
          { id: 'open', label: 'פתוחים', count: openCount },
          ...Object.entries(LEAD_STATUSES).map(([id, label]) => ({ id, label, count: counts[id] ?? 0 })),
          { id: 'all', label: 'הכל' },
        ]}
      />
      <Card>
        <Toolbar>
          <SearchInput type="search" aria-label="חיפוש לידים" placeholder="חיפוש לפי שם, טלפון או מייל" value={q} onChange={(e) => setQ(e.target.value)} />
          <SmallSelect aria-label="מקור" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">כל המקורות</option>
            {options.leadSources.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </SmallSelect>
        </Toolbar>
        <QueryState query={all}>
          {() => (
            <DataTable
              rows={rows}
              caption="רשימת לידים"
              empty="אין לידים בשלב זה"
              columns={[
                { key: 'name', label: 'שם', render: (l) => <CrmLink to={paths.lead(l.id)}>{l.full_name}</CrmLink> },
                { key: 'phone', label: 'טלפון', render: (l) => <span dir="ltr">{l.phone || '—'}</span> },
                { key: 'source', label: 'מקור', render: (l) => LEAD_SOURCES[l.source] },
                { key: 'interest', label: 'מתעניין ב', render: (l) => l.interest || '—' },
                {
                  key: 'status', label: 'סטטוס',
                  render: (l) =>
                    l.status === 'converted' ? (
                      <CrmLink to={paths.customer(l.converted_customer_id)}>הומר ללקוח ←</CrmLink>
                    ) : (
                      <SmallSelect aria-label={`סטטוס הליד ${l.full_name}`} value={l.status}
                        onChange={(e) => run(() => update.mutateAsync({ id: l.id, status: e.target.value }), 'הסטטוס עודכן')}>
                        {options.leadStatuses.filter((o) => o.value !== 'converted').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </SmallSelect>
                    ),
                },
                { key: 'follow', label: 'מעקב הבא', render: (l) => (l.next_follow_up ? formatDate(l.next_follow_up) : '—') },
                { key: 'created', label: 'נוצר', render: (l) => formatDate(l.created_at) },
              ]}
            />
          )}
        </QueryState>
      </Card>
      {creating && <LeadDialog open onClose={() => setCreating(false)} />}
    </>
  );
}

function ConvertDialog({ lead, onClose }) {
  const { toast } = useFeedback();
  const [existing, setExisting] = useState(null);
  const [error, setError] = useState(null);
  const convert = useCrmMutation((body) => crmApi.post(`leads/${lead.id}/convert`, body));

  const submit = async (body) => {
    setError(null);
    try {
      const result = await convert.mutateAsync(body);
      toast('הליד הומר ללקוח. ההיסטוריה שלו נשמרה בפרופיל');
      onClose();
      navigate(paths.customer(result.customer.id));
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Dialog open onClose={onClose} title={`המרת ${lead.full_name} ללקוח`} width={560}>
      <Muted>
        ייווצר לקוח חדש עם פרטי הליד. המשימות, התקשורת וההיסטוריה של הליד יעברו לפרופיל הלקוח.
      </Muted>
      {error && (
        <ErrorText role="alert">
          {error.message}
          {error.details?.duplicate && (
            <>
              {' '}
              <Button size="sm" variant="ghost" onClick={() => setExisting(error.details.duplicate)}>
                שיוך ל{error.details.duplicate.full_name}
              </Button>
            </>
          )}
        </ErrorText>
      )}
      <Muted style={{ marginTop: 16 }}>או שיוך ללקוח קיים:</Muted>
      <CustomerPicker value={existing} onChange={setExisting} required={false} label="לקוח קיים (לא חובה)" />
      <Row style={{ justifyContent: 'flex-end', marginTop: 20 }}>
        <Button size="sm" variant="ghost" onClick={onClose}>ביטול</Button>
        {existing ? (
          <Button size="sm" onClick={() => submit({ existing_customer_id: existing.id })} disabled={convert.isPending}>
            שיוך ללקוח הקיים
          </Button>
        ) : (
          <>
            {error?.details?.duplicate && (
              <Button size="sm" variant="outline" onClick={() => submit({ force: true })} disabled={convert.isPending}>
                ליצור לקוח חדש בכל זאת
              </Button>
            )}
            <Button size="sm" onClick={() => submit({})} disabled={convert.isPending}>
              יצירת לקוח
            </Button>
          </>
        )}
      </Row>
    </Dialog>
  );
}

export function LeadDetail({ id }) {
  const detail = useCrm(`leads/${id}`);
  const [dialog, setDialog] = useState(null);
  const { confirm } = useFeedback();
  const run = useAction();
  const remove = useCrmMutation(() => crmApi.del(`leads/${id}`));

  if (detail.isLoading) return <Loading />;
  if (detail.error) return <ErrorText role="alert">{detail.error.message}</ErrorText>;
  const { lead, tasks, communications, timeline } = detail.data;
  const close = () => setDialog(null);
  const target = lead.converted_customer_id ? { customer_id: lead.converted_customer_id } : { lead_id: lead.id };

  return (
    <>
      <Muted style={{ marginBottom: 8 }}>
        <CrmLink to={paths.leads()}>לידים</CrmLink> / {lead.full_name}
      </Muted>
      <PageHeader
        title={lead.full_name}
        subtitle={`${LEAD_SOURCES[lead.source]} · נוצר ${formatDateTime(lead.created_at)}`}
        actions={
          <>
            <Button size="sm" variant="whatsapp" onClick={() => setDialog('whatsapp')}>וואטסאפ</Button>
            {lead.status !== 'converted' && <Button size="sm" onClick={() => setDialog('convert')}>המרה ללקוח</Button>}
          </>
        }
      />
      {lead.converted_customer_id && (
        <Banner>
          הליד הומר ללקוח ב-{formatDate(lead.converted_at)}. <CrmLink to={paths.customer(lead.converted_customer_id)}>לפרופיל הלקוח</CrmLink>
        </Banner>
      )}
      <Grid>
        <Panel
          title="פרטי הליד"
          actions={
            <>
              <IconButton type="button" onClick={() => setDialog('edit')}>עריכה</IconButton>
              {!lead.converted_customer_id && (
                <IconButton
                  type="button"
                  $danger
                  onClick={async () => {
                    if (await confirm({ title: 'מחיקת ליד', message: `למחוק את ${lead.full_name} ואת ההיסטוריה שלו?`, confirmLabel: 'מחיקה', danger: true })) {
                      await run(() => remove.mutateAsync(), 'הליד נמחק');
                      navigate(paths.leads());
                    }
                  }}
                >
                  מחיקה
                </IconButton>
              )}
            </>
          }
        >
          <KeyValues>
            <dt>סטטוס</dt>
            <dd><LeadStatusBadge status={lead.status} /></dd>
            <dt>טלפון</dt>
            <dd dir="ltr" style={{ textAlign: 'right' }}>{lead.phone || '—'}</dd>
            <dt>מייל</dt>
            <dd dir="ltr" style={{ textAlign: 'right' }}>{lead.email || '—'}</dd>
            <dt>מתעניין ב</dt>
            <dd>{lead.interest || '—'}</dd>
            <dt>מעקב הבא</dt>
            <dd>{lead.next_follow_up ? <StatusBadge tone="warning">{formatDate(lead.next_follow_up)}</StatusBadge> : '—'}</dd>
          </KeyValues>
          <Notes>{lead.notes || ''}</Notes>
        </Panel>
        <Panel
          title="משימות מעקב"
          actions={<Button size="sm" variant="outline" onClick={() => setDialog('task')}>משימת מעקב</Button>}
        >
          <TaskTable tasks={tasks} showOwner={false} empty="אין משימות מעקב" />
        </Panel>
      </Grid>
      <Grid>
        <Panel title="תקשורת" actions={<IconButton type="button" onClick={() => setDialog('log')}>תיעוד שיחה</IconButton>}>
          <CommunicationList items={communications} />
        </Panel>
        <Panel title="היסטוריה">
          <Timeline events={timeline} />
        </Panel>
      </Grid>

      {dialog === 'edit' && <LeadDialog open lead={lead} onClose={close} />}
      {dialog === 'convert' && <ConvertDialog lead={lead} onClose={close} />}
      {dialog === 'task' && <TaskDialog open defaults={{ lead_id: lead.id }} onClose={close} />}
      {dialog === 'whatsapp' && <MessageDialog open channel="whatsapp" target={target} defaultCategory="lead" onClose={close} />}
      {dialog === 'log' && <LogCommunicationDialog open target={target} onClose={close} />}
    </>
  );
}
