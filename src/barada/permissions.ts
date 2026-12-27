// One permission per dashboard section, in the same order as the side menu.
// The Users and electronic-payment settings sections stay manager-only because the
// server only lets the manager change passwords, roles and payment keys.

export type DashboardSection =
  | 'overview' | 'doctors' | 'bookings' | 'patient-queue' | 'operations' | 'patient-operations' | 'emr' | 'reminders' | 'patient-stats'
  | 'intelligence' | 'payments' | 'accounting' | 'inventory' | 'contact-logs' | 'partners' | 'marketing' | 'hr' | 'services' | 'offers' | 'medical-videos' | 'hero-images'
  | 'complaints' | 'general-evaluation' | 'settings' | 'backup' | 'reports' | 'users' | 'paymob-settings';

export const PATIENT_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'patients_view', label: 'عرض ملفات المرضى', group: 'تسجيل وإدارة المرضى' },
  { id: 'patients_create', label: 'تسجيل مريض جديد', group: 'تسجيل وإدارة المرضى' },
  { id: 'patients_edit', label: 'تعديل بيانات المرضى', group: 'تسجيل وإدارة المرضى' },
  { id: 'patients_search', label: 'البحث عن المرضى', group: 'تسجيل وإدارة المرضى' },
  { id: 'patients_view_history', label: 'عرض سجل حجوزات المريض', group: 'تسجيل وإدارة المرضى' },
];

export const STAFF_BOOKING_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'staff_bookings_view', label: 'عرض حجوزات الموظفين', group: 'حجوزات الموظفين' },
  { id: 'staff_bookings_create', label: 'إضافة حجز بواسطة الموظف', group: 'حجوزات الموظفين' },
  { id: 'staff_bookings_edit', label: 'تعديل الحجوزات', group: 'حجوزات الموظفين' },
  { id: 'staff_bookings_cancel', label: 'إلغاء الحجوزات', group: 'حجوزات الموظفين' },
  { id: 'staff_bookings_delete', label: 'حذف الحجوزات نهائياً', group: 'حجوزات الموظفين' },
  { id: 'staff_bookings_view_all', label: 'عرض كافة الحجوزات (الموقع والموظفين)', group: 'حجوزات الموظفين' },
  { id: 'staff_bookings_view_own', label: 'عرض حجوزاته فقط', group: 'حجوزات الموظفين' },
  { id: 'staff_bookings_override_rules', label: 'استثناء قيود الحجز (بسبب موثق)', group: 'حجوزات الموظفين' },
  { id: 'staff_bookings_assign_employee', label: 'إسناد الحجز لموظف مسؤول', group: 'حجوزات الموظفين' },
];

export const ACCOUNTING_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'accounting_view', label: 'عرض قسم الحسابات ولوحة المؤشرات', group: 'قسم الحسابات' },
  { id: 'accounting_manage', label: 'إدارة عامة لقسم الحسابات', group: 'قسم الحسابات' },
  { id: 'accounting_revenue_view', label: 'عرض الإيرادات', group: 'قسم الحسابات' },
  { id: 'accounting_revenue_create', label: 'تسجيل الإيرادات', group: 'قسم الحسابات' },
  { id: 'accounting_revenue_edit', label: 'تعديل بيانات الإيرادات', group: 'قسم الحسابات' },
  { id: 'accounting_revenue_delete', label: 'عكس/إلغاء قيود الإيرادات', group: 'قسم الحسابات' },
  { id: 'accounting_expenses_view', label: 'عرض المصروفات', group: 'قسم الحسابات' },
  { id: 'accounting_expenses_create', label: 'تسجيل المصروفات', group: 'قسم الحسابات' },
  { id: 'accounting_expenses_edit', label: 'تعديل واعتماد المصروفات', group: 'قسم الحسابات' },
  { id: 'accounting_expenses_pay', label: 'سداد المصروفات', group: 'قسم الحسابات' },
  { id: 'accounting_expenses_delete', label: 'عكس/إلغاء قيود المصروفات', group: 'قسم الحسابات' },
  { id: 'accounting_accounts_view', label: 'عرض الخزائن والحسابات البنكية', group: 'قسم الحسابات' },
  { id: 'accounting_accounts_manage', label: 'إدارة الخزائن والحسابات البنكية', group: 'قسم الحسابات' },
  { id: 'accounting_transfers_create', label: 'إجراء التحويلات بين الحسابات', group: 'قسم الحسابات' },
  { id: 'accounting_receipts_create', label: 'إصدار سندات القبض', group: 'قسم الحسابات' },
  { id: 'accounting_receipts_view', label: 'عرض سندات القبض', group: 'قسم الحسابات' },
  { id: 'accounting_disbursements_create', label: 'إصدار سندات الصرف', group: 'قسم الحسابات' },
  { id: 'accounting_disbursements_view', label: 'عرض سندات الصرف', group: 'قسم الحسابات' },
  { id: 'accounting_reports_view', label: 'عرض التقارير المحاسبية', group: 'قسم الحسابات' },
  { id: 'accounting_reports_export', label: 'تصدير وطباعة التقارير المحاسبية', group: 'قسم الحسابات' },
  { id: 'accounting_manage_opening_balances', label: 'إدارة الأرصدة الافتتاحية', group: 'قسم الحسابات' },
  { id: 'accounting_manage_categories', label: 'إدارة تصنيفات الإيرادات والمصروفات', group: 'قسم الحسابات' },
  { id: 'accounting_manage_settings', label: 'إدارة إعدادات الحسابات', group: 'قسم الحسابات' },
  { id: 'accounting_view_sensitive_data', label: 'عرض البيانات والتفاصيل المالية الحساسة', group: 'قسم الحسابات' },
  { id: 'accounting_payroll_view', label: 'عرض مرتبات الموظفين والدفعات المرسلة من الموارد البشرية', group: 'قسم الحسابات' },
  { id: 'accounting_payroll_calculate', label: 'مراجعة واحتساب مرتبات الموظفين', group: 'قسم الحسابات' },
  { id: 'accounting_payroll_approve', label: 'اعتماد ورفض وإعادة كشف المرتبات للموارد البشرية', group: 'قسم الحسابات' },
  { id: 'accounting_payroll_register', label: 'ترحيل وتسجيل مصروف المرتبات في الحسابات', group: 'قسم الحسابات' },
  { id: 'accounting_payroll_pay', label: 'صرف رواتب وسلف الموظفين من الخزائن والبنوك', group: 'قسم الحسابات' },
  { id: 'accounting_view_operation_costs', label: 'عرض تكاليف وربحية عمليات المرضى', group: 'قسم الحسابات' },
  { id: 'accounting_view_inventory_financials', label: 'عرض السجلات والتقييم المالي للمخزن', group: 'قسم الحسابات' },
  { id: 'accounting_approve_purchase_expenses', label: 'اعتماد مصروفات وفواتير مشتريات المخزن', group: 'قسم الحسابات' },
];

export const PATIENT_BILLING_PAYMENT_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'patient_accounts_view', label: 'عرض حسابات المرضى والمستحقات', group: 'حسابات المرضى وتأكيد المدفوعات' },
  { id: 'patient_accounts_create', label: 'إنشاء قيود حسابات المرضى', group: 'حسابات المرضى وتأكيد المدفوعات' },
  { id: 'patient_accounts_edit', label: 'تعديل حسابات المرضى والخصومات', group: 'حسابات المرضى وتأكيد المدفوعات' },
  { id: 'patient_accounts_view_all', label: 'عرض حسابات كافة المرضى', group: 'حسابات المرضى وتأكيد المدفوعات' },
  { id: 'patient_accounts_view_own', label: 'عرض حسابات حجوزات الموظف فقط', group: 'حسابات المرضى وتأكيد المدفوعات' },
  { id: 'payment_confirm', label: 'تأكيد استلام المدفوعات (كامل)', group: 'حسابات المرضى وتأكيد المدفوعات' },
  { id: 'payment_confirm_partial', label: 'تأكيد استلام مدفوعات جزئية وتحصيل المتبقي', group: 'حسابات المرضى وتأكيد المدفوعات' },
  { id: 'payment_refund', label: 'تسجيل استرداد مبالغ للمرضى', group: 'حسابات المرضى وتأكيد المدفوعات' },
  { id: 'payment_reverse', label: 'عكس وإلغاء معاملات الدفع', group: 'حسابات المرضى وتأكيد المدفوعات' },
  { id: 'payment_view_history', label: 'عرض سجل وتاريخ معاملات الدفع', group: 'حسابات المرضى وتأكيد المدفوعات' },
  { id: 'accounting_view_patient_balances', label: 'عرض أرصدة ومستحقات المرضى في الحسابات والملف', group: 'حسابات المرضى وتأكيد المدفوعات' },
];

export const OFFER_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'view_offers', label: 'عرض العروض', group: 'العروض' },
  { id: 'create_offers', label: 'إضافة العروض', group: 'العروض' },
  { id: 'edit_offers', label: 'تعديل العروض', group: 'العروض' },
  { id: 'delete_offers', label: 'حذف العروض', group: 'العروض' },
  { id: 'manage_offer_visibility', label: 'التحكم في ظهور العروض', group: 'العروض' },
  { id: 'upload_offer_images', label: 'رفع وتغيير صور العروض', group: 'العروض' },
];

export const MEDICAL_VIDEO_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'medical_videos_view', label: 'عرض الفيديوهات الطبية', group: 'مكتبة الفيديوهات الطبية' },
  { id: 'medical_videos_create', label: 'إضافة فيديوهات طبية', group: 'مكتبة الفيديوهات الطبية' },
  { id: 'medical_videos_edit', label: 'تعديل الفيديوهات الطبية', group: 'مكتبة الفيديوهات الطبية' },
  { id: 'medical_videos_delete', label: 'حذف الفيديوهات الطبية', group: 'مكتبة الفيديوهات الطبية' },
  { id: 'medical_videos_publish', label: 'نشر وإلغاء نشر الفيديوهات', group: 'مكتبة الفيديوهات الطبية' },
  { id: 'medical_videos_manage_categories', label: 'إدارة أقسام الفيديوهات الطبية', group: 'مكتبة الفيديوهات الطبية' },
  { id: 'medical_videos_upload', label: 'رفع ملفات الفيديو والصور المصغرة', group: 'مكتبة الفيديوهات الطبية' },
  { id: 'medical_videos_manage_featured', label: 'التحكم في الفيديوهات المميزة', group: 'مكتبة الفيديوهات الطبية' },
];

export const PARTNER_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'manage_partners', label: 'الوصول الأساسي لشركاء النجاح (توافق سابق)', group: 'شركاء النجاح' },
  { id: 'partners_view', label: 'عرض قسم شركاء النجاح', group: 'شركاء النجاح' },
  { id: 'partners_view_dashboard', label: 'عرض لوحة مؤشرات شركاء النجاح', group: 'شركاء النجاح' },
  { id: 'partners_view_organizations', label: 'عرض الجهات المتعاقدة', group: 'شركاء النجاح' },
  { id: 'partners_create_organizations', label: 'إضافة جهة متعاقدة', group: 'شركاء النجاح' },
  { id: 'partners_edit_organizations', label: 'تعديل بيانات جهة متعاقدة', group: 'شركاء النجاح' },
  { id: 'partners_delete_organizations', label: 'حذف جهة متعاقدة', group: 'شركاء النجاح' },
  { id: 'partners_manage_contacts', label: 'إدارة مسؤولي التواصل', group: 'شركاء النجاح' },
  { id: 'partners_view_activities', label: 'عرض الزيارات والاجتماعات', group: 'شركاء النجاح' },
  { id: 'partners_create_activities', label: 'إضافة زيارات واجتماعات', group: 'شركاء النجاح' },
  { id: 'partners_edit_activities', label: 'تعديل الزيارات والاجتماعات', group: 'شركاء النجاح' },
  { id: 'partners_delete_activities', label: 'حذف الزيارات والاجتماعات', group: 'شركاء النجاح' },
  { id: 'partners_view_contracts', label: 'عرض العقود وتفاصيلها', group: 'شركاء النجاح' },
  { id: 'partners_create_contracts', label: 'إنشاء عقود جديدة', group: 'شركاء النجاح' },
  { id: 'partners_edit_contracts', label: 'تعديل العقود', group: 'شركاء النجاح' },
  { id: 'partners_delete_contracts', label: 'حذف العقود', group: 'شركاء النجاح' },
  { id: 'partners_renew_contracts', label: 'تجديد العقود', group: 'شركاء النجاح' },
  { id: 'partners_manage_contract_documents', label: 'إدارة مرفقات العقود والأنشطة', group: 'شركاء النجاح' },
  { id: 'partners_view_referrals', label: 'عرض المرضى المحولين وإحصائياتهم', group: 'شركاء النجاح' },
  { id: 'partners_view_revenue', label: 'عرض إيرادات شركاء النجاح', group: 'شركاء النجاح' },
  { id: 'partners_view_financial_reports', label: 'عرض التقارير المالية للتعاقدات', group: 'شركاء النجاح' },
  { id: 'partners_export_reports', label: 'تصدير وطباعة تقارير شركاء النجاح', group: 'شركاء النجاح' },
  { id: 'partners_view_followups', label: 'عرض مهام المتابعة', group: 'شركاء النجاح' },
  { id: 'partners_create_followups', label: 'إنشاء مهام متابعة', group: 'شركاء النجاح' },
  { id: 'partners_edit_followups', label: 'تعديل وإغلاق مهام المتابعة', group: 'شركاء النجاح' },
  { id: 'partners_assign_followups', label: 'تعيين مهام المتابعة للموظفين', group: 'شركاء النجاح' },
  { id: 'partners_manage_renewal_alerts', label: 'إدارة تنبيهات تجديد العقود', group: 'شركاء النجاح' },
  { id: 'partners_manage_settings', label: 'إدارة إعدادات شركاء النجاح', group: 'شركاء النجاح' },
];

export const GENERAL_EVALUATION_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'general_evaluation_view', label: 'عرض قسم التقييم العام ولوحة المؤشرات', group: 'التقييم العام' },
  { id: 'general_evaluation_manage', label: 'إدارة عامة لقسم التقييم العام', group: 'التقييم العام' },
  { id: 'general_evaluation_view_reports', label: 'عرض تقارير رضا المرضى والتحليلات', group: 'التقييم العام' },
  { id: 'general_evaluation_export', label: 'تصدير وطباعة تقارير التقييم العام', group: 'التقييم العام' },
  { id: 'general_evaluation_manage_settings', label: 'إدارة إعدادات التقييم العام', group: 'التقييم العام' },
  { id: 'general_evaluation_view_patient_details', label: 'عرض بيانات المريض الكاملة في التقييمات', group: 'التقييم العام' },
  { id: 'general_evaluation_manage_complaints', label: 'إدارة الشكاوى والمقترحات داخل التقييم العام', group: 'التقييم العام' },
  { id: 'general_evaluation_assign_complaints', label: 'تعيين مسؤول لمعالجة الشكاوى', group: 'التقييم العام' },
  { id: 'general_evaluation_resolve_complaints', label: 'حل وإغلاق الشكاوى وتسجيل الإجراءات', group: 'التقييم العام' },
  { id: 'general_evaluation_manage_followups', label: 'متابعة الشكاوى والتواصل مع المرضى', group: 'التقييم العام' },
  { id: 'general_evaluation_view_doctor_ratings', label: 'عرض تقارير وتقييمات الأطباء', group: 'التقييم العام' },
];

export const EMR_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'emr_view', label: 'عرض الملف الطبي الإلكتروني', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_create', label: 'إنشاء سجل وزيارة طبية جديدة', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_edit', label: 'تعديل بيانات الزيارة والملف الطبي', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_delete', label: 'حذف الملف الطبي نهائياً', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_view_patient_history', label: 'عرض الخط الزمني والتاريخ الطبي للمريض', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_manage_medical_history', label: 'إدارة التاريخ المرضي والحساسية', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_manage_diagnoses', label: 'إدارة التشخيصات الطبية', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_manage_examinations', label: 'إدارة الفحص الإكلينيكي للعين', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_manage_visual_acuity', label: 'إدارة قياسات حدة الإبصار', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_manage_refraction', label: 'إدارة قياسات الانكسار والنظارة', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_manage_iop', label: 'إدارة قياسات ضغط العين (IOP)', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_manage_investigations', label: 'طلب وإدارة الفحوصات والأشعة', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_manage_lab_results', label: 'إدارة نتائج التحاليل المعملية', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_manage_prescriptions', label: 'إصدار وإدارة الروشتات والعلاج', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_manage_medications_catalog', label: 'إدارة قاموس الأدوية والعلاجات', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_manage_procedures_catalog', label: 'إدارة قاموس الإجراءات الطبية', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_manage_clinical_notes', label: 'كتابة وتعديل ملاحظات الطبيب', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_finalize_clinical_notes', label: 'اعتماد وإغلاق الملاحظات الطبية نهائياً', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_manage_attachments', label: 'رفع وإدارة المرفقات الطبية الخاصة', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_view_operations_history', label: 'عرض سجل العمليات المرتبط بالملف الطبي', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_print', label: 'طباعة التقارير والروشتات الطبية', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_export', label: 'تصدير التقارير الطبية', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_manage_catalogs', label: 'إدارة القواميس الطبية والتشخيصات والقوالب', group: 'الملف الطبي الإلكتروني' },
  { id: 'emr_manage_settings', label: 'إدارة إعدادات الملف الطبي الإلكتروني', group: 'الملف الطبي الإلكتروني' },
];

export const QUEUE_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'queue_view', label: 'عرض قائمة انتظار المرضى', group: 'إدارة انتظار المرضى' },
  { id: 'queue_mark_arrived', label: 'تسجيل وصول المريض', group: 'إدارة انتظار المرضى' },
  { id: 'queue_mark_completed', label: 'تأكيد إنهاء الزيارة', group: 'إدارة انتظار المرضى' },
  { id: 'queue_mark_no_show', label: 'تسجيل لم يحضر', group: 'إدارة انتظار المرضى' },
  { id: 'queue_cancel_visit', label: 'إلغاء الزيارة في الانتظار', group: 'إدارة انتظار المرضى' },
  { id: 'queue_view_journey', label: 'عرض سجل رحلة المريض الزمني', group: 'إدارة انتظار المرضى' },
  { id: 'queue_correct_status', label: 'تصحيح حالة الانتظار بملاحظة موثقة', group: 'إدارة انتظار المرضى' },
  { id: 'queue_manage_ordering', label: 'إدارة ترتيب الانتظار ومناداة التالي والمراحل', group: 'إدارة انتظار المرضى' },
  { id: 'queue_view_reports', label: 'عرض تقارير وإحصائيات الانتظار', group: 'إدارة انتظار المرضى' },
  { id: 'queue_export_reports', label: 'تصدير وطباعة تقارير الانتظار', group: 'إدارة انتظار المرضى' },
  { id: 'queue_manage_settings', label: 'إدارة إعدادات انتظار المرضى', group: 'إدارة انتظار المرضى' },
];

export const CLINICAL_WORKFLOW_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'queue_view_examination_stages', label: 'عرض مراحل الفحص الإكلينيكي (1–4) في قائمة الانتظار', group: 'إدارة انتظار المرضى' },
  { id: 'queue_open_emr', label: 'فتح الملف الطبي تلقائياً أو يدوياً من قائمة الانتظار', group: 'إدارة انتظار المرضى' },
  { id: 'queue_correct_clinical_stage', label: 'تصحيح أو تخطي المراحل الطبية بمبرر موثق', group: 'إدارة انتظار المرضى' },
  { id: 'queue_view_stage_journey', label: 'عرض سجل رحلة المريض عبر المراحل الطبية', group: 'إدارة انتظار المرضى' },
  { id: 'queue_manage_public_display', label: 'إدارة إعدادات شاشة عرض الانتظار العامة', group: 'إدارة انتظار المرضى' },
  { id: 'emr_stage_measurements_manage', label: 'تسجيل وتعديل قياسات المرحلة الأولى (القياسات والفحوصات)', group: 'مراحل الكشف والفحص الإكلينيكي' },
  { id: 'emr_stage_measurements_complete', label: 'إنهاء مرحلة القياسات والفحوصات والانتقال للتحضير', group: 'مراحل الكشف والفحص الإكلينيكي' },
  { id: 'emr_stage_preparation_manage', label: 'إدارة مرحلة التحضير واتخاذ قرار قطرة التوسيع', group: 'مراحل الكشف والفحص الإكلينيكي' },
  { id: 'emr_stage_dilation_administer', label: 'تسجيل إعطاء قطرة التوسيع ومؤقت الانتظار', group: 'مراحل الكشف والفحص الإكلينيكي' },
  { id: 'emr_stage_dilation_complete', label: 'إنهاء مرحلة قطرة التوسيع أو تأكيد عدم الحاجة إليها', group: 'مراحل الكشف والفحص الإكلينيكي' },
  { id: 'emr_stage_consultant_view', label: 'عرض مرحلة كشف الاستشاري والوصول لبياناتها', group: 'مراحل الكشف والفحص الإكلينيكي' },
  { id: 'emr_stage_consultant_finalize', label: 'اعتماد كشف الاستشاري وإنهاء الزيارة', group: 'مراحل الكشف والفحص الإكلينيكي' },
];

export const DEVICE_INTEGRATION_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'devices_manage_settings', label: 'إدارة إعدادات وربط الأجهزة الطبية', group: 'ربط الأجهزة الطبية' },
  { id: 'devices_receive_measurements', label: 'استقبال قراءات الأجهزة الطبية عبر الجسر المحلي', group: 'ربط الأجهزة الطبية' },
  { id: 'devices_approve_pending_imports', label: 'مراجعة واعتماد أو رفض قراءات الأجهزة المعلقة', group: 'ربط الأجهزة الطبية' },
  { id: 'devices_view_logs', label: 'عرض سجلات اتصال وأخطاء الأجهزة الطبية', group: 'ربط الأجهزة الطبية' },
];

export const MARKETING_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'marketing_view_dashboard', label: 'عرض لوحة مؤشرات التسويق', group: 'إدارة التسويق والحملات التسويقية' },
  { id: 'marketing_view_campaigns', label: 'عرض الحملات التسويقية', group: 'إدارة التسويق والحملات التسويقية' },
  { id: 'marketing_create_campaigns', label: 'إنشاء حملات تسويقية جديدة', group: 'إدارة التسويق والحملات التسويقية' },
  { id: 'marketing_edit_campaigns', label: 'تعديل الحملات وحالتها وتسجيل النتائج', group: 'إدارة التسويق والحملات التسويقية' },
  { id: 'marketing_delete_archive_campaigns', label: 'أرشفة أو حذف الحملات التسويقية', group: 'إدارة التسويق والحملات التسويقية' },
  { id: 'marketing_manage_budgets', label: 'إدارة الميزانيات والإنفاق الفعلي', group: 'إدارة التسويق والحملات التسويقية' },
  { id: 'marketing_manage_creatives', label: 'إدارة المحتوى الإعلاني والمرفقات', group: 'إدارة التسويق والحملات التسويقية' },
  { id: 'marketing_view_leads', label: 'عرض العملاء المحتملين والاستفسارات', group: 'إدارة التسويق والحملات التسويقية' },
  { id: 'marketing_manage_leads', label: 'إضافة وتعديل العملاء المحتملين وربطهم', group: 'إدارة التسويق والحملات التسويقية' },
  { id: 'marketing_manage_lead_followups', label: 'تسجيل متابعات العملاء المحتملين', group: 'إدارة التسويق والحملات التسويقية' },
  { id: 'marketing_view_reports', label: 'عرض تقارير وتحليلات التسويق', group: 'إدارة التسويق والحملات التسويقية' },
  { id: 'marketing_export_reports', label: 'تصدير وطباعة تقارير التسويق', group: 'إدارة التسويق والحملات التسويقية' },
  { id: 'marketing_manage_settings', label: 'إدارة إعدادات وقنوات التسويق', group: 'إدارة التسويق والحملات التسويقية' },
];

export const HR_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'hr_view_employees', label: 'عرض بيانات الموظفين', group: 'الموارد البشرية (HR)' },
  { id: 'hr_manage_employees', label: 'إضافة وتعديل بيانات الموظفين ومرفقاتهم', group: 'الموارد البشرية (HR)' },
  { id: 'hr_archive_employees', label: 'تفعيل وأرشفة الموظفين', group: 'الموارد البشرية (HR)' },
  { id: 'hr_export_employees', label: 'تصدير وطباعة بيانات الموظفين', group: 'الموارد البشرية (HR)' },
  { id: 'hr_view_attendance', label: 'عرض الحضور والانصراف والتقارير الشهرية', group: 'الموارد البشرية (HR)' },
  { id: 'hr_manage_attendance', label: 'تسجيل وتعديل الحضور والانصراف يدوياً', group: 'الموارد البشرية (HR)' },
  { id: 'hr_manage_biometric', label: 'إدارة البصمة واستيراد سجلات الأجهزة', group: 'الموارد البشرية (HR)' },
  { id: 'hr_view_advances', label: 'عرض السلف وأرصدتها', group: 'الموارد البشرية (HR)' },
  { id: 'hr_request_advance', label: 'تقديم طلب سلفة', group: 'الموارد البشرية (HR)' },
  { id: 'hr_manage_advances', label: 'تسجيل وإدارة السلف', group: 'الموارد البشرية (HR)' },
  { id: 'hr_approve_advances', label: 'اعتماد ورفض طلبات السلف', group: 'الموارد البشرية (HR)' },
  { id: 'hr_view_deductions', label: 'عرض الجزاءات والخصومات', group: 'الموارد البشرية (HR)' },
  { id: 'hr_manage_deductions', label: 'إضافة وتعديل الجزاءات والخصومات', group: 'الموارد البشرية (HR)' },
  { id: 'hr_approve_deductions', label: 'اعتماد ورفض الجزاءات والخصومات', group: 'الموارد البشرية (HR)' },
  { id: 'hr_view_bonuses', label: 'عرض المكافآت والحوافز', group: 'الموارد البشرية (HR)' },
  { id: 'hr_manage_bonuses', label: 'إضافة وتعديل المكافآت والحوافز', group: 'الموارد البشرية (HR)' },
  { id: 'hr_approve_bonuses', label: 'اعتماد ورفض المكافآت والحوافز', group: 'الموارد البشرية (HR)' },
  { id: 'hr_view_salaries', label: 'عرض مفردات المرتب والبيانات المالية للموظفين', group: 'الموارد البشرية (HR)' },
  { id: 'hr_manage_salary_components', label: 'تعديل مفردات وهياكل المرتب', group: 'الموارد البشرية (HR)' },
  { id: 'hr_view_payroll', label: 'عرض كشف المرتبات', group: 'الموارد البشرية (HR)' },
  { id: 'hr_manage_payroll', label: 'إنشاء ومراجعة مسودات المرتبات', group: 'الموارد البشرية (HR)' },
  { id: 'hr_submit_payroll_to_accounting', label: 'إرسال دفعات المرتبات المعتمدة إلى الحسابات', group: 'الموارد البشرية (HR)' },
  { id: 'hr_approve_payroll', label: 'اعتماد وقفل وإعادة فتح كشف المرتبات', group: 'الموارد البشرية (HR)' },
  { id: 'hr_pay_payroll', label: 'تسجيل صرف الرواتب', group: 'الموارد البشرية (HR)' },
  { id: 'hr_export_payroll', label: 'تصدير وطباعة كشف المرتبات', group: 'الموارد البشرية (HR)' },
  { id: 'hr_view_reports', label: 'عرض تقارير وإحصائيات الموارد البشرية', group: 'الموارد البشرية (HR)' },
  { id: 'hr_export_reports', label: 'تصدير وطباعة تقارير الموارد البشرية', group: 'الموارد البشرية (HR)' },
  { id: 'hr_manage_settings', label: 'إدارة إعدادات وسياسات الموارد البشرية', group: 'الموارد البشرية (HR)' },
];

export const INVENTORY_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'inventory_view', label: 'عرض المخزن والأرصدة', group: 'المخزن' },
  { id: 'inventory_manage_items', label: 'إضافة وتعديل وأرشفة الأصناف', group: 'المخزن' },
  { id: 'inventory_manage_suppliers', label: 'إدارة الموردين', group: 'المخزن' },
  { id: 'inventory_manage_warehouses', label: 'إدارة المستودعات وربطها بالفروع', group: 'المخزن' },
  { id: 'inventory_create_purchases', label: 'إنشاء فواتير المشتريات (مسودة)', group: 'المخزن' },
  { id: 'inventory_receive_purchases', label: 'اعتماد استلام المشتريات وإضافة الرصيد', group: 'المخزن' },
  { id: 'inventory_view_batches', label: 'عرض تفاصيل التشغيلات وتواريخ الصلاحية', group: 'المخزن' },
  { id: 'inventory_issue', label: 'صرف وإرجاع المخزون', group: 'المخزن' },
  { id: 'inventory_transfer', label: 'التحويل بين المستودعات والفروع', group: 'المخزن' },
  { id: 'inventory_manage_expired_damaged', label: 'إدارة المخزون المنتهي والتالف والمحجور والإعدام', group: 'المخزن' },
  { id: 'inventory_approve_movements', label: 'اعتماد وعكس حركات المخزون', group: 'المخزن' },
  { id: 'inventory_stock_count', label: 'إجراء الجرد والتسويات المخزنية', group: 'المخزن' },
  { id: 'inventory_view_reports', label: 'عرض وتصدير تقارير المخزن', group: 'المخزن' },
  { id: 'inventory_view_financials', label: 'عرض الأسعار والتقييم المالي للمخزون', group: 'المخزن' },
];

export const PATIENT_OPS_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'patient_ops_view', label: 'عرض قسم عمليات المرضى', group: 'عمليات المرضى' },
  { id: 'patient_ops_create', label: 'إنشاء عملية مريض جديدة', group: 'عمليات المرضى' },
  { id: 'patient_ops_edit', label: 'تعديل بيانات وتواريخ العمليات', group: 'عمليات المرضى' },
  { id: 'patient_ops_record_consumables', label: 'إضافة وحجز مستهلكات العملية (مخطط)', group: 'عمليات المرضى' },
  { id: 'patient_ops_record_actual_consumption', label: 'تسجيل الاستهلاك الفعلي والتشغيلات بعد العملية', group: 'عمليات المرضى' },
  { id: 'patient_ops_approve_consumption', label: 'اعتماد إتمام العملية والخصم الفعلي من المخزن', group: 'عمليات المرضى' },
  { id: 'patient_ops_cancel', label: 'إلغاء العمليات وفك حجوزات المخزن', group: 'عمليات المرضى' },
  { id: 'patient_ops_view_reports', label: 'عرض وتصدير تقارير عمليات المرضى', group: 'عمليات المرضى' },
  { id: 'patient_ops_view_costs', label: 'عرض تكاليف المستهلكات وربحية العمليات', group: 'عمليات المرضى' },
];

export const DASHBOARD_PERMISSIONS: { id: string; label: string; group?: string }[] = [
  { id: 'view_overview', label: 'نظرة عامة' },
  { id: 'manage_doctors', label: 'إدارة الأطباء' },
  { id: 'manage_bookings', label: 'إدارة الحجوزات' },
  ...PATIENT_PERMISSIONS,
  ...STAFF_BOOKING_PERMISSIONS,
  ...QUEUE_PERMISSIONS,
  { id: 'manage_operations', label: 'إدارة سجل العمليات' },
  ...EMR_PERMISSIONS,
  ...CLINICAL_WORKFLOW_PERMISSIONS,
  ...DEVICE_INTEGRATION_PERMISSIONS,
  { id: 'manage_reminders', label: 'إدارة التذكيرات' },
  { id: 'view_reports', label: 'إحصائيات المرضى' },
  { id: 'view_intelligence', label: 'الذكاء الإداري' },
  { id: 'manage_payments', label: 'إدارة المدفوعات' },
  { id: 'review_instapay', label: 'مراجعة مدفوعات إنستاباي' },
  ...ACCOUNTING_PERMISSIONS,
  ...PATIENT_BILLING_PAYMENT_PERMISSIONS,
  { id: 'view_contact_logs', label: 'سجل الاتصالات والتذكيرات' },
  ...PARTNER_PERMISSIONS,
  ...MARKETING_PERMISSIONS,
  ...HR_PERMISSIONS,
  ...INVENTORY_PERMISSIONS,
  ...PATIENT_OPS_PERMISSIONS,
  { id: 'manage_content', label: 'إدارة الخدمات' },
  ...OFFER_PERMISSIONS,
  ...MEDICAL_VIDEO_PERMISSIONS,
  { id: 'manage_hero_images', label: 'إدارة الصور' },
  { id: 'manage_complaints', label: 'إدارة الشكاوى والمقترحات' },
  ...GENERAL_EVALUATION_PERMISSIONS,
  { id: 'manage_settings', label: 'الإعدادات العامة' },
  { id: 'manage_backup', label: 'النسخ الاحتياطي' },
  { id: 'branches_manage', label: 'إدارة الفروع وإعداداتها', group: 'إدارة الفروع المتعددة' },
  { id: 'branches_view_all', label: 'عرض كافة الفروع (إدارة مركزية)', group: 'إدارة الفروع المتعددة' },
  { id: 'branches_compare_reports', label: 'مقارنة تقارير وأداء الفروع', group: 'إدارة الفروع المتعددة' },
  { id: 'branches_manage_assignments', label: 'تعيين الموظفين والأطباء والخدمات للفروع', group: 'إدارة الفروع المتعددة' },
];

export const BRANCH_PERMISSIONS: { id: string; label: string; group: string }[] = [
  { id: 'branches_manage', label: 'إدارة الفروع وإعداداتها', group: 'إدارة الفروع المتعددة' },
  { id: 'branches_view_all', label: 'عرض كافة الفروع (إدارة مركزية)', group: 'إدارة الفروع المتعددة' },
  { id: 'branches_compare_reports', label: 'مقارنة تقارير وأداء الفروع', group: 'إدارة الفروع المتعددة' },
  { id: 'branches_manage_assignments', label: 'تعيين الموظفين والأطباء والخدمات للفروع', group: 'إدارة الفروع المتعددة' },
];

// A section opens when the user has any one of its permissions; an empty list means manager only.
export const SECTION_PERMISSIONS: Record<DashboardSection, string[]> = {
  overview: ['view_overview', 'branches_view_all', 'branches_compare_reports'],
  doctors: ['manage_doctors'],
  bookings: [
    'manage_bookings',
    ...STAFF_BOOKING_PERMISSIONS.map(p => p.id),
    ...PATIENT_PERMISSIONS.map(p => p.id),
  ],
  'patient-queue': [
    ...QUEUE_PERMISSIONS.map(p => p.id),
    ...CLINICAL_WORKFLOW_PERMISSIONS.map(p => p.id),
  ],
  operations: ['manage_operations'],
  'patient-operations': PATIENT_OPS_PERMISSIONS.map(p => p.id),
  emr: [
    ...EMR_PERMISSIONS.map(p => p.id),
    ...CLINICAL_WORKFLOW_PERMISSIONS.map(p => p.id),
    ...DEVICE_INTEGRATION_PERMISSIONS.map(p => p.id),
  ],
  reminders: ['manage_reminders'],
  'patient-stats': ['view_reports'],
  reports: ['view_reports'],
  intelligence: ['view_intelligence'],
  payments: [
    'manage_payments',
    'review_instapay',
    'payment_confirm',
    'payment_confirm_partial',
    'payment_refund',
    'payment_reverse',
    'payment_view_history',
  ],
  accounting: [
    ...ACCOUNTING_PERMISSIONS.map(p => p.id),
    ...PATIENT_BILLING_PAYMENT_PERMISSIONS.map(p => p.id),
  ],
  inventory: INVENTORY_PERMISSIONS.map(p => p.id),
  'contact-logs': ['view_contact_logs'],
  partners: PARTNER_PERMISSIONS.map(p => p.id),
  marketing: MARKETING_PERMISSIONS.map(p => p.id),
  hr: HR_PERMISSIONS.map(p => p.id),
  services: ['manage_content'],
  offers: OFFER_PERMISSIONS.map(p => p.id),
  'medical-videos': MEDICAL_VIDEO_PERMISSIONS.map(p => p.id),
  'hero-images': ['manage_hero_images'],
  complaints: ['manage_complaints'],
  'general-evaluation': GENERAL_EVALUATION_PERMISSIONS.map(p => p.id),
  settings: ['manage_settings', 'branches_manage', 'branches_manage_assignments'],
  backup: ['manage_backup'],
  users: [],
  'paymob-settings': [],
};

// Side menu order, used to pick the first section a staff member may open.
export const SECTION_ORDER: DashboardSection[] = [
  'overview', 'doctors', 'bookings', 'patient-queue', 'operations', 'patient-operations', 'emr', 'reminders', 'patient-stats', 'intelligence',
  'payments', 'accounting', 'inventory', 'contact-logs', 'partners', 'marketing', 'hr', 'services', 'offers', 'medical-videos', 'hero-images', 'general-evaluation', 'users',
  'settings', 'backup', 'paymob-settings',
];

export type PermissionUser = {
  role: 'admin' | 'staff';
  permissions: string[];
  branchScope?: 'all' | 'assigned';
  assignedBranchIds?: string[];
  defaultBranchId?: string | null;
} | null | undefined;

export function canAccessSection(user: PermissionUser, section: DashboardSection): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (section === 'medical-videos') {
    return (user.permissions || []).includes('medical_videos_view');
  }
  const needed = SECTION_PERMISSIONS[section] ?? [];
  return needed.some(p => (user.permissions || []).includes(p));
}

export function firstAccessibleSection(user: PermissionUser): DashboardSection | null {
  return SECTION_ORDER.find(s => canAccessSection(user, s)) ?? null;
}

const LEGACY_BOOKING_IMPLIED_PATIENT_PERMS = new Set([
  'patients_view',
  'patients_search',
  'patients_view_history',
]);

const LEGACY_BOOKING_IMPLIED_STAFF_BOOKING_PERMS = new Set([
  'staff_bookings_view',
  'staff_bookings_edit',
  'staff_bookings_cancel',
  'staff_bookings_view_all',
]);

const ACCOUNTING_MANAGE_EXCLUDED_PERMS = new Set([
  'accounting_manage_opening_balances',
  'accounting_manage_settings',
  'accounting_view_sensitive_data',
  'accounting_payroll_view',
  'accounting_payroll_calculate',
  'accounting_payroll_approve',
  'accounting_payroll_register',
  'accounting_payroll_pay',
]);

export function hasPatientPermission(user: PermissionUser, perm: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const perms = user.permissions || [];
  if (perms.includes(perm)) return true;
  return perms.includes('manage_bookings') && LEGACY_BOOKING_IMPLIED_PATIENT_PERMS.has(perm);
}

export function hasStaffBookingPermission(user: PermissionUser, perm: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const perms = user.permissions || [];
  if (perms.includes(perm)) return true;
  return perms.includes('manage_bookings') && LEGACY_BOOKING_IMPLIED_STAFF_BOOKING_PERMS.has(perm);
}

export function hasAccountingPermission(user: PermissionUser, perm: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const perms = user.permissions || [];
  if (perms.includes(perm)) return true;
  return perms.includes('accounting_manage') && !ACCOUNTING_MANAGE_EXCLUDED_PERMS.has(perm);
}

/**
 * Strict permission check for patient billing accounts and payment confirmations/refunds/reversals.
 * Viewing a booking or viewing a patient profile NEVER grants payment confirmation or financial balance access.
 */
export function hasPatientBillingPermission(user: PermissionUser, perm: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const perms = user.permissions || [];
  return perms.includes(perm);
}

const GENERAL_EVALUATION_MANAGE_IMPLIED = new Set([
  'general_evaluation_view',
  'general_evaluation_view_reports',
  'general_evaluation_manage_complaints',
  'general_evaluation_assign_complaints',
  'general_evaluation_resolve_complaints',
  'general_evaluation_manage_followups',
  'general_evaluation_view_doctor_ratings',
]);

export function hasGeneralEvaluationPermission(user: PermissionUser, perm: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const perms = user.permissions || [];
  if (perms.includes(perm)) return true;
  return perms.includes('general_evaluation_manage') && GENERAL_EVALUATION_MANAGE_IMPLIED.has(perm);
}

/**
 * Strict permission check for Electronic Medical Records (الملف الطبي الإلكتروني).
 * Never auto-granted by booking, patient profile, or accounting permissions.
 */
export function hasEmrPermission(user: PermissionUser, perm: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const perms = user.permissions || [];
  return perms.includes(perm);
}

/**
 * Strict permission checks for the 4-stage clinical workflow and medical device integration.
 * Device settings & pending import approval stay admin-only unless explicitly granted.
 */
export function hasClinicalWorkflowPermission(user: PermissionUser, perm: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return (user.permissions || []).includes(perm);
}

export function hasDevicePermission(user: PermissionUser, perm: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return (user.permissions || []).includes(perm);
}

/**
 * Allows looking up minimal patient demographics (name, phone, address, age) by Patient Code
 * inside the Operations Log without granting access to clinical EMR data or patient editing.
 */
export function canLookupOperationPatientDemographics(user: PermissionUser): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const perms = user.permissions || [];
  return (
    perms.includes('manage_operations') ||
    hasPatientPermission(user, 'patients_view') ||
    hasPatientPermission(user, 'patients_search') ||
    hasEmrPermission(user, 'emr_view')
  );
}

/**
 * Strict permission check for Patient Queue Management (إدارة انتظار المرضى).
 * Never auto-granted by booking, patient profile, or EMR permissions.
 */
export function hasQueuePermission(user: PermissionUser, perm: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const perms = user.permissions || [];
  return perms.includes(perm);
}

export function hasAnyQueuePermission(user: PermissionUser): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const perms = user.permissions || [];
  return QUEUE_PERMISSIONS.some(p => perms.includes(p.id));
}

/**
 * Strict permission check for Marketing & Campaigns Management (التسويق وإدارة الحملات التسويقية).
 * Never auto-granted by existing permissions.
 */
export function hasMarketingPermission(user: PermissionUser, perm: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const perms = user.permissions || [];
  return perms.includes(perm);
}

export function hasAnyMarketingPermission(user: PermissionUser): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const perms = user.permissions || [];
  return MARKETING_PERMISSIONS.some(p => perms.includes(p.id));
}

/**
 * Strict permission check for Human Resources Management (الموارد البشرية).
 * Never auto-granted by existing permissions or legacy staff roles.
 */
export function hasHrPermission(user: PermissionUser, perm: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const perms = user.permissions || [];
  return perms.includes(perm);
}

export function hasAnyHrPermission(user: PermissionUser): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const perms = user.permissions || [];
  return HR_PERMISSIONS.some(p => perms.includes(p.id));
}

export function canViewHrFinancials(user: PermissionUser): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return (
    hasHrPermission(user, 'hr_view_salaries') ||
    hasHrPermission(user, 'hr_manage_salary_components') ||
    hasHrPermission(user, 'hr_view_payroll') ||
    hasHrPermission(user, 'hr_manage_payroll') ||
    hasHrPermission(user, 'hr_submit_payroll_to_accounting') ||
    hasHrPermission(user, 'hr_approve_payroll') ||
    hasHrPermission(user, 'hr_pay_payroll') ||
    hasHrPermission(user, 'hr_export_payroll')
  );
}

/**
 * Strict permission checks for Inventory (المخزن) and Patient Operations (عمليات المرضى).
 * Never auto-granted by existing staff permissions.
 */
export function hasInventoryPermission(user: PermissionUser, perm: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return (user.permissions || []).includes(perm);
}

export function hasAnyInventoryPermission(user: PermissionUser): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const perms = user.permissions || [];
  return INVENTORY_PERMISSIONS.some(p => perms.includes(p.id));
}

export function hasPatientOpsPermission(user: PermissionUser, perm: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return (user.permissions || []).includes(perm);
}

export function hasAnyPatientOpsPermission(user: PermissionUser): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const perms = user.permissions || [];
  return PATIENT_OPS_PERMISSIONS.some(p => perms.includes(p.id));
}

/**
 * Multi-branch permission and isolation helpers.
 * Existing staff default to 'all' unless explicitly restricted to assigned branches.
 */
export function hasBranchPermission(user: PermissionUser, perm: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return (user.permissions || []).includes(perm);
}

export function isBranchRestrictedUser(user: PermissionUser): boolean {
  if (!user) return true;
  if (user.role === 'admin') return false;
  if ((user.permissions || []).includes('branches_view_all')) return false;
  return user.branchScope === 'assigned';
}

export function canViewAllBranches(user: PermissionUser): boolean {
  if (!user) return false;
  return !isBranchRestrictedUser(user);
}

export function canAccessBranch(user: PermissionUser, branchId: string | null | undefined): boolean {
  if (!user) return false;
  if (canViewAllBranches(user)) return true;
  if (!branchId) return false;
  return (user.assignedBranchIds || []).includes(branchId);
}

export function filterRowsByBranchScope<T>(
  rows: T[],
  user: PermissionUser,
  getBranchId: (row: T) => string | null | undefined,
): T[] {
  if (!user) return [];
  if (canViewAllBranches(user)) return rows;
  const allowed = new Set(user.assignedBranchIds || []);
  return rows.filter((row) => {
    const bid = getBranchId(row);
    return Boolean(bid && allowed.has(bid));
  });
}





