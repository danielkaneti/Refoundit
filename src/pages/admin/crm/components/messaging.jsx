// Manual WhatsApp helper (wa.me link + copy + "mark as sent"), email sending, and
// manual communication logging. No WhatsApp API: nothing is ever sent automatically.
import { useEffect, useMemo, useState } from 'react';
import { HiOutlineClipboardCopy, HiOutlineExternalLink } from 'react-icons/hi';
import { options, TEMPLATE_PLACEHOLDERS } from '@shared/crm/constants.js';
import { communicationSpec, validate } from '@shared/crm/validate.js';
import { crmApi, useCrmConfig, useCrmMutation } from '../api';
import {
  Banner,
  Button,
  Dialog,
  EntityForm,
  ErrorText,
  Field,
  FieldLabel,
  FormGrid,
  Input,
  Muted,
  Row,
  Select,
  useFeedback,
} from '../ui';

/**
 * @param {{ channel: 'whatsapp'|'email', target: { customer_id?, lead_id?, case_id?, payment_request_id? }, defaultCategory?: string }} props
 */
export function MessageDialog({ open, onClose, channel, target, defaultCategory, title }) {
  const { toast } = useFeedback();
  const config = useCrmConfig();
  const templates = useMemo(
    () => (config.data?.templates ?? []).filter((t) => t.channel === channel && t.active),
    [config.data, channel]
  );
  const [templateId, setTemplateId] = useState('');
  const [text, setText] = useState('');
  const [subject, setSubject] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState(null);
  const [note, setNote] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [busy, setBusy] = useState(false);

  // Pick the template matching the context (e.g. documents) when the dialog opens.
  useEffect(() => {
    if (!open || !templates.length) return;
    const preferred = templates.find((t) => t.category === defaultCategory) ?? templates[0];
    setTemplateId(preferred.id);
  }, [open, templates, defaultCategory]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setPreviewError(null);
    crmApi
      .post('messages/preview', { template_id: templateId || null, ...target })
      .then((data) => {
        if (cancelled) return;
        setPreview(data);
        setText(data.text);
        setSubject(data.subject);
      })
      .catch((err) => !cancelled && setPreviewError(err.message));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, templateId, target.customer_id, target.lead_id, target.case_id, target.payment_request_id]);

  const log = useCrmMutation((body) => crmApi.post('communications', body));
  const sendEmail = useCrmMutation((body) => crmApi.post('emails', body));
  const category = templates.find((t) => t.id === templateId)?.category ?? defaultCategory ?? 'general';

  const waUrl = useMemo(() => {
    if (!preview?.has_phone || !preview.whatsapp_url) return '';
    const base = preview.whatsapp_url.split('?')[0];
    return `${base}?text=${encodeURIComponent(text)}`;
  }, [preview, text]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast('ההודעה הועתקה');
    } catch {
      toast('לא ניתן להעתיק אוטומטית. סמנו את הטקסט והעתיקו ידנית', 'error');
    }
  };

  const markSent = async () => {
    setBusy(true);
    try {
      await log.mutateAsync({
        ...target,
        channel: 'whatsapp',
        category,
        template_id: templateId || null,
        body: text,
        note,
        follow_up_days: followUp ? Number(followUp) : null,
      });
      toast(followUp ? 'נרשם ביומן התקשורת ונוצרה משימת מעקב' : 'נרשם ביומן התקשורת');
      onClose();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    setBusy(true);
    try {
      const result = await sendEmail.mutateAsync({
        customer_id: target.customer_id,
        case_id: target.case_id ?? null,
        template_id: templateId || null,
        category,
        subject,
        body: text,
      });
      if (result.status === 'sent') toast('המייל נשלח');
      else toast(`שליחת המייל נכשלה: ${result.error ?? ''}. אפשר לנסות שוב מיומן התקשורת`, 'error');
      onClose();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title={title ?? (channel === 'whatsapp' ? 'הודעת וואטסאפ' : 'שליחת מייל')} width={680}>
      {channel === 'email' && !config.data?.emailConfigured && (
        <Banner $tone="danger">שליחת מיילים אינה מוגדרת בשרת (RESEND_API_KEY / MAIL_FROM).</Banner>
      )}
      {channel === 'email' && preview && !preview.email && <Banner $tone="danger">ללקוח אין כתובת מייל. הוסיפו אותה בפרטי הלקוח.</Banner>}
      {channel === 'whatsapp' && preview && !preview.has_phone && <Banner $tone="danger">ללקוח אין מספר טלפון תקין.</Banner>}

      <FieldLabel htmlFor="crm-msg-template">תבנית</FieldLabel>
      <Select id="crm-msg-template" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
        <option value="">ללא תבנית (הודעה חופשית)</option>
        {templates.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </Select>

      {previewError && <ErrorText role="alert">{previewError}</ErrorText>}
      {preview?.missing?.length > 0 && (
        <Banner style={{ marginTop: 12 }}>
          חסר מידע לשדות: {preview.missing.map((k) => TEMPLATE_PLACEHOLDERS[k] ?? k).join(', ')}. בדקו את הנוסח לפני השליחה.
        </Banner>
      )}

      {channel === 'email' && <Input id="crm-msg-subject" label="נושא" value={subject} onChange={(e) => setSubject(e.target.value)} />}
      <Input id="crm-msg-text" label="תוכן ההודעה" textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} />

      {channel === 'whatsapp' && (
        <>
          <Row style={{ marginTop: 12 }}>
            <Button size="sm" variant="whatsapp" as="a" href={waUrl || undefined} target="_blank" rel="noopener noreferrer"
              aria-disabled={!waUrl} onClick={(e) => !waUrl && e.preventDefault()}>
              פתיחת וואטסאפ
              <HiOutlineExternalLink aria-hidden="true" />
            </Button>
            <Button size="sm" variant="outline" onClick={copy} disabled={!text}>
              העתקת ההודעה
              <HiOutlineClipboardCopy aria-hidden="true" />
            </Button>
          </Row>
          <Muted style={{ marginTop: 8 }}>
            וואטסאפ נפתח עם ההודעה מוכנה. השליחה עצמה ידנית. אחרי ששלחתם, סמנו כאן כדי לתעד.
          </Muted>
          <FormGrid>
            <Input id="crm-msg-note" label="הערה (לא חובה)" value={note} onChange={(e) => setNote(e.target.value)} />
            <Field
              field={{ name: 'follow', label: 'משימת מעקב', type: 'select', placeholder: 'ללא', options: [
                { value: '1', label: 'מחר' }, { value: '3', label: 'בעוד 3 ימים' }, { value: '7', label: 'בעוד שבוע' }, { value: '14', label: 'בעוד שבועיים' },
              ] }}
              value={followUp}
              onChange={(_, v) => setFollowUp(v)}
            />
          </FormGrid>
          <Row style={{ justifyContent: 'flex-end', marginTop: 20 }}>
            <Button size="sm" variant="ghost" onClick={onClose}>ביטול</Button>
            <Button size="sm" onClick={markSent} disabled={busy || !text}>
              {busy ? 'שומר…' : 'סימון: ההודעה נשלחה'}
            </Button>
          </Row>
        </>
      )}

      {channel === 'email' && (
        <Row style={{ justifyContent: 'flex-end', marginTop: 20 }}>
          <Button size="sm" variant="ghost" onClick={onClose}>ביטול</Button>
          <Button size="sm" onClick={send} disabled={busy || !text || !subject || !preview?.email || !config.data?.emailConfigured}>
            {busy ? 'שולח…' : 'שליחת המייל'}
          </Button>
        </Row>
      )}
    </Dialog>
  );
}

/** Manually record a call / meeting / internal note. */
export function LogCommunicationDialog({ open, onClose, target }) {
  const { toast } = useFeedback();
  const log = useCrmMutation((body) => crmApi.post('communications', body));
  const fields = [
    { name: 'channel', label: 'סוג', type: 'select', options: options.communicationChannels.filter((o) => o.value !== 'email') },
    { name: 'category', label: 'נושא', type: 'select', options: options.messageCategories },
    { name: 'note', label: 'סיכום', type: 'textarea', required: true },
    {
      name: 'follow_up_days', label: 'משימת מעקב', type: 'select', placeholder: 'ללא',
      options: [{ value: '1', label: 'מחר' }, { value: '3', label: 'בעוד 3 ימים' }, { value: '7', label: 'בעוד שבוע' }],
    },
  ];
  return (
    <Dialog open={open} onClose={onClose} title="תיעוד שיחה / הערה" width={600}>
      <EntityForm
        fields={fields}
        initial={{ channel: 'phone', category: 'general' }}
        validateFn={(values) => {
          if (!values.note?.trim()) return { note: 'יש לכתוב סיכום' };
          return validate(communicationSpec, { ...target, ...values }).errors;
        }}
        onCancel={onClose}
        onSubmit={async (values) => {
          await log.mutateAsync({ ...target, ...values, follow_up_days: values.follow_up_days ? Number(values.follow_up_days) : null });
          toast('נשמר ביומן התקשורת');
          onClose();
        }}
      />
    </Dialog>
  );
}
