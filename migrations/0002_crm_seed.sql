-- ============================================================
-- Default configuration. Everything here is editable in
-- /admin/crm → הגדרות. Fixed ids so the seed is reproducible.
-- ============================================================

INSERT INTO case_statuses (key, label, tone, is_closed, sort_order) VALUES
  ('new',                'חדש',                    'info',    0, 10),
  ('waiting_docs',       'ממתין למסמכים',          'warning', 0, 20),
  ('docs_received',      'מסמכים התקבלו',          'info',    0, 30),
  ('under_review',       'בבדיקה מקצועית',         'info',    0, 40),
  ('ready_to_submit',    'מוכן להגשה',             'info',    0, 50),
  ('submitted',          'הוגש',                   'info',    0, 60),
  ('awaiting_authority', 'ממתין לתשובת רשות המסים', 'warning', 0, 70),
  ('completed',          'הושלם',                  'success', 1, 80),
  ('rejected',           'נדחה',                   'danger',  1, 90),
  ('cancelled',          'בוטל',                   'neutral', 1, 100);

INSERT INTO case_types (id, key, name, description, active, sort_order, created_at) VALUES
  ('6f1d2c3a-0001-4000-8000-000000000001', 'tax_refund_employee', 'החזר מס לשכירים',
   'בקשה להחזר מס (טופס 135) לשכירים, עד 6 שנים אחורה', 1, 10, '2026-12-14T00:00:00.000Z');

INSERT INTO document_requirements (id, case_type_id, name, category, required, sort_order, created_at) VALUES
  ('6f1d2c3a-0002-4000-8000-000000000001', '6f1d2c3a-0001-4000-8000-000000000001', 'טופס 106 מכל המעסיקים', 'form_106', 1, 10, '2026-12-14T00:00:00.000Z'),
  ('6f1d2c3a-0002-4000-8000-000000000002', '6f1d2c3a-0001-4000-8000-000000000001', 'צילום תעודת זהות + ספח', 'id', 1, 20, '2026-12-14T00:00:00.000Z'),
  ('6f1d2c3a-0002-4000-8000-000000000003', '6f1d2c3a-0001-4000-8000-000000000001', 'אישור ניהול חשבון בנק', 'bank', 1, 30, '2026-12-14T00:00:00.000Z'),
  ('6f1d2c3a-0002-4000-8000-000000000004', '6f1d2c3a-0001-4000-8000-000000000001', 'ייפוי כוח חתום', 'poa', 1, 40, '2026-12-14T00:00:00.000Z'),
  ('6f1d2c3a-0002-4000-8000-000000000005', '6f1d2c3a-0001-4000-8000-000000000001', 'אישורי הפקדה לפנסיה / ביטוח חיים', 'pension', 0, 50, '2026-12-14T00:00:00.000Z'),
  ('6f1d2c3a-0002-4000-8000-000000000006', '6f1d2c3a-0001-4000-8000-000000000001', 'קבלות על תרומות', 'donations', 0, 60, '2026-12-14T00:00:00.000Z');

INSERT INTO message_templates (id, channel, category, name, subject, body, active, created_at, updated_at) VALUES
  ('6f1d2c3a-0003-4000-8000-000000000001', 'whatsapp', 'documents', 'בקשת מסמכים חסרים', '',
   'שלום {{first_name}},
כדי להתקדם בתיק {{case_type}} לשנת {{tax_year}} חסרים לנו המסמכים הבאים:
{{missing_documents}}

אפשר לשלוח צילום ברור ישירות כאן. תודה!
{{office_name}}', 1, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z'),
  ('6f1d2c3a-0003-4000-8000-000000000002', 'whatsapp', 'payment', 'תזכורת תשלום', '',
   'שלום {{first_name}},
תזכורת ידידותית: נותרה יתרה לתשלום בסך {{remaining_amount}} עבור {{payment_description}}.
לכל שאלה אנחנו כאן. תודה!
{{office_name}}', 1, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z'),
  ('6f1d2c3a-0003-4000-8000-000000000003', 'whatsapp', 'status', 'עדכון סטטוס תיק', '',
   'שלום {{first_name}},
עדכון לגבי {{case_type}} לשנת {{tax_year}}: הסטטוס כעת הוא "{{case_status}}".
נעדכן אותך בכל התקדמות.
{{office_name}}', 1, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z'),
  ('6f1d2c3a-0003-4000-8000-000000000004', 'whatsapp', 'lead', 'פנייה ראשונה לליד', '',
   'שלום {{first_name}}, כאן {{office_name}} 👋
ראינו שהתעניינת בבדיקת החזר מס. הבדיקה ללא עלות וללא התחייבות.
מתי נוח לך שנדבר?', 1, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z'),
  ('6f1d2c3a-0003-4000-8000-000000000005', 'email', 'documents', 'בקשת מסמכים חסרים (מייל)',
   'מסמכים חסרים לתיק {{case_type}} {{tax_year}}',
   'שלום {{first_name}},

כדי להתקדם בתיק {{case_type}} לשנת {{tax_year}} חסרים לנו המסמכים הבאים:
{{missing_documents}}

אפשר להשיב למייל זה עם המסמכים, או לשלוח אותם בוואטסאפ.

תודה,
{{office_name}}
{{office_phone}}', 1, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z'),
  ('6f1d2c3a-0003-4000-8000-000000000006', 'email', 'payment', 'תזכורת תשלום (מייל)',
   'תזכורת: יתרה לתשלום – {{payment_description}}',
   'שלום {{first_name}},

זוהי תזכורת ידידותית כי נותרה יתרה לתשלום בסך {{remaining_amount}} עבור {{payment_description}}.

תודה,
{{office_name}}
{{office_phone}}', 1, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z');

INSERT INTO automation_rules (id, name, trigger, conditions, actions, active, sort_order, created_at, updated_at) VALUES
  ('6f1d2c3a-0004-4000-8000-000000000001', 'תיק החזר מס חדש: איסוף מסמכים', 'case.created',
   '[{"field":"case_type_key","op":"eq","value":"tax_refund_employee"}]',
   '[{"type":"create_task","title":"איסוף מסמכים מהלקוח","due_in_days":2,"priority":"high"},{"type":"set_case_status","status":"waiting_docs"}]',
   1, 10, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z'),
  ('6f1d2c3a-0004-4000-8000-000000000002', 'ממתין למסמכים: משימת מעקב', 'case.status_changed',
   '[{"field":"status","op":"eq","value":"waiting_docs"}]',
   '[{"type":"create_task","title":"מעקב: מסמכים חסרים מהלקוח","due_in_days":7,"priority":"normal"}]',
   1, 20, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z'),
  ('6f1d2c3a-0004-4000-8000-000000000003', 'כל המסמכים אושרו: בדיקה מקצועית', 'case.documents_approved',
   '[]',
   '[{"type":"set_case_status","status":"under_review"},{"type":"create_task","title":"בדיקה מקצועית של התיק","due_in_days":3,"priority":"high"},{"type":"notify","message":"כל המסמכים של {{customer_name}} אושרו. התיק עבר לבדיקה מקצועית"}]',
   1, 30, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z'),
  ('6f1d2c3a-0004-4000-8000-000000000004', 'מוכן להגשה: משימת הגשה', 'case.status_changed',
   '[{"field":"status","op":"eq","value":"ready_to_submit"}]',
   '[{"type":"create_task","title":"הגשת הבקשה לרשות המסים","due_in_days":2,"priority":"high"}]',
   1, 40, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z'),
  ('6f1d2c3a-0004-4000-8000-000000000005', 'הוגש: מעקב מול רשות המסים', 'case.status_changed',
   '[{"field":"status","op":"eq","value":"submitted"}]',
   '[{"type":"create_task","title":"מעקב מול רשות המסים על הבקשה","due_in_days":30,"priority":"normal"}]',
   1, 50, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z'),
  ('6f1d2c3a-0004-4000-8000-000000000006', 'תשלום אושר: הפקת קבלה', 'payment.confirmed',
   '[]',
   '[{"type":"issue_receipt"}]',
   1, 60, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z');
