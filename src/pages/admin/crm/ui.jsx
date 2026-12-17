// CRM building blocks. Everything is composed from the existing admin design system
// (theme tokens, admin/components/styles.js, components/ui) — no new palette or fonts.
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import styled, { css } from 'styled-components';
import { HiOutlineX } from 'react-icons/hi';
import { Button, Input } from '@components/ui';
import { Badge, Card, ErrorText, FieldLabel, IconButton, Muted, Row, Select, SubHeading, Table } from '../components/styles';
import { navigate } from './router';

export { Badge, Button, Card, ErrorText, FieldLabel, IconButton, Input, Muted, Row, Select, SubHeading, Table };

// ---------- status badges ----------
// Maps semantic tones onto the existing Badge tones.
const TONE_TO_BADGE = { success: 'signed', warning: 'pending', danger: 'warning', neutral: 'expired', info: 'info' };
export const StatusBadge = ({ tone = 'neutral', children }) => <Badge $tone={TONE_TO_BADGE[tone] ?? 'expired'}>{children}</Badge>;

// ---------- layout ----------
export const PageHeader = ({ title, subtitle, actions }) => (
  <Row style={{ justifyContent: 'space-between', marginBottom: 20, alignItems: 'flex-start' }}>
    <div>
      <Title>{title}</Title>
      {subtitle && <Muted>{subtitle}</Muted>}
    </div>
    {actions && <Row>{actions}</Row>}
  </Row>
);

const Title = styled.h1`
  font-size: clamp(22px, 3vw, 28px);
  font-weight: 700;
`;

const PanelCard = styled(Card)`
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
`;

export function Panel({ title, count, actions, children, id, tone }) {
  return (
    <PanelCard aria-labelledby={id ? `${id}-title` : undefined} as="section">
      {(title || actions) && (
        <Row style={{ justifyContent: 'space-between' }}>
          <SubHeading id={id ? `${id}-title` : undefined} style={{ margin: 0 }}>
            {title}
            {count !== undefined && (
              <>
                {' '}
                <StatusBadge tone={count ? tone ?? 'info' : 'neutral'}>{count}</StatusBadge>
              </>
            )}
          </SubHeading>
          {actions && <Row>{actions}</Row>}
        </Row>
      )}
      {children}
    </PanelCard>
  );
}

export const Grid = styled.div`
  display: grid;
  gap: 20px;
  grid-template-columns: repeat(${({ $cols = 2 }) => $cols}, minmax(0, 1fr));
  margin-bottom: 20px;

  @media (max-width: ${({ theme }) => theme.breakpoints.lg}) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

export const StatGrid = styled.div`
  display: grid;
  gap: 16px;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  margin-bottom: 20px;
`;

const StatCard = styled.button`
  text-align: right;
  background: ${({ theme }) => theme.colors.white};
  border: none;
  border-radius: ${({ theme }) => theme.radii.lg};
  box-shadow: ${({ theme }) => theme.shadows.sm};
  padding: 18px 20px;
  cursor: ${({ onClick }) => (onClick ? 'pointer' : 'default')};
  border-inline-start: 4px solid
    ${({ $tone, theme }) =>
      ({ danger: theme.colors.danger, warning: theme.colors.gold, success: theme.colors.success, info: theme.colors.teal })[$tone] ??
      theme.colors.gray200};
  transition: box-shadow 0.2s ease;
  font-family: inherit;
  color: inherit;

  &:hover {
    box-shadow: ${({ onClick, theme }) => (onClick ? theme.shadows.md : theme.shadows.sm)};
  }

  strong {
    display: block;
    font-family: ${({ theme }) => theme.fonts.heading};
    font-size: 26px;
    font-weight: 700;
    margin-bottom: 2px;
  }

  span {
    font-size: 13px;
    color: ${({ theme }) => theme.colors.gray500};
  }
`;

export const Stat = ({ label, value, tone, onClick, hint }) => (
  <StatCard type="button" $tone={tone} onClick={onClick} disabled={!onClick} aria-label={`${label}: ${value}`}>
    <strong>{value}</strong>
    <span>{label}</span>
    {hint && <Muted style={{ fontSize: 12, marginTop: 4 }}>{hint}</Muted>}
  </StatCard>
);

// ---------- states ----------
export const Loading = () => <Muted role="status">טוען…</Muted>;
export const Empty = ({ children }) => <Muted style={{ padding: '8px 0' }}>{children}</Muted>;
export const QueryState = ({ query, empty, children }) => {
  if (query.isLoading) return <Loading />;
  if (query.error) return <ErrorText role="alert">{query.error.message}</ErrorText>;
  if (empty && (!query.data || (Array.isArray(query.data) && query.data.length === 0))) return <Empty>{empty}</Empty>;
  return children(query.data);
};

// ---------- links ----------
const LinkA = styled.a`
  color: ${({ theme }) => theme.colors.tealDark};
  font-weight: 600;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
`;

/** Real <a href> (middle-click / new tab work) that navigates in-app on normal click. */
export function CrmLink({ to, children, ...rest }) {
  return (
    <LinkA
      href={`/admin/crm${to === '/' ? '' : to}`}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        navigate(to);
      }}
      {...rest}
    >
      {children}
    </LinkA>
  );
}

// ---------- data table ----------
/**
 * @param {{ key: string, label: string, render?: (row) => any, width?: string }[]} columns
 */
export function DataTable({ columns, rows, rowKey = (r) => r.id, caption, empty = 'אין נתונים להצגה', rowTone }) {
  if (!rows?.length) return <Empty>{empty}</Empty>;
  return (
    <TableScroll>
      <Table>
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" style={c.width ? { width: c.width } : undefined}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Tr key={rowKey(row)} $tone={rowTone?.(row)}>
              {columns.map((c) => (
                <td key={c.key} data-label={c.label}>
                  {c.render ? c.render(row) : (row[c.key] ?? '—')}
                </td>
              ))}
            </Tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

const TableScroll = styled.div`
  width: 100%;
  overflow-x: auto;
`;

const Tr = styled.tr`
  ${({ $tone, theme }) =>
    $tone === 'danger' &&
    css`
      background: rgba(231, 76, 60, 0.04);
    `}
  ${({ $tone }) =>
    $tone === 'muted' &&
    css`
      opacity: 0.6;
    `}

  @media (max-width: ${({ theme }) => theme.breakpoints.md}) {
    td[data-label]::before {
      content: attr(data-label) ': ';
      font-size: 12px;
      color: ${({ theme }) => theme.colors.gray500};
    }
  }
`;

// ---------- tabs (secondary navigation inside a page) ----------
const TabList = styled.div`
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 16px;
`;

const TabButton = styled.button`
  border: 1px solid ${({ theme }) => theme.colors.gray200};
  background: ${({ theme }) => theme.colors.white};
  color: ${({ theme }) => theme.colors.gray600};
  border-radius: ${({ theme }) => theme.radii.full};
  padding: 7px 14px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  font-family: inherit;

  ${({ $active, theme }) =>
    $active &&
    css`
      background: ${theme.colors.navy};
      border-color: ${theme.colors.navy};
      color: ${theme.colors.white};
    `}
`;

export function Tabs({ tabs, value, onChange, label }) {
  return (
    <TabList role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <TabButton
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={value === tab.id}
          $active={value === tab.id}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
          {tab.count !== undefined && tab.count !== null ? ` (${tab.count})` : ''}
        </TabButton>
      ))}
    </TabList>
  );
}

// ---------- dialog ----------
const DialogBox = styled.dialog`
  width: min(${({ $width }) => $width ?? 620}px, calc(100vw - 24px));
  max-height: calc(100vh - 48px);
  border: none;
  border-radius: ${({ theme }) => theme.radii.lg};
  padding: 24px;
  margin: auto;
  box-shadow: ${({ theme }) => theme.shadows.xl};
  color: ${({ theme }) => theme.colors.navy};

  &::backdrop {
    background: rgba(10, 22, 40, 0.6);
  }
`;

/** Native <dialog> modal (same pattern as the existing admin dialogs). */
export function Dialog({ open, onClose, title, children, width }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <DialogBox ref={ref} onClose={onClose} aria-labelledby={titleId} $width={width}>
      {open && (
        <>
          <Row style={{ justifyContent: 'space-between', marginBottom: 16 }}>
            <SubHeading id={titleId} style={{ margin: 0 }}>
              {title}
            </SubHeading>
            <IconButton type="button" onClick={onClose} aria-label="סגירה">
              <HiOutlineX aria-hidden="true" />
            </IconButton>
          </Row>
          {children}
        </>
      )}
    </DialogBox>
  );
}

// ---------- toasts + confirmation ----------
const FeedbackContext = createContext(null);

const ToastStack = styled.div`
  position: fixed;
  bottom: 24px;
  inset-inline-start: 24px;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: min(420px, calc(100vw - 48px));
`;

const ToastItem = styled.div`
  background: ${({ theme }) => theme.colors.navy};
  color: ${({ theme }) => theme.colors.white};
  border-inline-start: 4px solid ${({ $tone, theme }) => ($tone === 'error' ? theme.colors.danger : theme.colors.teal)};
  border-radius: ${({ theme }) => theme.radii.md};
  padding: 12px 16px;
  box-shadow: ${({ theme }) => theme.shadows.lg};
  font-size: 14px;
`;

export function FeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [pending, setPending] = useState(null);

  const toast = useCallback((message, tone = 'success') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((list) => [...list, { id, message, tone }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), tone === 'error' ? 7000 : 4000);
  }, []);

  const confirm = useCallback(
    (options) =>
      new Promise((resolve) => {
        setPending({ ...options, resolve });
      }),
    []
  );

  const close = (result) => {
    pending?.resolve(result);
    setPending(null);
  };

  const value = useMemo(() => ({ toast, confirm }), [toast, confirm]);
  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <ToastStack aria-live="polite" role="status">
        {toasts.map((t) => (
          <ToastItem key={t.id} $tone={t.tone}>
            {t.message}
          </ToastItem>
        ))}
      </ToastStack>
      <Dialog open={Boolean(pending)} onClose={() => close(false)} title={pending?.title ?? 'אישור פעולה'} width={480}>
        {pending?.message && <Muted style={{ marginBottom: 16, whiteSpace: 'pre-line' }}>{pending.message}</Muted>}
        {pending?.children}
        <Row style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <Button size="sm" variant="ghost" onClick={() => close(false)}>
            ביטול
          </Button>
          <DangerAwareButton size="sm" $danger={pending?.danger} onClick={() => close(true)}>
            {pending?.confirmLabel ?? 'אישור'}
          </DangerAwareButton>
        </Row>
      </Dialog>
    </FeedbackContext.Provider>
  );
}

const DangerAwareButton = styled(Button)`
  ${({ $danger, theme }) =>
    $danger &&
    css`
      background: ${theme.colors.danger};
      box-shadow: none;
      &:hover:not(:disabled) {
        background: ${theme.colors.danger};
        box-shadow: none;
        opacity: 0.9;
      }
    `}
`;

export const useFeedback = () => useContext(FeedbackContext);

/** Runs a mutation with a toast on success / error. */
export function useAction() {
  const { toast } = useFeedback();
  return useCallback(
    async (fn, successMessage) => {
      try {
        const result = await fn();
        if (successMessage) toast(successMessage);
        return result;
      } catch (err) {
        toast(err.message, 'error');
        throw err;
      }
    },
    [toast]
  );
}

// ---------- forms ----------
export const FormGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 16px;

  > .full {
    grid-column: 1 / -1;
  }

  @media (max-width: ${({ theme }) => theme.breakpoints.md}) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

const FieldWrap = styled.div`
  margin-top: 16px;
`;

const CheckboxLabel = styled.label`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;

  input {
    width: 18px;
    height: 18px;
    accent-color: ${({ theme }) => theme.colors.teal};
  }
`;

export const SmallSelect = styled(Select)`
  padding: 8px 12px;
  font-size: 14px;
  width: auto;
  min-width: 140px;
`;

/**
 * One form field from a descriptor:
 * { name, label, type: text|email|tel|date|number|money|textarea|select|checkbox, options, required, full, hint, dir }
 */
export function Field({ field, value, onChange, error }) {
  const id = useId();
  const set = (v) => onChange(field.name, v);
  if (field.type === 'select') {
    return (
      <FieldWrap className={field.full ? 'full' : undefined}>
        <FieldLabel htmlFor={id}>
          {field.label}
          {field.required && <span aria-hidden="true" style={{ color: '#E74C3C' }}> *</span>}
        </FieldLabel>
        <Select id={id} value={value ?? ''} onChange={(e) => set(e.target.value)} aria-invalid={error ? true : undefined}>
          {field.placeholder !== undefined && <option value="">{field.placeholder}</option>}
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
        {field.hint && <Muted style={{ fontSize: 12, marginTop: 4 }}>{field.hint}</Muted>}
        {error && <ErrorText role="alert" style={{ marginTop: 4 }}>{error}</ErrorText>}
      </FieldWrap>
    );
  }
  if (field.type === 'checkbox') {
    return (
      <FieldWrap className={field.full ? 'full' : undefined}>
        <CheckboxLabel htmlFor={id}>
          <input id={id} type="checkbox" checked={Boolean(value)} onChange={(e) => set(e.target.checked)} />
          {field.label}
        </CheckboxLabel>
        {field.hint && <Muted style={{ fontSize: 12, marginTop: 4 }}>{field.hint}</Muted>}
        {error && <ErrorText role="alert" style={{ marginTop: 4 }}>{error}</ErrorText>}
      </FieldWrap>
    );
  }
  const inputType = { money: 'text', tel: 'tel', email: 'email', date: 'date', number: 'number' }[field.type] ?? 'text';
  return (
    <div className={field.full || field.type === 'textarea' ? 'full' : undefined}>
      <Input
        id={id}
        label={field.label}
        required={field.required}
        textarea={field.type === 'textarea'}
        type={field.type === 'textarea' ? undefined : inputType}
        inputMode={field.type === 'money' ? 'decimal' : undefined}
        dir={field.dir ?? (['email', 'tel', 'money', 'number', 'date'].includes(field.type) ? 'ltr' : undefined)}
        value={value ?? ''}
        placeholder={field.placeholder}
        maxLength={field.maxLength}
        onChange={(e) => set(e.target.value)}
        error={error}
      />
      {field.hint && <Muted style={{ fontSize: 12, marginTop: 4 }}>{field.hint}</Muted>}
    </div>
  );
}

/**
 * Generic form used by every CRM create / edit dialog.
 * `validateSpec` (optional) is a shared/crm/validate.js spec for instant client-side checks;
 * the server validates again regardless.
 */
export function EntityForm({ fields, initial, onSubmit, submitLabel = 'שמירה', onCancel, validateFn, children, footerNote }) {
  const [values, setValues] = useState(() => ({ ...initial }));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [busy, setBusy] = useState(false);

  const onChange = useCallback((name, v) => {
    setValues((prev) => ({ ...prev, [name]: v }));
    setErrors((prev) => ({ ...prev, [name]: undefined }));
  }, []);

  const submit = async (event, extra = {}) => {
    event?.preventDefault();
    setFormError(null);
    const clientErrors = validateFn?.(values);
    if (clientErrors) {
      setErrors(clientErrors);
      return;
    }
    setBusy(true);
    try {
      await onSubmit({ ...values, ...extra });
    } catch (err) {
      if (err.details?.fields) setErrors(err.details.fields);
      setFormError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      <FormGrid>
        {fields
          .filter((f) => !f.hidden?.(values))
          .map((f) => (
            <Field key={f.name} field={f} value={values[f.name]} onChange={onChange} error={errors[f.name]} />
          ))}
      </FormGrid>
      {typeof children === 'function' ? children(values, onChange) : children}
      {formError && (
        <ErrorText role="alert">
          {formError.message}
          {formError.details?.duplicate && (
            <>
              {' '}
              <CrmLink to={`/customers/${formError.details.duplicate.id}`}>לפרופיל הקיים</CrmLink>
            </>
          )}
        </ErrorText>
      )}
      {footerNote && <Muted style={{ marginTop: 12 }}>{footerNote}</Muted>}
      <Row style={{ justifyContent: 'flex-end', marginTop: 20 }}>
        {onCancel && (
          <Button size="sm" variant="ghost" onClick={onCancel}>
            ביטול
          </Button>
        )}
        {formError?.details?.duplicate && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => submit(null, { force: true })}>
            ליצור בכל זאת
          </Button>
        )}
        <Button size="sm" type="submit" disabled={busy}>
          {busy ? 'שומר…' : submitLabel}
        </Button>
      </Row>
    </form>
  );
}

/** Client-side check with a shared spec; returns errors or null. */
export function specValidator(validate, spec, { partial = false } = {}) {
  return (values) => validate(spec, values, { partial }).errors;
}

// ---------- misc ----------
export const Toolbar = styled(Row)`
  margin-bottom: 16px;
  gap: 10px;
`;

export const SearchInput = styled.input`
  padding: 9px 14px;
  border-radius: ${({ theme }) => theme.radii.md};
  border: 2px solid ${({ theme }) => theme.colors.gray200};
  font-size: 14px;
  min-width: 220px;
  font-family: inherit;
  background: ${({ theme }) => theme.colors.white};

  &:focus {
    border-color: ${({ theme }) => theme.colors.teal};
    outline: none;
  }
`;

export const DateInput = styled(SearchInput).attrs({ type: 'date', dir: 'ltr' })`
  min-width: 0;
`;

export const Notes = styled.p`
  white-space: pre-wrap;
  font-size: 14px;
  line-height: 1.7;
  color: ${({ theme }) => theme.colors.gray600};
`;

export const KeyValues = styled.dl`
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 8px 16px;
  font-size: 14px;

  dt {
    color: ${({ theme }) => theme.colors.gray500};
  }
  dd {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
`;

export const Banner = styled.div`
  border-radius: ${({ theme }) => theme.radii.md};
  padding: 12px 16px;
  margin-bottom: 16px;
  font-size: 14px;
  background: ${({ $tone }) => ($tone === 'danger' ? 'rgba(231, 76, 60, 0.08)' : 'rgba(245, 166, 35, 0.14)')};
  color: ${({ $tone }) => ($tone === 'danger' ? '#B03A2E' : '#7A4E00')};
`;
