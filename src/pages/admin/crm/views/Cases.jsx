import { useDeferredValue, useState } from 'react';
import { HiOutlinePlus } from 'react-icons/hi';
import { formatDate } from '@shared/crm/format.js';
import { useCrm, useCrmConfig } from '../api';
import { CaseStatusBadge } from '../components/common';
import { CaseDialog } from '../components/forms';
import { paths } from '../router';
import { Button, Card, CrmLink, DataTable, PageHeader, QueryState, SearchInput, SmallSelect, StatusBadge, Tabs, Toolbar } from '../ui';

export default function Cases() {
  const config = useCrmConfig();
  const [scope, setScope] = useState('open');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [typeId, setTypeId] = useState('');
  const [year, setYear] = useState('');
  const [creating, setCreating] = useState(false);
  const deferredQ = useDeferredValue(q);
  const cases = useCrm('cases', { scope, q: deferredQ, status, case_type_id: typeId, tax_year: year });

  return (
    <>
      <PageHeader
        title="תיקים"
        actions={
          <Button size="sm" onClick={() => setCreating(true)}>
            תיק חדש <HiOutlinePlus aria-hidden="true" />
          </Button>
        }
      />
      <Tabs
        label="סינון תיקים"
        value={scope}
        onChange={setScope}
        tabs={[{ id: 'open', label: 'פתוחים' }, { id: 'closed', label: 'סגורים' }, { id: 'all', label: 'הכל' }]}
      />
      <Card>
        <Toolbar>
          <SearchInput type="search" aria-label="חיפוש לפי שם לקוח" placeholder="חיפוש לפי שם לקוח" value={q} onChange={(e) => setQ(e.target.value)} />
          <SmallSelect aria-label="סוג תיק" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            <option value="">כל הסוגים</option>
            {config.data?.caseTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </SmallSelect>
          <SmallSelect aria-label="סטטוס" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">כל הסטטוסים</option>
            {config.data?.statuses.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </SmallSelect>
          <SearchInput
            aria-label="שנת מס"
            placeholder="שנת מס"
            inputMode="numeric"
            style={{ minWidth: 100, width: 110 }}
            value={year}
            onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
          />
        </Toolbar>
        <QueryState query={cases}>
          {(rows) => (
            <DataTable
              rows={rows}
              caption="רשימת תיקים"
              empty="לא נמצאו תיקים"
              columns={[
                { key: 'customer', label: 'לקוח', render: (c) => <CrmLink to={paths.case(c.id)}>{c.customer_name}</CrmLink> },
                { key: 'type', label: 'סוג', render: (c) => c.case_type_name },
                { key: 'year', label: 'שנת מס', render: (c) => c.tax_year ?? '—' },
                { key: 'status', label: 'סטטוס', render: (c) => <CaseStatusBadge item={c} /> },
                { key: 'missing', label: 'מסמכים חסרים', render: (c) => (c.missing_docs ? <StatusBadge tone="warning">{c.missing_docs}</StatusBadge> : '—') },
                { key: 'tasks', label: 'משימות פתוחות', render: (c) => c.open_tasks || '—' },
                { key: 'target', label: 'יעד', render: (c) => formatDate(c.target_date) },
                { key: 'activity', label: 'פעילות אחרונה', render: (c) => formatDate(c.last_activity_at) },
              ]}
            />
          )}
        </QueryState>
      </Card>
      {creating && <CaseDialog open onClose={() => setCreating(false)} />}
    </>
  );
}
