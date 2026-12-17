// ============================================================
// CRM enums + Hebrew labels, shared by the admin UI and the API.
// Case statuses live in the DB (configurable); the keys below are
// the built-in defaults that automations refer to.
// ============================================================

const toOptions = (labels) => Object.entries(labels).map(([value, label]) => ({ value, label }));

export const LEAD_SOURCES = {
  instagram: 'אינסטגרם',
  facebook: 'פייסבוק',
  website: 'אתר',
  whatsapp: 'וואטסאפ',
  referral: 'המלצה',
  phone: 'טלפון',
  other: 'אחר',
};

export const LEAD_STATUSES = {
  new: 'חדש',
  contacted: 'נוצר קשר',
  waiting_response: 'ממתין לתשובה',
  interested: 'מעוניין',
  waiting_docs: 'ממתין למסמכים',
  converted: 'הומר ללקוח',
  not_interested: 'לא מעוניין',
  closed: 'סגור',
};
export const LEAD_CLOSED_STATUSES = ['converted', 'not_interested', 'closed'];

export const CUSTOMER_TYPES = {
  employee: 'שכיר',
  exempt_business: 'עוסק פטור',
  licensed_business: 'עוסק מורשה',
  self_employed_and_employee: 'שכיר + עצמאי',
  other: 'אחר',
};

export const CUSTOMER_STATUSES = {
  active: 'פעיל',
  inactive: 'לא פעיל',
  archived: 'בארכיון',
};

export const DEFAULT_CASE_STATUS = 'new';
export const CASE_STATUS_KEYS = {
  new: 'new',
  waitingDocs: 'waiting_docs',
  docsReceived: 'docs_received',
  underReview: 'under_review',
  readyToSubmit: 'ready_to_submit',
  submitted: 'submitted',
  awaitingAuthority: 'awaiting_authority',
  completed: 'completed',
  rejected: 'rejected',
  cancelled: 'cancelled',
};

export const TASK_STATUSES = {
  open: 'פתוחה',
  in_progress: 'בטיפול',
  waiting: 'ממתינה',
  completed: 'הושלמה',
  cancelled: 'בוטלה',
};
export const TASK_DONE_STATUSES = ['completed', 'cancelled'];

export const TASK_PRIORITIES = {
  low: 'נמוכה',
  normal: 'רגילה',
  high: 'גבוהה',
  urgent: 'דחופה',
};

export const DOCUMENT_STATUSES = {
  requested: 'נדרש',
  uploaded: 'הועלה',
  under_review: 'בבדיקה',
  approved: 'אושר',
  rejected: 'נדחה',
  missing: 'חסר',
  expired: 'פג תוקף',
};
/** Statuses that still need something from the customer. */
export const DOCUMENT_OUTSTANDING_STATUSES = ['requested', 'missing', 'rejected', 'expired'];

export const DOCUMENT_CATEGORIES = {
  form_106: 'טופס 106',
  id: 'תעודת זהות / ספח',
  bank: 'אישור ניהול חשבון',
  poa: 'ייפוי כוח',
  pension: 'אישור הפקדות פנסיה / ביטוח',
  donations: 'קבלות תרומה',
  degree: 'אישור זכאות לתואר',
  tax_authority: 'מסמך רשות המסים',
  income: 'אישור הכנסה',
  other: 'אחר',
};

export const PAYMENT_METHODS = {
  bank_transfer: 'העברה בנקאית',
  bit: 'ביט',
  paybox: 'פייבוקס',
  credit_card: 'כרטיס אשראי',
  cash: 'מזומן',
  check: 'צ׳ק',
  other: 'אחר',
};

export const PAYMENT_REQUEST_STATUSES = {
  open: 'ממתין לתשלום',
  partial: 'שולם חלקית',
  paid: 'שולם במלואו',
  cancelled: 'בוטל',
};

export const RECEIPT_STATUSES = {
  pending: 'ממתינה להפקה',
  issuing: 'בהפקה',
  issued: 'הופקה',
  failed: 'נכשלה',
};

export const RECEIPT_EMAIL_STATUSES = {
  not_sent: 'לא נשלחה',
  sent: 'נשלחה ללקוח',
  failed: 'השליחה נכשלה',
  not_supported: 'שליחה ידנית',
};

export const COMMUNICATION_CHANNELS = {
  whatsapp: 'וואטסאפ',
  email: 'מייל',
  phone: 'שיחת טלפון',
  meeting: 'פגישה',
  note: 'הערה פנימית',
};

export const MESSAGE_CATEGORIES = {
  general: 'כללי',
  documents: 'בקשת מסמכים',
  payment: 'תשלום',
  status: 'עדכון סטטוס',
  lead: 'פנייה לליד',
  follow_up: 'מעקב',
};

/** Placeholders available in WhatsApp / email templates. */
export const TEMPLATE_PLACEHOLDERS = {
  customer_name: 'שם מלא',
  first_name: 'שם פרטי',
  case_type: 'סוג התיק',
  tax_year: 'שנת מס',
  case_status: 'סטטוס התיק',
  missing_documents: 'רשימת מסמכים חסרים',
  amount: 'סכום הדרישה',
  remaining_amount: 'יתרה לתשלום',
  payment_description: 'תיאור התשלום',
  office_name: 'שם המשרד',
  office_phone: 'טלפון המשרד',
};

export const AUTOMATION_TRIGGERS = {
  'case.created': 'תיק נפתח',
  'case.status_changed': 'סטטוס תיק השתנה',
  'case.documents_approved': 'כל המסמכים הנדרשים אושרו',
  'document.uploaded': 'מסמך הועלה',
  'document.rejected': 'מסמך נדחה',
  'payment.confirmed': 'תשלום אושר כהתקבל',
  'lead.created': 'ליד חדש',
  'lead.converted': 'ליד הומר ללקוח',
};

/** Event fields a rule condition can test. */
export const AUTOMATION_CONDITION_FIELDS = {
  case_type_key: 'סוג תיק',
  status: 'סטטוס חדש',
  from_status: 'סטטוס קודם',
  tax_year: 'שנת מס',
  source: 'מקור ליד',
  category: 'קטגוריית מסמך',
};

export const AUTOMATION_CONDITION_OPS = {
  eq: 'שווה ל',
  neq: 'שונה מ',
  in: 'אחד מ (מופרד בפסיקים)',
};

export const AUTOMATION_ACTIONS = {
  create_task: 'יצירת משימה',
  set_case_status: 'עדכון סטטוס תיק',
  notify: 'התראה בלוח הבקרה',
  issue_receipt: 'הפקת קבלה',
};

export const options = {
  leadSources: toOptions(LEAD_SOURCES),
  leadStatuses: toOptions(LEAD_STATUSES),
  customerTypes: toOptions(CUSTOMER_TYPES),
  customerStatuses: toOptions(CUSTOMER_STATUSES),
  taskStatuses: toOptions(TASK_STATUSES),
  taskPriorities: toOptions(TASK_PRIORITIES),
  documentStatuses: toOptions(DOCUMENT_STATUSES),
  documentCategories: toOptions(DOCUMENT_CATEGORIES),
  paymentMethods: toOptions(PAYMENT_METHODS),
  paymentRequestStatuses: toOptions(PAYMENT_REQUEST_STATUSES),
  communicationChannels: toOptions(COMMUNICATION_CHANNELS),
  messageCategories: toOptions(MESSAGE_CATEGORIES),
  automationTriggers: toOptions(AUTOMATION_TRIGGERS),
  automationActions: toOptions(AUTOMATION_ACTIONS),
  automationConditionFields: toOptions(AUTOMATION_CONDITION_FIELDS),
  automationConditionOps: toOptions(AUTOMATION_CONDITION_OPS),
};
