// In-memory mock Supabase client used when SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY are not configured.
// Allows the application to boot and operate in AI Studio without an external Supabase connection.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./types";
import {
  SEED_ANESTHESIA_OPTIONS,
  SEED_DIAGNOSES_CATALOG,
  SEED_INVESTIGATIONS_CATALOG,
  SEED_MEDICATIONS_CATALOG,
  SEED_NOTE_TEMPLATES,
  SEED_PRESCRIPTION_TEMPLATES,
  SEED_PROCEDURES_CATALOG,
  SEED_SURGICAL_PRESETS,
} from "@/barada/emrCatalogSeeds";

type Row = Record<string, unknown>;
type QueryResult = {
  data: unknown;
  error: { code?: string; message: string } | null;
  count?: number | null;
};

const addDaysIso = (offsetDays: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
};

const upcoming = [1, 2, 3, 4, 5, 6, 7].map(addDaysIso);

const createInitialTables = (): Record<string, Row[]> => ({
  doctors: [
    {
      id: "11111111-1111-4111-8111-111111111101",
      name: "د. أحمد برادة",
      specialty: "استشاري جراحات الشبكية والجسم الزجاجي",
      image:
        "https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?auto=format&fit=crop&q=80&w=600",
      max_patients: 20,
      current_bookings: 0,
      fee: 400,
      rating: 4.9,
      top_specialties: ["جراحة الشبكية", "الليزر", "علاج اعتلال الشبكية السكري"],
      available_dates: upcoming,
      patients_per_hour: 4,
      experience: 18,
      education: "دكتوراه طب وجراحة العيون - جامعة القاهرة",
      follow_up_exam_count: 2,
      follow_up_surgery_count: 3,
      created_at: new Date().toISOString(),
    },
    {
      id: "11111111-1111-4111-8111-111111111102",
      name: "د. سارة المنصور",
      specialty: "استشاري جراحات الليزك والقرنية",
      image:
        "https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&q=80&w=600",
      max_patients: 24,
      current_bookings: 0,
      fee: 350,
      rating: 4.8,
      top_specialties: ["تصحيح الإبصار بالفيمتو ليزك", "زراعة القرنية", "القرنية المخروطية"],
      available_dates: upcoming,
      patients_per_hour: 4,
      experience: 14,
      education: "زمالة كلية الجراحين الملكية البريطانية",
      follow_up_exam_count: 2,
      follow_up_surgery_count: 3,
      created_at: new Date().toISOString(),
    },
    {
      id: "11111111-1111-4111-8111-111111111103",
      name: "د. محمود الشريف",
      specialty: "استشاري المياه البيضاء والزرقاء (الجلوكوما)",
      image:
        "https://images.unsplash.com/photo-1622253692010-333f2da6031d?auto=format&fit=crop&q=80&w=600",
      max_patients: 20,
      current_bookings: 0,
      fee: 350,
      rating: 4.9,
      top_specialties: ["جراحة الفاكو للمياه البيضاء", "زراعة العدسات", "علاج ضغط العين"],
      available_dates: upcoming,
      patients_per_hour: 4,
      experience: 16,
      education: "أستاذ مساعد طب وجراحة العيون",
      follow_up_exam_count: 2,
      follow_up_surgery_count: 3,
      created_at: new Date().toISOString(),
    },
  ],
  services: [
    {
      id: "22222222-2222-4222-8222-222222222201",
      title: "كشف عيون شامل",
      description: "فحص دقيق لقاع العين وقياس النظر وضغط العين بأحدث الأجهزة الرقمية.",
      icon_name: "Eye",
      color: "text-blue-600",
      price: 350,
      created_at: new Date().toISOString(),
    },
    {
      id: "22222222-2222-4222-8222-222222222202",
      title: "عمليات الليزك وتصحيح الإبصار",
      description: "تصحيح قصر وطول النظر والاستجماتيزم بأحدث تقنيات الفيمتو ليزك.",
      icon_name: "Zap",
      color: "text-indigo-600",
      price: 400,
      created_at: new Date().toISOString(),
    },
    {
      id: "22222222-2222-4222-8222-222222222203",
      title: "جراحات المياه البيضاء (الفاكو)",
      description: "إزالة المياه البيضاء بالموجات فوق الصوتية وزراعة العدسات المطوية.",
      icon_name: "ScanEye",
      color: "text-teal-600",
      price: 400,
      created_at: new Date().toISOString(),
    },
    {
      id: "22222222-2222-4222-8222-222222222204",
      title: "فحص وعلاج الشبكية",
      description: "التشخيص المبكر وعلاج اعتلال الشبكية السكري وحقن الشبكية.",
      icon_name: "Activity",
      color: "text-rose-600",
      price: 400,
      created_at: new Date().toISOString(),
    },
  ],
  hero_images: [
    {
      id: "33333333-3333-4333-8333-333333333301",
      url: "https://images.unsplash.com/photo-1579684385127-1ef15d508118?auto=format&fit=crop&q=80&w=1920",
      created_at: new Date().toISOString(),
    },
    {
      id: "33333333-3333-4333-8333-333333333302",
      url: "https://images.unsplash.com/photo-1505751172876-fa1923c5c528?auto=format&fit=crop&q=80&w=1920",
      created_at: new Date().toISOString(),
    },
    {
      id: "33333333-3333-4333-8333-333333333303",
      url: "https://images.unsplash.com/photo-1631217868264-e5b90bb7e133?auto=format&fit=crop&q=80&w=1920",
      created_at: new Date().toISOString(),
    },
  ],
  partners: [
    {
      id: "44444444-4444-4444-8444-444444444401",
      name: "شركة مصر للتأمين",
      logo: "https://images.unsplash.com/photo-1560179707-f14e90ef3623?auto=format&fit=crop&q=80&w=300&h=300",
      description: "تغطية شاملة للكشف والعمليات الجراحية",
      created_at: new Date().toISOString(),
    },
    {
      id: "44444444-4444-4444-8444-444444444402",
      name: "نقابة المهندسين",
      logo: "https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?auto=format&fit=crop&q=80&w=300&h=300",
      description: "خصم خاص 25% للأعضاء وأسرهم",
      created_at: new Date().toISOString(),
    },
    {
      id: "44444444-4444-4444-8444-444444444403",
      name: "ميدنت (MedNet)",
      logo: "https://images.unsplash.com/photo-1505751172876-fa1923c5c528?auto=format&fit=crop&q=80&w=300&h=300",
      description: "الشبكة الطبية المعتمدة (Class A & B)",
      created_at: new Date().toISOString(),
    },
  ],
  contracting_companies: [
    {
      id: 1,
      name: "مصر للتأمين (Misr Insurance)",
      documents: ["كارنيه الشركة الساري", "صورة بطاقة الرقم القومي", "نموذج تحويل معتمد"],
      manager_name: "أ. أحمد حسن",
      manager_phone: "01012345678",
      org_type: "شركة تأمين",
      sector: "التأمين الطبي",
      governorate: "الأقصر",
      city: "الأقصر",
      relationship_status: "نشط",
      is_active: true,
    },
    {
      id: 2,
      name: "أكسا للتأمين (AXA)",
      documents: ["كارنيه أكسا", "بطاقة الرقم القومي"],
      manager_name: "د. سارة محمود",
      manager_phone: "01234567890",
      org_type: "شركة تأمين",
      sector: "التأمين الصحي الدولي",
      governorate: "القاهرة",
      city: "القاهرة الجديدة",
      relationship_status: "نشط",
      is_active: true,
    },
    {
      id: 3,
      name: "ميدنت (MedNet)",
      documents: ["بطاقة ميدنت الممغنطة", "استمارة الكشف الطبي"],
      manager_name: "أ. محمد علي",
      manager_phone: "01122334455",
      org_type: "شركة إدارة رعاية صحية (TPA)",
      sector: "الرعاية الصحية",
      governorate: "القاهرة",
      city: "المعادي",
      relationship_status: "نشط",
      is_active: true,
    },
    {
      id: 4,
      name: "نقابة المهندسين",
      documents: ["كارنيه النقابة الساري", "خطاب تحويل من النقابة"],
      manager_name: "م. خالد ابراهيم",
      manager_phone: "01555555555",
      org_type: "نقابة",
      sector: "النقابات المهنية",
      governorate: "الأقصر",
      city: "الأقصر",
      relationship_status: "نشط",
      is_active: true,
    },
  ],
  app_settings: [],
  bookings: [],
  operations: [],
  payments: [],
  payment_notifications: [],
  app_notifications: [],
  complaints: [],
  profiles: [],
  user_roles: [],
  staff_invites: [],
  instapay_submissions: [],
  instapay_audit_events: [],
  paymob_payments: [],
  payment_gateway_settings: [{ id: 1, enabled: false, mode: "test" }],
  payment_gateway_secrets: [],
  contact_logs: [],
  offers: [],
  medical_video_categories: [
    { id: "33333333-3333-4333-8333-333333333301", name_ar: "أمراض العيون", name_en: "Eye Diseases", is_active: true, display_order: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "33333333-3333-4333-8333-333333333302", name_ar: "المياه البيضاء", name_en: "Cataract", is_active: true, display_order: 2, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "33333333-3333-4333-8333-333333333303", name_ar: "القرنية", name_en: "Cornea", is_active: true, display_order: 3, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "33333333-3333-4333-8333-333333333304", name_ar: "الليزك وتصحيح الإبصار", name_en: "LASIK & Vision Correction", is_active: true, display_order: 4, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "33333333-3333-4333-8333-333333333305", name_ar: "الشبكية والجسم الزجاجي", name_en: "Retina & Vitreous", is_active: true, display_order: 5, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "33333333-3333-4333-8333-333333333306", name_ar: "الحول وعيون الأطفال", name_en: "Strabismus & Pediatric Ophthalmology", is_active: true, display_order: 6, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "33333333-3333-4333-8333-333333333307", name_ar: "الجلوكوما والمياه الزرقاء", name_en: "Glaucoma", is_active: true, display_order: 7, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "33333333-3333-4333-8333-333333333308", name_ar: "تجميل العيون", name_en: "Oculoplastic Surgery", is_active: true, display_order: 8, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "33333333-3333-4333-8333-333333333309", name_ar: "الفحوصات الطبية", name_en: "Medical Examinations", is_active: true, display_order: 9, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "33333333-3333-4333-8333-333333333310", name_ar: "نصائح وإرشادات طبية", name_en: "Medical Advice & Guidelines", is_active: true, display_order: 10, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "33333333-3333-4333-8333-333333333311", name_ar: "فيديوهات الأطباء", name_en: "Doctors Videos", is_active: true, display_order: 11, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "33333333-3333-4333-8333-333333333312", name_ar: "أخرى", name_en: "Other", is_active: true, display_order: 12, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  ],
  medical_videos: [],
  partner_contacts: [],
  partner_activities: [],
  partner_contracts: [],
  partner_contract_renewals: [],
  partner_followups: [],
  partner_alert_settings: [{ id: 1, alert_days: [90, 60, 30, 15, 7, 0], notify_overdue: true, auto_mark_expiring_days: 30 }],
  partner_renewal_alert_logs: [],
  partner_audit_logs: [],
  patients: [],
  clinic_locations: [],
  clinic_audit_logs: [],
  accounting_categories: [
    { id: "acct-cat-rev-1", kind: "revenue", code: "rev_consultations", name_ar: "الكشوفات", description: null, is_system: true, is_active: true, display_order: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "acct-cat-rev-2", kind: "revenue", code: "rev_surgeries", name_ar: "العمليات الجراحية", description: null, is_system: true, is_active: true, display_order: 2, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "acct-cat-rev-3", kind: "revenue", code: "rev_procedures", name_ar: "الإجراءات الطبية والفحوصات", description: null, is_system: true, is_active: true, display_order: 3, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "acct-cat-rev-4", kind: "revenue", code: "rev_followups", name_ar: "المتابعات", description: null, is_system: true, is_active: true, display_order: 4, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "acct-cat-rev-5", kind: "revenue", code: "rev_offers", name_ar: "العروض الطبية", description: null, is_system: true, is_active: true, display_order: 5, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "acct-cat-rev-6", kind: "revenue", code: "rev_contracting", name_ar: "جهات التعاقد والتأمين", description: null, is_system: true, is_active: true, display_order: 6, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "acct-cat-rev-7", kind: "revenue", code: "rev_other", name_ar: "إيرادات أخرى", description: null, is_system: true, is_active: true, display_order: 7, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "acct-cat-exp-1", kind: "expense", code: "exp_salaries", name_ar: "رواتب وأجور", description: null, is_system: true, is_active: true, display_order: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "acct-cat-exp-2", kind: "expense", code: "exp_rent", name_ar: "إيجار", description: null, is_system: true, is_active: true, display_order: 2, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "acct-cat-exp-3", kind: "expense", code: "exp_medical_supplies", name_ar: "مستلزمات طبية", description: null, is_system: true, is_active: true, display_order: 3, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "acct-cat-exp-4", kind: "expense", code: "exp_equipment_maintenance", name_ar: "أجهزة وصيانة", description: null, is_system: true, is_active: true, display_order: 4, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "acct-cat-exp-5", kind: "expense", code: "exp_marketing", name_ar: "تسويق وإعلان", description: null, is_system: true, is_active: true, display_order: 5, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "acct-cat-exp-6", kind: "expense", code: "exp_utilities", name_ar: "كهرباء ومرافق وإنترنت", description: null, is_system: true, is_active: true, display_order: 6, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "acct-cat-exp-7", kind: "expense", code: "exp_hospitality", name_ar: "نظافة وضيافة", description: null, is_system: true, is_active: true, display_order: 7, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "acct-cat-exp-8", kind: "expense", code: "exp_admin", name_ar: "مصروفات إدارية", description: null, is_system: true, is_active: true, display_order: 8, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "acct-cat-exp-9", kind: "expense", code: "exp_other", name_ar: "مصروفات أخرى", description: null, is_system: true, is_active: true, display_order: 9, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  ],
  accounting_settings: [
    {
      id: 1,
      clinic_tax_number: null,
      fiscal_year_start_month: 1,
      require_expense_approval: false,
      lock_before_date: null,
      default_currency: "EGP",
      voucher_notes_footer: null,
      updated_by: null,
      updated_by_name: null,
      updated_at: new Date().toISOString(),
    },
  ],
  accounting_accounts: [],
  accounting_revenues: [],
  accounting_expenses: [],
  accounting_expense_payments: [],
  accounting_transfers: [],
  accounting_vouchers: [],
  accounting_account_transactions: [],
  patient_billing_records: [],
  patient_billing_transactions: [],
  patient_experience_settings: [
    {
      id: 1,
      public_form_enabled: true,
      allow_anonymous_submission: true,
      require_phone_for_complaint: true,
      rate_limit_minutes: 10,
      show_non_return_question: true,
      show_waiting_time_section: true,
      auto_create_complaint_on_low_rating: false,
      low_rating_threshold: 2,
      welcome_message_ar: "رأيك يهمنا لتطوير جودة الرعاية الطبية والخدمات المقدمة في مركز برادة للعيون",
      welcome_message_en: "Your feedback helps us improve medical care and patient experience at Barada Eye Center",
      thank_you_message_ar: "شكراً لمشاركتنا تقييمك. ملاحظاتك محل تقدير واهتمام إدارة المركز.",
      thank_you_message_en: "Thank you for sharing your evaluation with Barada Eye Center.",
      updated_by_staff_id: null,
      updated_at: new Date().toISOString(),
    },
  ],
  patient_experience_evaluations: [],
  patient_experience_rating_details: [],
  patient_non_return_reasons: [],
  patient_experience_followups: [],
  emr_settings: [
    {
      id: 1,
      allow_multiple_encounters_per_booking: false,
      require_diagnosis_before_finalize: false,
      require_allergy_check_on_prescription: true,
      default_iop_method: "goldmann",
      show_clinic_logo_on_print: true,
      print_footer_note: null,
      medical_code_prefix: "PAT",
      medical_code_next_number: 1001,
      custom_exam_schema: [],
      updated_by_staff_id: null,
      updated_at: new Date().toISOString(),
    },
  ],
  emr_medical_records: [],
  emr_medical_history: [],
  emr_encounters: [],
  emr_diagnoses_catalog: SEED_DIAGNOSES_CATALOG.map((d) => ({
    id: d.id,
    code: d.code,
    icd10_code: d.icd10Code,
    category: d.category,
    name_ar: d.nameAr,
    name_en: d.nameEn,
    description: d.description || null,
    is_active: d.isActive,
    is_system: d.isSystem,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  })),
  emr_investigations_catalog: SEED_INVESTIGATIONS_CATALOG.map((i) => ({
    id: i.id,
    code: i.code,
    category: i.category,
    name_ar: i.nameAr,
    name_en: i.nameEn,
    default_unit: i.defaultUnit || null,
    default_reference_range: i.defaultReferenceRange || null,
    is_active: i.isActive,
    is_system: i.isSystem,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  })),
  emr_medications_catalog: SEED_MEDICATIONS_CATALOG.map((m) => ({
    id: m.id,
    code: m.code,
    category: m.category,
    generic_name: m.genericName,
    name_ar: m.nameAr,
    name_en: m.nameEn,
    dosage_form: m.dosageForm,
    default_route: m.defaultRoute,
    allergy_keywords: m.allergyKeywords,
    is_active: m.isActive,
    is_system: m.isSystem,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  })),
  emr_procedures_catalog: SEED_PROCEDURES_CATALOG.map((p) => ({
    id: p.id,
    code: p.code,
    category: p.category,
    name_ar: p.nameAr,
    name_en: p.nameEn,
    description: p.description || null,
    is_active: p.isActive,
    is_system: p.isSystem,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  })),
  emr_note_templates: SEED_NOTE_TEMPLATES.map((t) => ({
    id: t.id,
    title: t.title,
    category: t.category,
    chief_complaint_template: t.chiefComplaintTemplate || null,
    assessment_template: t.assessmentTemplate || null,
    plan_template: t.planTemplate || null,
    is_active: t.isActive,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  })),
  emr_anesthesia_options: SEED_ANESTHESIA_OPTIONS.map((a) => ({
    id: a.id,
    code: a.code || null,
    name_ar: a.nameAr,
    name_en: a.nameEn,
    description: a.description || null,
    is_active: a.isActive,
    is_system: a.isSystem,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  })),
  emr_prescription_templates: SEED_PRESCRIPTION_TEMPLATES.map((tpl) => ({
    id: tpl.id,
    title: tpl.title,
    category: tpl.category,
    description: tpl.description || null,
    items: tpl.items,
    default_notes: tpl.defaultNotes || null,
    is_active: tpl.isActive,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  })),
  emr_surgical_presets: SEED_SURGICAL_PRESETS.map((sp) => ({
    id: sp.id,
    title: sp.title,
    category: sp.category,
    procedure_catalog_id: sp.procedureCatalogId || null,
    procedure_name: sp.procedureName,
    default_laterality: sp.defaultLaterality,
    default_anesthesia_type: sp.defaultAnesthesiaType || null,
    default_planned_duration: sp.defaultPlannedDuration || null,
    default_prerequisites: sp.defaultPrerequisites,
    default_postoperative_instructions: sp.defaultPostoperativeInstructions || null,
    default_followup_schedule: sp.defaultFollowupSchedule || null,
    notes: sp.notes || null,
    is_active: sp.isActive,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  })),
  emr_encounter_diagnoses: [],
  emr_visual_acuity: [],
  emr_refraction: [],
  emr_iop_measurements: [],
  emr_ophthalmic_examinations: [],
  emr_attachments: [],
  emr_investigations: [],
  emr_prescriptions: [],
  emr_prescription_items: [],
  emr_encounter_procedures: [],
  emr_followups: [],
  emr_clinical_note_amendments: [],
  emr_audit_logs: [],
  patient_queue_settings: [
    {
      id: 1,
      auto_sync_today_bookings: true,
      delay_threshold_minutes: 30,
      enable_operational_stages: true,
      default_queue_sort: "arrival_then_appointment",
      require_cancel_reason: false,
      updated_by_staff_id: null,
      updated_by_staff_name: null,
      updated_at: new Date().toISOString(),
    },
  ],
  patient_queue_entries: [],
  patient_queue_journey_events: [],
  marketing_settings: [
    {
      id: 1,
      default_currency: "EGP",
      auto_capture_utm: true,
      default_attribution_window_days: 30,
      custom_channels: [],
      updated_by_staff_id: null,
      updated_by_name: null,
      updated_at: new Date().toISOString(),
    },
  ],
  marketing_campaigns: [],
  marketing_campaign_channels: [],
  marketing_creatives: [],
  marketing_leads: [],
  marketing_lead_followups: [],
  marketing_performance_logs: [],
  marketing_booking_attributions: [],
  marketing_message_drafts: [],
  marketing_audit_logs: [],
});

const GENERAL_EVALUATION_PERMS_LIST = [
  "general_evaluation_view",
  "general_evaluation_manage",
  "general_evaluation_view_reports",
  "general_evaluation_export",
  "general_evaluation_manage_settings",
  "general_evaluation_view_patient_details",
  "general_evaluation_manage_complaints",
  "general_evaluation_assign_complaints",
  "general_evaluation_resolve_complaints",
  "general_evaluation_manage_followups",
  "general_evaluation_view_doctor_ratings",
];

function checkMockPermission(
  uid: string,
  domain: "patient" | "staff_booking" | "accounting" | "patient_billing" | "general_evaluation" | "emr" | "queue" | "marketing" | "settings",
  perm: string,
): boolean {
  if (!uid) return false;
  const isAdmin = tables.user_roles.some((r) => r.user_id === uid && r.role === "admin");
  if (isAdmin) return true;
  const profile = tables.profiles.find((p) => p.user_id === uid);
  if (!profile || profile.is_active === false) return false;
  if (!tables.user_roles.some((r) => r.user_id === uid)) return false;
  const perms = Array.isArray(profile.permissions) ? (profile.permissions as string[]) : [];
  if (domain === "settings") {
    return perms.includes(perm);
  }
  if (domain === "general_evaluation" && perm === "*any*") {
    return GENERAL_EVALUATION_PERMS_LIST.some((p) => perms.includes(p));
  }
  if (domain === "emr") {
    if (perm === "*any*") {
      return perms.some((p) => p.startsWith("emr_"));
    }
    return perms.includes(perm);
  }
  if (domain === "queue") {
    if (perm === "*any*") {
      return perms.some((p) => p.startsWith("queue_"));
    }
    return perms.includes(perm);
  }
  if (domain === "marketing") {
    if (perm === "*any*") {
      return perms.some((p) => p.startsWith("marketing_"));
    }
    return perms.includes(perm);
  }
  if (perms.includes(perm)) return true;
  if (domain === "patient" && perms.includes("manage_bookings")) {
    return ["patients_view", "patients_search", "patients_view_history"].includes(perm);
  }
  if (domain === "staff_booking" && perms.includes("manage_bookings")) {
    return ["staff_bookings_view", "staff_bookings_edit", "staff_bookings_cancel", "staff_bookings_view_all"].includes(perm);
  }
  if (domain === "accounting" && perms.includes("accounting_manage")) {
    return !["accounting_manage_opening_balances", "accounting_manage_settings", "accounting_view_sensitive_data"].includes(perm);
  }
  if (domain === "general_evaluation" && perms.includes("general_evaluation_manage")) {
    return ![
      "general_evaluation_manage_settings",
      "general_evaluation_view_patient_details",
      "general_evaluation_export",
    ].includes(perm);
  }
  return false;
}

function parseMockHhmmMinutes(hhmm: string): number {
  const m = String(hhmm || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return -1;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (Number.isNaN(h) || Number.isNaN(min) || h < 0 || h > 24 || min < 0 || min > 59) return -1;
  return h * 60 + min;
}

function parseMockSlotMinutes(slot: string): number {
  const raw = String(slot || "").trim();
  if (/^\d{1,2}:\d{2}$/.test(raw)) return parseMockHhmmMinutes(raw);
  const m = raw.match(/^(\d{1,2}):(\d{2})\s*(ص|م|صباحاً|مساءً|AM|PM|am|pm)?$/);
  if (!m) return -1;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const period = (m[3] || "").trim();
  if (Number.isNaN(h) || Number.isNaN(min)) return -1;
  if ((period === "م" || period === "مساءً" || period.toUpperCase() === "PM") && h !== 12) h += 12;
  if ((period === "ص" || period === "صباحاً" || period.toUpperCase() === "AM") && h === 12) h = 0;
  return h * 60 + min;
}

function populateAndValidateMockBookingSchedule(
  item: Row,
  excludeBookingId?: unknown,
): { code: string; message: string } | null {
  if (item.location_id) {
    const loc = tables.clinic_locations.find((l) => l.id === item.location_id);
    if (loc) {
      if (!item.location_name) item.location_name = loc.name;
      if (!item.location_address) item.location_address = loc.address;
      if (!item.location_governorate) item.location_governorate = loc.governorate;
      if (!item.location_city) item.location_city = loc.city;
    }
  }

  if (item.status !== "confirmed") return null;
  const overrideReason = String(item.override_reason || "").trim();
  if (overrideReason) return null;

  const totalLocations = tables.clinic_locations.length;
  const activeLocations = tables.clinic_locations.filter((l) => l.is_active !== false).length;

  if (item.location_id) {
    const loc = tables.clinic_locations.find((l) => l.id === item.location_id);
    if (!loc) return { code: "P0001", message: "LOCATION_NOT_FOUND" };
    if (loc.is_active === false) return { code: "P0001", message: "LOCATION_INACTIVE" };
    const dow = String(new Date(`${String(item.date)}T12:00:00Z`).getUTCDay());
    const schedule = (loc.weekly_schedule as Record<string, { enabled?: boolean; shifts?: Array<{ start?: string; end?: string }> }>) || {};
    const dayCfg = schedule[dow];
    if (!dayCfg || dayCfg.enabled !== true) {
      return { code: "P0001", message: "LOCATION_CLOSED_DAY" };
    }
    const slotMin = parseMockSlotMinutes(String(item.time || ""));
    const shifts = Array.isArray(dayCfg.shifts) ? dayCfg.shifts : [];
    const inShift =
      slotMin >= 0 &&
      shifts.some((s) => {
        const start = parseMockHhmmMinutes(String(s?.start || ""));
        const end = parseMockHhmmMinutes(String(s?.end || ""));
        return start >= 0 && end > start && slotMin >= start && slotMin < end;
      });
    if (!inShift) {
      return { code: "P0001", message: "OUTSIDE_WORKING_HOURS" };
    }
  } else if (activeLocations > 0) {
    return { code: "P0001", message: "LOCATION_REQUIRED" };
  } else if (totalLocations > 0 && activeLocations === 0) {
    return { code: "P0001", message: "LOCATION_INACTIVE" };
  }

  const doc = tables.doctors.find((d) => d.id === item.doctor_id || d.name === item.doctor_name);
  if (doc) {
    const exactExists = tables.bookings.some(
      (b) =>
        b.id !== excludeBookingId &&
        b.status === "confirmed" &&
        b.date === item.date &&
        String(b.time || "").trim() === String(item.time || "").trim() &&
        (b.doctor_id === doc.id || b.doctor_name === doc.name),
    );
    if (exactExists) return { code: "P0001", message: "SLOT_ALREADY_BOOKED" };

    const dayMax = Number(doc.max_patients || 0);
    if (dayMax > 0) {
      const dayCount = tables.bookings.filter(
        (b) =>
          b.id !== excludeBookingId &&
          b.status === "confirmed" &&
          b.date === item.date &&
          (b.doctor_id === doc.id || b.doctor_name === doc.name),
      ).length;
      if (dayCount >= dayMax) return { code: "P0001", message: "DOCTOR_DAY_FULL" };
    }

    const hourMax = Number(doc.patients_per_hour || 0);
    if (hourMax > 0) {
      const hourPart = String(item.time || "").trim().split(":")[0];
      const periodPart = String(item.time || "").trim().split(" ")[1] || "";
      const hourCount = tables.bookings.filter((b) => {
        if (b.id === excludeBookingId || b.status !== "confirmed" || b.date !== item.date) return false;
        if (b.doctor_id !== doc.id && b.doctor_name !== doc.name) return false;
        const bt = String(b.time || "").trim();
        return bt.split(":")[0] === hourPart && (bt.split(" ")[1] || "") === periodPart;
      }).length;
      if (hourCount >= hourMax) return { code: "P0001", message: "DOCTOR_HOUR_FULL" };
    }
  }
  return null;
}

function isUuidLike(val: unknown): val is string {
  return typeof val === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
}

function computeMockBookingExpectedAmount(serviceName: string, doctorId: unknown, doctorName: string): number {
  const lower = String(serviceName || "").toLowerCase();
  if (lower.includes("متابعة") || lower.includes("متابعه") || lower.includes("re-exam") || lower.includes("follow")) {
    return 0;
  }
  const svc = tables.services.find((s) => s.title === serviceName);
  const doc =
    tables.doctors.find((d) => doctorId && d.id === doctorId) ||
    tables.doctors.find((d) => d.name === doctorName);
  return Math.max(Number(svc?.price || 0) + Number(doc?.fee || 0), 0);
}

function recalculateMockBillingRecord(bookingId: string): Row | null {
  const rec = tables.patient_billing_records.find((r) => r.booking_id === bookingId);
  if (!rec) return null;

  const txns = tables.patient_billing_transactions.filter((t) => t.billing_record_id === rec.id);
  const paidTxns = txns.filter((t) => t.transaction_kind === "payment" && t.status === "confirmed");
  const refundTxns = txns.filter((t) => t.transaction_kind === "refund" && t.status === "confirmed");

  const paid = Math.round(paidTxns.reduce((s, t) => s + Number(t.amount || 0), 0) * 100) / 100;
  const refunded = Math.round(refundTxns.reduce((s, t) => s + Number(t.amount || 0), 0) * 100) / 100;
  const originalPrice = Math.max(Number(rec.original_price || 0), 0);
  const discountAmount = Math.max(Number(rec.discount_amount || 0), 0);
  const finalDue = Math.round(Math.max(originalPrice - discountAmount, 0) * 100) / 100;
  const netPaid = Math.round(Math.max(paid - refunded, 0) * 100) / 100;
  const isCancelled = rec.booking_status === "cancelled";

  let status = "غير مدفوع";
  let remaining = finalDue;

  if (refunded > 0) {
    if (refunded >= paid) {
      status = "مسترد بالكامل";
      remaining = isCancelled ? 0 : finalDue;
    } else {
      status = "مسترد جزئيًا";
      remaining = isCancelled ? 0 : Math.round(Math.max(finalDue - netPaid, 0) * 100) / 100;
    }
  } else if (isCancelled && paid === 0) {
    status = "ملغي";
    remaining = 0;
  } else if (paid <= 0) {
    status = "غير مدفوع";
    remaining = finalDue;
  } else if (paid >= finalDue) {
    status = "مدفوع بالكامل";
    remaining = 0;
  } else {
    status = "مدفوع جزئيًا";
    remaining = isCancelled ? 0 : Math.round(Math.max(finalDue - paid, 0) * 100) / 100;
  }

  const latestPay = [...paidTxns].sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))[0];

  rec.final_amount_due = finalDue;
  rec.paid_amount = paid;
  rec.refunded_amount = refunded;
  rec.remaining_balance = remaining;
  rec.financial_status = status;
  rec.last_payment_at = latestPay ? latestPay.created_at : null;
  rec.last_payment_method = latestPay ? latestPay.payment_method : rec.last_payment_method || null;
  rec.updated_at = new Date().toISOString();

  const bookingRow = tables.bookings.find((b) => b.id === bookingId);
  if (bookingRow) {
    bookingRow.payment_status = status === "مدفوع بالكامل" ? "paid" : "pending";
    bookingRow.updated_at = new Date().toISOString();
  }
  return rec;
}

function syncBookingToMockPatientBilling(b: Row): Row {
  const bookingId = String(b.id);
  const normPhone = String(b.phone || "").replace(/\D/g, "");
  let patientId = b.patient_id ? String(b.patient_id) : null;
  if (!patientId && normPhone) {
    const matched = tables.patients.find((p) => String(p.phone || "").replace(/\D/g, "") === normPhone);
    if (matched) patientId = String(matched.id);
  }
  const origPrice = computeMockBookingExpectedAmount(
    String(b.service || ""),
    b.doctor_id,
    String(b.doctor_name || ""),
  );
  const existing = tables.patient_billing_records.find((r) => r.booking_id === bookingId);
  if (existing) {
    existing.patient_id = patientId || existing.patient_id || null;
    existing.patient_name = String(b.patient_name || existing.patient_name || "");
    existing.patient_phone = String(b.phone || existing.patient_phone || "");
    existing.booking_source = String(b.booking_source || existing.booking_source || "website");
    existing.doctor_id = b.doctor_id || existing.doctor_id || null;
    existing.doctor_name = String(b.doctor_name || existing.doctor_name || "");
    existing.service_name = String(b.service || existing.service_name || "");
    existing.appointment_date = String(b.date || existing.appointment_date || "");
    existing.original_price = origPrice;
    existing.booking_status = b.status === "cancelled" ? "cancelled" : "confirmed";
    existing.assigned_staff_id = b.assigned_staff_id || existing.assigned_staff_id || null;
    existing.assigned_staff_name = b.assigned_staff_name || existing.assigned_staff_name || null;
    existing.updated_at = new Date().toISOString();
  } else {
    tables.patient_billing_records.push({
      id: crypto.randomUUID(),
      booking_id: bookingId,
      patient_id: patientId,
      patient_name: String(b.patient_name || ""),
      patient_phone: String(b.phone || ""),
      booking_source: String(b.booking_source || "website"),
      doctor_id: b.doctor_id || null,
      doctor_name: String(b.doctor_name || ""),
      service_name: String(b.service || ""),
      appointment_date: String(b.date || ""),
      booking_created_at: b.created_at || new Date().toISOString(),
      original_price: origPrice,
      discount_amount: 0,
      discount_reason: null,
      final_amount_due: origPrice,
      paid_amount: 0,
      refunded_amount: 0,
      remaining_balance: b.status === "cancelled" ? 0 : origPrice,
      financial_status: b.status === "cancelled" ? "ملغي" : "غير مدفوع",
      booking_status: b.status === "cancelled" ? "cancelled" : "confirmed",
      created_by_staff_id: b.created_by_staff_id || null,
      created_by_staff_name: b.created_by_staff_name || null,
      assigned_staff_id: b.assigned_staff_id || null,
      assigned_staff_name: b.assigned_staff_name || null,
      last_payment_at: null,
      last_payment_method: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
  }
  return recalculateMockBillingRecord(bookingId)!;
}

function mockCairoTodayStr(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function getNextMockQueueNumberForDate(queueDate: string, excludeId?: string): number {
  let maxNum = 0;
  for (const q of tables.patient_queue_entries) {
    if (excludeId && q.id === excludeId) continue;
    if (String(q.queue_date || "") === queueDate) {
      const n = Number(q.queue_number || 0);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return maxNum + 1;
}

function syncBookingUpdateToMockQueue(prevRow: Row | null, nextRow: Row) {
  const bookingId = String(nextRow.id || "");
  if (!bookingId) return;

  if (prevRow) {
    const relevantChanged =
      String(nextRow.date || "") !== String(prevRow.date || "") ||
      String(nextRow.time || "") !== String(prevRow.time || "") ||
      String(nextRow.doctor_id || "") !== String(prevRow.doctor_id || "") ||
      String(nextRow.doctor_name || "") !== String(prevRow.doctor_name || "") ||
      String(nextRow.service || "") !== String(prevRow.service || "") ||
      String(nextRow.patient_id || "") !== String(prevRow.patient_id || "") ||
      String(nextRow.patient_name || "") !== String(prevRow.patient_name || "") ||
      String(nextRow.phone || "") !== String(prevRow.phone || "") ||
      String(nextRow.address || "") !== String(prevRow.address || "") ||
      String(nextRow.age ?? "") !== String(prevRow.age ?? "") ||
      String(nextRow.status || "") !== String(prevRow.status || "");

    if (!relevantChanged) return;
  }

  const entryIdx = tables.patient_queue_entries.findIndex(
    (e) => String(e.booking_id || "") === bookingId,
  );
  const nowIso = new Date().toISOString();
  const newDate = String(nextRow.date || "").trim();
  const actorName =
    String(nextRow.updated_by_staff_name || nextRow.created_by_staff_name || "").trim() || "حجوزاتي";

  if (entryIdx < 0) {
    const today = mockCairoTodayStr();
    const autoSync = tables.patient_queue_settings?.[0]?.auto_sync_today_bookings !== false;
    if (!autoSync || String(nextRow.status || "confirmed") === "cancelled" || !newDate || newDate !== today) {
      return;
    }
    const patientRow = nextRow.patient_id
      ? tables.patients.find((p) => String(p.id) === String(nextRow.patient_id))
      : undefined;
    const queueNum = getNextMockQueueNumberForDate(newDate);
    const newEntryId = crypto.randomUUID();
    const newEntry: Row = {
      id: newEntryId,
      queue_date: newDate,
      queue_number: queueNum,
      call_order: queueNum,
      booking_id: bookingId,
      booking_ref: `APT-${bookingId.replace(/-/g, "").slice(-6).toUpperCase()}`,
      patient_id: nextRow.patient_id ?? null,
      patient_code: patientRow?.file_number ?? null,
      patient_name: String(nextRow.patient_name || patientRow?.full_name || ""),
      patient_phone: String(nextRow.phone || patientRow?.phone || ""),
      patient_address: nextRow.address ?? patientRow?.address ?? null,
      patient_age: nextRow.age ?? patientRow?.age ?? null,
      doctor_id: nextRow.doctor_id ?? null,
      doctor_name: String(nextRow.doctor_name || ""),
      service_name: nextRow.service ?? null,
      appointment_date: newDate,
      appointment_time: nextRow.time ?? null,
      booking_status_snapshot: String(nextRow.status || "confirmed"),
      primary_status: "تم الحجز",
      current_stage: "تم الحجز",
      priority_level: "normal",
      priority_reason: null,
      is_called: false,
      called_at: null,
      called_by_staff_id: null,
      called_by_name: null,
      arrived_at: null,
      arrived_by_staff_id: null,
      arrived_by_name: null,
      completed_at: null,
      completed_by_staff_id: null,
      completed_by_name: null,
      no_show_at: null,
      no_show_by_staff_id: null,
      no_show_by_name: null,
      cancelled_at: null,
      cancelled_by_staff_id: null,
      cancelled_by_name: null,
      cancellation_reason: null,
      last_updated_by_staff_id: nextRow.updated_by_staff_id ?? nextRow.created_by_staff_id ?? null,
      last_updated_by_name: actorName,
      last_updated_at: nowIso,
      notes: null,
      created_at: nowIso,
      updated_at: nowIso,
    };
    tables.patient_queue_entries.push(newEntry);
    tables.patient_queue_journey_events.push({
      id: crypto.randomUUID(),
      queue_entry_id: newEntryId,
      booking_id: bookingId,
      patient_id: nextRow.patient_id ?? null,
      event_type: "status_change",
      from_primary_status: null,
      to_primary_status: "تم الحجز",
      from_stage: null,
      to_stage: "تم الحجز",
      actor_staff_id: nextRow.updated_by_staff_id ?? nextRow.created_by_staff_id ?? null,
      actor_staff_name: actorName,
      notes: prevRow
        ? "إدراج الموعد تلقائياً في قائمة انتظار اليوم بعد تحديث بيانات الحجز"
        : "إدراج موعد اليوم تلقائياً في قائمة الانتظار",
      reason: null,
      is_correction: false,
      duration_from_previous_seconds: null,
      occurred_at: nowIso,
      created_at: nowIso,
    });
    emitMockRealtime("patient_queue_entries", "INSERT", newEntry, {});
    return;
  }

  if (!prevRow) return;

  const entry = tables.patient_queue_entries[entryIdx];
  const oldDate = String(prevRow.date || "").trim();
  const dateChanged = newDate !== oldDate;
  const timeChanged = String(nextRow.time || "") !== String(prevRow.time || "");
  const doctorChanged = String(nextRow.doctor_name || "") !== String(prevRow.doctor_name || "");
  const serviceChanged = String(nextRow.service || "") !== String(prevRow.service || "");
  const reconfirmed =
    String(prevRow.status || "confirmed") === "cancelled" &&
    String(nextRow.status || "confirmed") !== "cancelled" &&
    String(entry.primary_status || "") === "تم إلغاء الزيارة";
  const cancelledFromBooking =
    String(prevRow.status || "confirmed") !== "cancelled" &&
    String(nextRow.status || "confirmed") === "cancelled" &&
    String(entry.primary_status || "تم الحجز") === "تم الحجز";

  const updatedEntry: Row = {
    ...entry,
    appointment_date: newDate || entry.appointment_date,
    appointment_time: nextRow.time ?? null,
    doctor_id: nextRow.doctor_id ?? null,
    doctor_name: String(nextRow.doctor_name || entry.doctor_name || ""),
    service_name: nextRow.service ?? null,
    patient_id: nextRow.patient_id ?? entry.patient_id ?? null,
    patient_name: String(nextRow.patient_name || entry.patient_name || ""),
    patient_phone: String(nextRow.phone || entry.patient_phone || ""),
    patient_address: nextRow.address ?? entry.patient_address ?? null,
    patient_age: nextRow.age ?? entry.patient_age ?? null,
    booking_status_snapshot: String(nextRow.status || entry.booking_status_snapshot || "confirmed"),
    last_updated_by_staff_id: nextRow.updated_by_staff_id ?? entry.last_updated_by_staff_id ?? null,
    last_updated_by_name: actorName,
    last_updated_at: nowIso,
    updated_at: nowIso,
  };

  if (reconfirmed) {
    const targetQueueDate = newDate || String(entry.queue_date || "");
    const nextNum = getNextMockQueueNumberForDate(targetQueueDate, String(entry.id));
    updatedEntry.queue_date = targetQueueDate;
    updatedEntry.queue_number = nextNum;
    updatedEntry.call_order = nextNum;
    updatedEntry.primary_status = "تم الحجز";
    updatedEntry.current_stage = "تم الحجز";
    updatedEntry.cancelled_at = null;
    updatedEntry.cancelled_by_staff_id = null;
    updatedEntry.cancelled_by_name = null;
    updatedEntry.cancellation_reason = null;
  } else if (cancelledFromBooking) {
    updatedEntry.primary_status = "تم إلغاء الزيارة";
    updatedEntry.current_stage = "تم إلغاء الزيارة";
    updatedEntry.cancelled_at = nowIso;
    updatedEntry.cancelled_by_staff_id = nextRow.updated_by_staff_id ?? null;
    updatedEntry.cancelled_by_name = actorName;
    updatedEntry.cancellation_reason = "تم إلغاء الحجز";
  } else if (dateChanged && newDate && String(entry.primary_status || "تم الحجز") === "تم الحجز") {
    const nextNum = getNextMockQueueNumberForDate(newDate, String(entry.id));
    updatedEntry.queue_date = newDate;
    updatedEntry.queue_number = nextNum;
    updatedEntry.call_order = nextNum;
  }

  tables.patient_queue_entries[entryIdx] = updatedEntry;
  emitMockRealtime("patient_queue_entries", "UPDATE", updatedEntry, entry);

  if (reconfirmed || cancelledFromBooking) {
    tables.patient_queue_journey_events.push({
      id: crypto.randomUUID(),
      queue_entry_id: entry.id,
      booking_id: bookingId,
      patient_id: nextRow.patient_id ?? entry.patient_id ?? null,
      event_type: "status_change",
      from_primary_status: entry.primary_status,
      to_primary_status: reconfirmed ? "تم الحجز" : "تم إلغاء الزيارة",
      from_stage: entry.current_stage,
      to_stage: reconfirmed ? "تم الحجز" : "تم إلغاء الزيارة",
      actor_staff_id: nextRow.updated_by_staff_id ?? null,
      actor_staff_name: actorName,
      notes: reconfirmed
        ? "إعادة تفعيل الموعد في قائمة الانتظار بعد إعادة تأكيد الحجز"
        : "تم إلغاء الزيارة تلقائياً بعد إلغاء الحجز",
      reason: null,
      is_correction: false,
      duration_from_previous_seconds: null,
      occurred_at: nowIso,
      created_at: nowIso,
    });
  }

  if (dateChanged || timeChanged || doctorChanged || serviceChanged) {
    const activePrimary = reconfirmed ? "تم الحجز" : entry.primary_status;
    const activeStage = reconfirmed ? "تم الحجز" : entry.current_stage;
    tables.patient_queue_journey_events.push({
      id: crypto.randomUUID(),
      queue_entry_id: entry.id,
      booking_id: bookingId,
      patient_id: nextRow.patient_id ?? entry.patient_id ?? null,
      event_type: "note",
      from_primary_status: activePrimary,
      to_primary_status: activePrimary,
      from_stage: activeStage,
      to_stage: activeStage,
      actor_staff_id: nextRow.updated_by_staff_id ?? null,
      actor_staff_name: actorName,
      notes: `تم تحديث بيانات الموعد من الحجوزات: ${oldDate} ${String(prevRow.time || "")} ← ${newDate} ${String(nextRow.time || "")}`,
      reason: null,
      is_correction: false,
      duration_from_previous_seconds: null,
      occurred_at: nowIso,
      created_at: nowIso,
    });
  }
}

function syncPatientUpdateToMockQueue(patientRow: Row) {
  const pid = String(patientRow.id || "");
  if (!pid) return;
  const nowIso = new Date().toISOString();
  for (let i = 0; i < tables.patient_queue_entries.length; i++) {
    const entry = tables.patient_queue_entries[i];
    if (String(entry.patient_id || "") !== pid) continue;
    const status = String(entry.primary_status || "تم الحجز");
    if (status !== "تم الحجز" && status !== "وصل المريض") continue;
    const updatedEntry: Row = {
      ...entry,
      patient_code: patientRow.file_number ?? entry.patient_code ?? null,
      patient_name: String(patientRow.full_name || entry.patient_name || ""),
      patient_phone: String(patientRow.phone || entry.patient_phone || ""),
      patient_address: patientRow.address ?? entry.patient_address ?? null,
      patient_age: patientRow.age ?? entry.patient_age ?? null,
      updated_at: nowIso,
    };
    tables.patient_queue_entries[i] = updatedEntry;
    emitMockRealtime("patient_queue_entries", "UPDATE", updatedEntry, entry);
  }
}

function resolvePaymentMethodFromPaymentRow(p: Row): string {
  const pt = String(p.payment_type || "");
  const detail = String(p.payment_type_detail || "").toLowerCase();
  if (pt === "instapay") return "instapay";
  if (pt === "wallet") return "wallet";
  if (detail.includes("paymob")) return "paymob";
  if (detail.includes("نقد")) return "cash";
  if (detail.includes("بنك")) return "bank_transfer";
  if (detail.includes("بطاقة")) return "card";
  return "other";
}

function syncPaidPaymentToMockBillingAndAccounting(p: Row) {
  if (p.status !== "paid") return;
  if (!isUuidLike(p.booking_id)) return;
  const bookingRow = tables.bookings.find((b) => b.id === p.booking_id);
  if (!bookingRow) return;

  const bill = syncBookingToMockPatientBilling(bookingRow);
  const existingTxn = tables.patient_billing_transactions.find(
    (t) => t.payment_id === p.id && t.transaction_kind === "payment" && t.status === "confirmed",
  );
  if (existingTxn) return;

  const method = resolvePaymentMethodFromPaymentRow(p);
  const revMethod = ["cash", "instapay", "wallet", "paymob", "bank_transfer", "card"].includes(method) ? method : "paymob";
  const today = String(p.matched_at || p.created_at || new Date().toISOString()).slice(0, 10);
  const actorName = String(p.confirmed_by_staff_name || "نظام الدفع الإلكتروني");

  let rev = tables.accounting_revenues.find(
    (r) => r.source_table === "payments" && r.source_id === p.id && r.status === "posted",
  );
  if (!rev) {
    const revId = crypto.randomUUID();
    const docNumber = `REV-${today.replace(/-/g, "")}-${revId.slice(0, 6).toUpperCase()}`;
    rev = {
      id: revId,
      doc_number: docNumber,
      revenue_date: today,
      category_id: "acct-cat-rev-1",
      category_name: "الكشوفات",
      revenue_source: bookingRow.contracting_company_id ? "contracting" : "booking",
      description: `تحصيل حجز ${bookingRow.patient_name} - ${bookingRow.doctor_name} (${p.transaction_id || ""})`,
      amount: Number(p.amount || 0),
      payment_method: revMethod,
      account_id: p.account_id || null,
      patient_id: bill.patient_id || null,
      patient_name: bookingRow.patient_name,
      booking_id: bookingRow.id,
      doctor_name: bookingRow.doctor_name,
      service_name: bookingRow.service,
      booking_source: bookingRow.booking_source || "website",
      contracting_company_id: bookingRow.contracting_company_id || null,
      responsible_staff_id: p.confirmed_by_staff_id || null,
      responsible_staff_name: actorName,
      notes: p.notes || null,
      attachments: [],
      status: "posted",
      source_table: "payments",
      source_id: p.id,
      created_by: p.confirmed_by_staff_id || null,
      created_by_name: actorName,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    tables.accounting_revenues.push(rev);

    if (p.account_id) {
      tables.accounting_account_transactions.push({
        id: crypto.randomUUID(),
        account_id: p.account_id,
        transaction_date: today,
        direction: "in",
        entry_type: "revenue",
        amount: Number(p.amount || 0),
        reference_table: "accounting_revenues",
        reference_id: revId,
        description: `${docNumber} - تحصيل حجز ${bookingRow.patient_name}`,
        created_by: p.confirmed_by_staff_id || null,
        created_by_name: actorName,
        created_at: new Date().toISOString(),
      });
    }
  }

  tables.patient_billing_transactions.push({
    id: crypto.randomUUID(),
    billing_record_id: bill.id,
    booking_id: bookingRow.id,
    patient_id: bill.patient_id || null,
    payment_id: p.id,
    revenue_id: rev.id,
    transaction_kind: "payment",
    amount: Number(p.amount || 0),
    payment_method: method,
    account_id: p.account_id || null,
    transaction_ref: String(p.transaction_id || `PAY-${String(p.id).slice(0, 8)}`),
    idempotency_key: `payment:${p.id}`,
    confirmed_via:
      String(p.notes || "").toLowerCase().includes("paymob")
        ? "paymob_webhook"
        : p.payment_type === "instapay"
          ? "instapay_review"
          : "payment_webhook",
    confirmed_by_staff_id: p.confirmed_by_staff_id || null,
    confirmed_by_staff_name: actorName,
    notes: p.notes || null,
    status: "confirmed",
    created_at: String(p.matched_at || p.created_at || new Date().toISOString()),
  });

  recalculateMockBillingRecord(String(bookingRow.id));
}

function pushMockPatientAddedNotice(patientName: string, amount: number, detailMessage: string) {
  const cleanName = String(patientName || "").trim();
  if (!cleanName) return;
  const cutoff = Date.now() - 15000;
  const duplicate = tables.payment_notifications.some(
    (n) =>
      n.is_read === false &&
      String(n.patient_name || "").trim() === cleanName &&
      String(n.message || "").startsWith("تم إضافة ") &&
      new Date(String(n.created_at || 0)).getTime() >= cutoff,
  );
  if (duplicate) return;
  const noticeRow = {
    id: crypto.randomUUID(),
    payment_id: null,
    patient_name: cleanName,
    amount: Math.max(Number(amount || 0), 0),
    message: detailMessage,
    is_read: false,
    created_at: new Date().toISOString(),
  };
  tables.payment_notifications.push(noticeRow);
  emitMockRealtime("payment_notifications", "INSERT", noticeRow, {});
}

function pushMockBookingCancelledNotice(bookingRow: Row) {
  const bookingId = String(bookingRow.id || "");
  const detail = ` - ${String(bookingRow.service || "")} - د. ${String(bookingRow.doctor_name || "")} - ${String(bookingRow.date || "")} ${String(bookingRow.time || "")}`;
  const due = computeMockBookingExpectedAmount(
    String(bookingRow.service || ""),
    bookingRow.doctor_id,
    String(bookingRow.doctor_name || ""),
  );
  const paidPayments = tables.payments.filter(
    (p) => String(p.booking_id || "") === bookingId && p.status === "paid",
  );
  if (paidPayments.length > 0) {
    for (const p of paidPayments) {
      const noticeRow = {
        id: crypto.randomUUID(),
        payment_id: String(p.id),
        patient_name: String(bookingRow.patient_name || ""),
        amount: Number(p.amount || due || 0),
        message: `تم إلغاء إجراء مدفوع${detail}`,
        is_read: false,
        created_at: new Date().toISOString(),
      };
      tables.payment_notifications.push(noticeRow);
      emitMockRealtime("payment_notifications", "INSERT", noticeRow, {});
    }
    return;
  }
  const isPaidBooking = bookingRow.payment_status === "paid";
  const noticeRow = {
    id: crypto.randomUUID(),
    payment_id: null,
    patient_name: String(bookingRow.patient_name || ""),
    amount: due,
    message: `${isPaidBooking ? "تم إلغاء إجراء مدفوع" : "تم إلغاء خدمة"}${detail}`,
    is_read: false,
    created_at: new Date().toISOString(),
  };
  tables.payment_notifications.push(noticeRow);
  emitMockRealtime("payment_notifications", "INSERT", noticeRow, {});
}

const MOCK_TABLES_STORAGE_KEY = "barada_mock_db_v1";

function cloneMockValue<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== "object") return value;
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return Array.isArray(value) ? ([...value] as unknown as T) : ({ ...value } as T);
  }
}

function hydrateMockTables(): Record<string, Row[]> {
  const base = createInitialTables();
  if (typeof window === "undefined") return base;
  try {
    const raw = window.localStorage.getItem(MOCK_TABLES_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return base;
    for (const [tableName, rows] of Object.entries(parsed)) {
      if (tableName === "payment_gateway_secrets") continue;
      if (Array.isArray(rows)) {
        base[tableName] = cloneMockValue(rows as Row[]);
      }
    }
  } catch {
    // ignore corrupted local storage
  }
  return base;
}

function persistMockTables() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MOCK_TABLES_STORAGE_KEY, JSON.stringify(tables));
  } catch {
    // ignore storage quota errors
  }
}

function normalizePhoneDigitsMock(val: unknown): string {
  return String(val ?? "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/\D/g, "");
}

function findMatchingRestoreRowIndex(tableName: string, existingRows: Row[], incoming: Row): number {
  if (incoming.id !== undefined && incoming.id !== null) {
    const byId = existingRows.findIndex((r) => r.id === incoming.id);
    if (byId >= 0) return byId;
  }
  switch (tableName) {
    case "patients": {
      const fileNum = String(incoming.file_number || "").trim();
      const phoneDigits = normalizePhoneDigitsMock(incoming.phone);
      return existingRows.findIndex(
        (r) =>
          (fileNum && String(r.file_number || "").trim() === fileNum) ||
          (phoneDigits.length >= 6 && normalizePhoneDigitsMock(r.phone) === phoneDigits),
      );
    }
    case "profiles": {
      const uid = String(incoming.user_id || "").trim();
      return uid ? existingRows.findIndex((r) => String(r.user_id || "").trim() === uid) : -1;
    }
    case "user_roles": {
      const uid = String(incoming.user_id || "").trim();
      const role = String(incoming.role || "").trim();
      return uid && role
        ? existingRows.findIndex((r) => String(r.user_id || "").trim() === uid && String(r.role || "").trim() === role)
        : -1;
    }
    case "emr_medical_records": {
      const pid = String(incoming.patient_id || "").trim();
      return pid ? existingRows.findIndex((r) => String(r.patient_id || "").trim() === pid) : -1;
    }
    case "patient_billing_records": {
      const bid = String(incoming.booking_id || "").trim();
      return bid ? existingRows.findIndex((r) => String(r.booking_id || "").trim() === bid) : -1;
    }
    case "patient_billing_transactions": {
      const idem = String(incoming.idempotency_key || "").trim();
      return idem ? existingRows.findIndex((r) => String(r.idempotency_key || "").trim() === idem) : -1;
    }
    case "accounting_categories": {
      const kind = String(incoming.kind || "").trim();
      const code = String(incoming.code || "").trim();
      return kind && code
        ? existingRows.findIndex((r) => String(r.kind || "").trim() === kind && String(r.code || "").trim() === code)
        : -1;
    }
    case "accounting_revenues":
    case "accounting_expenses":
    case "accounting_transfers": {
      const docNum = String(incoming.doc_number || "").trim();
      return docNum ? existingRows.findIndex((r) => String(r.doc_number || "").trim() === docNum) : -1;
    }
    case "accounting_vouchers": {
      const voucherNum = String(incoming.voucher_number || "").trim();
      return voucherNum ? existingRows.findIndex((r) => String(r.voucher_number || "").trim() === voucherNum) : -1;
    }
    case "emr_diagnoses_catalog":
    case "emr_investigations_catalog":
    case "emr_medications_catalog":
    case "emr_procedures_catalog":
    case "emr_anesthesia_options": {
      const code = String(incoming.code || "").trim();
      return code ? existingRows.findIndex((r) => String(r.code || "").trim() === code) : -1;
    }
    case "patient_queue_settings": {
      return existingRows.findIndex((r) => Number(r.id) === 1 || r.id === incoming.id);
    }
    case "patient_queue_entries": {
      const bid = String(incoming.booking_id || "").trim();
      return bid ? existingRows.findIndex((r) => String(r.booking_id || "").trim() === bid) : -1;
    }
    case "marketing_settings": {
      return existingRows.findIndex((r) => Number(r.id) === 1 || r.id === incoming.id);
    }
    case "marketing_campaigns": {
      const code = String(incoming.campaign_code || "").trim().toUpperCase();
      return code ? existingRows.findIndex((r) => String(r.campaign_code || "").trim().toUpperCase() === code) : -1;
    }
    case "marketing_campaign_channels": {
      const cid = String(incoming.campaign_id || "").trim();
      const ch = String(incoming.channel_key || "").trim();
      return cid && ch
        ? existingRows.findIndex((r) => String(r.campaign_id || "").trim() === cid && String(r.channel_key || "").trim() === ch)
        : -1;
    }
    case "marketing_leads": {
      const cid = String(incoming.campaign_id || "").trim();
      const np = String(incoming.normalized_phone || "").trim();
      return cid && np
        ? existingRows.findIndex((r) => String(r.campaign_id || "").trim() === cid && String(r.normalized_phone || "").trim() === np)
        : -1;
    }
    case "marketing_performance_logs": {
      const cid = String(incoming.campaign_id || "").trim();
      const rd = String(incoming.record_date || "").trim();
      const ch = String(incoming.channel_key || "").trim();
      return cid && rd && ch
        ? existingRows.findIndex(
            (r) =>
              String(r.campaign_id || "").trim() === cid &&
              String(r.record_date || "").trim() === rd &&
              String(r.channel_key || "").trim() === ch,
          )
        : -1;
    }
    case "marketing_booking_attributions": {
      const bid = String(incoming.booking_id || "").trim();
      return bid ? existingRows.findIndex((r) => String(r.booking_id || "").trim() === bid) : -1;
    }
    case "marketing_message_drafts": {
      const did = String(incoming.id || "").trim();
      return did ? existingRows.findIndex((r) => String(r.id || "").trim() === did) : -1;
    }
    default:
      return -1;
  }
}

type MockRealtimeListener = {
  table?: string;
  event?: string;
  callback: (payload: {
    eventType: "INSERT" | "UPDATE" | "DELETE";
    table: string;
    schema: string;
    new: Row;
    old: Row;
  }) => void;
};

const mockRealtimeListeners = new Set<MockRealtimeListener>();

function emitMockRealtime(
  tableName: string,
  eventType: "INSERT" | "UPDATE" | "DELETE",
  newRow: Row = {},
  oldRow: Row = {},
) {
  if (mockRealtimeListeners.size === 0) return;
  const snapshot = Array.from(mockRealtimeListeners);
  setTimeout(() => {
    for (const listener of snapshot) {
      if (!mockRealtimeListeners.has(listener)) continue;
      if (listener.table && listener.table !== "*" && listener.table !== tableName) continue;
      if (listener.event && listener.event !== "*" && listener.event.toUpperCase() !== eventType) continue;
      try {
        listener.callback({
          eventType,
          table: tableName,
          schema: "public",
          new: newRow,
          old: oldRow,
        });
      } catch {
        // Ignore callback errors in listeners
      }
    }
  }, 0);
}

const tables: Record<string, Row[]> = hydrateMockTables();

function syncMockTablesFromStorage() {
  if (typeof window === "undefined") return;
  const fresh = hydrateMockTables();
  for (const key of Object.keys(tables)) {
    if (!(key in fresh)) {
      delete tables[key];
    }
  }
  for (const [key, value] of Object.entries(fresh)) {
    tables[key] = value;
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === MOCK_TABLES_STORAGE_KEY) {
      syncMockTablesFromStorage();
    }
  });
}

function getTable(name: string): Row[] {
  if (name === "app_settings_public") return tables.app_settings;
  if (name === "contracting_companies_public") return tables.contracting_companies;
  if (!tables[name]) tables[name] = [];
  return tables[name];
}

function compareValues(av: unknown, bv: unknown): number {
  if (av === bv) return 0;
  if (av == null) return 1;
  if (bv == null) return -1;
  return String(av) < String(bv) ? -1 : 1;
}

function makeQueryBuilder(tableName: string) {
  let op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  let payload: Row | Row[] | null = null;
  const filters: Array<(row: Row) => boolean> = [];
  const orderBys: Array<{ col: string; ascending: boolean }> = [];
  let limitVal: number | null = null;
  let singleMode: "single" | "maybeSingle" | null = null;
  let headOnly = false;
  let wantCount = false;

  const execute = async (): Promise<QueryResult> => {
    const rows = getTable(tableName);

    if (op === "select") {
      if (tableName.startsWith("marketing_")) {
        const uid = getActiveMockSession()?.user?.id || "";
        if (!uid) {
          return { data: null, error: { code: "42501", message: "permission denied: authentication required" } };
        }
        const canSelect =
          tableName === "marketing_booking_attributions"
            ? checkMockPermission(uid, "marketing", "*any*") ||
              tables.user_roles.some((r) => r.user_id === uid && (r.role === "admin" || r.role === "staff"))
            : tableName === "marketing_leads" || tableName === "marketing_lead_followups"
              ? checkMockPermission(uid, "marketing", "marketing_view_leads") ||
                checkMockPermission(uid, "marketing", "marketing_manage_leads") ||
                checkMockPermission(uid, "marketing", "marketing_manage_lead_followups")
              : tableName === "marketing_creatives"
                ? checkMockPermission(uid, "marketing", "marketing_manage_creatives") ||
                  checkMockPermission(uid, "marketing", "marketing_view_campaigns") ||
                  checkMockPermission(uid, "marketing", "marketing_view_reports")
                : checkMockPermission(uid, "marketing", "*any*");
        if (!canSelect) {
          return { data: null, error: { code: "42501", message: "ليس لديك صلاحية عرض بيانات التسويق" } };
        }
      }
      let result = rows.filter((r) => filters.every((fn) => fn(r)));
      const total = result.length;
      if (orderBys.length > 0) {
        result = [...result].sort((a, b) => {
          for (const { col, ascending } of orderBys) {
            const cmp = compareValues(a[col], b[col]) * (ascending ? 1 : -1);
            if (cmp !== 0) return cmp;
          }
          return 0;
        });
      }
      if (limitVal !== null) result = result.slice(0, limitVal);
      if (headOnly) {
        return { data: null, error: null, count: wantCount ? total : null };
      }
      if (singleMode === "maybeSingle") {
        return { data: result[0] ?? null, error: null };
      }
      if (singleMode === "single") {
        if (!result[0])
          return { data: null, error: { code: "PGRST116", message: "No rows found" } };
        return { data: result[0], error: null };
      }
      return { data: result, error: null, ...(wantCount ? { count: total } : {}) };
    }

    if (op === "insert") {
      const list = Array.isArray(payload) ? payload : payload ? [payload] : [];
      const items = list.map((item) => {
        const row: Row = {
          id: item.id ?? crypto.randomUUID(),
          created_at: item.created_at ?? new Date().toISOString(),
          updated_at: item.updated_at ?? new Date().toISOString(),
          ...item,
        };
        if (tableName === "accounting_expenses") {
          const total = Number(row.total_amount || 0);
          const paid = Number(row.paid_amount || 0);
          row.remaining_amount = Math.max(total - paid, 0);
        }
        return row;
      });

      if (tableName === "patients") {
        for (const item of items) {
          const normPhone = String(item.phone || "").replace(/\D/g, "");
          if (rows.some((r) => String(r.phone || "").replace(/\D/g, "") === normPhone)) {
            return { data: null, error: { code: "23505", message: "يوجد ملف مريض مسجل مسبقاً بنفس رقم الهاتف" } };
          }
        }
      }

      if (tableName === "operations") {
        for (const item of items) {
          if (item.patient_id) {
            const exists = tables.patients.some((p) => String(p.id) === String(item.patient_id));
            if (!exists) {
              return { data: null, error: { code: "23503", message: "كود المريض غير مرتبط بملف مريض موجود" } };
            }
          }
        }
      }

      if (tableName === "accounting_revenues") {
        for (const item of items) {
          if (item.source_table && item.source_id && item.status !== "reversed") {
            const exists = rows.some(
              (r) =>
                r.status === "posted" &&
                r.source_table === item.source_table &&
                r.source_id === item.source_id,
            );
            if (exists) {
              return { data: null, error: { code: "23505", message: "تم ترحيل هذه الدفعة مسبقاً إلى الحسابات ولا يمكن تكرارها" } };
            }
          }
        }
      }

      if (tableName === "clinic_locations") {
        const uid = getActiveMockSession()?.user?.id || "";
        if (!uid || !checkMockPermission(uid, "settings", "manage_settings")) {
          return { data: null, error: { code: "42501", message: "permission denied: manage_settings required" } };
        }
      }

      if (tableName === "bookings") {
        const uid = getActiveMockSession()?.user?.id || "";
        for (const item of items) {
          const source = String(item.booking_source || "website");
          if ((source === "staff" || source === "admin") && uid && !checkMockPermission(uid, "staff_booking", "staff_bookings_create")) {
            return { data: null, error: { code: "42501", message: "permission denied: staff_bookings_create required" } };
          }
          // Strictly forbid confirming payment directly on booking insert
          item.payment_status = "pending";

          const overrideReason = String(item.override_reason || "").trim();
          if (overrideReason && uid && !checkMockPermission(uid, "staff_booking", "staff_bookings_override_rules")) {
            return { data: null, error: { code: "42501", message: "permission denied: staff_bookings_override_rules required" } };
          }
          const validationErr = populateAndValidateMockBookingSchedule(item, item.id);
          if (validationErr) {
            return { data: null, error: validationErr };
          }
        }
      }

      if (tableName === "payments") {
        const uid = getActiveMockSession()?.user?.id || "";
        if (uid && !checkMockPermission(uid, "patient_billing", "payment_confirm") && !checkMockPermission(uid, "patient_billing", "payment_confirm_partial")) {
          return { data: null, error: { code: "42501", message: "permission denied: payment_confirm required" } };
        }
      }

      if (tableName === "complaints") {
        for (const item of items) {
          if (!item.reference_number) {
            const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
            item.reference_number = `CMP-${stamp}-${String(item.id).replace(/-/g, "").slice(-4).toUpperCase()}`;
          }
          if (!item.source) item.source = "contact_form";
          if (!item.category) item.category = "أخرى";
          if (!item.priority) item.priority = "medium";
          if (!item.status) item.status = "جديدة";
          if (!item.date) item.date = new Date().toISOString().slice(0, 10);
          if (!item.updated_at) item.updated_at = new Date().toISOString();
          item.patient_contacted = Boolean(item.patient_contacted);
        }
      }

      if (tableName === "emr_medical_records") {
        for (const item of items) {
          if (rows.some((r) => r.patient_id === item.patient_id)) {
            return { data: null, error: { code: "23505", message: "Patient already has a unified medical record" } };
          }
        }
      }

      if (tableName === "emr_encounters") {
        for (const item of items) {
          if (
            item.booking_id &&
            !item.allow_multiple_for_booking &&
            rows.some((r) => r.booking_id === item.booking_id && !r.allow_multiple_for_booking)
          ) {
            return { data: null, error: { code: "23505", message: "Encounter already exists for this booking" } };
          }
        }
      }

      if (tableName === "emr_iop_measurements") {
        for (const item of items) {
          const val = Number(item.value_mmhg);
          if (!Number.isFinite(val) || val < 0 || val > 90) {
            return { data: null, error: { code: "23514", message: "IOP value out of valid physiological range (0 - 90 mmHg)" } };
          }
        }
      }

      if (tableName === "patient_queue_settings") {
        const uid = getActiveMockSession()?.user?.id || "";
        if (uid && !checkMockPermission(uid, "queue", "queue_manage_settings")) {
          return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تعديل إعدادات انتظار المرضى" } };
        }
      }

      if (tableName === "patient_queue_entries") {
        const uid = getActiveMockSession()?.user?.id || "";
        for (const item of items) {
          if (uid) {
            if (!checkMockPermission(uid, "queue", "*any*")) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية الوصول لقائمة انتظار المرضى" } };
            }
            if (item.primary_status === "وصل المريض" && !checkMockPermission(uid, "queue", "queue_mark_arrived")) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تسجيل وصول المريض" } };
            }
            if (item.primary_status === "تم إنهاء الزيارة" && !checkMockPermission(uid, "queue", "queue_mark_completed")) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية إنهاء الزيارة" } };
            }
            if (item.primary_status === "لم يحضر" && !checkMockPermission(uid, "queue", "queue_mark_no_show")) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تسجيل لم يحضر" } };
            }
            if (item.primary_status === "تم إلغاء الزيارة" && !checkMockPermission(uid, "queue", "queue_cancel_visit")) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية إلغاء الزيارة" } };
            }
          }
          if (item.booking_id && rows.some((r) => String(r.booking_id || "") === String(item.booking_id))) {
            return { data: null, error: { code: "23505", message: "تم تسجيل هذا الموعد مسبقاً في قائمة الانتظار" } };
          }
          if (!item.priority_level) {
            item.priority_level = "normal";
          }
        }
      }

      if (tableName === "patient_queue_journey_events") {
        const uid = getActiveMockSession()?.user?.id || "";
        if (uid && !checkMockPermission(uid, "queue", "*any*")) {
          return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تسجيل رحلة المريض" } };
        }
      }

      if (tableName === "marketing_settings") {
        const uid = getActiveMockSession()?.user?.id || "";
        if (!uid || !checkMockPermission(uid, "marketing", "marketing_manage_settings")) {
          return { data: null, error: { code: "42501", message: "ليس لديك صلاحية إدارة إعدادات التسويق" } };
        }
      }

      if (tableName === "marketing_campaigns") {
        const uid = getActiveMockSession()?.user?.id || "";
        if (!uid || !checkMockPermission(uid, "marketing", "marketing_create_campaigns")) {
          return { data: null, error: { code: "42501", message: "ليس لديك صلاحية إنشاء الحملات التسويقية" } };
        }
        for (const item of items) {
          const code = String(item.campaign_code || "").trim().toUpperCase();
          if (!code) return { data: null, error: { code: "23514", message: "رمز الحملة مطلوب" } };
          if (rows.some((r) => String(r.campaign_code || "").trim().toUpperCase() === code)) {
            return { data: null, error: { code: "23505", message: "يوجد حملة مسجلة مسبقاً بنفس الرمز المرجعي" } };
          }
        }
      }

      if (tableName === "marketing_campaign_channels") {
        const uid = getActiveMockSession()?.user?.id || "";
        if (
          !uid ||
          (!checkMockPermission(uid, "marketing", "marketing_create_campaigns") &&
            !checkMockPermission(uid, "marketing", "marketing_edit_campaigns") &&
            !checkMockPermission(uid, "marketing", "marketing_manage_budgets"))
        ) {
          return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تعديل قنوات الحملة" } };
        }
        for (const item of items) {
          if (
            rows.some(
              (r) =>
                String(r.campaign_id || "") === String(item.campaign_id || "") &&
                String(r.channel_key || "") === String(item.channel_key || ""),
            )
          ) {
            return { data: null, error: { code: "23505", message: "القناة مضافة مسبقاً لهذه الحملة" } };
          }
        }
      }

      if (tableName === "marketing_creatives") {
        const uid = getActiveMockSession()?.user?.id || "";
        if (!uid || !checkMockPermission(uid, "marketing", "marketing_manage_creatives")) {
          return { data: null, error: { code: "42501", message: "ليس لديك صلاحية إدارة المحتوى الإعلاني" } };
        }
      }

      if (tableName === "marketing_leads") {
        const uid = getActiveMockSession()?.user?.id || "";
        if (!uid || !checkMockPermission(uid, "marketing", "marketing_manage_leads")) {
          return { data: null, error: { code: "42501", message: "ليس لديك صلاحية إضافة أو إدارة العملاء المحتملين" } };
        }
        for (const item of items) {
          const cid = String(item.campaign_id || "").trim();
          const np = String(item.normalized_phone || "").trim();
          if (cid && np && rows.some((r) => String(r.campaign_id || "") === cid && String(r.normalized_phone || "") === np)) {
            return { data: null, error: { code: "23505", message: "العميل المحتمل مسجل مسبقاً في نفس الحملة بنفس رقم الهاتف" } };
          }
        }
      }

      if (tableName === "marketing_lead_followups") {
        const uid = getActiveMockSession()?.user?.id || "";
        if (
          !uid ||
          (!checkMockPermission(uid, "marketing", "marketing_manage_leads") &&
            !checkMockPermission(uid, "marketing", "marketing_manage_lead_followups"))
        ) {
          return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تسجيل متابعات العملاء المحتملين" } };
        }
      }

      if (tableName === "marketing_performance_logs") {
        const uid = getActiveMockSession()?.user?.id || "";
        if (
          !uid ||
          (!checkMockPermission(uid, "marketing", "marketing_edit_campaigns") &&
            !checkMockPermission(uid, "marketing", "marketing_manage_budgets") &&
            !checkMockPermission(uid, "marketing", "marketing_view_reports"))
        ) {
          return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تسجيل نتائج الحملة" } };
        }
        for (const item of items) {
          if (
            rows.some(
              (r) =>
                String(r.campaign_id || "") === String(item.campaign_id || "") &&
                String(r.record_date || "") === String(item.record_date || "") &&
                String(r.channel_key || "") === String(item.channel_key || ""),
            )
          ) {
            return { data: null, error: { code: "23505", message: "يوجد سجل نتائج مسبق لنفس الحملة والتاريخ والقناة" } };
          }
        }
      }

      if (tableName === "marketing_booking_attributions") {
        const uid = getActiveMockSession()?.user?.id || "";
        if (!uid) {
          return { data: null, error: { code: "42501", message: "permission denied" } };
        }
        for (const item of items) {
          if (item.booking_id && rows.some((r) => String(r.booking_id || "") === String(item.booking_id))) {
            return { data: null, error: { code: "23505", message: "تم ربط هذا الحجز بحملة تسويقية مسبقاً" } };
          }
        }
      }

      if (tableName === "marketing_audit_logs") {
        const uid = getActiveMockSession()?.user?.id || "";
        if (!uid || !checkMockPermission(uid, "marketing", "*any*")) {
          return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تسجيل سجل التدقيق التسويقي" } };
        }
      }

      if (tableName === "marketing_message_drafts") {
        const uid = getActiveMockSession()?.user?.id || "";
        if (
          !uid ||
          (!checkMockPermission(uid, "marketing", "marketing_manage_creatives") &&
            !checkMockPermission(uid, "marketing", "marketing_edit_campaigns") &&
            !checkMockPermission(uid, "marketing", "marketing_create_campaigns") &&
            !checkMockPermission(uid, "marketing", "marketing_manage_leads"))
        ) {
          return { data: null, error: { code: "42501", message: "ليس لديك صلاحية إنشاء مسودات الرسائل" } };
        }
      }

      rows.push(...items);
      if (tableName === "profiles") syncProfilesToMockAuth(items);
      if (tableName === "patients") {
        for (const item of items) {
          pushMockPatientAddedNotice(
            String(item.full_name || ""),
            0,
            `تم إضافة مريض جديد: ${String(item.full_name || "")}${item.phone ? ` (${String(item.phone)})` : ""}`,
          );
        }
      }
      if (tableName === "bookings") {
        for (const item of items) {
          syncBookingToMockPatientBilling(item);
          syncBookingUpdateToMockQueue(null, item);
          const amt = computeMockBookingExpectedAmount(
            String(item.service || ""),
            item.doctor_id,
            String(item.doctor_name || ""),
          );
          pushMockPatientAddedNotice(
            String(item.patient_name || ""),
            amt,
            `تم إضافة مريض / حجز جديد: ${String(item.service || "")}${item.doctor_name ? ` - د. ${String(item.doctor_name)}` : ""}`,
          );
        }
      }
      if (tableName === "payments") {
        for (const item of items) syncPaidPaymentToMockBillingAndAccounting(item);
      }
      persistMockTables();
      for (const item of items) {
        emitMockRealtime(tableName, "INSERT", item, {});
      }
      if (singleMode) return { data: items[0] ?? null, error: null };
      return { data: items, error: null };
    }

    if (op === "upsert") {
      const list = Array.isArray(payload) ? payload : payload ? [payload] : [];
      const items: Row[] = list.map((item) => ({
        id: item.id ?? crypto.randomUUID(),
        created_at: item.created_at ?? new Date().toISOString(),
        ...item,
      }));
      for (const item of items) {
        const idx = rows.findIndex(
          (r) => r.id === item.id || (Boolean(item.user_id) && r.user_id === item.user_id),
        );
        if (idx >= 0) rows[idx] = { ...rows[idx], ...item };
        else rows.push(item);
      }
      if (tableName === "profiles") syncProfilesToMockAuth(items);
      persistMockTables();
      if (singleMode) return { data: items[0] ?? null, error: null };
      return { data: items, error: null };
    }

    if (op === "update") {
      const updated: Row[] = [];
      const newlyCancelledBookings: Row[] = [];
      const updatedBookingPairs: Array<{ prev: Row; next: Row }> = [];
      for (let i = 0; i < rows.length; i++) {
        if (filters.every((fn) => fn(rows[i]))) {
          const prevSnapshot = { ...rows[i] };
          const prevStatus = rows[i].status;
          const nextRow: Row = { ...rows[i], ...(payload as Row), updated_at: new Date().toISOString() };
          if (tableName === "clinic_locations") {
            const uid = getActiveMockSession()?.user?.id || "";
            if (!uid || !checkMockPermission(uid, "settings", "manage_settings")) {
              return { data: null, error: { code: "42501", message: "permission denied: manage_settings required" } };
            }
          }
          if (tableName === "operations" && nextRow.patient_id) {
            const exists = tables.patients.some((p) => String(p.id) === String(nextRow.patient_id));
            if (!exists) {
              return { data: null, error: { code: "23503", message: "كود المريض غير مرتبط بملف مريض موجود" } };
            }
          }
          if (tableName === "bookings") {
            if (nextRow.payment_status !== rows[i].payment_status) {
              const hasPaidPayment = tables.payments.some((p) => p.booking_id === rows[i].id && p.status === "paid");
              if (!(nextRow.payment_status === "paid" && hasPaidPayment)) {
                return { data: null, error: { code: "42501", message: "permission denied: booking payment_status cannot be confirmed directly" } };
              }
            }
            const scheduleOrLocationChanged =
              prevStatus !== "confirmed" ||
              nextRow.doctor_id !== rows[i].doctor_id ||
              nextRow.doctor_name !== rows[i].doctor_name ||
              nextRow.location_id !== rows[i].location_id ||
              nextRow.date !== rows[i].date ||
              nextRow.time !== rows[i].time;
            if (scheduleOrLocationChanged) {
              const validationErr = populateAndValidateMockBookingSchedule(nextRow, rows[i].id);
              if (validationErr) {
                return { data: null, error: validationErr };
              }
            }
          }
          if (tableName === "payments") {
            const uid = getActiveMockSession()?.user?.id || "";
            if (uid && !checkMockPermission(uid, "patient_billing", "payment_confirm") && !checkMockPermission(uid, "patient_billing", "payment_confirm_partial")) {
              return { data: null, error: { code: "42501", message: "permission denied: payment_confirm required" } };
            }
          }
          if (tableName === "accounting_expenses") {
            const total = Number(nextRow.total_amount || 0);
            const paid = Number(nextRow.paid_amount || 0);
            nextRow.remaining_amount = Math.max(total - paid, 0);
          }
          if (tableName === "accounting_accounts" && nextRow.opening_balance !== rows[i].opening_balance) {
            const uid = getActiveMockSession()?.user?.id || "";
            if (uid && !checkMockPermission(uid, "accounting", "accounting_manage_opening_balances")) {
              return { data: null, error: { code: "42501", message: "permission denied: accounting_manage_opening_balances required" } };
            }
          }
          if (tableName === "patients" && nextRow.phone) {
            const normPhone = String(nextRow.phone).replace(/\D/g, "");
            if (rows.some((r, idx) => idx !== i && String(r.phone || "").replace(/\D/g, "") === normPhone)) {
              return { data: null, error: { code: "23505", message: "يوجد ملف مريض مسجل مسبقاً بنفس رقم الهاتف" } };
            }
          }
          if (tableName === "complaints") {
            if (nextRow.status === "تم الحل" && !String(nextRow.resolution_note || "").trim()) {
              return { data: null, error: { code: "P0001", message: "يجب كتابة تفاصيل الحل قبل تغيير حالة الشكوى إلى تم الحل" } };
            }
            if (
              nextRow.status === "مرفوضة مع توضيح السبب" &&
              !String(nextRow.rejection_reason || "").trim() &&
              !String(nextRow.resolution_note || "").trim()
            ) {
              return { data: null, error: { code: "P0001", message: "يجب توضيح سبب رفض الشكوى" } };
            }
            if ((nextRow.status === "تم الحل" || nextRow.status === "مغلقة") && !nextRow.resolved_at) {
              nextRow.resolved_at = new Date().toISOString();
            }
          }
          if (tableName === "emr_encounters" && rows[i].clinical_notes_status === "finalized") {
            const noteFields = ["chief_complaint", "present_illness", "clinical_assessment", "clinical_plan", "doctor_private_notes", "clinical_notes_status"];
            if (noteFields.some((f) => nextRow[f] !== rows[i][f])) {
              return { data: null, error: { code: "P0001", message: "Finalized clinical notes cannot be silently overwritten; submit a documented amendment instead." } };
            }
          }
          if (tableName === "emr_prescription_items") {
            const parentRx = tables.emr_prescriptions.find((rx) => rx.id === rows[i].prescription_id);
            if (parentRx?.status === "issued") {
              return { data: null, error: { code: "P0001", message: "Issued prescriptions cannot be silently modified or deleted; create a new prescription instead." } };
            }
          }
          if (tableName === "patient_queue_journey_events") {
            return { data: null, error: { code: "P0001", message: "سجل رحلة المريض غير قابل للتعديل أو الحذف للحفاظ على سلامة التوثيق" } };
          }
          if (tableName === "patient_queue_settings") {
            const uid = getActiveMockSession()?.user?.id || "";
            if (uid && !checkMockPermission(uid, "queue", "queue_manage_settings")) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تعديل إعدادات انتظار المرضى" } };
            }
          }
          if (tableName === "patient_queue_entries") {
            const uid = getActiveMockSession()?.user?.id || "";
            const oldStatus = String(rows[i].primary_status || "تم الحجز");
            const newStatus = String(nextRow.primary_status || oldStatus);
            if (uid) {
              if (!checkMockPermission(uid, "queue", "*any*")) {
                return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تعديل قائمة انتظار المرضى" } };
              }
              if (newStatus !== oldStatus) {
                if (["تم إنهاء الزيارة", "لم يحضر", "تم إلغاء الزيارة"].includes(oldStatus)) {
                  if (!checkMockPermission(uid, "queue", "queue_correct_status")) {
                    return { data: null, error: { code: "42501", message: "تعديل الحالة النهائية يتطلب صلاحية تصحيح حالة الانتظار" } };
                  }
                } else if (newStatus === "وصل المريض") {
                  if (!checkMockPermission(uid, "queue", "queue_mark_arrived")) {
                    return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تسجيل وصول المريض" } };
                  }
                } else if (newStatus === "تم إنهاء الزيارة") {
                  if (!checkMockPermission(uid, "queue", "queue_mark_completed")) {
                    return { data: null, error: { code: "42501", message: "ليس لديك صلاحية إنهاء الزيارة" } };
                  }
                } else if (newStatus === "لم يحضر") {
                  if (!checkMockPermission(uid, "queue", "queue_mark_no_show")) {
                    return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تسجيل لم يحضر" } };
                  }
                } else if (newStatus === "تم إلغاء الزيارة") {
                  if (!checkMockPermission(uid, "queue", "queue_cancel_visit")) {
                    return { data: null, error: { code: "42501", message: "ليس لديك صلاحية إلغاء الزيارة" } };
                  }
                } else if (newStatus === "تم الحجز" && !checkMockPermission(uid, "queue", "queue_correct_status")) {
                  return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تصحيح حالة الانتظار" } };
                }
              } else if (
                nextRow.current_stage !== rows[i].current_stage ||
                nextRow.call_order !== rows[i].call_order ||
                nextRow.is_called !== rows[i].is_called ||
                nextRow.priority_level !== rows[i].priority_level ||
                nextRow.priority_reason !== rows[i].priority_reason
              ) {
                const canOrder =
                  checkMockPermission(uid, "queue", "queue_manage_ordering") ||
                  checkMockPermission(uid, "queue", "queue_correct_status") ||
                  checkMockPermission(uid, "queue", "queue_mark_arrived");
                if (!canOrder) {
                  return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تعديل مرحلة أو ترتيب أو أولوية الانتظار" } };
                }
              }
            }
          }
          if (tableName === "marketing_audit_logs") {
            return { data: null, error: { code: "P0001", message: "سجل التدقيق التسويقي غير قابل للتعديل أو الحذف" } };
          }
          if (tableName === "marketing_settings") {
            const uid = getActiveMockSession()?.user?.id || "";
            if (!uid || !checkMockPermission(uid, "marketing", "marketing_manage_settings")) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تعديل إعدادات التسويق" } };
            }
          }
          if (tableName === "marketing_campaigns") {
            const uid = getActiveMockSession()?.user?.id || "";
            if (
              !uid ||
              (!checkMockPermission(uid, "marketing", "marketing_edit_campaigns") &&
                !checkMockPermission(uid, "marketing", "marketing_manage_budgets") &&
                !checkMockPermission(uid, "marketing", "marketing_delete_archive_campaigns"))
            ) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تعديل الحملات التسويقية" } };
            }
            const code = String(nextRow.campaign_code || "").trim().toUpperCase();
            if (rows.some((r, idx) => idx !== i && String(r.campaign_code || "").trim().toUpperCase() === code)) {
              return { data: null, error: { code: "23505", message: "يوجد حملة مسجلة مسبقاً بنفس الرمز المرجعي" } };
            }
          }
          if (tableName === "marketing_creatives") {
            const uid = getActiveMockSession()?.user?.id || "";
            if (!uid || !checkMockPermission(uid, "marketing", "marketing_manage_creatives")) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تعديل المحتوى الإعلاني" } };
            }
          }
          if (tableName === "marketing_leads") {
            const uid = getActiveMockSession()?.user?.id || "";
            if (
              !uid ||
              (!checkMockPermission(uid, "marketing", "marketing_manage_leads") &&
                !checkMockPermission(uid, "marketing", "marketing_manage_lead_followups"))
            ) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تعديل بيانات العملاء المحتملين" } };
            }
            const cid = String(nextRow.campaign_id || "").trim();
            const np = String(nextRow.normalized_phone || "").trim();
            if (cid && np && rows.some((r, idx) => idx !== i && String(r.campaign_id || "") === cid && String(r.normalized_phone || "") === np)) {
              return { data: null, error: { code: "23505", message: "العميل المحتمل مسجل مسبقاً في نفس الحملة بنفس رقم الهاتف" } };
            }
          }
          if (tableName === "marketing_performance_logs") {
            const uid = getActiveMockSession()?.user?.id || "";
            if (
              !uid ||
              (!checkMockPermission(uid, "marketing", "marketing_edit_campaigns") &&
                !checkMockPermission(uid, "marketing", "marketing_manage_budgets"))
            ) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تعديل نتائج الحملة" } };
            }
          }
          if (tableName === "marketing_message_drafts") {
            const uid = getActiveMockSession()?.user?.id || "";
            if (
              !uid ||
              (!checkMockPermission(uid, "marketing", "marketing_manage_creatives") &&
                !checkMockPermission(uid, "marketing", "marketing_edit_campaigns") &&
                !checkMockPermission(uid, "marketing", "marketing_create_campaigns") &&
                !checkMockPermission(uid, "marketing", "marketing_manage_leads"))
            ) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تعديل مسودات الرسائل" } };
            }
          }
          rows[i] = nextRow;
          updated.push(rows[i]);
          if (tableName === "bookings") {
            updatedBookingPairs.push({ prev: prevSnapshot, next: nextRow });
          }
          if (tableName === "bookings" && nextRow.status === "cancelled" && prevStatus !== "cancelled") {
            newlyCancelledBookings.push(nextRow);
          }
        }
      }
      if (tableName === "profiles") syncProfilesToMockAuth(updated);
      if (tableName === "bookings") {
        for (const pair of updatedBookingPairs) {
          syncBookingToMockPatientBilling(pair.next);
          syncBookingUpdateToMockQueue(pair.prev, pair.next);
        }
        for (const row of newlyCancelledBookings) pushMockBookingCancelledNotice(row);
      }
      if (tableName === "patients") {
        for (const row of updated) syncPatientUpdateToMockQueue(row);
      }
      if (tableName === "payments") {
        for (const row of updated) syncPaidPaymentToMockBillingAndAccounting(row);
      }
      if (updated.length > 0) {
        persistMockTables();
        for (const row of updated) {
          emitMockRealtime(tableName, "UPDATE", row, {});
        }
      }
      if (singleMode) return { data: updated[0] ?? null, error: null };
      return { data: updated, error: null };
    }

    if (op === "delete") {
      const kept: Row[] = [];
      const removed: Row[] = [];
      for (const r of rows) {
        if (filters.every((fn) => fn(r))) {
          if (tableName === "clinic_locations") {
            const uid = getActiveMockSession()?.user?.id || "";
            if (!uid || !checkMockPermission(uid, "settings", "manage_settings")) {
              return { data: null, error: { code: "42501", message: "permission denied: manage_settings required" } };
            }
            if (tables.bookings.some((b) => b.location_id === r.id)) {
              return { data: null, error: { code: "P0001", message: "LOCATION_HAS_BOOKINGS" } };
            }
          }
          if (tableName === "emr_diagnoses_catalog" && tables.emr_encounter_diagnoses.some((d) => d.diagnosis_catalog_id === r.id)) {
            return { data: null, error: { code: "23503", message: "Cannot delete diagnosis catalog entry referenced by patient records; deactivate instead." } };
          }
          if (tableName === "emr_investigations_catalog" && tables.emr_investigations.some((v) => v.catalog_id === r.id)) {
            return { data: null, error: { code: "23503", message: "Cannot delete investigation catalog entry referenced by patient records; deactivate instead." } };
          }
          if (tableName === "emr_medications_catalog" && tables.emr_prescription_items.some((m) => m.medication_catalog_id === r.id)) {
            return { data: null, error: { code: "23503", message: "Cannot delete medication catalog entry referenced by prescriptions; deactivate instead." } };
          }
          if (tableName === "emr_procedures_catalog" && tables.emr_encounter_procedures.some((p) => p.procedure_catalog_id === r.id)) {
            return { data: null, error: { code: "23503", message: "Cannot delete procedure catalog entry referenced by patient records; deactivate instead." } };
          }
          if (tableName === "emr_prescriptions" && r.status === "issued") {
            return { data: null, error: { code: "P0001", message: "Issued prescriptions cannot be deleted." } };
          }
          if (tableName === "emr_prescription_items") {
            const parentRx = tables.emr_prescriptions.find((rx) => rx.id === r.prescription_id);
            if (parentRx?.status === "issued") {
              return { data: null, error: { code: "P0001", message: "Issued prescriptions cannot be silently modified or deleted; create a new prescription instead." } };
            }
          }
          if (tableName === "patient_queue_journey_events" || tableName === "patient_queue_entries") {
            return { data: null, error: { code: "42501", message: "حذف سجلات انتظار المرضى أو الرحلة غير مسموح حفاظاً على سلامة التوثيق" } };
          }
          if (tableName === "marketing_audit_logs") {
            return { data: null, error: { code: "P0001", message: "سجل التدقيق التسويقي غير قابل للتعديل أو الحذف" } };
          }
          if (tableName === "marketing_campaigns" || tableName === "marketing_leads") {
            const uid = getActiveMockSession()?.user?.id || "";
            if (!uid || !checkMockPermission(uid, "marketing", "marketing_delete_archive_campaigns")) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية الحذف في قسم التسويق" } };
            }
          }
          if (tableName === "marketing_creatives") {
            const uid = getActiveMockSession()?.user?.id || "";
            if (!uid || !checkMockPermission(uid, "marketing", "marketing_manage_creatives")) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية حذف المحتوى الإعلاني" } };
            }
          }
          if (tableName === "marketing_campaign_channels") {
            const uid = getActiveMockSession()?.user?.id || "";
            if (
              !uid ||
              (!checkMockPermission(uid, "marketing", "marketing_create_campaigns") &&
                !checkMockPermission(uid, "marketing", "marketing_edit_campaigns") &&
                !checkMockPermission(uid, "marketing", "marketing_manage_budgets"))
            ) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تعديل قنوات الحملة" } };
            }
          }
          if (tableName === "marketing_message_drafts") {
            const uid = getActiveMockSession()?.user?.id || "";
            if (
              !uid ||
              (!checkMockPermission(uid, "marketing", "marketing_manage_creatives") &&
                !checkMockPermission(uid, "marketing", "marketing_edit_campaigns") &&
                !checkMockPermission(uid, "marketing", "marketing_delete_archive_campaigns"))
            ) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية حذف مسودات الرسائل" } };
            }
          }
          removed.push(r);
        } else {
          kept.push(r);
        }
      }
      tables[tableName] = kept;
      if (removed.length > 0) {
        persistMockTables();
        for (const row of removed) {
          emitMockRealtime(tableName, "DELETE", {}, row);
        }
      }
      if (singleMode) return { data: removed[0] ?? null, error: null };
      return { data: removed, error: null };
    }

    return { data: null, error: null };
  };

  const builder = {
    select(_cols?: string, opts?: { count?: "exact"; head?: boolean }) {
      if (op === "select") {
        if (opts?.count) wantCount = true;
        if (opts?.head) headOnly = true;
      }
      return builder;
    },
    insert(data: Row | Row[]) {
      op = "insert";
      payload = data;
      return builder;
    },
    update(data: Row) {
      op = "update";
      payload = data;
      return builder;
    },
    upsert(data: Row | Row[]) {
      op = "upsert";
      payload = data;
      return builder;
    },
    delete() {
      op = "delete";
      return builder;
    },
    eq(col: string, val: unknown) {
      filters.push((r) => r[col] === val);
      return builder;
    },
    neq(col: string, val: unknown) {
      filters.push((r) => r[col] !== val);
      return builder;
    },
    gt(col: string, val: unknown) {
      filters.push((r) => compareValues(r[col], val) > 0);
      return builder;
    },
    gte(col: string, val: unknown) {
      filters.push((r) => compareValues(r[col], val) >= 0);
      return builder;
    },
    lt(col: string, val: unknown) {
      filters.push((r) => compareValues(r[col], val) < 0);
      return builder;
    },
    lte(col: string, val: unknown) {
      filters.push((r) => compareValues(r[col], val) <= 0);
      return builder;
    },
    in(col: string, vals: unknown[]) {
      filters.push((r) => vals.includes(r[col]));
      return builder;
    },
    is(col: string, val: unknown) {
      filters.push((r) => r[col] === val);
      return builder;
    },
    or(expr: string) {
      const clauses = String(expr || "")
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
      filters.push((r) =>
        clauses.some((clause) => {
          const firstDot = clause.indexOf(".");
          const secondDot = clause.indexOf(".", firstDot + 1);
          if (firstDot <= 0 || secondDot <= firstDot) return false;
          const col = clause.slice(0, firstDot);
          const operator = clause.slice(firstDot + 1, secondDot);
          const val = clause.slice(secondDot + 1);
          if (operator === "eq") return String(r[col] ?? "") === val;
          return false;
        }),
      );
      return builder;
    },
    order(col: string, opts?: { ascending?: boolean }) {
      orderBys.push({ col, ascending: opts?.ascending !== false });
      return builder;
    },
    limit(n: number) {
      limitVal = n;
      return builder;
    },
    single() {
      singleMode = "single";
      return builder;
    },
    maybeSingle() {
      singleMode = "maybeSingle";
      return builder;
    },
    then<TResult1 = QueryResult, TResult2 = never>(
      onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) {
      return execute().then(onfulfilled, onrejected);
    },
  };

  return builder;
}

type MockAuthUser = {
  id: string;
  email: string;
  password: string;
  name: string;
  username: string;
  login_username: string;
  role: "admin" | "staff";
  permissions?: string[];
  is_active?: boolean;
};

const MOCK_AUTH_STORAGE_KEY = "barada_mock_auth_v1";

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function createMockJwt(user: MockAuthUser): string {
  const header = toBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = toBase64Url(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      user_role: user.role,
      role: "authenticated",
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7,
    }),
  );
  return `${header}.${payload}.mock-signature`;
}

function toSupabaseUser(u: MockAuthUser) {
  return {
    id: u.id,
    aud: "authenticated",
    role: "authenticated",
    email: u.email,
    email_confirmed_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { name: u.name },
  };
}

function buildMockSession(u: MockAuthUser) {
  return {
    access_token: createMockJwt(u),
    token_type: "bearer",
    expires_in: 60 * 60 * 24 * 7,
    expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7,
    refresh_token: `mock-refresh-${u.id}`,
    user: toSupabaseUser(u),
  };
}

const mockAuthUsers: MockAuthUser[] = [];
let mockSessionUserId: string | null = null;
let mockAuthHydrated = false;
const authListeners = new Set<(event: string, session: ReturnType<typeof buildMockSession> | null) => void>();

function syncProfilesToMockAuth(profileRows: Row[]) {
  let changed = false;
  for (const row of profileRows) {
    const uid = typeof row.user_id === "string" ? row.user_id : "";
    if (!uid) continue;
    const authUser = mockAuthUsers.find((u) => u.id === uid);
    if (!authUser) continue;
    if (Array.isArray(row.permissions)) {
      authUser.permissions = row.permissions as string[];
      changed = true;
    }
    if (typeof row.is_active === "boolean") {
      authUser.is_active = row.is_active;
      changed = true;
    }
    if (typeof row.name === "string") {
      authUser.name = row.name;
      changed = true;
    }
  }
  if (changed) persistMockAuth();
}

function syncUserToTables(u: MockAuthUser) {
  let modified = false;
  if (!tables.profiles.some((p) => p.user_id === u.id)) {
    tables.profiles.push({
      id: u.id,
      user_id: u.id,
      name: u.name,
      username: u.username,
      login_username: u.login_username,
      permissions: Array.isArray(u.permissions) ? u.permissions : [],
      is_active: u.is_active !== false,
      created_at: new Date().toISOString(),
    });
    modified = true;
  }
  if (!tables.user_roles.some((r) => r.user_id === u.id)) {
    tables.user_roles.push({
      id: crypto.randomUUID(),
      user_id: u.id,
      role: u.role,
      created_at: new Date().toISOString(),
    });
    modified = true;
  }
  if (modified) persistMockTables();
}

function hydrateMockAuth() {
  if (mockAuthHydrated) return;
  mockAuthHydrated = true;
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(MOCK_AUTH_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { users?: MockAuthUser[]; sessionUserId?: string | null };
    if (Array.isArray(parsed.users)) {
      for (const u of parsed.users) {
        if (u && typeof u.id === "string" && typeof u.email === "string") {
          mockAuthUsers.push(u);
          syncUserToTables(u);
        }
      }
    }
    if (typeof parsed.sessionUserId === "string") {
      mockSessionUserId = parsed.sessionUserId;
    }
  } catch {
    // ignore corrupted local storage
  }
}

function persistMockAuth() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      MOCK_AUTH_STORAGE_KEY,
      JSON.stringify({ users: mockAuthUsers, sessionUserId: mockSessionUserId }),
    );
  } catch {
    // ignore storage quota errors
  }
}

function getActiveMockSession() {
  hydrateMockAuth();
  if (!mockSessionUserId) return null;
  const user = mockAuthUsers.find((u) => u.id === mockSessionUserId);
  if (!user) return null;
  const profile = tables.profiles.find((p) => p.user_id === user.id);
  if (profile && profile.is_active === false) return null;
  return buildMockSession(user);
}

function notifyAuthListeners(event: string, session: ReturnType<typeof buildMockSession> | null) {
  for (const cb of authListeners) {
    try {
      cb(event, session);
    } catch {
      // ignore listener errors
    }
  }
}

export function createMockSupabaseClient(): SupabaseClient<Database> {
  hydrateMockAuth();

  const channelMock = () => {
    const channelListeners: MockRealtimeListener[] = [];
    const ch = {
      on(
        _eventType: string,
        filterOrCb: { table?: string; event?: string } | ((payload: unknown) => void),
        maybeCb?: (payload: unknown) => void,
      ) {
        const cb = typeof filterOrCb === "function" ? filterOrCb : maybeCb;
        const filter = typeof filterOrCb === "object" && filterOrCb ? filterOrCb : {};
        if (cb) {
          const entry: MockRealtimeListener = {
            table: filter.table,
            event: filter.event,
            callback: cb as MockRealtimeListener["callback"],
          };
          channelListeners.push(entry);
          mockRealtimeListeners.add(entry);
        }
        return ch;
      },
      subscribe(cb?: (status: string) => void) {
        if (cb) setTimeout(() => cb("SUBSCRIBED"), 0);
        return ch;
      },
      unsubscribe() {
        for (const l of channelListeners) {
          mockRealtimeListeners.delete(l);
        }
        return Promise.resolve("ok");
      },
    };
    return ch;
  };

  const client = {
    from: (table: string) => makeQueryBuilder(table),
    rpc: async (fn: string, params: Record<string, unknown> = {}) => {
      hydrateMockAuth();
      switch (fn) {
        case "get_payment_methods": {
          const latestSettings = [...tables.app_settings].sort((a, b) =>
            String(b.updated_at || "").localeCompare(String(a.updated_at || "")),
          )[0];
          const savedMethods = Array.isArray(latestSettings?.payment_methods)
            ? latestSettings.payment_methods
            : null;
          return {
            data:
              savedMethods && savedMethods.length > 0
                ? cloneMockValue(savedMethods)
                : [
                    { id: "cash", type: "cash", label: "الدفع نقداً في المركز", detail: "" },
                    { id: "1", type: "instapay", label: "حساب المؤسسة", detail: "barada@instapay" },
                    { id: "2", type: "wallet", label: "فودافون كاش", detail: "01000000000" },
                  ],
            error: null,
          };
        }
        case "paymob_is_enabled":
          return { data: false, error: null };
        case "get_doctor_hour_load": {
          const counts: Record<string, number> = {};
          for (const b of tables.bookings) {
            if (
              b.doctor_name === params._doctor_name &&
              b.date === params._date &&
              b.status !== "cancelled"
            ) {
              const parts = String(b.time || "").trim().split(":");
              const hourPart = parts[0] || "";
              const periodPart = (String(b.time || "").trim().split(" ")[1] || "").trim();
              const key = `${hourPart} ${periodPart}`.trim();
              counts[key] = (counts[key] || 0) + 1;
            }
          }
          return {
            data: Object.entries(counts).map(([hour_key, booked]) => ({ hour_key, booked })),
            error: null,
          };
        }
        case "get_booking_slot_availability": {
          const matched = tables.bookings.filter(
            (b) =>
              b.status === "confirmed" &&
              b.date === params._date &&
              (b.doctor_name === params._doctor_name ||
                (params._location_id && b.location_id === params._location_id && b.doctor_name === params._doctor_name)),
          );
          const hourCounts: Record<string, number> = {};
          const slotCounts: Record<string, { hour_key: string; slot_booked: number }> = {};
          for (const b of matched) {
            const slotTime = String(b.time || "").trim();
            const hourPart = slotTime.split(":")[0] || "";
            const periodPart = slotTime.split(" ")[1] || "";
            const hourKey = `${hourPart} ${periodPart}`.trim();
            hourCounts[hourKey] = (hourCounts[hourKey] || 0) + 1;
            if (!slotCounts[slotTime]) {
              slotCounts[slotTime] = { hour_key: hourKey, slot_booked: 0 };
            }
            slotCounts[slotTime].slot_booked += 1;
          }
          return {
            data: Object.entries(slotCounts).map(([slot_time, info]) => ({
              slot_time,
              hour_key: info.hour_key,
              slot_booked: info.slot_booked,
              hour_booked: hourCounts[info.hour_key] || info.slot_booked,
            })),
            error: null,
          };
        }
        case "cancel_patient_booking": {
          const target = tables.bookings.find(
            (b) => b.id === params._booking_id && b.cancellation_token === params._token,
          );
          if (!target) return { data: false, error: null };
          const prevSnapshot = { ...target };
          const wasCancelled = target.status === "cancelled";
          target.status = "cancelled";
          target.updated_at = new Date().toISOString();
          syncBookingToMockPatientBilling(target);
          syncBookingUpdateToMockQueue(prevSnapshot, target);
          if (!wasCancelled) {
            pushMockBookingCancelledNotice(target);
          }
          emitMockRealtime("bookings", "UPDATE", target, prevSnapshot);
          persistMockTables();
          return { data: true, error: null };
        }
        case "reschedule_patient_booking": {
          const targetIdx = tables.bookings.findIndex(
            (b) =>
              b.id === params._booking_id &&
              b.cancellation_token === params._token &&
              b.status === "confirmed",
          );
          if (targetIdx < 0) return { data: false, error: null };
          const prevRow = { ...tables.bookings[targetIdx] };
          const p = (params._payload && typeof params._payload === "object"
            ? params._payload
            : {}) as Record<string, unknown>;
          const nextRow: Row = {
            ...prevRow,
            patient_name: p.patient_name ?? prevRow.patient_name,
            phone: p.phone ?? prevRow.phone,
            phone2: "phone2" in p ? (p.phone2 ?? null) : prevRow.phone2,
            patient_email: "patient_email" in p ? (p.patient_email ?? null) : prevRow.patient_email,
            address: "address" in p ? (p.address ?? null) : prevRow.address,
            age: "age" in p ? (p.age ?? null) : prevRow.age,
            governorate: "governorate" in p ? (p.governorate ?? null) : prevRow.governorate,
            center: "center" in p ? (p.center ?? null) : prevRow.center,
            notes: "notes" in p ? (p.notes ?? null) : prevRow.notes,
            booking_type: p.booking_type ?? prevRow.booking_type,
            doctor_id: "doctor_id" in p ? (p.doctor_id ?? null) : prevRow.doctor_id,
            doctor_name: p.doctor_name ?? prevRow.doctor_name,
            service: p.service ?? prevRow.service,
            date: p.date ?? prevRow.date,
            time: p.time ?? prevRow.time,
            contracting_company_id:
              "contracting_company_id" in p
                ? (p.contracting_company_id ?? null)
                : prevRow.contracting_company_id,
            contracting_docs:
              "contracting_docs" in p ? (p.contracting_docs ?? null) : prevRow.contracting_docs,
            payment_method: "payment_method" in p ? (p.payment_method ?? null) : prevRow.payment_method,
            location_id: "location_id" in p ? (p.location_id ?? null) : prevRow.location_id,
            location_name: "location_name" in p ? (p.location_name ?? null) : prevRow.location_name,
            location_address:
              "location_address" in p ? (p.location_address ?? null) : prevRow.location_address,
            location_governorate:
              "location_governorate" in p
                ? (p.location_governorate ?? null)
                : prevRow.location_governorate,
            location_city: "location_city" in p ? (p.location_city ?? null) : prevRow.location_city,
            updated_at: new Date().toISOString(),
          };
          const validationErr = populateAndValidateMockBookingSchedule(nextRow, prevRow.id);
          if (validationErr) {
            return { data: false, error: validationErr };
          }
          tables.bookings[targetIdx] = nextRow;
          syncBookingToMockPatientBilling(nextRow);
          syncBookingUpdateToMockQueue(prevRow, nextRow);
          emitMockRealtime("bookings", "UPDATE", nextRow, prevRow);
          persistMockTables();
          return { data: true, error: null };
        }
        case "instapay_amount_due": {
          return {
            data: computeMockBookingExpectedAmount(
              String(params._service || ""),
              params._doctor_id,
              String(params._doctor_name || ""),
            ),
            error: null,
          };
        }
        case "submit_instapay_payment": {
          const ref = "BR-" + Math.random().toString(36).slice(2, 10).toUpperCase();
          const bookingId = String(params._booking_id || "");
          const bookingRow = tables.bookings.find((b) => b.id === bookingId);
          const amountDue = bookingRow
            ? computeMockBookingExpectedAmount(
                String(bookingRow.service || ""),
                bookingRow.doctor_id,
                String(bookingRow.doctor_name || ""),
              )
            : 350;
          if (bookingId) {
            const subRow: Row = {
              id: crypto.randomUUID(),
              booking_id: bookingId,
              booking_ref: ref,
              transaction_ref: String(params._transaction_ref || ""),
              declared_amount: params._declared_amount ?? null,
              amount_due: amountDue,
              verified_amount: null,
              evidence_path: String(params._evidence_path || ""),
              status: "PENDING_REVIEW",
              reason: null,
              reviewed_by_name: null,
              reviewed_at: null,
              created_at: new Date().toISOString(),
            };
            tables.instapay_submissions.push(subRow);
            emitMockRealtime("instapay_submissions", "INSERT", subRow, {});
            persistMockTables();
          }
          return { data: [{ booking_ref: ref, amount_due: amountDue }], error: null };
        }
        case "get_instapay_status":
        case "get_paymob_status":
          return { data: [], error: null };
        case "can_review_instapay": {
          const uid = String(params._uid || getActiveMockSession()?.user?.id || "");
          if (!uid) return { data: false, error: null };
          const isAdminRole = tables.user_roles.some(
            (r) => r.user_id === uid && r.role === "admin",
          );
          if (isAdminRole) return { data: true, error: null };
          const profile = tables.profiles.find((p) => p.user_id === uid);
          const perms = Array.isArray(profile?.permissions)
            ? (profile.permissions as string[])
            : [];
          const allowed =
            profile?.is_active !== false &&
            tables.user_roles.some((r) => r.user_id === uid) &&
            (perms.includes("review_instapay") || perms.includes("manage_payments"));
          return { data: allowed, error: null };
        }
        case "review_instapay_payment": {
          const session = getActiveMockSession();
          const uid = session?.user?.id || "";
          const isAdminRole = tables.user_roles.some(
            (r) => r.user_id === uid && r.role === "admin",
          );
          const profile = tables.profiles.find((p) => p.user_id === uid);
          const perms = Array.isArray(profile?.permissions)
            ? (profile.permissions as string[])
            : [];
          const canReview =
            Boolean(uid) &&
            (isAdminRole ||
              (profile?.is_active !== false &&
                tables.user_roles.some((r) => r.user_id === uid) &&
                (perms.includes("review_instapay") || perms.includes("manage_payments"))));
          if (!canReview) {
            return { data: null, error: { message: "not authorized" } };
          }
          const sub = tables.instapay_submissions.find((s) => s.id === params._submission_id);
          if (!sub) return { data: null, error: { message: "not found" } };
          if (sub.status === "PAID" || sub.status === "REJECTED") {
            return { data: null, error: { message: "already finalized" } };
          }
          const action = String(params._action || "");
          const verifiedAmount =
            params._verified_amount !== null && params._verified_amount !== undefined
              ? Number(params._verified_amount)
              : null;
          let reason = typeof params._reason === "string" ? params._reason.trim() : "";
          const actorName = String(profile?.name || session?.user?.email || "staff");
          const prevStatus = String(sub.status || "PENDING_REVIEW");
          let nextStatus = prevStatus;
          let eventType = "PAYMENT_FLAGGED";

          if (action === "approve") {
            if (verifiedAmount === null || Number.isNaN(verifiedAmount)) {
              return { data: null, error: { message: "verified amount required" } };
            }
            if (verifiedAmount !== Number(sub.amount_due)) {
              nextStatus = "MISMATCH";
              eventType = "PAYMENT_FLAGGED";
              if (!reason) {
                reason = `المبلغ المستلم ${verifiedAmount} لا يطابق المستحق ${sub.amount_due}`;
              }
            } else {
              const bookingRow = tables.bookings.find((b) => b.id === sub.booking_id);
              const paymentId = crypto.randomUUID();
              const payRow: Row = {
                id: paymentId,
                patient_name: String(bookingRow?.patient_name || "مريض"),
                patient_phone: bookingRow?.phone ? String(bookingRow.phone) : null,
                amount: verifiedAmount,
                transaction_id: String(sub.transaction_ref || "").trim(),
                payment_type: "instapay",
                payment_type_detail: "InstaPay",
                status: "paid",
                booking_id: String(sub.booking_id || ""),
                matched_at: new Date().toISOString(),
                confirmed_by_staff_id: uid || null,
                confirmed_by_staff_name: actorName,
                notes: `اعتماد يدوي ${sub.booking_ref}`,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              };
              tables.payments.push(payRow);
              emitMockRealtime("payments", "INSERT", payRow, {});
              if (bookingRow) {
                bookingRow.payment_status = "paid";
                bookingRow.updated_at = new Date().toISOString();
                emitMockRealtime("bookings", "UPDATE", bookingRow, {});
              }
              syncPaidPaymentToMockBillingAndAccounting(payRow);
              sub.payment_id = paymentId;
              nextStatus = "PAID";
              eventType = "PAYMENT_APPROVED";
            }
          } else if (action === "reject") {
            if (!reason) return { data: null, error: { message: "reason required" } };
            nextStatus = "REJECTED";
            eventType = "PAYMENT_REJECTED";
          } else if (action === "investigate") {
            nextStatus = "REVIEW_REQUIRED";
            eventType = "PAYMENT_FLAGGED";
          } else {
            return { data: null, error: { message: "invalid action" } };
          }

          sub.status = nextStatus;
          if (verifiedAmount !== null) sub.verified_amount = verifiedAmount;
          sub.reason = reason || null;
          sub.reviewed_by = uid;
          sub.reviewed_by_name = actorName;
          sub.reviewed_at = new Date().toISOString();
          sub.updated_at = new Date().toISOString();
          emitMockRealtime("instapay_submissions", "UPDATE", sub, {});

          tables.instapay_audit_events.push({
            id: crypto.randomUUID(),
            submission_id: sub.id,
            booking_ref: sub.booking_ref,
            event_type: eventType,
            actor_id: uid,
            actor_name: actorName,
            previous_status: prevStatus,
            new_status: nextStatus,
            reason: reason || null,
            created_at: new Date().toISOString(),
          });
          persistMockTables();
          return { data: nextStatus, error: null };
        }
        case "delete_instapay_submission": {
          const session = getActiveMockSession();
          const uid = session?.user?.id || "";
          const isAdminRole = tables.user_roles.some(
            (r) => r.user_id === uid && r.role === "admin",
          );
          if (!isAdminRole) return { data: null, error: { message: "not allowed" } };
          const idx = tables.instapay_submissions.findIndex(
            (s) => s.id === params._submission_id,
          );
          if (idx < 0) return { data: null, error: { message: "not found" } };
          const [removed] = tables.instapay_submissions.splice(idx, 1);
          tables.instapay_audit_events = tables.instapay_audit_events.filter(
            (e) => e.submission_id !== params._submission_id,
          );
          if (removed) emitMockRealtime("instapay_submissions", "DELETE", {}, removed);
          persistMockTables();
          return { data: removed?.evidence_path || null, error: null };
        }
        case "delete_payment_record": {
          const session = getActiveMockSession();
          const uid = session?.user?.id || "";
          const isAdminRole = tables.user_roles.some(
            (r) => r.user_id === uid && r.role === "admin",
          );
          if (!isAdminRole) return { data: null, error: { message: "not allowed" } };
          const pid = String(params._payment_id || "");
          const idx = tables.payments.findIndex((p) => p.id === pid);
          if (idx < 0) return { data: false, error: null };
          const removedPayment = tables.payments[idx];
          const bookingId = removedPayment?.booking_id ? String(removedPayment.booking_id) : "";

          for (const sub of tables.instapay_submissions) {
            if (sub.payment_id === pid) sub.payment_id = null;
          }
          for (const pm of tables.paymob_payments) {
            if (pm.payment_id === pid) pm.payment_id = null;
          }

          const linkedRevIds = new Set(
            tables.accounting_revenues
              .filter((r) => r.source_table === "payments" && r.source_id === pid)
              .map((r) => String(r.id)),
          );
          tables.accounting_account_transactions = tables.accounting_account_transactions.filter(
            (t) => !(t.reference_table === "accounting_revenues" && linkedRevIds.has(String(t.reference_id))),
          );
          tables.accounting_revenues = tables.accounting_revenues.filter(
            (r) => !(r.source_table === "payments" && r.source_id === pid),
          );
          tables.patient_billing_transactions = tables.patient_billing_transactions.filter(
            (t) => t.payment_id !== pid,
          );
          tables.payment_notifications = tables.payment_notifications.filter(
            (n) => n.payment_id !== pid,
          );
          tables.payments.splice(idx, 1);

          if (isUuidLike(bookingId)) {
            if (tables.patient_billing_records.some((r) => r.booking_id === bookingId)) {
              recalculateMockBillingRecord(bookingId);
            } else if (!tables.payments.some((p) => p.booking_id === bookingId && p.status === "paid")) {
              const bk = tables.bookings.find((b) => b.id === bookingId);
              if (bk && bk.payment_status === "paid") {
                bk.payment_status = "pending";
                bk.updated_at = new Date().toISOString();
              }
            }
          }
          if (removedPayment) {
            emitMockRealtime("payments", "DELETE", {}, removedPayment);
          }
          persistMockTables();
          return { data: true, error: null };
        }
        case "has_role":
          return {
            data: tables.user_roles.some(
              (r) => r.user_id === params._user_id && r.role === params._role,
            ),
            error: null,
          };
        case "is_staff_or_admin":
          return {
            data: tables.user_roles.some((r) => r.user_id === params._user_id),
            error: null,
          };
        case "has_patient_permission":
          return {
            data: checkMockPermission(String(params._uid || ""), "patient", String(params._perm || "")),
            error: null,
          };
        case "has_staff_booking_permission":
          return {
            data: checkMockPermission(String(params._uid || ""), "staff_booking", String(params._perm || "")),
            error: null,
          };
        case "has_accounting_permission":
          return {
            data: checkMockPermission(String(params._uid || ""), "accounting", String(params._perm || "")),
            error: null,
          };
        case "has_patient_billing_permission":
          return {
            data: checkMockPermission(String(params._uid || ""), "patient_billing", String(params._perm || "")),
            error: null,
          };
        case "sync_all_patient_billing_records": {
          let count = 0;
          for (const b of tables.bookings) {
            syncBookingToMockPatientBilling(b);
            count++;
          }
          for (const p of tables.payments) {
            syncPaidPaymentToMockBillingAndAccounting(p);
          }
          for (const b of tables.bookings) {
            recalculateMockBillingRecord(String(b.id));
          }
          persistMockTables();
          return { data: count, error: null };
        }
        case "apply_patient_billing_discount": {
          const session = getActiveMockSession();
          const uid = session?.user?.id || "";
          if (uid && !checkMockPermission(uid, "patient_billing", "patient_accounts_edit")) {
            return { data: null, error: { code: "42501", message: "permission denied: patient_accounts_edit required" } };
          }
          const bookingId = String(params._booking_id || "");
          const bill = tables.patient_billing_records.find((r) => r.booking_id === bookingId);
          if (!bill) return { data: null, error: { code: "P0002", message: "billing record not found" } };
          const discount = Math.max(Number(params._discount || 0), 0);
          if (discount > Number(bill.original_price || 0)) {
            return { data: null, error: { code: "22023", message: "discount cannot exceed original price" } };
          }
          bill.discount_amount = Math.round(discount * 100) / 100;
          bill.discount_reason = String(params._reason || "").trim() || null;
          const updated = recalculateMockBillingRecord(bookingId);
          const profile = tables.profiles.find((pr) => pr.user_id === uid);
          tables.clinic_audit_logs.push({
            id: crypto.randomUUID(),
            actor_user_id: uid || null,
            actor_name: String(profile?.name || session?.user?.email || "موظف معتمد"),
            module: "accounting",
            action: "PATIENT_BILLING_DISCOUNT_UPDATED",
            entity_type: "patient_billing_record",
            entity_id: String(bill.id),
            summary: `تعديل خصم حجز المريض ${bill.patient_name} إلى ${bill.discount_amount} ج.م`,
            reason: bill.discount_reason,
            created_at: new Date().toISOString(),
          });
          persistMockTables();
          return { data: updated, error: null };
        }
        case "update_emr_prescription": {
          const uid = getActiveMockSession()?.user?.id || "";
          const isAdmin = Boolean(uid && tables.user_roles.some((r) => r.user_id === uid && r.role === "admin"));
          if (uid && !isAdmin && !checkMockPermission(uid, "emr", "emr_manage_prescriptions")) {
            return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تعديل الروشتات الطبية" } };
          }
          const rxId = String(params._prescription_id || "").trim();
          const rxIdx = tables.emr_prescriptions.findIndex((r) => String(r.id) === rxId);
          if (rxIdx < 0) {
            return { data: null, error: { code: "P0002", message: "الروشتة غير موجودة" } };
          }
          const itemsInput = Array.isArray(params._items) ? (params._items as Record<string, unknown>[]) : [];
          if (itemsInput.length === 0) {
            return { data: null, error: { code: "22023", message: "يجب أن تحتوي الروشتة على صنف دوائي واحد على الأقل" } };
          }
          const existing = tables.emr_prescriptions[rxIdx];
          const prevItemsCount = tables.emr_prescription_items.filter((it) => String(it.prescription_id) === rxId).length;
          const nextStatus = String(params._status || existing.status || "issued");
          if (!["draft", "issued", "cancelled"].includes(nextStatus)) {
            return { data: null, error: { code: "22023", message: "حالة الروشتة غير صالحة" } };
          }
          const nextReviewed =
            params._doctor_reviewed !== undefined && params._doctor_reviewed !== null
              ? Boolean(params._doctor_reviewed)
              : Boolean(existing.doctor_reviewed);
          const nextNumber =
            nextStatus === "issued" && String(existing.prescription_number || "").startsWith("DRF-")
              ? String(existing.prescription_number).replace(/^DRF-/, "RX-")
              : String(existing.prescription_number || "");
          const nowIso = new Date().toISOString();
          const actorName = String(params._actor_name || "طبيب / موظف").trim().slice(0, 160) || "طبيب / موظف";
          const nextIssuedAt =
            existing.status !== "issued" && nextStatus === "issued"
              ? nowIso
              : String(existing.issued_at || nowIso);

          const updatedRx: Row = {
            ...existing,
            doctor_name: String(params._doctor_name || existing.doctor_name || actorName),
            doctor_reviewed: nextReviewed,
            status: nextStatus,
            prescription_number: nextNumber,
            allergy_warnings_acknowledged: Array.isArray(params._allergy_warnings_acknowledged)
              ? params._allergy_warnings_acknowledged
              : existing.allergy_warnings_acknowledged || [],
            notes: params._notes !== undefined ? (params._notes ? String(params._notes).trim() || null : null) : existing.notes,
            issued_at: nextIssuedAt,
          };
          tables.emr_prescriptions[rxIdx] = updatedRx;

          tables.emr_prescription_items = tables.emr_prescription_items.filter(
            (it) => String(it.prescription_id) !== rxId,
          );
          const insertedItems: Row[] = itemsInput.map((it) => ({
            id: crypto.randomUUID(),
            prescription_id: rxId,
            medication_catalog_id: it.medication_catalog_id ? String(it.medication_catalog_id) : null,
            medication_name: String(it.medication_name || "").trim(),
            generic_name: it.generic_name ? String(it.generic_name).trim() || null : null,
            concentration: it.concentration ? String(it.concentration).trim() || null : null,
            dosage_form: it.dosage_form ? String(it.dosage_form).trim() || null : null,
            eye_route: String(it.eye_route || "OU"),
            dosage: String(it.dosage || "").trim(),
            frequency: String(it.frequency || "").trim(),
            duration: String(it.duration || "").trim(),
            quantity: it.quantity ? String(it.quantity).trim() || null : null,
            start_date: it.start_date ? String(it.start_date) : null,
            end_date: it.end_date ? String(it.end_date) : null,
            tapering_schedule: it.tapering_schedule ? String(it.tapering_schedule).trim() || null : null,
            instructions: it.instructions ? String(it.instructions).trim() || null : null,
            physician_notes: it.physician_notes ? String(it.physician_notes).trim() || null : null,
            allergy_alert: Boolean(it.allergy_alert),
            allergy_match_text: it.allergy_match_text ? String(it.allergy_match_text) : null,
          }));
          tables.emr_prescription_items.push(...insertedItems);

          tables.emr_audit_logs.push({
            id: crypto.randomUUID(),
            patient_id: existing.patient_id,
            medical_record_id: existing.medical_record_id,
            encounter_id: existing.encounter_id,
            actor_user_id: uid || null,
            actor_name: actorName,
            action_type: "PRESCRIPTION_UPDATED",
            entity_type: "emr_prescription",
            entity_id: rxId,
            reason: null,
            previous_values: {
              prescriptionNumber: existing.prescription_number,
              status: existing.status,
              itemsCount: prevItemsCount,
              notes: existing.notes ?? null,
            },
            new_values: {
              prescriptionNumber: updatedRx.prescription_number,
              status: updatedRx.status,
              itemsCount: insertedItems.length,
              notes: updatedRx.notes ?? null,
            },
            created_at: nowIso,
          });
          persistMockTables();
          return { data: { prescription: updatedRx, items: insertedItems }, error: null };
        }
        case "delete_emr_prescription": {
          const uid = getActiveMockSession()?.user?.id || "";
          const isAdmin = Boolean(uid && tables.user_roles.some((r) => r.user_id === uid && r.role === "admin"));
          if (uid && !isAdmin && !checkMockPermission(uid, "emr", "emr_manage_prescriptions")) {
            return { data: null, error: { code: "42501", message: "ليس لديك صلاحية حذف الروشتات الطبية" } };
          }
          const rxId = String(params._prescription_id || "").trim();
          const rxIdx = tables.emr_prescriptions.findIndex((r) => String(r.id) === rxId);
          if (rxIdx < 0) {
            return { data: null, error: { code: "P0002", message: "الروشتة غير موجودة أو تم حذفها مسبقاً" } };
          }
          const existing = tables.emr_prescriptions[rxIdx];
          const itemsCount = tables.emr_prescription_items.filter((it) => String(it.prescription_id) === rxId).length;
          const actorName = String(params._actor_name || "طبيب / موظف").trim().slice(0, 160) || "طبيب / موظف";
          const nowIso = new Date().toISOString();

          tables.emr_prescription_items = tables.emr_prescription_items.filter(
            (it) => String(it.prescription_id) !== rxId,
          );
          tables.emr_prescriptions = tables.emr_prescriptions.filter((r) => String(r.id) !== rxId);
          tables.emr_audit_logs.push({
            id: crypto.randomUUID(),
            patient_id: existing.patient_id,
            medical_record_id: existing.medical_record_id,
            encounter_id: existing.encounter_id,
            actor_user_id: uid || null,
            actor_name: actorName,
            action_type: "PRESCRIPTION_DELETED",
            entity_type: "emr_prescription",
            entity_id: rxId,
            reason: null,
            previous_values: {
              prescriptionNumber: existing.prescription_number,
              status: existing.status,
              itemsCount,
            },
            new_values: null,
            created_at: nowIso,
          });
          persistMockTables();
          return {
            data: {
              deleted: true,
              id: rxId,
              prescription_number: existing.prescription_number,
              status: existing.status,
            },
            error: null,
          };
        }
        case "confirm_patient_booking_payment": {
          const session = getActiveMockSession();
          const uid = session?.user?.id || "";
          const idem = String(params._idempotency_key || "").trim() || crypto.randomUUID();
          const existingTxn = tables.patient_billing_transactions.find((t) => t.idempotency_key === idem);
          if (existingTxn) return { data: existingTxn, error: null };

          const bookingId = String(params._booking_id || "");
          const bookingRow = tables.bookings.find((b) => b.id === bookingId);
          if (!bookingRow) return { data: null, error: { code: "P0002", message: "booking not found" } };
          const bill = syncBookingToMockPatientBilling(bookingRow);
          if (bill.booking_status === "cancelled") {
            return { data: null, error: { code: "22023", message: "cannot confirm payment for a cancelled booking" } };
          }

          const amount = Math.round(Number(params._amount || 0) * 100) / 100;
          if (!Number.isFinite(amount) || amount <= 0) {
            return { data: null, error: { code: "22023", message: "amount must be greater than zero" } };
          }
          const remaining = Number(bill.remaining_balance || 0);
          if (remaining > 0 && amount > remaining + 0.01) {
            return { data: null, error: { code: "22023", message: "payment amount exceeds remaining balance" } };
          }

          const isPartial =
            (Number(bill.final_amount_due || 0) > 0 && amount < remaining - 0.01) ||
            Number(bill.paid_amount || 0) > 0;

          if (uid) {
            const allowed = isPartial
              ? checkMockPermission(uid, "patient_billing", "payment_confirm_partial") ||
                checkMockPermission(uid, "patient_billing", "payment_confirm")
              : checkMockPermission(uid, "patient_billing", "payment_confirm");
            if (!allowed) {
              return {
                data: null,
                error: {
                  code: "42501",
                  message: `permission denied: ${isPartial ? "payment_confirm_partial" : "payment_confirm"} required`,
                },
              };
            }
          }

          const profile = tables.profiles.find((pr) => pr.user_id === uid);
          const actorName = String(profile?.name || session?.user?.email || "موظف معتمد");
          const method = String(params._payment_method || "cash");
          const accountId = params._account_id ? String(params._account_id) : null;
          const confirmedVia = String(params._confirmed_via || "payments_section");
          const notes = params._notes ? String(params._notes).trim() : null;
          const today = new Date().toISOString().slice(0, 10);
          const paymentId = crypto.randomUUID();
          const revId = crypto.randomUUID();
          const txRef =
            String(params._transaction_ref || "").trim() ||
            `PAY-${today.replace(/-/g, "")}-${paymentId.slice(0, 6).toUpperCase()}`;

          const enumType =
            method === "instapay"
              ? "instapay"
              : method === "wallet"
                ? "wallet"
                : method === "fawry"
                  ? "fawry"
                  : "other";
          const detailMap: Record<string, string> = {
            cash: "نقداً (خزينة)",
            bank_transfer: "تحويل بنكي",
            card: "بطاقة بنكية (POS)",
            paymob: "Paymob / بطاقة إلكترونية",
            instapay: "InstaPay",
            wallet: "محفظة إلكترونية",
          };

          const unifiedPayRow: Row = {
            id: paymentId,
            patient_name: bookingRow.patient_name,
            patient_phone: bookingRow.phone || null,
            amount,
            transaction_id: txRef,
            payment_type: enumType,
            payment_type_detail: detailMap[method] || "أخرى",
            status: "paid",
            booking_id: bookingId,
            matched_at: new Date().toISOString(),
            notes,
            account_id: accountId,
            confirmed_by_staff_id: uid || null,
            confirmed_by_staff_name: actorName,
            is_partial: isPartial,
            refunded_amount: 0,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          tables.payments.push(unifiedPayRow);
          emitMockRealtime("payments", "INSERT", unifiedPayRow, {});

          const docNum = `REV-${today.replace(/-/g, "")}-${revId.slice(0, 6).toUpperCase()}`;
          const revMethod = ["cash", "instapay", "wallet", "paymob", "bank_transfer", "card"].includes(method) ? method : "cash";
          tables.accounting_revenues.push({
            id: revId,
            doc_number: docNum,
            revenue_date: today,
            category_id: "acct-cat-rev-1",
            category_name: "الكشوفات",
            revenue_source: bookingRow.contracting_company_id ? "contracting" : "booking",
            description: `تحصيل حجز ${bookingRow.patient_name} - ${bookingRow.doctor_name} (${bookingRow.service})`,
            amount,
            payment_method: revMethod,
            account_id: accountId,
            patient_id: bill.patient_id || null,
            patient_name: bookingRow.patient_name,
            booking_id: bookingId,
            doctor_name: bookingRow.doctor_name,
            service_name: bookingRow.service,
            booking_source: bookingRow.booking_source || "website",
            contracting_company_id: bookingRow.contracting_company_id || null,
            responsible_staff_id: uid || null,
            responsible_staff_name: actorName,
            notes,
            attachments: [],
            status: "posted",
            source_table: "payments",
            source_id: paymentId,
            created_by: uid || null,
            created_by_name: actorName,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });

          if (accountId) {
            tables.accounting_account_transactions.push({
              id: crypto.randomUUID(),
              account_id: accountId,
              transaction_date: today,
              direction: "in",
              entry_type: "revenue",
              amount,
              reference_table: "accounting_revenues",
              reference_id: revId,
              description: `${docNum} - تحصيل حجز ${bookingRow.patient_name}`,
              created_by: uid || null,
              created_by_name: actorName,
              created_at: new Date().toISOString(),
            });
          }

          if (params._issue_voucher) {
            tables.accounting_vouchers.push({
              id: crypto.randomUUID(),
              voucher_kind: "receipt",
              voucher_number: `RCV-${today.replace(/-/g, "")}-${Math.floor(10000 + Math.random() * 90000)}`,
              voucher_date: today,
              party_name: bookingRow.patient_name,
              amount,
              reason: `سداد حجز ${bookingRow.service} - ${bookingRow.doctor_name}`,
              payment_method: method,
              account_id: accountId,
              affects_account: false,
              booking_id: bookingId,
              patient_id: bill.patient_id || null,
              revenue_id: revId,
              responsible_staff_id: uid || null,
              responsible_staff_name: actorName,
              notes: `مرتبط بالمعاملة ${txRef}`,
              status: "posted",
              created_by: uid || null,
              created_by_name: actorName,
              created_at: new Date().toISOString(),
            });
          }

          const txnRow: Row = {
            id: crypto.randomUUID(),
            billing_record_id: bill.id,
            booking_id: bookingId,
            patient_id: bill.patient_id || null,
            payment_id: paymentId,
            revenue_id: revId,
            transaction_kind: "payment",
            amount,
            payment_method: method,
            account_id: accountId,
            transaction_ref: txRef,
            idempotency_key: idem,
            confirmed_via: confirmedVia,
            confirmed_by_staff_id: uid || null,
            confirmed_by_staff_name: actorName,
            notes,
            status: "confirmed",
            created_at: new Date().toISOString(),
          };
          tables.patient_billing_transactions.push(txnRow);
          recalculateMockBillingRecord(bookingId);

          const payNotifRow: Row = {
            id: crypto.randomUUID(),
            payment_id: paymentId,
            patient_name: String(bookingRow.patient_name || ""),
            amount,
            message: `تم استلام دفعة بنجاح من ${String(bookingRow.patient_name || "")} بقيمة ${amount} ج.م - رقم العملية: ${txRef}`,
            is_read: false,
            created_at: new Date().toISOString(),
          };
          tables.payment_notifications.push(payNotifRow);
          emitMockRealtime("payment_notifications", "INSERT", payNotifRow, {});

          tables.clinic_audit_logs.push({
            id: crypto.randomUUID(),
            actor_user_id: uid || null,
            actor_name: actorName,
            module: "accounting",
            action: "PATIENT_PAYMENT_CONFIRMED",
            entity_type: "patient_billing_transaction",
            entity_id: String(txnRow.id),
            summary: `تأكيد استلام دفعة بقيمة ${amount} ج.م للمريض ${bookingRow.patient_name} (${txRef})`,
            created_at: new Date().toISOString(),
          });

          persistMockTables();
          return { data: txnRow, error: null };
        }
        case "refund_or_reverse_patient_payment": {
          const session = getActiveMockSession();
          const uid = session?.user?.id || "";
          const idem = String(params._idempotency_key || "").trim() || crypto.randomUUID();
          const existingTxn = tables.patient_billing_transactions.find((t) => t.idempotency_key === idem);
          if (existingTxn) return { data: existingTxn, error: null };

          const mode = String(params._mode || "refund");
          const reason = String(params._reason || "").trim();
          if (!reason) return { data: null, error: { code: "22023", message: "reason is required" } };
          if (mode !== "refund" && mode !== "reversal") {
            return { data: null, error: { code: "22023", message: "invalid mode" } };
          }
          if (uid) {
            const needed = mode === "refund" ? "payment_refund" : "payment_reverse";
            if (!checkMockPermission(uid, "patient_billing", needed)) {
              return { data: null, error: { code: "42501", message: `permission denied: ${needed} required` } };
            }
          }

          const bookingId = String(params._booking_id || "");
          const bill = tables.patient_billing_records.find((r) => r.booking_id === bookingId);
          if (!bill) return { data: null, error: { code: "P0002", message: "billing record not found" } };

          const profile = tables.profiles.find((pr) => pr.user_id === uid);
          const actorName = String(profile?.name || session?.user?.email || "موظف معتمد");
          const today = new Date().toISOString().slice(0, 10);

          if (mode === "reversal") {
            const targetId = params._target_transaction_id ? String(params._target_transaction_id) : "";
            const target = targetId
              ? tables.patient_billing_transactions.find(
                  (t) => t.id === targetId && t.booking_id === bookingId && t.transaction_kind === "payment" && t.status === "confirmed",
                )
              : [...tables.patient_billing_transactions]
                  .reverse()
                  .find((t) => t.booking_id === bookingId && t.transaction_kind === "payment" && t.status === "confirmed");
            if (!target) {
              return { data: null, error: { code: "P0002", message: "confirmed payment transaction not found for reversal" } };
            }

            target.status = "reversed";
            target.reversed_by_staff_id = uid || null;
            target.reversed_by_staff_name = actorName;
            target.reversed_at = new Date().toISOString();
            target.reversal_reason = reason;

            if (target.payment_id) {
              const p = tables.payments.find((x) => x.id === target.payment_id);
              if (p) {
                p.status = "failed";
                p.notes = `${p.notes ? `${p.notes} | ` : ""}عكس معاملة: ${reason}`;
                p.updated_at = new Date().toISOString();
              }
            }

            if (target.revenue_id) {
              const rev = tables.accounting_revenues.find((r) => r.id === target.revenue_id && r.status === "posted");
              if (rev) {
                rev.status = "reversed";
                rev.reversal_reason = reason;
                rev.reversed_by = uid || null;
                rev.reversed_by_name = actorName;
                rev.reversed_at = new Date().toISOString();
              }
            }

            const accId = (params._account_id ? String(params._account_id) : null) || (target.account_id ? String(target.account_id) : null);
            if (accId) {
              tables.accounting_account_transactions.push({
                id: crypto.randomUUID(),
                account_id: accId,
                transaction_date: today,
                direction: "out",
                entry_type: "revenue_reversal",
                amount: Number(target.amount || 0),
                reference_table: "patient_billing_transactions",
                reference_id: target.id,
                description: `عكس دفعة مريض ${bill.patient_name}: ${reason}`,
                created_by: uid || null,
                created_by_name: actorName,
                created_at: new Date().toISOString(),
              });
            }

            const revTxn: Row = {
              id: crypto.randomUUID(),
              billing_record_id: bill.id,
              booking_id: bookingId,
              patient_id: bill.patient_id || null,
              payment_id: target.payment_id || null,
              revenue_id: target.revenue_id || null,
              transaction_kind: "reversal",
              amount: Number(target.amount || 0),
              payment_method: target.payment_method,
              account_id: accId,
              transaction_ref: `REV-${today.replace(/-/g, "")}-${Math.floor(10000 + Math.random() * 90000)}`,
              idempotency_key: idem,
              confirmed_via: "accounting_section",
              confirmed_by_staff_id: uid || null,
              confirmed_by_staff_name: actorName,
              notes: reason,
              status: "confirmed",
              created_at: new Date().toISOString(),
            };
            tables.patient_billing_transactions.push(revTxn);
            recalculateMockBillingRecord(bookingId);
            persistMockTables();
            return { data: revTxn, error: null };
          }

          // mode === "refund"
          const available = Math.max(Number(bill.paid_amount || 0) - Number(bill.refunded_amount || 0), 0);
          const amt = Math.round(Number(params._amount || 0) * 100) / 100;
          if (!Number.isFinite(amt) || amt <= 0 || amt > available + 0.01) {
            return { data: null, error: { code: "22023", message: "refund amount exceeds refundable balance" } };
          }
          const method = String(params._payment_method || "cash");
          const accId =
            (params._account_id ? String(params._account_id) : null) ||
            String(
              tables.patient_billing_transactions.find(
                (t) => t.booking_id === bookingId && t.transaction_kind === "payment" && t.status === "confirmed" && t.account_id,
              )?.account_id || "",
            ) ||
            null;

          if (accId) {
            tables.accounting_account_transactions.push({
              id: crypto.randomUUID(),
              account_id: accId,
              transaction_date: today,
              direction: "out",
              entry_type: "revenue_reversal",
              amount: amt,
              reference_table: "patient_billing_records",
              reference_id: bill.id,
              description: `استرداد مبلغ للمريض ${bill.patient_name}: ${reason}`,
              created_by: uid || null,
              created_by_name: actorName,
              created_at: new Date().toISOString(),
            });
          }

          if (amt >= available - 0.01) {
            for (const rev of tables.accounting_revenues) {
              if (rev.booking_id === bookingId && rev.status === "posted") {
                rev.status = "reversed";
                rev.reversal_reason = `استرداد كامل: ${reason}`;
                rev.reversed_by = uid || null;
                rev.reversed_by_name = actorName;
                rev.reversed_at = new Date().toISOString();
              }
            }
          }

          tables.accounting_vouchers.push({
            id: crypto.randomUUID(),
            voucher_kind: "disbursement",
            voucher_number: `PAY-${today.replace(/-/g, "")}-${Math.floor(10000 + Math.random() * 90000)}`,
            voucher_date: today,
            party_name: bill.patient_name,
            amount: amt,
            reason: `استرداد مبلغ حجز ${bill.service_name}: ${reason}`,
            payment_method: method,
            account_id: accId,
            affects_account: false,
            booking_id: bookingId,
            patient_id: bill.patient_id || null,
            responsible_staff_id: uid || null,
            responsible_staff_name: actorName,
            notes: reason,
            status: "posted",
            created_by: uid || null,
            created_by_name: actorName,
            created_at: new Date().toISOString(),
          });

          const refundTxn: Row = {
            id: crypto.randomUUID(),
            billing_record_id: bill.id,
            booking_id: bookingId,
            patient_id: bill.patient_id || null,
            payment_id: null,
            revenue_id: null,
            transaction_kind: "refund",
            amount: amt,
            payment_method: method,
            account_id: accId,
            transaction_ref: `RFD-${today.replace(/-/g, "")}-${Math.floor(10000 + Math.random() * 90000)}`,
            idempotency_key: idem,
            confirmed_via: "accounting_section",
            confirmed_by_staff_id: uid || null,
            confirmed_by_staff_name: actorName,
            notes: reason,
            status: "confirmed",
            created_at: new Date().toISOString(),
          };
          tables.patient_billing_transactions.push(refundTxn);
          recalculateMockBillingRecord(bookingId);
          persistMockTables();
          return { data: refundTxn, error: null };
        }
        case "get_user_by_login_username": {
          const rawUsername = String(params.p_login_username || "").trim().toLowerCase();
          if (!rawUsername) return { data: [], error: null };
          const profile = tables.profiles.find(
            (p) =>
              p.is_active !== false &&
              (String(p.login_username || "").trim().toLowerCase() === rawUsername ||
                String(p.username || "").trim().toLowerCase() === rawUsername),
          );
          if (profile) {
            const authUser = mockAuthUsers.find((u) => u.id === profile.user_id);
            if (authUser) {
              return { data: [{ user_id: authUser.id, email: authUser.email }], error: null };
            }
          }
          if (mockAuthUsers.length === 0) {
            return {
              data: [{ user_id: crypto.randomUUID(), email: `${rawUsername}@barada.local` }],
              error: null,
            };
          }
          return { data: [], error: null };
        }
        case "get_public_evaluation_config": {
          const cfg = tables.patient_experience_settings[0] || {};
          return {
            data: {
              public_form_enabled: cfg.public_form_enabled !== false,
              allow_anonymous_submission: cfg.allow_anonymous_submission !== false,
              require_phone_for_complaint: cfg.require_phone_for_complaint !== false,
              show_non_return_question: cfg.show_non_return_question !== false,
              show_waiting_time_section: cfg.show_waiting_time_section !== false,
              welcome_message_ar: cfg.welcome_message_ar || "رأيك يهمنا لتطوير جودة الرعاية الطبية والخدمات المقدمة في مركز برادة للعيون",
              welcome_message_en: cfg.welcome_message_en || "Your feedback helps us improve medical care and patient experience at Barada Eye Center",
              thank_you_message_ar: cfg.thank_you_message_ar || "شكراً لمشاركتنا تقييمك. ملاحظاتك محل تقدير واهتمام إدارة المركز.",
              thank_you_message_en: cfg.thank_you_message_en || "Thank you for sharing your evaluation with Barada Eye Center.",
            },
            error: null,
          };
        }
        case "get_evaluation_booking_context": {
          const bkId = String(params._booking_id || "");
          const token = String(params._token || "").trim();
          const bk = tables.bookings.find(
            (b) => b.id === bkId && Boolean(b.cancellation_token) && String(b.cancellation_token) === token,
          );
          if (!bk) return { data: { valid: false }, error: null };
          return {
            data: {
              valid: true,
              booking_id: bk.id,
              patient_name: bk.patient_name,
              doctor_name: bk.doctor_name,
              service_name: bk.service,
              visit_date: bk.date,
            },
            error: null,
          };
        }
        case "submit_patient_experience_evaluation": {
          const payload = (params._payload || {}) as Record<string, unknown>;
          const cfg = tables.patient_experience_settings[0] || {};
          const channel = String(payload.submission_channel || "public_nav").trim() || "public_nav";
          const feedbackType = String(payload.feedback_type || "evaluation").trim() || "evaluation";
          const idem = String(payload.idempotency_key || "").trim() || null;
          const uid = getActiveMockSession()?.user?.id || null;

          if (channel !== "staff_entry" && cfg.public_form_enabled === false) {
            return { data: null, error: { message: "نموذج التقييم العام متوقف مؤقتاً من إعدادات الإدارة" } };
          }
          if (channel === "staff_entry") {
            if (
              !uid ||
              (!checkMockPermission(uid, "general_evaluation", "general_evaluation_manage") &&
                !checkMockPermission(uid, "general_evaluation", "general_evaluation_manage_followups"))
            ) {
              return { data: null, error: { code: "42501", message: "غير مصرح بإدخال تقييم موظف" } };
            }
          }

          if (idem) {
            const existing = tables.patient_experience_evaluations.find((e) => e.idempotency_key === idem);
            if (existing) {
              const existingCmp = existing.complaint_id
                ? tables.complaints.find((c) => c.id === existing.complaint_id)
                : null;
              return {
                data: {
                  ok: true,
                  deduplicated: true,
                  evaluation_id: existing.id,
                  evaluation_code: existing.evaluation_code,
                  complaint_id: existing.complaint_id || null,
                  complaint_reference: existingCmp?.reference_number || null,
                },
                error: null,
              };
            }
          }

          const overall = Number(payload.overall_satisfaction);
          if (!Number.isFinite(overall) || overall < 1 || overall > 5) {
            return { data: null, error: { message: "يجب اختيار التقييم العام من 1 إلى 5" } };
          }
          const recommend = String(payload.recommendation_choice || "").trim();
          if (!["definitely_yes", "probably_yes", "not_sure", "probably_no", "definitely_no"].includes(recommend)) {
            return { data: null, error: { message: "يجب اختيار إجابة سؤال الترشيح" } };
          }

          const normalizeDigits = (val: unknown) =>
            String(val || "")
              .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
              .replace(/[^0-9]/g, "");

          const normPhone = normalizeDigits(payload.patient_phone);
          let patientName = String(payload.patient_name || "").trim().slice(0, 200);
          const fileNumber = String(payload.patient_file_number || "").trim().slice(0, 60) || null;

          if ((feedbackType === "complaint" || feedbackType === "suggestion") && cfg.require_phone_for_complaint !== false && normPhone.length < 8) {
            return { data: null, error: { message: "يرجى إدخال رقم هاتف صحيح للتواصل بخصوص الشكوى أو الاقتراح" } };
          }
          if (!patientName) {
            if (cfg.allow_anonymous_submission !== false && feedbackType !== "complaint" && feedbackType !== "suggestion") {
              patientName = "مريض زائر";
            } else {
              return { data: null, error: { message: "يرجى إدخال الاسم" } };
            }
          }
          let storedPhone = normPhone;
          if (!normPhone) {
            if (cfg.allow_anonymous_submission !== false && feedbackType !== "complaint" && feedbackType !== "suggestion") {
              storedPhone = "غير مسجل";
            } else {
              return { data: null, error: { message: "يرجى إدخال رقم الهاتف" } };
            }
          }

          const rateLimitMins = Number(cfg.rate_limit_minutes ?? 10);
          if (channel !== "staff_entry" && rateLimitMins > 0 && normPhone) {
            const cutoff = Date.now() - rateLimitMins * 60 * 1000;
            const recent = tables.patient_experience_evaluations.some(
              (e) => e.patient_phone === normPhone && new Date(String(e.created_at)).getTime() > cutoff,
            );
            if (recent) {
              return { data: null, error: { message: "تم استلام تقييمك مؤخراً. يمكنك إرسال تقييم جديد بعد بضع دقائق." } };
            }
          }

          // Safe booking & patient linking (NEVER creates a duplicate patient row)
          let linkedBookingId: string | null = null;
          let linkedPatientId: string | null = null;
          if (payload.booking_id) {
            const rawBkId = String(payload.booking_id);
            const rawToken = String(payload.booking_token || "");
            const matchedBk = tables.bookings.find((b) =>
              channel === "staff_entry"
                ? b.id === rawBkId
                : b.id === rawBkId && Boolean(b.cancellation_token) && String(b.cancellation_token) === rawToken,
            );
            if (matchedBk) {
              linkedBookingId = String(matchedBk.id);
              linkedPatientId = matchedBk.patient_id ? String(matchedBk.patient_id) : null;
            }
          }
          if (!linkedPatientId && (normPhone || fileNumber)) {
            const matchedPatient = tables.patients.find((p) => {
              if (fileNumber && p.file_number === fileNumber) return true;
              const p1 = normalizeDigits(p.phone);
              const p2 = normalizeDigits(p.phone2);
              return Boolean(normPhone && (p1 === normPhone || p2 === normPhone));
            });
            if (matchedPatient) linkedPatientId = String(matchedPatient.id);
          }

          const doctorName = String(payload.doctor_name || "").trim() || null;
          const matchedDoctor = doctorName ? tables.doctors.find((d) => d.name === doctorName) : null;

          const avgOf = (vals: Array<unknown>): number | null => {
            const nums = vals.map((v) => Number(v)).filter((n) => Number.isFinite(n) && n >= 1 && n <= 5);
            if (nums.length === 0) return null;
            return Math.round((nums.reduce((s, n) => s + n, 0) / nums.length) * 100) / 100;
          };

          const docOverall = avgOf([
            payload.doctor_treatment_rating,
            payload.doctor_explanation_rating,
            payload.doctor_attention_rating,
            payload.doctor_clarity_rating,
          ]);
          const srvOverall = avgOf([
            payload.service_quality_rating,
            payload.staff_cooperation_rating,
            payload.procedures_ease_rating,
          ]);
          const recOverall = avgOf([
            payload.reception_treatment_rating,
            payload.reception_respect_rating,
            payload.reception_speed_rating,
            payload.reception_helpfulness_rating,
          ]);

          const evalId = crypto.randomUUID();
          const nowIso = new Date().toISOString();
          const stamp = nowIso.slice(0, 10).replace(/-/g, "");
          const evalCode = `EVL-${stamp}-${evalId.replace(/-/g, "").slice(-4).toUpperCase()}`;
          const staffProf = uid ? tables.profiles.find((p) => p.user_id === uid) : null;

          const evalRow: Row = {
            id: evalId,
            evaluation_code: evalCode,
            idempotency_key: idem,
            submission_channel: channel,
            feedback_type: feedbackType,
            patient_id: linkedPatientId,
            booking_id: linkedBookingId,
            patient_name: patientName,
            patient_phone: storedPhone,
            patient_file_number: fileNumber,
            doctor_id: matchedDoctor ? matchedDoctor.id : null,
            doctor_name: doctorName,
            service_name: String(payload.service_name || "").trim() || null,
            visit_date: String(payload.visit_date || "").trim() || null,
            appointment_ref: String(payload.appointment_ref || "").trim() || null,
            doctor_treatment_rating: payload.doctor_treatment_rating ? Number(payload.doctor_treatment_rating) : null,
            doctor_explanation_rating: payload.doctor_explanation_rating ? Number(payload.doctor_explanation_rating) : null,
            doctor_attention_rating: payload.doctor_attention_rating ? Number(payload.doctor_attention_rating) : null,
            doctor_clarity_rating: payload.doctor_clarity_rating ? Number(payload.doctor_clarity_rating) : null,
            doctor_overall_rating: docOverall,
            doctor_comment: String(payload.doctor_comment || "").trim() || null,
            service_quality_rating: payload.service_quality_rating ? Number(payload.service_quality_rating) : null,
            staff_cooperation_rating: payload.staff_cooperation_rating ? Number(payload.staff_cooperation_rating) : null,
            procedures_ease_rating: payload.procedures_ease_rating ? Number(payload.procedures_ease_rating) : null,
            service_overall_rating: srvOverall,
            reception_treatment_rating: payload.reception_treatment_rating ? Number(payload.reception_treatment_rating) : null,
            reception_respect_rating: payload.reception_respect_rating ? Number(payload.reception_respect_rating) : null,
            reception_speed_rating: payload.reception_speed_rating ? Number(payload.reception_speed_rating) : null,
            reception_helpfulness_rating: payload.reception_helpfulness_rating ? Number(payload.reception_helpfulness_rating) : null,
            reception_overall_rating: recOverall,
            waiting_time_range: String(payload.waiting_time_range || "").trim() || null,
            actual_wait_minutes:
              payload.actual_wait_minutes !== undefined && payload.actual_wait_minutes !== null && payload.actual_wait_minutes !== ""
                ? Number(payload.actual_wait_minutes)
                : null,
            waiting_time_satisfied:
              typeof payload.waiting_time_satisfied === "boolean" ? payload.waiting_time_satisfied : null,
            waiting_time_rating: payload.waiting_time_rating ? Number(payload.waiting_time_rating) : null,
            waiting_time_comment: String(payload.waiting_time_comment || "").trim() || null,
            overall_satisfaction: overall,
            overall_comment: String(payload.overall_comment || "").trim() || null,
            recommendation_choice: recommend,
            non_return_reason: String(payload.non_return_reason || "").trim() || null,
            non_return_explanation: String(payload.non_return_explanation || "").trim() || null,
            complaint_id: null,
            complaint_category: String(payload.complaint_category || "أخرى").trim() || "أخرى",
            complaint_priority: String(payload.complaint_priority || (feedbackType === "complaint" && overall <= 2 ? "high" : "medium")),
            feedback_message: String(payload.feedback_message || "").trim() || null,
            contact_consent: payload.contact_consent !== false,
            is_anonymous_public: true,
            client_fingerprint_hash: String(payload.client_fingerprint_hash || "").trim() || null,
            review_status: "جديد",
            internal_notes: null,
            created_by_staff_id: uid,
            created_by_staff_name: staffProf ? String(staffProf.name) : null,
            created_at: nowIso,
            updated_at: nowIso,
          };

          const detailSpecs: Array<[string, string, string, unknown]> = [
            ["doctor", "doctor_treatment", "التعامل المهني للطبيب", evalRow.doctor_treatment_rating],
            ["doctor", "doctor_explanation", "الشرح والتواصل", evalRow.doctor_explanation_rating],
            ["doctor", "doctor_attention", "الاهتمام باستفسارات المريض", evalRow.doctor_attention_rating],
            ["doctor", "doctor_clarity", "وضوح التعليمات الطبية", evalRow.doctor_clarity_rating],
            ["service", "service_quality", "جودة الخدمة", evalRow.service_quality_rating],
            ["service", "staff_cooperation", "تعاون فريق العمل", evalRow.staff_cooperation_rating],
            ["service", "procedures_ease", "سهولة الإجراءات", evalRow.procedures_ease_rating],
            ["reception", "reception_treatment", "تعامل موظفي الاستقبال", evalRow.reception_treatment_rating],
            ["reception", "reception_respect", "الاحترام والمهنية", evalRow.reception_respect_rating],
            ["reception", "reception_speed", "سرعة التسجيل", evalRow.reception_speed_rating],
            ["reception", "reception_helpfulness", "المساعدة والتواصل", evalRow.reception_helpfulness_rating],
            ["waiting", "waiting_time", "وقت الانتظار", evalRow.waiting_time_rating],
            ["overall", "overall_satisfaction", "الرضا العام", evalRow.overall_satisfaction],
          ];
          for (const [section_key, criterion_key, criterion_label, score] of detailSpecs) {
            if (typeof score === "number" && score >= 1 && score <= 5) {
              tables.patient_experience_rating_details.push({
                id: crypto.randomUUID(),
                evaluation_id: evalId,
                section_key,
                criterion_key,
                criterion_label,
                score,
                created_at: nowIso,
              });
            }
          }

          if (evalRow.non_return_reason) {
            tables.patient_non_return_reasons.push({
              id: crypto.randomUUID(),
              evaluation_id: evalId,
              patient_id: linkedPatientId,
              booking_id: linkedBookingId,
              doctor_name: doctorName,
              reason_code: evalRow.non_return_reason,
              explanation: evalRow.non_return_explanation,
              source: channel === "staff_entry" ? "followup_call" : "patient_evaluation",
              recorded_by_staff_id: uid,
              recorded_by_staff_name: staffProf ? String(staffProf.name) : null,
              recorded_at: nowIso,
              created_at: nowIso,
            });
          }

          const autoOnLow = Boolean(cfg.auto_create_complaint_on_low_rating) && overall <= Number(cfg.low_rating_threshold ?? 2);
          let complaintId: string | null = null;
          let complaintRef: string | null = null;
          if (feedbackType === "complaint" || feedbackType === "suggestion" || autoOnLow) {
            const cmpIdem = idem ? `eval_cmp:${idem}` : `eval_cmp:${evalId}`;
            let existingCmp = tables.complaints.find((c) => c.idempotency_key === cmpIdem);
            if (!existingCmp) {
              complaintId = crypto.randomUUID();
              complaintRef = `CMP-${stamp}-${complaintId.replace(/-/g, "").slice(-4).toUpperCase()}`;
              existingCmp = {
                id: complaintId,
                reference_number: complaintRef,
                name: patientName,
                phone: storedPhone,
                type: feedbackType === "suggestion" ? "suggestion" : "complaint",
                message:
                  (evalRow.feedback_message as string | null) ||
                  (evalRow.overall_comment as string | null) ||
                  `تقييم منخفض (${overall}/5)${doctorName ? ` - ${doctorName}` : ""}`,
                date: String(evalRow.visit_date || nowIso.slice(0, 10)),
                source: "evaluation",
                category: evalRow.complaint_category,
                priority: evalRow.complaint_priority,
                status: "جديدة",
                patient_id: linkedPatientId,
                booking_id: linkedBookingId,
                evaluation_id: evalId,
                assigned_staff_id: null,
                assigned_staff_name: null,
                resolution_note: null,
                rejection_reason: null,
                internal_notes: null,
                patient_contacted: false,
                patient_contacted_at: null,
                patient_resolution_satisfaction: null,
                followup_date: null,
                resolved_at: null,
                idempotency_key: cmpIdem,
                created_at: nowIso,
                updated_at: nowIso,
              };
              tables.complaints.push(existingCmp);
              emitMockRealtime("complaints", "INSERT", existingCmp, {});
            } else {
              complaintId = String(existingCmp.id);
              complaintRef = String(existingCmp.reference_number || "");
            }
            evalRow.complaint_id = complaintId;
          }

          tables.patient_experience_evaluations.push(evalRow);
          emitMockRealtime("patient_experience_evaluations", "INSERT", evalRow, {});
          persistMockTables();

          return {
            data: {
              ok: true,
              deduplicated: false,
              evaluation_id: evalId,
              evaluation_code: evalCode,
              complaint_id: complaintId,
              complaint_reference: complaintRef,
            },
            error: null,
          };
        }
        case "update_complaint_workflow": {
          const uid = getActiveMockSession()?.user?.id || "";
          if (!uid) return { data: null, error: { code: "42501", message: "يجب تسجيل الدخول أولاً" } };

          const prof = tables.profiles.find((p) => p.user_id === uid);
          const isLegacyMgr = Array.isArray(prof?.permissions) && (prof!.permissions as string[]).includes("manage_complaints");
          const canUpdate =
            isLegacyMgr ||
            checkMockPermission(uid, "general_evaluation", "general_evaluation_manage_complaints") ||
            checkMockPermission(uid, "general_evaluation", "general_evaluation_assign_complaints") ||
            checkMockPermission(uid, "general_evaluation", "general_evaluation_resolve_complaints") ||
            checkMockPermission(uid, "general_evaluation", "general_evaluation_manage_followups");

          if (!canUpdate) {
            return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تحديث الشكوى أو متابعتها" } };
          }

          const cid = String(params._complaint_id || "");
          const payload = (params._payload || {}) as Record<string, unknown>;
          const idx = tables.complaints.findIndex((c) => c.id === cid);
          if (idx < 0) return { data: null, error: { message: "الشكوى غير موجودة" } };
          const oldCmp = tables.complaints[idx];

          const newStatus = payload.status ? String(payload.status) : String(oldCmp.status || "جديدة");
          const newAssignedId = "assigned_staff_id" in payload ? (payload.assigned_staff_id ? String(payload.assigned_staff_id) : null) : oldCmp.assigned_staff_id;
          const officialReply = payload.official_reply ? String(payload.official_reply).trim() : "";
          const explicitResNote = payload.resolution_note ? String(payload.resolution_note).trim() : "";
          const newResNote =
            explicitResNote ||
            (newStatus === "تم الحل" && !oldCmp.resolution_note && officialReply ? officialReply : null) ||
            (oldCmp.resolution_note || null);
          const newRejReason = payload.rejection_reason ? String(payload.rejection_reason).trim() : (oldCmp.rejection_reason || null);

          if ("assigned_staff_id" in payload && newAssignedId !== oldCmp.assigned_staff_id) {
            if (
              !isLegacyMgr &&
              !checkMockPermission(uid, "general_evaluation", "general_evaluation_assign_complaints") &&
              !checkMockPermission(uid, "general_evaluation", "general_evaluation_manage_complaints")
            ) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية تعيين مسؤول للشكوى" } };
            }
          }

          if (["تم الحل", "مغلقة", "مرفوضة مع توضيح السبب"].includes(newStatus) && newStatus !== oldCmp.status) {
            if (
              !isLegacyMgr &&
              !checkMockPermission(uid, "general_evaluation", "general_evaluation_resolve_complaints") &&
              !checkMockPermission(uid, "general_evaluation", "general_evaluation_manage_complaints")
            ) {
              return { data: null, error: { code: "42501", message: "ليس لديك صلاحية حل أو إغلاق الشكاوى" } };
            }
          }

          if (newStatus === "تم الحل" && !String(newResNote || "").trim()) {
            return { data: null, error: { message: "يجب كتابة تفاصيل الحل قبل تغيير حالة الشكوى إلى تم الحل" } };
          }
          if (newStatus === "مرفوضة مع توضيح السبب" && !String(newRejReason || "").trim() && !String(newResNote || "").trim()) {
            return { data: null, error: { message: "يجب توضيح سبب رفض الشكوى" } };
          }

          const nowIso = new Date().toISOString();
          const actorName = prof ? String(prof.name) : "موظف";
          const patientContacted =
            typeof payload.patient_contacted === "boolean" ? payload.patient_contacted : Boolean(oldCmp.patient_contacted);
          const updatedCmp: Row = {
            ...oldCmp,
            status: newStatus,
            priority: payload.priority ? String(payload.priority) : oldCmp.priority,
            category: payload.category ? String(payload.category) : oldCmp.category,
            assigned_staff_id: newAssignedId,
            assigned_staff_name:
              "assigned_staff_id" in payload
                ? payload.assigned_staff_name
                  ? String(payload.assigned_staff_name)
                  : null
                : oldCmp.assigned_staff_name,
            resolution_note: newResNote,
            rejection_reason: newRejReason,
            internal_notes: "internal_notes" in payload ? (payload.internal_notes ? String(payload.internal_notes) : null) : oldCmp.internal_notes,
            followup_date: "followup_date" in payload ? (payload.followup_date ? String(payload.followup_date) : null) : oldCmp.followup_date,
            patient_contacted: patientContacted,
            patient_contacted_at:
              patientContacted && !oldCmp.patient_contacted ? nowIso : oldCmp.patient_contacted_at || null,
            patient_resolution_satisfaction:
              payload.patient_resolution_satisfaction !== undefined && payload.patient_resolution_satisfaction !== null
                ? Number(payload.patient_resolution_satisfaction)
                : oldCmp.patient_resolution_satisfaction || null,
            official_reply: officialReply || oldCmp.official_reply || null,
            replied_at: officialReply ? nowIso : oldCmp.replied_at || null,
            replied_by_staff_id: officialReply ? uid : oldCmp.replied_by_staff_id || null,
            replied_by_name: officialReply ? (prof ? String(prof.name) : "إدارة المركز") : oldCmp.replied_by_name || null,
            resolved_at:
              ["تم الحل", "مغلقة"].includes(newStatus) && !["تم الحل", "مغلقة"].includes(String(oldCmp.status || ""))
                ? oldCmp.resolved_at || nowIso
                : oldCmp.resolved_at || null,
            updated_at: nowIso,
          };
          tables.complaints[idx] = updatedCmp;

          if (
            officialReply ||
            payload.action_taken ||
            payload.followup_note ||
            newStatus !== oldCmp.status ||
            ("assigned_staff_id" in payload && newAssignedId !== oldCmp.assigned_staff_id)
          ) {
            tables.patient_experience_followups.push({
              id: crypto.randomUUID(),
              complaint_id: cid,
              evaluation_id: oldCmp.evaluation_id || null,
              action_type: officialReply
                ? "reply"
                : ["تم الحل", "مغلقة", "مرفوضة مع توضيح السبب"].includes(newStatus)
                  ? "resolution"
                  : "assigned_staff_id" in payload && newAssignedId !== oldCmp.assigned_staff_id
                    ? "assignment"
                    : "followup",
              status_after: newStatus,
              assigned_staff_id: updatedCmp.assigned_staff_id,
              assigned_staff_name: updatedCmp.assigned_staff_name,
              followup_date: updatedCmp.followup_date,
              action_taken:
                (payload.action_taken ? String(payload.action_taken) : null) ||
                (officialReply
                  ? oldCmp.type === "suggestion"
                    ? "رد رسمي على الاقتراح"
                    : "رد رسمي على الشكوى"
                  : null),
              note:
                officialReply ||
                (payload.followup_note ? String(payload.followup_note) : null) ||
                explicitResNote ||
                newRejReason ||
                null,
              patient_contacted: patientContacted,
              patient_satisfaction: updatedCmp.patient_resolution_satisfaction,
              is_public_reply: Boolean(officialReply),
              created_by_staff_id: uid,
              created_by_staff_name: actorName,
              created_at: nowIso,
            });
          }

          if (payload.non_return_reason) {
            tables.patient_non_return_reasons.push({
              id: crypto.randomUUID(),
              evaluation_id: oldCmp.evaluation_id || null,
              patient_id: oldCmp.patient_id || null,
              booking_id: oldCmp.booking_id || null,
              doctor_name: null,
              reason_code: String(payload.non_return_reason),
              explanation: payload.non_return_explanation ? String(payload.non_return_explanation) : null,
              source: "followup_call",
              recorded_by_staff_id: uid,
              recorded_by_staff_name: actorName,
              recorded_at: nowIso,
              created_at: nowIso,
            });
          }

          emitMockRealtime("complaints", "UPDATE", updatedCmp, oldCmp);
          persistMockTables();
          return { data: { ok: true, complaint_id: cid }, error: null };
        }
        case "lookup_queue_patient_by_code":
        case "lookup_patient_demographics_by_code":
        case "search_patients_demographics_for_operations":
        case "get_patients_demographics_by_ids": {
          const uid = getActiveMockSession()?.user?.id || "";
          const prof = uid ? tables.profiles.find((p) => p.user_id === uid) : undefined;
          const isAdmin = Boolean(uid && tables.user_roles.some((r) => r.user_id === uid && r.role === "admin"));
          const hasRoleRow = Boolean(uid && tables.user_roles.some((r) => r.user_id === uid));
          const hasOpsPerm = Boolean(
            hasRoleRow &&
              prof &&
              prof.is_active !== false &&
              Array.isArray(prof.permissions) &&
              (prof.permissions as string[]).includes("manage_operations"),
          );
          const canLookup =
            fn === "lookup_queue_patient_by_code"
              ? isAdmin || checkMockPermission(uid, "queue", "*any*")
              : isAdmin ||
                hasOpsPerm ||
                checkMockPermission(uid, "patient", "patients_view") ||
                checkMockPermission(uid, "patient", "patients_search") ||
                checkMockPermission(uid, "emr", "emr_view");

          if (!uid || !canLookup) {
            return { data: null, error: { code: "42501", message: "ليس لديك صلاحية الاستعلام عن بيانات المرضى" } };
          }

          const toAscii = (v: unknown) =>
            String(v || "")
              .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
              .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));

          const projectDemographic = (p: Row) => {
            const emr = tables.emr_medical_records.find((r) => String(r.patient_id) === String(p.id));
            return {
              id: p.id,
              file_number: p.file_number ?? null,
              mrn: emr?.mrn ?? null,
              full_name: p.full_name ?? "",
              phone: p.phone ?? "",
              phone2: p.phone2 ?? null,
              email: p.email ?? null,
              age: p.age ?? null,
              date_of_birth: p.date_of_birth ?? null,
              governorate: p.governorate ?? null,
              center: p.center ?? null,
              address: p.address ?? null,
            };
          };

          if (fn === "lookup_patient_demographics_by_code" || fn === "lookup_queue_patient_by_code") {
            const normalized = toAscii(params._code).trim().replace(/\s+/g, "").slice(0, 64).toUpperCase();
            if (!normalized) return { data: [], error: null };
            const found = tables.patients.find((p) => {
              if (p.is_active === false) return false;
              const fnum = String(p.file_number || "").trim().toUpperCase();
              if (fnum === normalized) return true;
              const emr = tables.emr_medical_records.find((r) => String(r.patient_id) === String(p.id));
              return Boolean(emr && String(emr.mrn || "").trim().toUpperCase() === normalized);
            });
            return { data: found ? [projectDemographic(found)] : [], error: null };
          }

          if (fn === "search_patients_demographics_for_operations") {
            const clean = toAscii(params._query).trim().slice(0, 80);
            const qLower = clean.toLowerCase();
            const qDigits = clean.replace(/\D/g, "");
            const safeLimit = Math.min(Math.max(Number(params._limit) || 15, 1), 20);
            const matched = tables.patients
              .filter((p) => {
                if (p.is_active === false) return false;
                if (!qLower) return true;
                const emr = tables.emr_medical_records.find((r) => String(r.patient_id) === String(p.id));
                if (String(p.file_number || "").toLowerCase().includes(qLower)) return true;
                if (emr && String(emr.mrn || "").toLowerCase().includes(qLower)) return true;
                if (String(p.full_name || "").toLowerCase().includes(qLower)) return true;
                if (qDigits) {
                  if (String(p.phone || "").replace(/\D/g, "").includes(qDigits)) return true;
                  if (String(p.phone2 || "").replace(/\D/g, "").includes(qDigits)) return true;
                }
                return false;
              })
              .sort((a, b) => {
                const aExact = String(a.file_number || "").trim().toUpperCase() === clean.toUpperCase() ? 0 : 1;
                const bExact = String(b.file_number || "").trim().toUpperCase() === clean.toUpperCase() ? 0 : 1;
                if (aExact !== bExact) return aExact - bExact;
                return String(b.created_at || "").localeCompare(String(a.created_at || ""));
              })
              .slice(0, safeLimit)
              .map(projectDemographic);
            return { data: matched, error: null };
          }

          const ids = Array.isArray(params._ids)
            ? (params._ids as unknown[]).map((v) => String(v || "").trim()).filter(Boolean).slice(0, 200)
            : [];
          if (ids.length === 0) return { data: [], error: null };
          const idSet = new Set(ids);
          const matched = tables.patients.filter((p) => idSet.has(String(p.id))).map(projectDemographic);
          return { data: matched, error: null };
        }
        case "lookup_complaint_replies_by_phone":
        case "lookup_complaint_reply": {
          const normDigits = (val: unknown) =>
            String(val || "")
              .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
              .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
              .replace(/\D/g, "");
          const isPhoneListMode = fn === "lookup_complaint_replies_by_phone";
          const ref = isPhoneListMode ? "" : String(params._reference_number || "").trim().toUpperCase();
          const phoneDigits = normDigits(params._phone);
          if (phoneDigits.length < 8) {
            return {
              data: isPhoneListMode ? { found: false, items: [] } : { found: false },
              error: null,
            };
          }

          const matchesPhone = (storedPhone: unknown) => {
            const cmpDigits = normDigits(storedPhone);
            if (cmpDigits.length < 8) return false;
            if (cmpDigits === phoneDigits) return true;
            return (
              cmpDigits.length >= 10 &&
              phoneDigits.length >= 10 &&
              cmpDigits.slice(-10) === phoneDigits.slice(-10)
            );
          };

          const matched = tables.complaints
            .filter((c) => {
              if (!matchesPhone(c.phone)) return false;
              if (ref && String(c.reference_number || "").trim().toUpperCase() !== ref) return false;
              return true;
            })
            .sort((a, b) => {
              const ka = String(a.replied_at || a.updated_at || a.created_at || "");
              const kb = String(b.replied_at || b.updated_at || b.created_at || "");
              const cmpSort = kb.localeCompare(ka);
              if (cmpSort !== 0) return cmpSort;
              return String(b.created_at || "").localeCompare(String(a.created_at || ""));
            })
            .slice(0, 20);

          if (matched.length === 0) {
            return {
              data: isPhoneListMode ? { found: false, items: [] } : { found: false },
              error: null,
            };
          }

          const buildItem = (cmp: Row) => {
            const replies = tables.patient_experience_followups
              .filter(
                (f) =>
                  f.complaint_id === cmp.id &&
                  (Boolean(f.is_public_reply) || f.action_type === "reply") &&
                  String(f.note || "").trim() !== "",
              )
              .sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")))
              .map((f) => ({
                id: String(f.id),
                reply: String(f.note || ""),
                replied_by_name: String(f.created_by_staff_name || "إدارة المركز"),
                status_after: f.status_after ? String(f.status_after) : undefined,
                created_at: String(f.created_at || ""),
              }));

            return {
              reference_number: String(cmp.reference_number || ""),
              type: cmp.type === "suggestion" ? "suggestion" : "complaint",
              category: cmp.category ? String(cmp.category) : undefined,
              status: String(cmp.status || "جديدة"),
              date: cmp.date ? String(cmp.date) : undefined,
              message: String(cmp.message || ""),
              official_reply: cmp.official_reply ? String(cmp.official_reply) : undefined,
              replied_at: cmp.replied_at ? String(cmp.replied_at) : undefined,
              replied_by_name: cmp.replied_by_name ? String(cmp.replied_by_name) : undefined,
              replies,
            };
          };

          if (isPhoneListMode) {
            return {
              data: {
                found: true,
                items: matched.map(buildItem),
              },
              error: null,
            };
          }

          return {
            data: {
              found: true,
              ...buildItem(matched[0]),
            },
            error: null,
          };
        }
        case "has_general_evaluation_permission":
          return {
            data: checkMockPermission(String(params._uid || ""), "general_evaluation", String(params._perm || "")),
            error: null,
          };
        case "has_any_general_evaluation_permission":
          return {
            data: checkMockPermission(String(params._uid || ""), "general_evaluation", "*any*"),
            error: null,
          };
        case "has_emr_permission":
          return {
            data: checkMockPermission(String(params._uid || ""), "emr", String(params._perm || "")),
            error: null,
          };
        case "has_any_emr_permission":
          return {
            data: checkMockPermission(String(params._uid || ""), "emr", "*any*"),
            error: null,
          };
        case "allocate_next_medical_code": {
          const uid = getActiveMockSession()?.user?.id || "";
          const canAlloc =
            tables.user_roles.some((r) => r.user_id === uid && r.role === "admin") ||
            checkMockPermission(uid, "patient", "patients_create") ||
            checkMockPermission(uid, "staff_booking", "staff_bookings_create") ||
            checkMockPermission(uid, "emr", "emr_create") ||
            checkMockPermission(uid, "emr", "emr_manage_settings") ||
            checkMockPermission(uid, "emr", "emr_view");
          if (uid && !canAlloc) {
            return { data: null, error: { code: "42501", message: "ليس لديك صلاحية إنشاء كود طبي جديد" } };
          }
          let settingsRow = tables.emr_settings.find((s) => Number(s.id) === 1);
          if (!settingsRow) {
            settingsRow = {
              id: 1,
              allow_multiple_encounters_per_booking: false,
              require_diagnosis_before_finalize: false,
              require_allergy_check_on_prescription: true,
              default_iop_method: "goldmann",
              show_clinic_logo_on_print: true,
              print_footer_note: null,
              medical_code_prefix: "PAT",
              medical_code_next_number: 1001,
              custom_exam_schema: [],
              updated_by_staff_id: null,
              updated_at: new Date().toISOString(),
            };
            tables.emr_settings.push(settingsRow);
          }
          const rawPrefix =
            settingsRow.medical_code_prefix !== undefined && settingsRow.medical_code_prefix !== null
              ? String(settingsRow.medical_code_prefix)
              : "PAT";
          const prefix = rawPrefix.trim().replace(/[^A-Za-z0-9_/-]/g, "").slice(0, 16).toUpperCase();
          let nextNum = Math.max(Math.floor(Number(settingsRow.medical_code_next_number) || 1001), 1);
          let candidate = "";
          for (let attempt = 0; attempt < 10000; attempt++) {
            candidate = !prefix
              ? String(nextNum)
              : prefix.endsWith("-") || prefix.endsWith("_") || prefix.endsWith("/")
                ? `${prefix}${nextNum}`
                : `${prefix}-${nextNum}`;
            const upperCand = candidate.toUpperCase();
            const existsInPatients = tables.patients.some(
              (p) => String(p.file_number || "").trim().toUpperCase() === upperCand,
            );
            const existsInEmr = tables.emr_medical_records.some(
              (r) => String(r.mrn || "").trim().toUpperCase() === upperCand,
            );
            if (!existsInPatients && !existsInEmr) break;
            nextNum += 1;
          }
          settingsRow.medical_code_next_number = Math.min(nextNum + 1, 999999999);
          settingsRow.updated_at = new Date().toISOString();
          persistMockTables();
          return { data: candidate, error: null };
        }
        case "get_or_create_emr_record": {
          const uid = getActiveMockSession()?.user?.id || "";
          if (uid && !checkMockPermission(uid, "emr", "emr_view") && !checkMockPermission(uid, "emr", "emr_create")) {
            return { data: null, error: { code: "42501", message: "Permission denied" } };
          }
          const patientId = String(params._patient_id || "");
          const existing = tables.emr_medical_records.find((r) => r.patient_id === patientId);
          if (existing) return { data: existing, error: null };
          const patient = tables.patients.find((p) => p.id === patientId);
          if (!patient) return { data: null, error: { code: "P0002", message: "Patient not found" } };
          const nowIso = new Date().toISOString();
          const actorName = String(params._actor_name || "موظف");
          let mrn = String(patient.file_number || "").trim();
          if (!mrn) {
            const settingsRow = tables.emr_settings.find((s) => Number(s.id) === 1);
            const rawPrefix =
              settingsRow && settingsRow.medical_code_prefix !== undefined && settingsRow.medical_code_prefix !== null
                ? String(settingsRow.medical_code_prefix)
                : "PAT";
            const prefix = rawPrefix.trim().replace(/[^A-Za-z0-9_/-]/g, "").slice(0, 16).toUpperCase();
            let nextNum = Math.max(Math.floor(Number(settingsRow?.medical_code_next_number) || 1001), 1);
            for (let attempt = 0; attempt < 10000; attempt++) {
              mrn = !prefix
                ? String(nextNum)
                : prefix.endsWith("-") || prefix.endsWith("_") || prefix.endsWith("/")
                  ? `${prefix}${nextNum}`
                  : `${prefix}-${nextNum}`;
              const upperCand = mrn.toUpperCase();
              const taken =
                tables.patients.some((p) => String(p.file_number || "").trim().toUpperCase() === upperCand) ||
                tables.emr_medical_records.some((r) => String(r.mrn || "").trim().toUpperCase() === upperCand);
              if (!taken) break;
              nextNum += 1;
            }
            if (settingsRow) {
              settingsRow.medical_code_next_number = Math.min(nextNum + 1, 999999999);
              settingsRow.updated_at = nowIso;
            }
            patient.file_number = mrn;
            patient.updated_at = nowIso;
          }
          const rec: Row = {
            id: crypto.randomUUID(),
            patient_id: patientId,
            mrn,
            blood_group: null,
            emergency_contact_name: null,
            emergency_contact_phone: null,
            general_summary: null,
            is_active: true,
            created_by_staff_id: uid || null,
            created_by_staff_name: actorName,
            updated_by_staff_id: uid || null,
            updated_by_staff_name: actorName,
            created_at: nowIso,
            updated_at: nowIso,
          };
          tables.emr_medical_records.push(rec);
          tables.emr_medical_history.push({
            id: crypto.randomUUID(),
            medical_record_id: rec.id,
            patient_id: patientId,
            conditions: {
              diabetes: false,
              hypertension: false,
              cardiovascular: false,
              autoimmune: false,
              neurological: false,
              thyroid: false,
              renal: false,
            },
            drug_allergies: [],
            other_allergies: null,
            previous_ocular_surgeries: null,
            previous_ocular_trauma: null,
            chronic_eye_conditions: null,
            current_systemic_medications: null,
            current_ocular_medications: null,
            contact_lens_use: null,
            smoking_status: "unknown",
            family_ocular_history: {
              glaucoma: false,
              retinalDisease: false,
              keratoconus: false,
              highMyopia: false,
              cataractEarly: false,
            },
            free_text_notes: null,
            recorded_by_staff_id: uid || null,
            recorded_by_staff_name: actorName,
            recorded_at: nowIso,
            updated_at: nowIso,
          });
          tables.emr_audit_logs.push({
            id: crypto.randomUUID(),
            patient_id: patientId,
            medical_record_id: rec.id,
            encounter_id: null,
            actor_user_id: uid || null,
            actor_name: actorName,
            action_type: "EMR_RECORD_CREATED",
            entity_type: "emr_medical_record",
            entity_id: String(rec.id),
            reason: null,
            previous_values: null,
            new_values: { mrn: rec.mrn },
            created_at: nowIso,
          });
          persistMockTables();
          return { data: rec, error: null };
        }
        case "delete_emr_medical_record": {
          const uid = getActiveMockSession()?.user?.id || "";
          const canDelete =
            tables.user_roles.some((r) => r.user_id === uid && r.role === "admin") ||
            checkMockPermission(uid, "emr", "emr_delete");
          if (uid && !canDelete) {
            return { data: null, error: { code: "42501", message: "ليس لديك صلاحية حذف الملف الطبي" } };
          }
          const patientId = String(params._patient_id || "").trim();
          if (!patientId) {
            return { data: null, error: { code: "22023", message: "معرّف المريض مطلوب لحذف الملف الطبي" } };
          }
          const shouldDeletePatient = params._delete_patient_profile !== false;
          const actorName = String(params._actor_name || "مدير / موظف").trim().slice(0, 160) || "مدير / موظف";
          const patient = tables.patients.find((p) => String(p.id) === patientId) || null;
          const record = tables.emr_medical_records.find((r) => String(r.patient_id) === patientId) || null;
          if (!patient && !record) {
            return { data: null, error: { code: "P0002", message: "الملف الطبي غير موجود أو تم حذفه مسبقاً" } };
          }
          const recordId = record ? String(record.id) : null;
          const belongsToTarget = (row: Record<string, any>) =>
            String(row.patient_id || "") === patientId ||
            (recordId !== null && String(row.medical_record_id || "") === recordId);

          const encountersCount = tables.emr_encounters.filter(belongsToTarget).length;
          const storagePaths = tables.emr_attachments
            .filter((a) => belongsToTarget(a) && a.storage_path && String(a.storage_path).trim())
            .map((a) => String(a.storage_path));

          const rxIds = new Set(
            tables.emr_prescriptions.filter(belongsToTarget).map((rx) => String(rx.id)),
          );
          tables.emr_clinical_note_amendments = tables.emr_clinical_note_amendments.filter((r) => !belongsToTarget(r));
          tables.emr_prescription_items = tables.emr_prescription_items.filter((r) => !rxIds.has(String(r.prescription_id)));
          tables.emr_prescriptions = tables.emr_prescriptions.filter((r) => !belongsToTarget(r));
          tables.emr_encounter_procedures = tables.emr_encounter_procedures.filter((r) => !belongsToTarget(r));
          tables.emr_followups = tables.emr_followups.filter((r) => !belongsToTarget(r));
          tables.emr_investigations = tables.emr_investigations.filter((r) => !belongsToTarget(r));
          tables.emr_encounter_diagnoses = tables.emr_encounter_diagnoses.filter((r) => !belongsToTarget(r));
          tables.emr_visual_acuity = tables.emr_visual_acuity.filter((r) => !belongsToTarget(r));
          tables.emr_refraction = tables.emr_refraction.filter((r) => !belongsToTarget(r));
          tables.emr_iop_measurements = tables.emr_iop_measurements.filter((r) => !belongsToTarget(r));
          tables.emr_ophthalmic_examinations = tables.emr_ophthalmic_examinations.filter((r) => !belongsToTarget(r));
          tables.emr_attachments = tables.emr_attachments.filter((r) => !belongsToTarget(r));
          tables.emr_encounters = tables.emr_encounters.filter((r) => !belongsToTarget(r));
          tables.emr_medical_history = tables.emr_medical_history.filter((r) => !belongsToTarget(r));
          tables.emr_medical_records = tables.emr_medical_records.filter(
            (r) => String(r.patient_id || "") !== patientId && (recordId === null || String(r.id) !== recordId),
          );

          for (const log of tables.emr_audit_logs) {
            if (recordId !== null && String(log.medical_record_id || "") === recordId) {
              log.medical_record_id = null;
            }
            if (shouldDeletePatient && String(log.patient_id || "") === patientId) {
              log.patient_id = null;
            }
          }

          if (shouldDeletePatient) {
            tables.patients = tables.patients.filter((p) => String(p.id) !== patientId);
            const preserveTables = [
              "bookings",
              "operations",
              "patient_accounts",
              "patient_account_transactions",
              "patient_experience_evaluations",
              "complaints",
            ] as const;
            for (const tblName of preserveTables) {
              const rows = (tables as Record<string, any[]>)[tblName];
              if (!Array.isArray(rows)) continue;
              for (const row of rows) {
                if (String(row.patient_id || "") === patientId) {
                  row.patient_id = null;
                }
              }
            }
          }

          tables.emr_audit_logs.push({
            id: crypto.randomUUID(),
            patient_id: shouldDeletePatient ? null : patientId,
            medical_record_id: null,
            encounter_id: null,
            actor_user_id: uid || null,
            actor_name: actorName,
            action_type: "EMR_RECORD_DELETED",
            entity_type: "emr_medical_record",
            entity_id: recordId || patientId,
            reason: null,
            previous_values: {
              patientId,
              medicalRecordId: recordId,
              mrn: record?.mrn ?? null,
              fileNumber: patient?.file_number ?? null,
              patientName: patient?.full_name ?? null,
              encountersCount,
              attachmentsCount: storagePaths.length,
            },
            new_values: { deletedPatientProfile: shouldDeletePatient },
            created_at: new Date().toISOString(),
          });
          persistMockTables();
          return {
            data: {
              deleted: true,
              patient_id: patientId,
              medical_record_id: recordId,
              mrn: record?.mrn ?? null,
              file_number: patient?.file_number ?? null,
              deleted_patient_profile: shouldDeletePatient,
              storage_paths: storagePaths,
            },
            error: null,
          };
        }
        case "finalize_emr_clinical_note": {
          const uid = getActiveMockSession()?.user?.id || "";
          if (uid && !checkMockPermission(uid, "emr", "emr_finalize_clinical_notes")) {
            return { data: null, error: { code: "42501", message: "Permission denied: emr_finalize_clinical_notes required" } };
          }
          const encId = String(params._encounter_id || "");
          const idx = tables.emr_encounters.findIndex((e) => e.id === encId);
          if (idx < 0) return { data: null, error: { code: "P0002", message: "Encounter not found" } };
          const enc = tables.emr_encounters[idx];
          if (enc.clinical_notes_status === "finalized") return { data: enc, error: null };
          const nowIso = new Date().toISOString();
          const actorName = String(params._actor_name || "طبيب");
          const updated: Row = {
            ...enc,
            clinical_notes_status: "finalized",
            release_status: enc.release_status === "released" ? "released" : "confirmed",
            finalized_at: nowIso,
            finalized_by_staff_id: uid || null,
            finalized_by_staff_name: actorName,
            updated_by_staff_id: uid || null,
            updated_by_staff_name: actorName,
            updated_at: nowIso,
          };
          tables.emr_encounters[idx] = updated;
          tables.emr_audit_logs.push({
            id: crypto.randomUUID(),
            patient_id: updated.patient_id,
            medical_record_id: updated.medical_record_id,
            encounter_id: encId,
            actor_user_id: uid || null,
            actor_name: actorName,
            action_type: "CLINICAL_NOTE_FINALIZED",
            entity_type: "emr_encounter",
            entity_id: encId,
            reason: null,
            previous_values: null,
            new_values: { finalized_at: nowIso },
            created_at: nowIso,
          });
          persistMockTables();
          return { data: updated, error: null };
        }
        case "release_emr_encounter": {
          const uid = getActiveMockSession()?.user?.id || "";
          if (uid && !checkMockPermission(uid, "emr", "emr_finalize_clinical_notes")) {
            return { data: null, error: { code: "42501", message: "Permission denied: emr_finalize_clinical_notes required" } };
          }
          const encId = String(params._encounter_id || "");
          const idx = tables.emr_encounters.findIndex((e) => e.id === encId);
          if (idx < 0) return { data: null, error: { code: "P0002", message: "Encounter not found" } };
          const enc = tables.emr_encounters[idx];
          if (enc.clinical_notes_status !== "finalized") {
            return { data: null, error: { code: "P0001", message: "Encounter must be finalized/confirmed before releasing to patient summary" } };
          }
          if (enc.release_status === "released") return { data: enc, error: null };
          const nowIso = new Date().toISOString();
          const actorName = String(params._actor_name || "طبيب");
          const updated: Row = {
            ...enc,
            release_status: "released",
            released_at: nowIso,
            released_by_staff_id: uid || null,
            released_by_staff_name: actorName,
            updated_by_staff_id: uid || null,
            updated_by_staff_name: actorName,
            updated_at: nowIso,
          };
          tables.emr_encounters[idx] = updated;
          tables.emr_audit_logs.push({
            id: crypto.randomUUID(),
            patient_id: updated.patient_id,
            medical_record_id: updated.medical_record_id,
            encounter_id: encId,
            actor_user_id: uid || null,
            actor_name: actorName,
            action_type: "ENCOUNTER_RELEASED",
            entity_type: "emr_encounter",
            entity_id: encId,
            reason: null,
            previous_values: null,
            new_values: { released_at: nowIso },
            created_at: nowIso,
          });
          persistMockTables();
          return { data: updated, error: null };
        }
        case "amend_emr_clinical_note": {
          const uid = getActiveMockSession()?.user?.id || "";
          if (uid && !checkMockPermission(uid, "emr", "emr_manage_clinical_notes")) {
            return { data: null, error: { code: "42501", message: "Permission denied: emr_manage_clinical_notes required" } };
          }
          const reason = String(params._reason || "").trim();
          if (!reason) return { data: null, error: { code: "P0001", message: "Amendment reason is required" } };
          const encId = String(params._encounter_id || "");
          const idx = tables.emr_encounters.findIndex((e) => e.id === encId);
          if (idx < 0) return { data: null, error: { code: "P0002", message: "Encounter not found" } };
          const old = tables.emr_encounters[idx];
          const nowIso = new Date().toISOString();
          const actorName = String(params._actor_name || "طبيب");
          const prevSnap = {
            chief_complaint: old.chief_complaint ?? null,
            present_illness: old.present_illness ?? null,
            clinical_assessment: old.clinical_assessment ?? null,
            clinical_plan: old.clinical_plan ?? null,
            doctor_private_notes: old.doctor_private_notes ?? null,
          };
          const newSnap = {
            chief_complaint: params._chief_complaint ?? null,
            present_illness: params._present_illness ?? null,
            clinical_assessment: params._clinical_assessment ?? null,
            clinical_plan: params._clinical_plan ?? null,
            doctor_private_notes: params._doctor_private_notes ?? null,
          };
          const updated: Row = {
            ...old,
            ...newSnap,
            updated_by_staff_id: uid || null,
            updated_by_staff_name: actorName,
            updated_at: nowIso,
          };
          tables.emr_encounters[idx] = updated;
          tables.emr_clinical_note_amendments.push({
            id: crypto.randomUUID(),
            encounter_id: encId,
            medical_record_id: old.medical_record_id,
            patient_id: old.patient_id,
            previous_snapshot: prevSnap,
            amended_fields: newSnap,
            reason,
            amended_by_staff_id: uid || null,
            amended_by_name: actorName,
            amended_at: nowIso,
          });
          tables.emr_audit_logs.push({
            id: crypto.randomUUID(),
            patient_id: old.patient_id,
            medical_record_id: old.medical_record_id,
            encounter_id: encId,
            actor_user_id: uid || null,
            actor_name: actorName,
            action_type: "CLINICAL_NOTE_AMENDED",
            entity_type: "emr_encounter",
            entity_id: encId,
            reason,
            previous_values: prevSnap,
            new_values: newSnap,
            created_at: nowIso,
          });
          persistMockTables();
          return { data: updated, error: null };
        }
        case "resolve_public_campaign_attribution": {
          const rawRef = String(params._campaign_ref || "").trim();
          if (!rawRef) return { data: [], error: null };
          const matched = tables.marketing_campaigns.find(
            (mc) =>
              mc.is_archived !== true &&
              (mc.status === "مخططة" || mc.status === "نشطة") &&
              (String(mc.campaign_code || "").trim().toUpperCase() === rawRef.toUpperCase() ||
                String(mc.tracking_slug || "").trim().toLowerCase() === rawRef.toLowerCase()),
          );
          if (!matched) return { data: [], error: null };
          return {
            data: [
              {
                id: matched.id,
                campaign_name: matched.campaign_name,
                campaign_code: matched.campaign_code,
              },
            ],
            error: null,
          };
        }
        case "record_booking_marketing_attribution": {
          const bookingId = String(params._booking_id || "").trim();
          if (!bookingId) return { data: null, error: null };
          if (!tables.bookings.some((b) => String(b.id) === bookingId)) {
            return { data: null, error: null };
          }
          if (tables.marketing_booking_attributions.some((a) => String(a.booking_id) === bookingId)) {
            return { data: null, error: null };
          }
          let campaignId = params._campaign_id ? String(params._campaign_id) : null;
          const ref = String(params._campaign_ref || params._utm_campaign || "").trim() || null;
          if (!campaignId && ref) {
            const matched = tables.marketing_campaigns.find(
              (mc) =>
                String(mc.campaign_code || "").trim().toUpperCase() === ref.toUpperCase() ||
                String(mc.tracking_slug || "").trim().toLowerCase() === ref.toLowerCase(),
            );
            if (matched) campaignId = String(matched.id);
          }
          const channel = String(params._marketing_channel || params._utm_source || "").trim() || null;
          const utmSource = String(params._utm_source || "").trim() || null;
          if (!campaignId && !ref && !utmSource && !channel) {
            return { data: null, error: null };
          }
          const uid = getActiveMockSession()?.user?.id || null;
          const actorProfile = uid ? tables.profiles.find((p) => p.user_id === uid) : null;
          const attrId = crypto.randomUUID();
          const sourceVal = String(params._attribution_source || "utm_link");
          const validSource = ["utm_link", "campaign_ref", "manual_staff", "lead_conversion"].includes(sourceVal)
            ? sourceVal
            : "utm_link";
          tables.marketing_booking_attributions.push({
            id: attrId,
            booking_id: bookingId,
            campaign_id: campaignId,
            lead_id: params._lead_id ? String(params._lead_id) : null,
            campaign_ref: ref,
            marketing_channel: channel,
            utm_source: utmSource,
            utm_medium: String(params._utm_medium || "").trim() || null,
            utm_campaign: String(params._utm_campaign || "").trim() || null,
            utm_content: String(params._utm_content || "").trim() || null,
            utm_term: String(params._utm_term || "").trim() || null,
            attribution_source: validSource,
            attributed_by_staff_id: uid,
            attributed_by_name: actorProfile ? String(actorProfile.name || "") : null,
            created_at: new Date().toISOString(),
          });
          persistMockTables();
          return { data: attrId, error: null };
        }
        case "backup_export": {
          const exportedTables: Record<string, Row[]> = {};
          for (const [tableName, rows] of Object.entries(tables)) {
            if (tableName === "payment_gateway_secrets") continue;
            exportedTables[tableName] = cloneMockValue(Array.isArray(rows) ? rows : []);
          }
          return {
            data: {
              format: "barrada-backup-v1",
              exported_at: new Date().toISOString(),
              tables: exportedTables,
            },
            error: null,
          };
        }
        case "backup_restore": {
          const payload = (params._payload || params) as Record<string, unknown>;
          const rawTables = payload?.tables as Record<string, unknown> | undefined;
          if (
            !payload ||
            payload.format !== "barrada-backup-v1" ||
            !rawTables ||
            typeof rawTables !== "object" ||
            Array.isArray(rawTables)
          ) {
            return { data: null, error: { code: "22023", message: "ملف النسخة الاحتياطية غير صالح" } };
          }

          const summary: Record<string, number> = {};
          for (const [tableName, rawRows] of Object.entries(rawTables)) {
            if (tableName === "payment_gateway_secrets" || !Array.isArray(rawRows) || rawRows.length === 0) {
              continue;
            }
            if (!Array.isArray(tables[tableName])) {
              tables[tableName] = [];
            }
            if (tableName === "app_settings") {
              const validSettingsRows = rawRows
                .filter((r): r is Row => Boolean(r && typeof r === "object" && !Array.isArray(r)))
                .map((r) => cloneMockValue(r));
              if (validSettingsRows.length > 0) {
                tables.app_settings = validSettingsRows;
                summary.app_settings = validSettingsRows.length;
              }
              continue;
            }

            const targetRows = tables[tableName];
            let count = 0;
            for (const rawRow of rawRows) {
              if (!rawRow || typeof rawRow !== "object" || Array.isArray(rawRow)) continue;
              const incoming = cloneMockValue(rawRow as Row);
              const matchIdx = findMatchingRestoreRowIndex(tableName, targetRows, incoming);
              if (matchIdx >= 0) {
                targetRows[matchIdx] = { ...targetRows[matchIdx], ...incoming };
              } else {
                targetRows.push(incoming);
              }
              count++;
            }
            if (count > 0) summary[tableName] = count;
          }

          syncProfilesToMockAuth(tables.profiles || []);
          if (mockSessionUserId) {
            const activeUser = mockAuthUsers.find((u) => u.id === mockSessionUserId);
            if (activeUser) syncUserToTables(activeUser);
          }

          persistMockTables();
          return {
            data: {
              restored: summary,
              backup_date: (payload.exported_at as string | undefined) ?? null,
            },
            error: null,
          };
        }
        default:
          return { data: null, error: null };
      }
    },
    auth: {
      getSession: async () => ({ data: { session: getActiveMockSession() }, error: null }),
      getUser: async () => {
        const session = getActiveMockSession();
        return { data: { user: session?.user ?? null }, error: null };
      },
      getClaims: async (token?: string) => {
        const active = getActiveMockSession();
        const jwt = token || active?.access_token;
        if (!jwt) return { data: null, error: { message: "No active session" } };
        try {
          const payloadPart = jwt.split(".")[1];
          const b64 = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
          const claims = JSON.parse(atob(b64)) as Record<string, unknown>;
          return { data: { claims }, error: null };
        } catch {
          return { data: null, error: { message: "Invalid token" } };
        }
      },
      onAuthStateChange: (
        callback: (event: string, session: ReturnType<typeof buildMockSession> | null) => void,
      ) => {
        authListeners.add(callback);
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                authListeners.delete(callback);
              },
            },
          },
        };
      },
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        hydrateMockAuth();
        const normalizedEmail = String(email || "").trim().toLowerCase();
        if (!normalizedEmail || !password) {
          return {
            data: { user: null, session: null },
            error: { message: "Invalid login credentials" },
          };
        }

        let user = mockAuthUsers.find((u) => u.email.toLowerCase() === normalizedEmail);
        if (user) {
          if (user.password !== password) {
            return {
              data: { user: null, session: null },
              error: { message: "Invalid login credentials" },
            };
          }
          const profile = tables.profiles.find((p) => p.user_id === user!.id);
          if (profile && profile.is_active === false) {
            return {
              data: { user: null, session: null },
              error: { message: "Account is disabled" },
            };
          }
        } else {
          const handle = normalizedEmail.split("@")[0] || "admin";
          user = {
            id: crypto.randomUUID(),
            email: normalizedEmail,
            password,
            name: handle,
            username: handle,
            login_username: handle,
            role: "admin",
          };
          mockAuthUsers.push(user);
          syncUserToTables(user);
        }

        mockSessionUserId = user.id;
        persistMockAuth();
        const session = buildMockSession(user);
        notifyAuthListeners("SIGNED_IN", session);
        return { data: { user: session.user, session }, error: null };
      },
      signUp: async ({ email, password }: { email: string; password: string }) => {
        hydrateMockAuth();
        const normalizedEmail = String(email || "").trim().toLowerCase();
        if (mockAuthUsers.some((u) => u.email.toLowerCase() === normalizedEmail)) {
          return {
            data: { user: null, session: null },
            error: { message: "User already registered" },
          };
        }
        const handle = normalizedEmail.split("@")[0] || "staff";
        const newUser: MockAuthUser = {
          id: crypto.randomUUID(),
          email: normalizedEmail,
          password,
          name: handle,
          username: handle,
          login_username: handle,
          role: "staff",
        };
        mockAuthUsers.push(newUser);
        syncUserToTables(newUser);
        mockSessionUserId = newUser.id;
        persistMockAuth();
        const session = buildMockSession(newUser);
        notifyAuthListeners("SIGNED_IN", session);
        return { data: { user: session.user, session }, error: null };
      },
      signOut: async () => {
        mockSessionUserId = null;
        persistMockAuth();
        notifyAuthListeners("SIGNED_OUT", null);
        return { error: null };
      },
      admin: {
        createUser: async ({
          id,
          email,
          password,
          user_metadata,
        }: {
          id?: string;
          email: string;
          password: string;
          user_metadata?: { name?: string; username?: string; login_username?: string; role?: "admin" | "staff" };
        }) => {
          hydrateMockAuth();
          const normalizedEmail = String(email || "").trim().toLowerCase();
          if (mockAuthUsers.some((u) => u.email.toLowerCase() === normalizedEmail)) {
            return {
              data: { user: null },
              error: { message: "A user with this email address has already been registered" },
            };
          }
          const handle = normalizedEmail.split("@")[0] || "staff";
          const created: MockAuthUser = {
            id: id || crypto.randomUUID(),
            email: normalizedEmail,
            password,
            name: user_metadata?.name || handle,
            username: user_metadata?.username || handle,
            login_username: user_metadata?.login_username || handle,
            role: user_metadata?.role === "admin" ? "admin" : "staff",
          };
          mockAuthUsers.push(created);
          syncUserToTables(created);
          persistMockAuth();
          return { data: { user: toSupabaseUser(created) }, error: null };
        },
        listUsers: async () => {
          hydrateMockAuth();
          return { data: { users: mockAuthUsers.map(toSupabaseUser) }, error: null };
        },
        updateUserById: async (userId: string, attrs: { password?: string }) => {
          hydrateMockAuth();
          const target = mockAuthUsers.find((u) => u.id === userId);
          if (!target) {
            return { data: { user: null }, error: { message: "User not found" } };
          }
          if (typeof attrs.password === "string") {
            target.password = attrs.password;
            persistMockAuth();
          }
          return { data: { user: toSupabaseUser(target) }, error: null };
        },
      },
    },
    channel: () => channelMock(),
    removeChannel: async (ch?: { unsubscribe?: () => Promise<unknown> }) => {
      if (ch?.unsubscribe) await ch.unsubscribe();
      return "ok";
    },
    removeAllChannels: async () => {
      mockRealtimeListeners.clear();
      return [];
    },
    storage: (() => {
      const MOCK_STORAGE_KEY = "barada_mock_storage_v1";
      const mockStorageFiles = new Map<string, { dataUrl: string | null; blob?: Blob }>();
      try {
        if (typeof localStorage !== "undefined") {
          const raw = localStorage.getItem(MOCK_STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as Record<string, string>;
            if (parsed && typeof parsed === "object") {
              for (const [k, v] of Object.entries(parsed)) {
                if (typeof v === "string" && v) {
                  mockStorageFiles.set(k, { dataUrl: v });
                }
              }
            }
          }
        }
      } catch {
        // Ignore storage read errors
      }
      const persistMockStorage = () => {
        try {
          if (typeof localStorage === "undefined") return;
          const out: Record<string, string> = {};
          let totalChars = 0;
          for (const [k, v] of mockStorageFiles.entries()) {
            if (!v.dataUrl) continue;
            if (totalChars + v.dataUrl.length > 3_500_000) continue;
            out[k] = v.dataUrl;
            totalChars += v.dataUrl.length;
          }
          localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(out));
        } catch {
          // Ignore quota errors
        }
      };
      const storageKey = (bucketId: string | undefined, rawPath: string) => {
        const cleanBucket = bucketId || "default";
        const cleanPath = String(rawPath || "")
          .trim()
          .replace(/^\/+/, "")
          .replace(new RegExp(`^${cleanBucket}/`), "");
        return `${cleanBucket}/${cleanPath}`;
      };
      const dataUrlToBlob = (dataUrl: string): Blob | null => {
        try {
          const commaIdx = dataUrl.indexOf(",");
          if (commaIdx <= 0) return null;
          const header = dataUrl.slice(0, commaIdx);
          const payload = dataUrl.slice(commaIdx + 1);
          const mimeMatch = header.match(/^data:([^;,]+)/i);
          const mime = mimeMatch ? mimeMatch[1] : "application/octet-stream";
          if (/;base64$/i.test(header)) {
            if (typeof atob === "function") {
              const binary = atob(payload);
              const bytes = new Uint8Array(binary.length);
              for (let i = 0; i < binary.length; i += 1) {
                bytes[i] = binary.charCodeAt(i);
              }
              return new Blob([bytes], { type: mime });
            }
            if (typeof Buffer !== "undefined") {
              return new Blob([Buffer.from(payload, "base64")], { type: mime });
            }
            return null;
          }
          return new Blob([decodeURIComponent(payload)], { type: mime });
        } catch {
          return null;
        }
      };
      const fileBodyToDataUrl = async (body: unknown, contentType?: string): Promise<string | null> => {
        if (typeof body === "string") {
          if (/^(data:|blob:|https?:\/\/)/i.test(body)) return body;
          const mime = contentType || "text/plain";
          return `data:${mime};charset=utf-8,${encodeURIComponent(body)}`;
        }
        if (body instanceof Blob) {
          const mime = body.type || contentType || "application/octet-stream";
          if (typeof FileReader !== "undefined") {
            const readerResult = await new Promise<string | null>((resolve) => {
              try {
                const reader = new FileReader();
                reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
                reader.onerror = () => resolve(null);
                reader.readAsDataURL(body);
              } catch {
                resolve(null);
              }
            });
            if (readerResult) {
              if (!body.type && contentType && /^data:(?:application\/octet-stream)?;/i.test(readerResult)) {
                return readerResult.replace(/^data:(?:application\/octet-stream)?;/i, `data:${contentType};`);
              }
              return readerResult;
            }
          }
          if (typeof body.arrayBuffer === "function") {
            const bytes = new Uint8Array(await body.arrayBuffer());
            let binary = "";
            const chunk = 0x8000;
            for (let i = 0; i < bytes.length; i += chunk) {
              binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
            }
            if (typeof btoa === "function") {
              return `data:${mime};base64,${btoa(binary)}`;
            }
            if (typeof Buffer !== "undefined") {
              return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
            }
          }
        }
        return null;
      };

      return {
        from: (bucketId?: string) => ({
          upload: async (path: string, fileBody?: unknown, options?: { contentType?: string }) => {
            if (bucketId === "emr-attachments") {
              const uid = getActiveMockSession()?.user?.id || "";
              if (uid && !checkMockPermission(uid, "emr", "emr_manage_attachments")) {
                return { data: null, error: { message: "Permission denied" } };
              }
            }
            if (bucketId === "marketing-assets") {
              const uid = getActiveMockSession()?.user?.id || "";
              if (!uid || !checkMockPermission(uid, "marketing", "marketing_manage_creatives")) {
                return { data: null, error: { message: "Permission denied" } };
              }
            }
            const dataUrl = await fileBodyToDataUrl(fileBody, options?.contentType);
            const blob =
              fileBody instanceof Blob
                ? fileBody
                : typeof fileBody === "string"
                  ? new Blob([fileBody], { type: options?.contentType || "text/plain" })
                  : undefined;
            mockStorageFiles.set(storageKey(bucketId, path), {
              dataUrl,
              blob,
            });
            persistMockStorage();
            return { data: { path }, error: null };
          },
          getPublicUrl: (path: string) => {
            if (bucketId === "emr-attachments") {
              return { data: { publicUrl: "" } };
            }
            const entry = mockStorageFiles.get(storageKey(bucketId, path));
            return {
              data: { publicUrl: entry?.dataUrl || path },
            };
          },
          createSignedUrl: async (path: string, expiresIn = 300) => {
            if (bucketId === "emr-attachments") {
              const uid = getActiveMockSession()?.user?.id || "";
              if (uid && !checkMockPermission(uid, "emr", "emr_view") && !checkMockPermission(uid, "emr", "emr_manage_attachments")) {
                return { data: null, error: { message: "Permission denied" } };
              }
              return {
                data: { signedUrl: `signed://emr-attachments/${path}?token=${encodeURIComponent(crypto.randomUUID())}&exp=${expiresIn}` },
                error: null,
              };
            }
            const entry = mockStorageFiles.get(storageKey(bucketId, path));
            if (entry?.dataUrl) {
              return { data: { signedUrl: entry.dataUrl }, error: null };
            }
            return { data: { signedUrl: path }, error: null };
          },
          download: async (path: string) => {
            if (bucketId === "emr-attachments") {
              const uid = getActiveMockSession()?.user?.id || "";
              if (
                uid &&
                !checkMockPermission(uid, "emr", "emr_view") &&
                !checkMockPermission(uid, "emr", "emr_view_patient_history") &&
                !checkMockPermission(uid, "emr", "emr_manage_attachments") &&
                !checkMockPermission(uid, "emr", "emr_manage_investigations") &&
                !checkMockPermission(uid, "emr", "emr_manage_lab_results") &&
                !checkMockPermission(uid, "emr", "emr_edit")
              ) {
                return { data: null, error: { message: "Permission denied" } };
              }
            }
            const entry = mockStorageFiles.get(storageKey(bucketId, path));
            if (entry?.blob) {
              return { data: entry.blob, error: null };
            }
            if (entry?.dataUrl) {
              const converted = dataUrlToBlob(entry.dataUrl);
              if (converted) {
                entry.blob = converted;
                return { data: converted, error: null };
              }
            }
            return { data: null, error: { message: "Object not found" } };
          },
          remove: async (paths: string[]) => {
            for (const p of paths || []) {
              mockStorageFiles.delete(storageKey(bucketId, p));
            }
            persistMockStorage();
            return { data: [], error: null };
          },
        }),
      };
    })(),
  };

  return client as unknown as SupabaseClient<Database>;
}
