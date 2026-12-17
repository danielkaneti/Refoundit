import { useEffect, useId, useState } from 'react';
import styled from 'styled-components';
import { HiOutlineX } from 'react-icons/hi';
import {
  COMMUNICATION_CHANNELS,
  DOCUMENT_STATUSES,
  LEAD_STATUSES,
  PAYMENT_REQUEST_STATUSES,
  RECEIPT_EMAIL_STATUSES,
  RECEIPT_STATUSES,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from '@shared/crm/constants.js';
import { formatDate, formatDateTime, todayKey } from '@shared/crm/format.js';
import { crmApi } from '../api';
import { paths } from '../router';
import { CrmLink, FieldLabel, IconButton, Muted, Row, SearchInput, StatusBadge } from '../ui';

// ---------- badges ----------
const PRIORITY_TONE = { low: 'neutral', normal: 'info', high: 'warning', urgent: 'danger' };
export const PriorityBadge = ({ priority }) => <StatusBadge tone={PRIORITY_TONE[priority]}>{TASK_PRIORITIES[priority] ?? priority}</StatusBadge>;

const TASK_TONE = { open: 'info', in_progress: 'warning', waiting: 'neutral', completed: 'success', cancelled: 'neutral' };
export const TaskStatusBadge = ({ status }) => <StatusBadge tone={TASK_TONE[status]}>{TASK_STATUSES[status] ?? status}</StatusBadge>;

const DOC_TONE = { requested: 'warning', uploaded: 'info', under_review: 'info', approved: 'success', rejected: 'danger', missing: 'danger', expired: 'neutral' };
export const DocStatusBadge = ({ status }) => <StatusBadge tone={DOC_TONE[status]}>{DOCUMENT_STATUSES[status] ?? status}</StatusBadge>;

const LEAD_TONE = { new: 'info', contacted: 'info', waiting_response: 'warning', interested: 'success', waiting_docs: 'warning', converted: 'success', not_interested: 'neutral', closed: 'neutral' };
export const LeadStatusBadge = ({ status }) => <StatusBadge tone={LEAD_TONE[status]}>{LEAD_STATUSES[status] ?? status}</StatusBadge>;

const PAY_TONE = { open: 'warning', partial: 'info', paid: 'success', cancelled: 'neutral' };
export const PaymentStatusBadge = ({ status }) => <StatusBadge tone={PAY_TONE[status]}>{PAYMENT_REQUEST_STATUSES[status] ?? status}</StatusBadge>;

const RECEIPT_TONE = { pending: 'warning', issuing: 'info', issued: 'success', failed: 'danger' };
export function ReceiptBadge({ receipt }) {
  if (!receipt?.status) return <StatusBadge tone="neutral">אין קבלה</StatusBadge>;
  return (
    <Row style={{ gap: 6 }}>
      <StatusBadge tone={RECEIPT_TONE[receipt.status]}>
        {RECEIPT_STATUSES[receipt.status]}
        {receipt.receipt_number ? ` · ${receipt.receipt_number}` : ''}
      </StatusBadge>
      {Boolean(receipt.is_mock) && <StatusBadge tone="warning">הדמה, לא רשמית</StatusBadge>}
      {receipt.status === 'issued' && receipt.email_status && receipt.email_status !== 'not_sent' && (
        <StatusBadge tone={receipt.email_status === 'sent' ? 'success' : receipt.email_status === 'failed' ? 'danger' : 'neutral'}>
          {RECEIPT_EMAIL_STATUSES[receipt.email_status]}
        </StatusBadge>
      )}
    </Row>
  );
}

export const CaseStatusBadge = ({ item }) => <StatusBadge tone={item.status_tone}>{item.status_label ?? item.status}</StatusBadge>;

/** Due date with overdue / today emphasis. */
export function DueDate({ value, done }) {
  if (!value) return <Muted as="span">—</Muted>;
  const today = todayKey();
  if (!done && value < today) return <StatusBadge tone="danger">באיחור · {formatDate(value)}</StatusBadge>;
  if (!done && value === today) return <StatusBadge tone="warning">היום</StatusBadge>;
  return <span>{formatDate(value)}</span>;
}

export const caseTitle = (c) => `${c.case_type_name ?? 'תיק'}${c.tax_year ? ` ${c.tax_year}` : ''}`;

/** Links to whatever a task / document / payment belongs to. */
export function OwnerLinks({ row }) {
  return (
    <Row style={{ gap: 6 }}>
      {row.customer_id && row.customer_name && <CrmLink to={paths.customer(row.customer_id)}>{row.customer_name}</CrmLink>}
      {!row.customer_id && row.lead_id && row.lead_name && <CrmLink to={paths.lead(row.lead_id)}>{row.lead_name} (ליד)</CrmLink>}
      {row.case_id && (
        <CrmLink to={paths.case(row.case_id)}>
          {row.case_type_name ? `${row.case_type_name}${row.case_tax_year ? ` ${row.case_tax_year}` : ''}` : 'לתיק'}
        </CrmLink>
      )}
    </Row>
  );
}

// ---------- customer picker ----------
const PickerWrap = styled.div`
  position: relative;
  margin-top: 16px;
`;

const Results = styled.ul`
  position: absolute;
  inset-inline: 0;
  top: 100%;
  z-index: 5;
  list-style: none;
  background: ${({ theme }) => theme.colors.white};
  border: 1px solid ${({ theme }) => theme.colors.gray200};
  border-radius: ${({ theme }) => theme.radii.md};
  box-shadow: ${({ theme }) => theme.shadows.md};
  max-height: 240px;
  overflow-y: auto;

  button {
    width: 100%;
    text-align: right;
    padding: 10px 14px;
    background: none;
    border: none;
    cursor: pointer;
    font-family: inherit;
    font-size: 14px;

    &:hover,
    &:focus-visible {
      background: ${({ theme }) => theme.colors.gray100};
    }
  }
`;

const Selected = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 14px;
  border: 2px solid ${({ theme }) => theme.colors.teal};
  border-radius: ${({ theme }) => theme.radii.md};
  font-weight: 600;
`;

/** Search-as-you-type customer selector. value = { id, full_name } | null */
export function CustomerPicker({ value, onChange, label = 'לקוח', required = true, error }) {
  const id = useId();
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);

  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return undefined;
    }
    const timer = setTimeout(async () => {
      try {
        const data = await crmApi.get('search', { q });
        setResults(data.customers);
      } catch {
        setResults([]);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [q]);

  return (
    <PickerWrap>
      <FieldLabel htmlFor={id}>
        {label}
        {required && <span aria-hidden="true" style={{ color: '#E74C3C' }}> *</span>}
      </FieldLabel>
      {value ? (
        <Selected>
          {value.full_name}
          <IconButton type="button" onClick={() => onChange(null)} aria-label="ניקוי בחירת לקוח">
            <HiOutlineX aria-hidden="true" />
          </IconButton>
        </Selected>
      ) : (
        <>
          <SearchInput
            id={id}
            style={{ width: '100%' }}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="חיפוש לפי שם, טלפון או 4 ספרות ת.ז."
            autoComplete="off"
          />
          {results.length > 0 && (
            <Results>
              {results.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(c);
                      setQ('');
                      setResults([]);
                    }}
                  >
                    {c.full_name} {c.phone && <Muted as="span">· {c.phone}</Muted>}
                  </button>
                </li>
              ))}
            </Results>
          )}
        </>
      )}
      {error && <Muted style={{ color: '#E74C3C' }} role="alert">{error}</Muted>}
    </PickerWrap>
  );
}

// ---------- timeline ----------
const TimelineList = styled.ol`
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 0;

  li {
    position: relative;
    padding: 10px 20px 10px 0;
    border-inline-start: 2px solid ${({ theme }) => theme.colors.gray200};
    margin-inline-start: 6px;
  }

  li::before {
    content: '';
    position: absolute;
    inset-inline-start: -7px;
    top: 16px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: ${({ theme }) => theme.colors.teal};
    border: 2px solid ${({ theme }) => theme.colors.white};
  }

  time {
    display: block;
    font-size: 12px;
    color: ${({ theme }) => theme.colors.gray400};
  }
`;

export function Timeline({ events, showOwner = false }) {
  if (!events?.length) return <Muted>אין עדיין פעילות.</Muted>;
  return (
    <TimelineList>
      {events.map((e) => (
        <li key={e.id}>
          <time dateTime={e.created_at}>{formatDateTime(e.created_at)}</time>
          {showOwner && (e.customer_name || e.lead_name) && (
            <>
              {e.customer_id ? (
                <CrmLink to={paths.customer(e.customer_id)}>{e.customer_name}</CrmLink>
              ) : (
                <CrmLink to={paths.lead(e.lead_id)}>{e.lead_name}</CrmLink>
              )}
              {' · '}
            </>
          )}
          {e.summary}
        </li>
      ))}
    </TimelineList>
  );
}

export function CommunicationList({ items }) {
  if (!items?.length) return <Muted>לא תועדה תקשורת.</Muted>;
  return (
    <TimelineList>
      {items.map((m) => (
        <li key={m.id}>
          <time dateTime={m.created_at}>{formatDateTime(m.created_at)}</time>
          <strong>{COMMUNICATION_CHANNELS[m.channel] ?? m.channel}</strong>
          {m.subject && ` · ${m.subject}`}
          {m.channel === 'email' && (
            <>
              {' '}
              <StatusBadge tone={m.status === 'sent' ? 'success' : m.status === 'failed' ? 'danger' : 'info'}>
                {m.status === 'sent' ? 'נשלח' : m.status === 'failed' ? 'נכשל' : 'בשליחה'}
              </StatusBadge>
            </>
          )}
          {m.note && <Muted>{m.note}</Muted>}
          {m.error && <Muted style={{ color: '#E74C3C' }}>{m.error}</Muted>}
          {m.body && (
            <details>
              <summary style={{ cursor: 'pointer', fontSize: 13 }}>תוכן ההודעה</summary>
              <Muted style={{ whiteSpace: 'pre-wrap' }}>{m.body}</Muted>
            </details>
          )}
        </li>
      ))}
    </TimelineList>
  );
}
