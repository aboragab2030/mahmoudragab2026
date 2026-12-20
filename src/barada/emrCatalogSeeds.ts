import type {
  EmrAnesthesiaOption,
  EmrDiagnosisCatalogItem,
  EmrInvestigationCatalogItem,
  EmrMedicationCatalogItem,
  EmrNoteTemplate,
  EmrPrescriptionTemplate,
  EmrProcedureCatalogItem,
  EmrSurgicalPreset,
} from './emrTypes';

export const VA_SNELLEN_OPTIONS: string[] = [
  '6/6',
  '6/7.5',
  '6/9',
  '6/12',
  '6/18',
  '6/24',
  '6/36',
  '6/60',
  '5/60',
  '3/60',
  '1/60',
  'CF',
  'HM',
  'LP',
  'NLP',
];

export const VA_MEASUREMENT_LABELS: Record<string, string> = {
  ucva: 'بدون نظارة (UCVA)',
  bcva: 'بأفضل تصحيح (BCVA)',
  near: 'القريب (Near)',
  pinhole: 'بالثقب الضيق (Pinhole)',
  presenting: 'عند الحضور (Presenting)',
  with_glasses: 'بالنظارة الحالية',
  with_contact_lenses: 'بالعدسات اللاصقة',
};

export const REFRACTION_TYPE_LABELS: Record<string, string> = {
  old_glasses: 'مقاس النظارة القديمة (Old Glasses)',
  objective: 'انكسار موضوعي / جهاز (Objective / Auto-Ref)',
  subjective: 'انكسار ذاتي (Subjective)',
  cycloplegic: 'بقطرة توسيع (Cycloplegic)',
  final_glasses: 'مقاس النظارة النهائي (Final Rx)',
};

export const IOP_METHOD_LABELS: Record<string, string> = {
  goldmann: 'جولدمان (Goldmann Applanation)',
  nct: 'جهاز الهواء (Non-Contact / Air Puff)',
  rebound: 'الارتداد (Rebound / iCare)',
  other: 'طريقة أخرى',
};

export const ENCOUNTER_TYPE_LABELS: Record<string, string> = {
  consultation: 'كشف عيادة',
  followup: 'متابعة',
  preop: 'تجهيز ما قبل العملية',
  postop: 'متابعة ما بعد العملية',
  emergency: 'طوارئ عيون',
};

export const FOLLOWUP_TYPE_LABELS: Record<string, string> = {
  routine: 'متابعة روتينية',
  postop: 'متابعة ما بعد العملية',
  glaucoma: 'متابعة ضغط العين',
  retina: 'متابعة الشبكية',
  refraction: 'مراجعة نظارة',
  other: 'متابعة أخرى',
};

export const LATERALITY_LABELS: Record<string, string> = {
  OD: 'العين اليمنى (OD)',
  OS: 'العين اليسرى (OS)',
  OU: 'كلتا العينين (OU)',
  systemic: 'جهازي / عام',
  'N/A': 'غير محدد',
};

export const ROUTE_LABELS: Record<string, string> = {
  OD: 'قطرة/علاج للعين اليمنى (OD)',
  OS: 'قطرة/علاج للعين اليسرى (OS)',
  OU: 'قطرة/علاج لكلتا العينين (OU)',
  oral: 'عن طريق الفم (Oral)',
  topical: 'موضعي (Topical)',
  systemic: 'جهازي (Systemic)',
  other: 'أخرى',
};

export const ATTACHMENT_CATEGORY_LABELS: Record<string, string> = {
  oct: 'أشعة OCT',
  fundus_photo: 'تصوير قاع العين',
  topography: 'طبوغرافية القرنية / البنتاكام',
  visual_field: 'مجال الإبصار (Visual Field)',
  b_scan: 'موجات فوق صوتية للعين (B-Scan)',
  lab_report: 'تقرير تحاليل معملية',
  external_report: 'تقرير طبي خارجي',
  consent: 'إقرار وموافقة طبية',
  other: 'مرفق آخر',
};

export const DIAGNOSIS_CATEGORIES: Record<string, string> = {
  A_refractive: 'أ. الأخطاء الانكسارية',
  B_anterior: 'ب. الجفون والملتحمة والقرنية والسطح الأمامي',
  C_lens: 'ج. العدسة (المياه البيضاء)',
  D_glaucoma: 'د. المياه الزرقاء وضغط العين (Glaucoma)',
  E_retina: 'هـ. الشبكية والجسم الزجاجي',
  F_uveitis: 'و. التهابات العنبية والقزحية (Uveitis)',
  G_pediatric: 'ز. الحول وعيون الأطفال',
  H_neuro: 'ح. أعصاب العين (Neuro-Ophthalmology)',
  I_oculoplastic: 'ط. تجميل الجفون ومحجر العين والقنوات الدمعية',
  J_trauma: 'ي. إصابات وطوارئ العيون',
};

export const MEDICATION_CATEGORIES: Record<string, string> = {
  lubricants: 'أ. مرطبات العين والدموع الاصطناعية',
  antibiotics: 'ب. المضادات الحيوية العينية والجهازية',
  corticosteroids: 'ج. الكورتيكوستيرويدات العينية',
  antibiotic_corticosteroid: 'د. مركبات المضاد الحيوي + الكورتيكوستيرويد',
  anti_inflammatory: 'هـ. مضادات الالتهاب غير الستيرويدية ومعدلات المناعة',
  anti_glaucoma: 'و. علاجات ضغط العين والمياه الزرقاء',
  antiallergic: 'ز. مضادات الحساسية العينية',
  antivirals: 'ح. مضادات الفيروسات العينية',
  antiviral_antifungal: 'ط. مضادات الفيروسات والفطريات',
  mydriatics: 'ي. قطرات توسيع الحدقة وشل التكيف',
  miotics: 'ك. القطرات المقبضة للحدقة (Miotics)',
  other: 'ل. علاجات ومكملات أخرى',
};

export const PROCEDURE_CATEGORIES: Record<string, string> = {
  cataract: 'أ. جراحات المياه البيضاء (Cataract)',
  refractive: 'ب. جراحات تصحيح الإبصار (Refractive)',
  lasik: 'ج. عمليات الليزك والفيمتو (LASIK / SMILE)',
  glaucoma: 'د. إجراءات وجراحات المياه الزرقاء (Glaucoma)',
  retina: 'هـ. جراحات الشبكية والجسم الزجاجي (Retina)',
  posterior_segment: 'و. تدخلات الجزء الخلفي للعين (Posterior Segment)',
  cornea: 'ز. إجراءات وجراحات القرنية (Cornea)',
  oculoplastic: 'ح. تجميل الجفون والقنوات الدمعية (Oculoplastic)',
  strabismus: 'ط. جراحات الحول وعيون الأطفال (Strabismus)',
  extraocular_muscle: 'ي. جراحات عضلات العين الخارجية (Extraocular Muscle)',
  trauma: 'ك. جراحات إصابات وطوارئ العيون (Ocular Trauma)',
  laser_procedures: 'ل. إجراءات الليزر العلاجي (Laser Procedures)',
  other: 'م. إجراءات طبية أخرى',
};

export const INVESTIGATION_CATEGORY_LABELS: Record<string, string> = {
  ophthalmic_imaging: 'أ. تصوير وفحوصات العين التخصصية',
  functional_diagnostic: 'ب. الفحوصات الوظيفية والتشخيصية للعين',
  systemic_investigations: 'ج. الفحوصات الطبية الجهازية',
  imaging: 'د. الأشعة والتصوير التشخيصي (Imaging)',
  cardiology: 'هـ. فحوصات وتقييم القلب والباطنة',
  preoperative: 'و. تجهيزات وتقييمات ما قبل الجراحة',
  laboratory: 'ز. التحاليل المعملية الطبية',
};

export const RELEASE_STATUS_LABELS: Record<string, string> = {
  draft: 'مسودة قيد التحرير',
  confirmed: 'مؤكدة / معتمدة إكلينيكياً',
  released: 'مُفرج عنها ومعتمدة بالكامل',
};

export const INVESTIGATION_STATUS_LABELS: Record<string, string> = {
  requested: 'مطلوب',
  scheduled: 'مجدول',
  completed: 'مكتمل (بنتيجة)',
  reviewed: 'تمت المراجعة الطبية',
  cancelled: 'ملغى',
};

export const SURGICAL_SEQUENCE_LABELS: Record<string, string> = {
  od_first: 'العين اليمنى أولاً (OD First)',
  os_first: 'العين اليسرى أولاً (OS First)',
  simultaneous: 'كلتا العينين معاً (Simultaneous)',
  single_eye: 'عين واحدة فقط (Single Eye)',
  staged: 'على مراحل متتابعة (Staged)',
  'N/A': 'غير محدد',
};

export const PROCEDURE_STATUS_LABELS: Record<string, string> = {
  proposed: 'مقترحة',
  planned: 'مخططة',
  scheduled: 'مجدولة',
  performed: 'تم إجراؤها',
  completed: 'مكتملة',
  cancelled: 'ملغاة',
};

export const SURGERY_PREREQUISITE_CATEGORY_LABELS: Record<string, string> = {
  ocular: 'فحوصات عينية وتخصصية',
  systemic_imaging: 'أشعة وفحوصات جهازية',
  cardiology: 'تقييم القلب والباطنة',
  preoperative: 'تجهيزات ما قبل الجراحة والتخدير',
  laboratory: 'تحاليل معملية',
};

// Pre-seeded Ophthalmology Diagnoses Catalog (Categories A–J)
export const SEED_DIAGNOSES_CATALOG: EmrDiagnosisCatalogItem[] = [
  // A. Refractive errors
  { id: 'diag-001', code: 'DX-A01', icd10Code: 'H52.1', category: 'A_refractive', nameAr: 'قصر النظر', nameEn: 'Myopia', isActive: true, isSystem: true },
  { id: 'diag-002', code: 'DX-A02', icd10Code: 'H52.0', category: 'A_refractive', nameAr: 'طول النظر', nameEn: 'Hyperopia', isActive: true, isSystem: true },
  { id: 'diag-003', code: 'DX-A03', icd10Code: 'H52.2', category: 'A_refractive', nameAr: 'الاستجماتيزم (اللابؤرية)', nameEn: 'Astigmatism', isActive: true, isSystem: true },
  { id: 'diag-004', code: 'DX-A04', icd10Code: 'H52.4', category: 'A_refractive', nameAr: 'طول النظر الشيخوخي', nameEn: 'Presbyopia', isActive: true, isSystem: true },
  { id: 'diag-005', code: 'DX-A05', icd10Code: 'H52.3', category: 'A_refractive', nameAr: 'تفاوت الانكسار بين العينين', nameEn: 'Anisometropia', isActive: true, isSystem: true },
  { id: 'diag-006', code: 'DX-A06', icd10Code: 'H44.2', category: 'A_refractive', nameAr: 'قصر النظر الشديد / المرضي', nameEn: 'High / Pathological Myopia', isActive: true, isSystem: true },
  // B. Eyelids, Conjunctiva, Cornea & Anterior Segment
  { id: 'diag-007', code: 'DX-B01', icd10Code: 'H01.0', category: 'B_anterior', nameAr: 'التهاب الجفون', nameEn: 'Blepharitis', isActive: true, isSystem: true },
  { id: 'diag-008', code: 'DX-B02', icd10Code: 'H00.1', category: 'B_anterior', nameAr: 'كيس دهني بالجفن (بردة)', nameEn: 'Chalazion', isActive: true, isSystem: true },
  { id: 'diag-009', code: 'DX-B03', icd10Code: 'H00.0', category: 'B_anterior', nameAr: 'شحاذ العين (دمل الجفن)', nameEn: 'Hordeolum / Stye', isActive: true, isSystem: true },
  { id: 'diag-010', code: 'DX-B04', icd10Code: 'H04.1', category: 'B_anterior', nameAr: 'جفاف العين', nameEn: 'Dry Eye Syndrome', isActive: true, isSystem: true },
  { id: 'diag-011', code: 'DX-B05', icd10Code: 'H10.1', category: 'B_anterior', nameAr: 'حساسية الملتحمة / التهاب الملتحمة التحسسي', nameEn: 'Allergic Conjunctivitis', isActive: true, isSystem: true },
  { id: 'diag-012', code: 'DX-B06', icd10Code: 'H10.0', category: 'B_anterior', nameAr: 'التهاب الملتحمة البكتيري', nameEn: 'Bacterial Conjunctivitis', isActive: true, isSystem: true },
  { id: 'diag-013', code: 'DX-B07', icd10Code: 'B30.9', category: 'B_anterior', nameAr: 'التهاب الملتحمة الفيروسي', nameEn: 'Viral Conjunctivitis', isActive: true, isSystem: true },
  { id: 'diag-014', code: 'DX-B08', icd10Code: 'H11.0', category: 'B_anterior', nameAr: 'الظفرة (لحمية العين)', nameEn: 'Pterygium', isActive: true, isSystem: true },
  { id: 'diag-015', code: 'DX-B09', icd10Code: 'H11.1', category: 'B_anterior', nameAr: 'الشحيمة بالملتحمة', nameEn: 'Pinguecula', isActive: true, isSystem: true },
  { id: 'diag-016', code: 'DX-B10', icd10Code: 'H18.6', category: 'B_anterior', nameAr: 'القرنية المخروطية', nameEn: 'Keratoconus', isActive: true, isSystem: true },
  { id: 'diag-017', code: 'DX-B11', icd10Code: 'H16.0', category: 'B_anterior', nameAr: 'قرحة القرنية', nameEn: 'Corneal Ulcer', isActive: true, isSystem: true },
  { id: 'diag-018', code: 'DX-B12', icd10Code: 'H16.9', category: 'B_anterior', nameAr: 'التهاب القرنية', nameEn: 'Keratitis', isActive: true, isSystem: true },
  { id: 'diag-019', code: 'DX-B13', icd10Code: 'S05.0', category: 'B_anterior', nameAr: 'خدش / سحجة بالقرنية', nameEn: 'Corneal Abrasion', isActive: true, isSystem: true },
  { id: 'diag-020', code: 'DX-B14', icd10Code: 'H18.2', category: 'B_anterior', nameAr: 'وذمة القرنية', nameEn: 'Corneal Edema', isActive: true, isSystem: true },
  { id: 'diag-021', code: 'DX-B15', icd10Code: 'H17.9', category: 'B_anterior', nameAr: 'عتامة / ندبة بالقرنية', nameEn: 'Corneal Scar / Opacity', isActive: true, isSystem: true },
  { id: 'diag-022', code: 'DX-B16', icd10Code: 'T15.0', category: 'B_anterior', nameAr: 'جسم غريب بالقرنية أو الملتحمة', nameEn: 'Corneal / Conjunctival Foreign Body', isActive: true, isSystem: true },
  { id: 'diag-023', code: 'DX-B17', icd10Code: 'H11.3', category: 'B_anterior', nameAr: 'نزيف تحت الملتحمة', nameEn: 'Subconjunctival Hemorrhage', isActive: true, isSystem: true },
  { id: 'diag-024', code: 'DX-B18', icd10Code: 'H15.1', category: 'B_anterior', nameAr: 'التهاب ظاهر الصلبة', nameEn: 'Episcleritis', isActive: true, isSystem: true },
  { id: 'diag-025', code: 'DX-B19', icd10Code: 'H15.0', category: 'B_anterior', nameAr: 'التهاب الصلبة', nameEn: 'Scleritis', isActive: true, isSystem: true },
  // C. Lens
  { id: 'diag-026', code: 'DX-C01', icd10Code: 'H25.9', category: 'C_lens', nameAr: 'المياه البيضاء الشيخوخية', nameEn: 'Senile Cataract', isActive: true, isSystem: true },
  { id: 'diag-027', code: 'DX-C02', icd10Code: 'H25.1', category: 'C_lens', nameAr: 'مياه بيضاء نووية', nameEn: 'Nuclear Cataract', isActive: true, isSystem: true },
  { id: 'diag-028', code: 'DX-C03', icd10Code: 'H25.0', category: 'C_lens', nameAr: 'مياه بيضاء قشرية', nameEn: 'Cortical Cataract', isActive: true, isSystem: true },
  { id: 'diag-029', code: 'DX-C04', icd10Code: 'H26.1', category: 'C_lens', nameAr: 'مياه بيضاء تحت المحفظة الخلفية', nameEn: 'Posterior Subcapsular Cataract', isActive: true, isSystem: true },
  { id: 'diag-030', code: 'DX-C05', icd10Code: 'Q12.0', category: 'C_lens', nameAr: 'مياه بيضاء خلقية', nameEn: 'Congenital Cataract', isActive: true, isSystem: true },
  { id: 'diag-031', code: 'DX-C06', icd10Code: 'H26.1', category: 'C_lens', nameAr: 'مياه بيضاء إصابية', nameEn: 'Traumatic Cataract', isActive: true, isSystem: true },
  { id: 'diag-032', code: 'DX-C07', icd10Code: 'H26.2', category: 'C_lens', nameAr: 'مياه بيضاء ثانوية / مضاعفة', nameEn: 'Complicated Cataract', isActive: true, isSystem: true },
  { id: 'diag-033', code: 'DX-C08', icd10Code: 'H26.4', category: 'C_lens', nameAr: 'عتامة المحفظة الخلفية بعد زرع العدسة', nameEn: 'Posterior Capsule Opacification (PCO)', isActive: true, isSystem: true },
  { id: 'diag-034', code: 'DX-C09', icd10Code: 'Z96.1', category: 'C_lens', nameAr: 'عدسة صناعية مزروعة بالعين', nameEn: 'Pseudophakia', isActive: true, isSystem: true },
  { id: 'diag-035', code: 'DX-C10', icd10Code: 'H27.0', category: 'C_lens', nameAr: 'انعدام العدسة', nameEn: 'Aphakia', isActive: true, isSystem: true },
  { id: 'diag-036', code: 'DX-C11', icd10Code: 'H27.1', category: 'C_lens', nameAr: 'تحرك أو انخلاع العدسة', nameEn: 'Lens Subluxation / Dislocation', isActive: true, isSystem: true },
  // D. Glaucoma
  { id: 'diag-037', code: 'DX-D01', icd10Code: 'H40.1', category: 'D_glaucoma', nameAr: 'جلوكوما مفتوحة الزاوية أولية', nameEn: 'Primary Open-Angle Glaucoma (POAG)', isActive: true, isSystem: true },
  { id: 'diag-038', code: 'DX-D02', icd10Code: 'H40.2', category: 'D_glaucoma', nameAr: 'جلوكوما مغلقة الزاوية أولية', nameEn: 'Primary Angle-Closure Glaucoma (PACG)', isActive: true, isSystem: true },
  { id: 'diag-039', code: 'DX-D03', icd10Code: 'H40.0', category: 'D_glaucoma', nameAr: 'اشتباه جلوكوما', nameEn: 'Glaucoma Suspect', isActive: true, isSystem: true },
  { id: 'diag-040', code: 'DX-D04', icd10Code: 'H40.0', category: 'D_glaucoma', nameAr: 'ارتفاع ضغط العين', nameEn: 'Ocular Hypertension', isActive: true, isSystem: true },
  { id: 'diag-041', code: 'DX-D05', icd10Code: 'H40.1', category: 'D_glaucoma', nameAr: 'جلوكوما الضغط الطبيعي', nameEn: 'Normal-Tension Glaucoma', isActive: true, isSystem: true },
  { id: 'diag-042', code: 'DX-D06', icd10Code: 'H40.5', category: 'D_glaucoma', nameAr: 'جلوكوما ثانوية', nameEn: 'Secondary Glaucoma', isActive: true, isSystem: true },
  { id: 'diag-043', code: 'DX-D07', icd10Code: 'H40.5', category: 'D_glaucoma', nameAr: 'جلوكوما وعائية مستحدثة', nameEn: 'Neovascular Glaucoma', isActive: true, isSystem: true },
  { id: 'diag-044', code: 'DX-D08', icd10Code: 'Q15.0', category: 'D_glaucoma', nameAr: 'جلوكوما خلقية', nameEn: 'Congenital Glaucoma', isActive: true, isSystem: true },
  // E. Retina & Vitreous
  { id: 'diag-045', code: 'DX-E01', icd10Code: 'E11.3', category: 'E_retina', nameAr: 'اعتلال الشبكية السكري غير التكاثري', nameEn: 'Non-Proliferative Diabetic Retinopathy (NPDR)', isActive: true, isSystem: true },
  { id: 'diag-046', code: 'DX-E02', icd10Code: 'E11.3', category: 'E_retina', nameAr: 'اعتلال الشبكية السكري التكاثري', nameEn: 'Proliferative Diabetic Retinopathy (PDR)', isActive: true, isSystem: true },
  { id: 'diag-047', code: 'DX-E03', icd10Code: 'E11.3', category: 'E_retina', nameAr: 'ارتشاح مركز الإبصار السكري', nameEn: 'Diabetic Macular Edema (DME)', isActive: true, isSystem: true },
  { id: 'diag-048', code: 'DX-E04', icd10Code: 'H35.0', category: 'E_retina', nameAr: 'اعتلال الشبكية نتيجة ارتفاع ضغط الدم', nameEn: 'Hypertensive Retinopathy', isActive: true, isSystem: true },
  { id: 'diag-049', code: 'DX-E05', icd10Code: 'H35.3', category: 'E_retina', nameAr: 'تنكس البقعة الصفراء الجاف المرتبط بالعمر', nameEn: 'Dry Age-Related Macular Degeneration (Dry AMD)', isActive: true, isSystem: true },
  { id: 'diag-050', code: 'DX-E06', icd10Code: 'H35.3', category: 'E_retina', nameAr: 'تنكس البقعة الصفراء الرطب المرتبط بالعمر', nameEn: 'Wet Age-Related Macular Degeneration (Wet AMD)', isActive: true, isSystem: true },
  { id: 'diag-051', code: 'DX-E07', icd10Code: 'H34.8', category: 'E_retina', nameAr: 'انسداد الوريد الشبكي المركزي', nameEn: 'Central Retinal Vein Occlusion (CRVO)', isActive: true, isSystem: true },
  { id: 'diag-052', code: 'DX-E08', icd10Code: 'H34.8', category: 'E_retina', nameAr: 'انسداد فرع الوريد الشبكي', nameEn: 'Branch Retinal Vein Occlusion (BRVO)', isActive: true, isSystem: true },
  { id: 'diag-053', code: 'DX-E09', icd10Code: 'H34.1', category: 'E_retina', nameAr: 'انسداد الشريان الشبكي المركزي', nameEn: 'Central Retinal Artery Occlusion (CRAO)', isActive: true, isSystem: true },
  { id: 'diag-054', code: 'DX-E10', icd10Code: 'H33.0', category: 'E_retina', nameAr: 'انفصال الشبكية', nameEn: 'Retinal Detachment', isActive: true, isSystem: true },
  { id: 'diag-055', code: 'DX-E11', icd10Code: 'H33.3', category: 'E_retina', nameAr: 'قطع أو تمزق بالشبكية', nameEn: 'Retinal Tear / Break', isActive: true, isSystem: true },
  { id: 'diag-056', code: 'DX-E12', icd10Code: 'H43.1', category: 'E_retina', nameAr: 'نزيف بالجسم الزجاجي', nameEn: 'Vitreous Hemorrhage', isActive: true, isSystem: true },
  { id: 'diag-057', code: 'DX-E13', icd10Code: 'H43.8', category: 'E_retina', nameAr: 'انفصال الجسم الزجاجي الخلفي', nameEn: 'Posterior Vitreous Detachment (PVD)', isActive: true, isSystem: true },
  { id: 'diag-058', code: 'DX-E14', icd10Code: 'H35.3', category: 'E_retina', nameAr: 'ثقب بمركز الإبصار', nameEn: 'Macular Hole', isActive: true, isSystem: true },
  { id: 'diag-059', code: 'DX-E15', icd10Code: 'H35.3', category: 'E_retina', nameAr: 'غشاء فوق مركز الإبصار', nameEn: 'Epiretinal Membrane (ERM)', isActive: true, isSystem: true },
  { id: 'diag-060', code: 'DX-E16', icd10Code: 'H35.7', category: 'E_retina', nameAr: 'اعتلال المشيمة والشبكية المصلي المركزي', nameEn: 'Central Serous Chorioretinopathy (CSCR)', isActive: true, isSystem: true },
  { id: 'diag-061', code: 'DX-E17', icd10Code: 'H35.5', category: 'E_retina', nameAr: 'التهاب الشبكية الصباغي', nameEn: 'Retinitis Pigmentosa', isActive: true, isSystem: true },
  // F. Uveitis
  { id: 'diag-062', code: 'DX-F01', icd10Code: 'H20.9', category: 'F_uveitis', nameAr: 'التهاب القزحية والجسم الهدبي (العنبية الأمامية)', nameEn: 'Anterior Uveitis / Iridocyclitis', isActive: true, isSystem: true },
  { id: 'diag-063', code: 'DX-F02', icd10Code: 'H30.2', category: 'F_uveitis', nameAr: 'التهاب العنبية الوسطى', nameEn: 'Intermediate Uveitis', isActive: true, isSystem: true },
  { id: 'diag-064', code: 'DX-F03', icd10Code: 'H30.9', category: 'F_uveitis', nameAr: 'التهاب العنبية الخلفية', nameEn: 'Posterior Uveitis', isActive: true, isSystem: true },
  { id: 'diag-065', code: 'DX-F04', icd10Code: 'H44.1', category: 'F_uveitis', nameAr: 'التهاب العنبية الشامل', nameEn: 'Panuveitis', isActive: true, isSystem: true },
  { id: 'diag-066', code: 'DX-F05', icd10Code: 'H44.0', category: 'F_uveitis', nameAr: 'التهاب باطن العين', nameEn: 'Endophthalmitis', isActive: true, isSystem: true },
  // G. Pediatric & Strabismus
  { id: 'diag-067', code: 'DX-G01', icd10Code: 'H50.0', category: 'G_pediatric', nameAr: 'حول إنسي (داخلي)', nameEn: 'Esotropia', isActive: true, isSystem: true },
  { id: 'diag-068', code: 'DX-G02', icd10Code: 'H50.1', category: 'G_pediatric', nameAr: 'حول وحشي (خارجي)', nameEn: 'Exotropia', isActive: true, isSystem: true },
  { id: 'diag-069', code: 'DX-G03', icd10Code: 'H50.2', category: 'G_pediatric', nameAr: 'حول رأسي', nameEn: 'Vertical Strabismus', isActive: true, isSystem: true },
  { id: 'diag-070', code: 'DX-G04', icd10Code: 'H53.0', category: 'G_pediatric', nameAr: 'كسل العين الوظيفي', nameEn: 'Amblyopia', isActive: true, isSystem: true },
  { id: 'diag-071', code: 'DX-G05', icd10Code: 'Q10.5', category: 'G_pediatric', nameAr: 'انسداد القناة الدمعية الخلقي', nameEn: 'Congenital Nasolacrimal Duct Obstruction', isActive: true, isSystem: true },
  { id: 'diag-072', code: 'DX-G06', icd10Code: 'H55', category: 'G_pediatric', nameAr: 'رأرأة العين', nameEn: 'Nystagmus', isActive: true, isSystem: true },
  // H. Neuro-ophthalmology
  { id: 'diag-073', code: 'DX-H01', icd10Code: 'H46', category: 'H_neuro', nameAr: 'التهاب العصب البصري', nameEn: 'Optic Neuritis', isActive: true, isSystem: true },
  { id: 'diag-074', code: 'DX-H02', icd10Code: 'H47.1', category: 'H_neuro', nameAr: 'ارتشاح / وذمة حليمة العصب البصري', nameEn: 'Papilledema', isActive: true, isSystem: true },
  { id: 'diag-075', code: 'DX-H03', icd10Code: 'H47.2', category: 'H_neuro', nameAr: 'ضمور العصب البصري', nameEn: 'Optic Atrophy', isActive: true, isSystem: true },
  { id: 'diag-076', code: 'DX-H04', icd10Code: 'H47.0', category: 'H_neuro', nameAr: 'اعتلال العصب البصري الإقفاري', nameEn: 'Ischemic Optic Neuropathy', isActive: true, isSystem: true },
  { id: 'diag-077', code: 'DX-H05', icd10Code: 'H49.9', category: 'H_neuro', nameAr: 'شلل أعصاب حركة العين (العصب الثالث/الرابع/السادس)', nameEn: 'Cranial Nerve Palsy (CN III / IV / VI)', isActive: true, isSystem: true },
  // I. Oculoplastic, Eyelids & Lacrimal
  { id: 'diag-078', code: 'DX-I01', icd10Code: 'H02.4', category: 'I_oculoplastic', nameAr: 'ارتخاء الجفن العلوي', nameEn: 'Ptosis', isActive: true, isSystem: true },
  { id: 'diag-079', code: 'DX-I02', icd10Code: 'H02.0', category: 'I_oculoplastic', nameAr: 'انقلاب الجفن للداخل', nameEn: 'Entropion', isActive: true, isSystem: true },
  { id: 'diag-080', code: 'DX-I03', icd10Code: 'H02.1', category: 'I_oculoplastic', nameAr: 'انقلاب الجفن للخارج', nameEn: 'Ectropion', isActive: true, isSystem: true },
  { id: 'diag-081', code: 'DX-I04', icd10Code: 'H02.0', category: 'I_oculoplastic', nameAr: 'نمو الرموش للداخل (شعرة)', nameEn: 'Trichiasis', isActive: true, isSystem: true },
  { id: 'diag-082', code: 'DX-I05', icd10Code: 'H04.3', category: 'I_oculoplastic', nameAr: 'التهاب كيس الدمع', nameEn: 'Dacryocystitis', isActive: true, isSystem: true },
  { id: 'diag-083', code: 'DX-I06', icd10Code: 'H04.5', category: 'I_oculoplastic', nameAr: 'انسداد القناة الدمعية', nameEn: 'Nasolacrimal Duct Obstruction', isActive: true, isSystem: true },
  { id: 'diag-084', code: 'DX-I07', icd10Code: 'H05.2', category: 'I_oculoplastic', nameAr: 'جحوظ العين / اعتلال الحجاج الدرقي', nameEn: 'Thyroid Eye Disease / Proptosis', isActive: true, isSystem: true },
  // J. Ocular Trauma & Emergencies
  { id: 'diag-085', code: 'DX-J01', icd10Code: 'S05.1', category: 'J_trauma', nameAr: 'كدمة بالعين', nameEn: 'Blunt Ocular Trauma', isActive: true, isSystem: true },
  { id: 'diag-086', code: 'DX-J02', icd10Code: 'S05.6', category: 'J_trauma', nameAr: 'إصابة نافذة بالعين / جرح بالقرنية أو الصلبة', nameEn: 'Penetrating Ocular Injury / Open Globe', isActive: true, isSystem: true },
  { id: 'diag-087', code: 'DX-J03', icd10Code: 'T26.4', category: 'J_trauma', nameAr: 'حرق كيميائي بالعين', nameEn: 'Chemical Eye Burn', isActive: true, isSystem: true },
  { id: 'diag-088', code: 'DX-J04', icd10Code: 'H21.0', category: 'J_trauma', nameAr: 'نزيف بالخزانة الأمامية للعين', nameEn: 'Hyphema', isActive: true, isSystem: true },
];

// Pre-seeded Investigations & Labs Catalog
export const SEED_INVESTIGATIONS_CATALOG: EmrInvestigationCatalogItem[] = [
  // A. Ophthalmic Imaging
  { id: 'inv-001', code: 'IMG-01', category: 'ophthalmic_imaging', nameAr: 'أشعة مقطعية على مركز الإبصار', nameEn: 'OCT Macula', isActive: true, isSystem: true },
  { id: 'inv-002', code: 'IMG-02', category: 'ophthalmic_imaging', nameAr: 'أشعة مقطعية على العصب البصري والألياف العصبية', nameEn: 'OCT Optic Nerve / RNFL', isActive: true, isSystem: true },
  { id: 'inv-003', code: 'IMG-03', category: 'ophthalmic_imaging', nameAr: 'أشعة صبغة أوعية الشبكية بالليزر بدون حقن', nameEn: 'OCT Angiography (OCT-A)', isActive: true, isSystem: true },
  { id: 'inv-004', code: 'IMG-04', category: 'ophthalmic_imaging', nameAr: 'أشعة مقطعية للجزء الأمامي للعين', nameEn: 'Anterior Segment OCT (AS-OCT)', isActive: true, isSystem: true },
  { id: 'inv-005', code: 'IMG-05', category: 'ophthalmic_imaging', nameAr: 'تصوير قاع العين بالفلوريسين', nameEn: 'Fundus Fluorescein Angiography (FFA)', isActive: true, isSystem: true },
  { id: 'inv-006', code: 'IMG-06', category: 'ophthalmic_imaging', nameAr: 'تصوير قاع العين الملون', nameEn: 'Fundus Photography', isActive: true, isSystem: true },
  { id: 'inv-007', code: 'IMG-07', category: 'ophthalmic_imaging', nameAr: 'طبوغرافية القرنية / بنتاكام', nameEn: 'Corneal Topography / Pentacam', isActive: true, isSystem: true },
  { id: 'inv-008', code: 'IMG-08', category: 'ophthalmic_imaging', nameAr: 'تخطيط خلايا بطانة القرنية', nameEn: 'Specular Microscopy', isActive: true, isSystem: true },
  { id: 'inv-009', code: 'IMG-09', category: 'ophthalmic_imaging', nameAr: 'موجات فوق صوتية للعين (B-Scan)', nameEn: 'Ocular Ultrasound (B-Scan)', isActive: true, isSystem: true },
  { id: 'inv-010', code: 'IMG-10', category: 'ophthalmic_imaging', nameAr: 'فحص زاوية العين بالموجات الصوتية', nameEn: 'Ultrasound Biomicroscopy (UBM)', isActive: true, isSystem: true },
  { id: 'inv-011', code: 'IMG-11', category: 'ophthalmic_imaging', nameAr: 'أشعة مقطعية على محجر العين', nameEn: 'Orbital CT Scan', isActive: true, isSystem: true },
  { id: 'inv-012', code: 'IMG-12', category: 'ophthalmic_imaging', nameAr: 'رنين مغناطيسي على المخ والمحجر', nameEn: 'Brain & Orbit MRI', isActive: true, isSystem: true },
  // B. Functional & Diagnostic Tests
  { id: 'inv-013', code: 'FNC-01', category: 'functional_diagnostic', nameAr: 'فحص مجال الإبصار بالكمبيوتر', nameEn: 'Visual Field / Perimetry (Humphrey)', isActive: true, isSystem: true },
  { id: 'inv-014', code: 'FNC-02', category: 'functional_diagnostic', nameAr: 'قياس قوة العدسة المراد زرعها (IOL Master / A-Scan)', nameEn: 'Biometry / IOL Calculation', isActive: true, isSystem: true },
  { id: 'inv-015', code: 'FNC-03', category: 'functional_diagnostic', nameAr: 'قياس سمك القرنية', nameEn: 'Pachymetry', defaultUnit: 'µm', defaultReferenceRange: '500 - 580 µm', isActive: true, isSystem: true },
  { id: 'inv-016', code: 'FNC-04', category: 'functional_diagnostic', nameAr: 'فحص زاوية الغرفة الأمامية', nameEn: 'Gonioscopy', isActive: true, isSystem: true },
  { id: 'inv-017', code: 'FNC-05', category: 'functional_diagnostic', nameAr: 'رسم كهربائية الشبكية', nameEn: 'Electroretinography (ERG)', isActive: true, isSystem: true },
  { id: 'inv-018', code: 'FNC-06', category: 'functional_diagnostic', nameAr: 'جهد العصب البصري المحفز', nameEn: 'Visual Evoked Potential (VEP)', isActive: true, isSystem: true },
  { id: 'inv-019', code: 'FNC-07', category: 'functional_diagnostic', nameAr: 'اختبار شيرمر لجفاف العين', nameEn: 'Schirmer Test', defaultUnit: 'mm / 5 min', defaultReferenceRange: '>= 10 mm', isActive: true, isSystem: true },
  { id: 'inv-020', code: 'FNC-08', category: 'functional_diagnostic', nameAr: 'قياس زمن تقطع طبقة الدمع', nameEn: 'Tear Break-Up Time (TBUT)', defaultUnit: 'sec', defaultReferenceRange: '>= 10 sec', isActive: true, isSystem: true },
  { id: 'inv-021', code: 'FNC-09', category: 'functional_diagnostic', nameAr: 'فحص حساسية الألوان', nameEn: 'Color Vision (Ishihara)', isActive: true, isSystem: true },
  { id: 'inv-022', code: 'FNC-10', category: 'functional_diagnostic', nameAr: 'تقييم الحول وحركة العين والمنشور', nameEn: 'Orthoptic & Strabismus Evaluation', isActive: true, isSystem: true },
  // C. General Lab Investigations
  { id: 'inv-023', code: 'LAB-01', category: 'laboratory', nameAr: 'صورة دم كاملة (CBC)', nameEn: 'Complete Blood Count (CBC)', isActive: true, isSystem: true },
  { id: 'inv-024', code: 'LAB-02', category: 'laboratory', nameAr: 'سكر صائم بالدم (FBS)', nameEn: 'Fasting Blood Sugar (FBS)', defaultUnit: 'mg/dL', defaultReferenceRange: '70 - 99 mg/dL', isActive: true, isSystem: true },
  { id: 'inv-025', code: 'LAB-03', category: 'laboratory', nameAr: 'سكر فاطر بعد الأكل بساعتين (PPBS)', nameEn: '2-Hour Postprandial Glucose', defaultUnit: 'mg/dL', defaultReferenceRange: '< 140 mg/dL', isActive: true, isSystem: true },
  { id: 'inv-026', code: 'LAB-04', category: 'laboratory', nameAr: 'السكر التراكمي (HbA1c)', nameEn: 'Hemoglobin A1c (HbA1c)', defaultUnit: '%', defaultReferenceRange: '< 5.7%', isActive: true, isSystem: true },
  { id: 'inv-027', code: 'LAB-05', category: 'laboratory', nameAr: 'سرعة الترسيب (ESR)', nameEn: 'Erythrocyte Sedimentation Rate (ESR)', defaultUnit: 'mm/hr', isActive: true, isSystem: true },
  { id: 'inv-028', code: 'LAB-06', category: 'laboratory', nameAr: 'بروتين سي التفاعلي (CRP)', nameEn: 'C-Reactive Protein (CRP)', defaultUnit: 'mg/L', isActive: true, isSystem: true },
  { id: 'inv-029', code: 'LAB-07', category: 'laboratory', nameAr: 'سيولة الدم (PT / PTT / INR)', nameEn: 'Coagulation Profile (PT / PTT / INR)', isActive: true, isSystem: true },
  { id: 'inv-030', code: 'LAB-08', category: 'laboratory', nameAr: 'وظائف الكبد (AST / ALT)', nameEn: 'Liver Function Tests', isActive: true, isSystem: true },
  { id: 'inv-031', code: 'LAB-09', category: 'laboratory', nameAr: 'وظائف الكلى (Urea / Creatinine)', nameEn: 'Renal Function Tests', isActive: true, isSystem: true },
  { id: 'inv-032', code: 'LAB-10', category: 'laboratory', nameAr: 'تحليل دهون الدم (Lipid Profile)', nameEn: 'Lipid Profile', isActive: true, isSystem: true },
  { id: 'inv-033', code: 'LAB-11', category: 'laboratory', nameAr: 'فحص فيروسات (HCV / HBV / HIV)', nameEn: 'Viral Screening (Pre-Op)', isActive: true, isSystem: true },
  { id: 'inv-034', code: 'LAB-12', category: 'laboratory', nameAr: 'تحاليل المناعة والتهاب العنبية (ANA / RF / ACE / HLA-B27)', nameEn: 'Autoimmune / Uveitis Panel', isActive: true, isSystem: true },
  { id: 'inv-035', code: 'LAB-13', category: 'laboratory', nameAr: 'تحاليل الغدة الدرقية (TSH / FT3 / FT4)', nameEn: 'Thyroid Profile', isActive: true, isSystem: true },
  { id: 'inv-036', code: 'LAB-14', category: 'laboratory', nameAr: 'مسحة ومزرعة من إفرازات العين', nameEn: 'Ocular Swab / Culture & Sensitivity', isActive: true, isSystem: true },
  // D. General Imaging
  { id: 'inv-037', code: 'IMG-13', category: 'imaging', nameAr: 'أشعة عادية على الصدر قبل العملية', nameEn: 'Chest X-Ray (PA View)', isActive: true, isSystem: true },
  { id: 'inv-038', code: 'IMG-14', category: 'imaging', nameAr: 'رنين مغناطيسي على المخ والمحجر (MRI)', nameEn: 'MRI Brain & Orbit', isActive: true, isSystem: true },
  { id: 'inv-039', code: 'IMG-15', category: 'imaging', nameAr: 'أشعة مقطعية على الجيوب الأنفية ومحجر العين', nameEn: 'CT Paranasal Sinuses & Orbit', isActive: true, isSystem: true },
  // E. Cardiology
  { id: 'inv-040', code: 'CRD-01', category: 'cardiology', nameAr: 'رسم قلب كهربائي (ECG)', nameEn: 'Electrocardiogram (12-Lead ECG)', isActive: true, isSystem: true },
  { id: 'inv-041', code: 'CRD-02', category: 'cardiology', nameAr: 'موجات صوتية على القلب (Echo)', nameEn: 'Transthoracic Echocardiogram (Echo)', isActive: true, isSystem: true },
  { id: 'inv-042', code: 'CRD-03', category: 'cardiology', nameAr: 'كشف وتقييم القلب والباطنة قبل الجراحة', nameEn: 'Cardiology & Medical Pre-op Clearance', isActive: true, isSystem: true },
  // F. Systemic Investigations
  { id: 'inv-043', code: 'SYS-01', category: 'systemic_investigations', nameAr: 'تقييم العلامات الحيوية وضغط الدم والنبض', nameEn: 'Systemic Vital Signs (BP / HR / Temp)', defaultUnit: 'mmHg', defaultReferenceRange: '120/80 mmHg', isActive: true, isSystem: true },
  { id: 'inv-044', code: 'SYS-02', category: 'systemic_investigations', nameAr: 'مقياس سكر عشوائي سريع', nameEn: 'Random Blood Glucose (RBS)', defaultUnit: 'mg/dL', defaultReferenceRange: '< 140 mg/dL', isActive: true, isSystem: true },
  // G. Preoperative Clearance
  { id: 'inv-045', code: 'PRE-01', category: 'preoperative', nameAr: 'تقييم طبيب التخدير قبل العملية', nameEn: 'Pre-Anesthesia Evaluation', isActive: true, isSystem: true },
  { id: 'inv-046', code: 'PRE-02', category: 'preoperative', nameAr: 'تقييم اللياقة الجراحية الشاملة', nameEn: 'Comprehensive Preoperative Clearance', isActive: true, isSystem: true },
  { id: 'inv-047', code: 'PRE-03', category: 'preoperative', nameAr: 'مسحة تحضيرية واختبار حساسية قبل الجراحة', nameEn: 'Preoperative Microbial & Allergy Screen', isActive: true, isSystem: true },
];

// Pre-seeded Ophthalmology Medications Catalog (Generic + Class only; NO fabricated prices/brands/concentrations)
export const SEED_MEDICATIONS_CATALOG: EmrMedicationCatalogItem[] = [
  // A. Artificial Tears & Lubricants
  { id: 'med-001', code: 'MED-A01', category: 'lubricants', genericName: 'Carboxymethylcellulose', nameAr: 'قطرة مرطبة (كاربوكسي ميثيل سليلوز)', nameEn: 'Carboxymethylcellulose Eye Drops', dosageForm: 'قطرة عين', defaultRoute: 'OU', allergyKeywords: ['cmc', 'carboxymethylcellulose'], isActive: true, isSystem: true },
  { id: 'med-002', code: 'MED-A02', category: 'lubricants', genericName: 'Sodium Hyaluronate', nameAr: 'قطرة مرطبة (هيالورونات الصوديوم)', nameEn: 'Sodium Hyaluronate Eye Drops', dosageForm: 'قطرة عين', defaultRoute: 'OU', allergyKeywords: ['hyaluronate'], isActive: true, isSystem: true },
  { id: 'med-003', code: 'MED-A03', category: 'lubricants', genericName: 'Polyethylene Glycol / Propylene Glycol', nameAr: 'قطرة مرطبة (بولي إيثيلين جليكول)', nameEn: 'PEG / Propylene Glycol Lubricant Drops', dosageForm: 'قطرة عين', defaultRoute: 'OU', allergyKeywords: ['polyethylene glycol'], isActive: true, isSystem: true },
  { id: 'med-004', code: 'MED-A04', category: 'lubricants', genericName: 'Carbomer / Lubricating Eye Gel', nameAr: 'جل مرطب للعين (كاربومير)', nameEn: 'Carbomer Lubricating Eye Gel', dosageForm: 'جل عيني', defaultRoute: 'OU', allergyKeywords: ['carbomer'], isActive: true, isSystem: true },
  { id: 'med-005', code: 'MED-A05', category: 'lubricants', genericName: 'Paraffin / Lanolin Lubricating Ointment', nameAr: 'مرهم مرطب للعين قبل النوم', nameEn: 'Lubricating Eye Ointment', dosageForm: 'مرهم عيني', defaultRoute: 'OU', allergyKeywords: ['lanolin', 'paraffin'], isActive: true, isSystem: true },
  // B. Antibiotics
  { id: 'med-006', code: 'MED-B01', category: 'antibiotics', genericName: 'Moxifloxacin', nameAr: 'مضاد حيوي موضعى (موكسيفلوكساسين)', nameEn: 'Moxifloxacin Ophthalmic Solution', dosageForm: 'قطرة عين', defaultRoute: 'OD', allergyKeywords: ['moxifloxacin', 'fluoroquinolone', 'quinolone'], isActive: true, isSystem: true },
  { id: 'med-007', code: 'MED-B02', category: 'antibiotics', genericName: 'Ofloxacin', nameAr: 'مضاد حيوي موضعي (أوفلوكساسين)', nameEn: 'Ofloxacin Ophthalmic', dosageForm: 'قطرة / مرهم عين', defaultRoute: 'OD', allergyKeywords: ['ofloxacin', 'fluoroquinolone', 'quinolone'], isActive: true, isSystem: true },
  { id: 'med-008', code: 'MED-B03', category: 'antibiotics', genericName: 'Ciprofloxacin', nameAr: 'مضاد حيوي موضعي (سيبروفلوكساسين)', nameEn: 'Ciprofloxacin Ophthalmic', dosageForm: 'قطرة / مرهم عين', defaultRoute: 'OD', allergyKeywords: ['ciprofloxacin', 'fluoroquinolone', 'quinolone'], isActive: true, isSystem: true },
  { id: 'med-009', code: 'MED-B04', category: 'antibiotics', genericName: 'Tobramycin', nameAr: 'مضاد حيوي موضعي (توبراميسين)', nameEn: 'Tobramycin Ophthalmic', dosageForm: 'قطرة / مرهم عين', defaultRoute: 'OD', allergyKeywords: ['tobramycin', 'aminoglycoside'], isActive: true, isSystem: true },
  { id: 'med-010', code: 'MED-B05', category: 'antibiotics', genericName: 'Fusidic Acid', nameAr: 'مضاد حيوي موضعي (حمض الفيوسيديك)', nameEn: 'Fusidic Acid Eye Gel', dosageForm: 'جل عيني', defaultRoute: 'OD', allergyKeywords: ['fusidic'], isActive: true, isSystem: true },
  { id: 'med-011', code: 'MED-B06', category: 'antibiotics', genericName: 'Azithromycin Ophthalmic', nameAr: 'مضاد حيوي موضعي (أزيثرومايسين للعين)', nameEn: 'Azithromycin Ophthalmic Drops', dosageForm: 'قطرة عين', defaultRoute: 'OU', allergyKeywords: ['azithromycin', 'macrolide'], isActive: true, isSystem: true },
  { id: 'med-012', code: 'MED-B07', category: 'antibiotics', genericName: 'Amoxicillin / Clavulanate', nameAr: 'مضاد حيوي جهازي (أموكسيسيلين/كلافولانات)', nameEn: 'Amoxicillin / Clavulanate Oral', dosageForm: 'أقراص / شراب', defaultRoute: 'oral', allergyKeywords: ['penicillin', 'amoxicillin', 'بنسلين'], isActive: true, isSystem: true },
  // C. Anti-inflammatory & Corticosteroids
  { id: 'med-013', code: 'MED-C01', category: 'anti_inflammatory', genericName: 'Prednisolone Acetate', nameAr: 'كورتيكوستيرويد موضعي (بريدنيزولون أسيتات)', nameEn: 'Prednisolone Acetate Suspension', dosageForm: 'قطرة عين معلقة', defaultRoute: 'OD', allergyKeywords: ['prednisolone', 'steroid', 'كورتيزون'], isActive: true, isSystem: true },
  { id: 'med-014', code: 'MED-C02', category: 'anti_inflammatory', genericName: 'Fluorometholone', nameAr: 'كورتيكوستيرويد لطيف (فلوروميثولون)', nameEn: 'Fluorometholone Ophthalmic', dosageForm: 'قطرة عين معلقة', defaultRoute: 'OU', allergyKeywords: ['fluorometholone', 'steroid', 'كورتيزون'], isActive: true, isSystem: true },
  { id: 'med-015', code: 'MED-C03', category: 'anti_inflammatory', genericName: 'Loteprednol Etabonate', nameAr: 'مضاد التهاب ستيرويدي (لوتيبريدنول)', nameEn: 'Loteprednol Etabonate Ophthalmic', dosageForm: 'قطرة عين معلقة', defaultRoute: 'OD', allergyKeywords: ['loteprednol', 'steroid'], isActive: true, isSystem: true },
  { id: 'med-016', code: 'MED-C04', category: 'anti_inflammatory', genericName: 'Dexamethasone / Tobramycin', nameAr: 'مركب مضاد حيوي + ستيرويد (ديكساميثازون / توبراميسين)', nameEn: 'Dexamethasone / Tobramycin Ophthalmic', dosageForm: 'قطرة / مرهم عين', defaultRoute: 'OD', allergyKeywords: ['dexamethasone', 'tobramycin', 'aminoglycoside', 'steroid'], isActive: true, isSystem: true },
  { id: 'med-017', code: 'MED-C05', category: 'anti_inflammatory', genericName: 'Nepafenac / Ketorolac (Ophthalmic NSAID)', nameAr: 'مضاد التهاب غير ستيرويدي للعين (NSAID)', nameEn: 'Ophthalmic NSAID Drops (Nepafenac / Ketorolac)', dosageForm: 'قطرة عين', defaultRoute: 'OD', allergyKeywords: ['nsaid', 'ketorolac', 'nepafenac', 'aspirin'], isActive: true, isSystem: true },
  { id: 'med-018', code: 'MED-C06', category: 'anti_inflammatory', genericName: 'Cyclosporine Ophthalmic', nameAr: 'معدل مناعة موضعي لجفاف العين (سيكلوسبورين)', nameEn: 'Cyclosporine Ophthalmic Emulsion', dosageForm: 'قطرة عين', defaultRoute: 'OU', allergyKeywords: ['cyclosporine'], isActive: true, isSystem: true },
  // D. Anti-glaucoma
  { id: 'med-019', code: 'MED-D01', category: 'anti_glaucoma', genericName: 'Timolol Maleate', nameAr: 'حاصر بيتا لضغط العين (تيمولول)', nameEn: 'Timolol Ophthalmic Solution', dosageForm: 'قطرة عين', defaultRoute: 'OU', allergyKeywords: ['timolol', 'beta blocker'], isActive: true, isSystem: true },
  { id: 'med-020', code: 'MED-D02', category: 'anti_glaucoma', genericName: 'Latanoprost / Travoprost (Prostaglandin Analog)', nameAr: 'نظير البروستاجلاندين لضغط العين (لاتانوبروست / ترافوبروست)', nameEn: 'Prostaglandin Analog Drops', dosageForm: 'قطرة عين', defaultRoute: 'OU', allergyKeywords: ['latanoprost', 'travoprost', 'bimatoprost'], isActive: true, isSystem: true },
  { id: 'med-021', code: 'MED-D03', category: 'anti_glaucoma', genericName: 'Brimonidine Tartrate', nameAr: 'ناهض ألفا لضغط العين (بريمونيدين)', nameEn: 'Brimonidine Ophthalmic', dosageForm: 'قطرة عين', defaultRoute: 'OU', allergyKeywords: ['brimonidine'], isActive: true, isSystem: true },
  { id: 'med-022', code: 'MED-D04', category: 'anti_glaucoma', genericName: 'Dorzolamide / Brinzolamide (Topical CAI)', nameAr: 'مثبط الأنهيدراز الكربوني الموضعي (دورزولاميد)', nameEn: 'Dorzolamide / Brinzolamide Ophthalmic', dosageForm: 'قطرة عين', defaultRoute: 'OU', allergyKeywords: ['dorzolamide', 'brinzolamide', 'sulfa', 'سلفا'], isActive: true, isSystem: true },
  { id: 'med-023', code: 'MED-D05', category: 'anti_glaucoma', genericName: 'Dorzolamide / Timolol Fixed Combination', nameAr: 'مركب لضغط العين (دورزولاميد + تيمولول)', nameEn: 'Dorzolamide / Timolol Ophthalmic', dosageForm: 'قطرة عين', defaultRoute: 'OU', allergyKeywords: ['dorzolamide', 'timolol', 'sulfa', 'سلفا'], isActive: true, isSystem: true },
  { id: 'med-024', code: 'MED-D06', category: 'anti_glaucoma', genericName: 'Acetazolamide', nameAr: 'مثبط أنهيدراز كربوني فموي (أسيتازولاميد)', nameEn: 'Acetazolamide Oral Tablets', dosageForm: 'أقراص', defaultRoute: 'oral', allergyKeywords: ['acetazolamide', 'sulfa', 'سلفا'], isActive: true, isSystem: true },
  // E. Antiallergic
  { id: 'med-025', code: 'MED-E01', category: 'antiallergic', genericName: 'Olopatadine', nameAr: 'مضاد حساسية للعين (أولوباتادين)', nameEn: 'Olopatadine Ophthalmic Solution', dosageForm: 'قطرة عين', defaultRoute: 'OU', allergyKeywords: ['olopatadine'], isActive: true, isSystem: true },
  { id: 'med-026', code: 'MED-E02', category: 'antiallergic', genericName: 'Ketotifen', nameAr: 'مضاد حساسية للعين (كيتوتيفين)', nameEn: 'Ketotifen Ophthalmic Drops', dosageForm: 'قطرة عين', defaultRoute: 'OU', allergyKeywords: ['ketotifen'], isActive: true, isSystem: true },
  { id: 'med-027', code: 'MED-E03', category: 'antiallergic', genericName: 'Sodium Cromoglycate', nameAr: 'مثبت للخلايا البدينة لحساسية العين (كروموجليكات الصوديوم)', nameEn: 'Sodium Cromoglycate Drops', dosageForm: 'قطرة عين', defaultRoute: 'OU', allergyKeywords: ['cromoglycate'], isActive: true, isSystem: true },
  // F. Antiviral / Antifungal
  { id: 'med-028', code: 'MED-F01', category: 'antiviral_antifungal', genericName: 'Ganciclovir Ophthalmic Gel / Acyclovir Eye Ointment', nameAr: 'مضاد فيروسي موضعي للعين (جانسيكلوفير / أسيكلوفير)', nameEn: 'Ophthalmic Antiviral (Ganciclovir / Acyclovir)', dosageForm: 'جل / مرهم عيني', defaultRoute: 'OD', allergyKeywords: ['acyclovir', 'ganciclovir'], isActive: true, isSystem: true },
  { id: 'med-029', code: 'MED-F02', category: 'antiviral_antifungal', genericName: 'Natamycin / Voriconazole Ophthalmic', nameAr: 'مضاد فطري عيني (ناتاميسين / فوريكونازول)', nameEn: 'Ophthalmic Antifungal', dosageForm: 'قطرة عين', defaultRoute: 'OD', allergyKeywords: ['natamycin', 'voriconazole'], isActive: true, isSystem: true },
  // G. Mydriatics & Cycloplegics
  { id: 'med-030', code: 'MED-G01', category: 'mydriatics', genericName: 'Tropicamide', nameAr: 'قطرة توسيع حدقة قصيرة المدى (تروبيكاميد)', nameEn: 'Tropicamide Ophthalmic', dosageForm: 'قطرة عين', defaultRoute: 'OU', allergyKeywords: ['tropicamide'], isActive: true, isSystem: true },
  { id: 'med-031', code: 'MED-G02', category: 'mydriatics', genericName: 'Cyclopentolate', nameAr: 'قطرة شل التكيف وتوسيع الحدقة (سيكلوبنتوليت)', nameEn: 'Cyclopentolate Ophthalmic', dosageForm: 'قطرة عين', defaultRoute: 'OU', allergyKeywords: ['cyclopentolate'], isActive: true, isSystem: true },
  { id: 'med-032', code: 'MED-G03', category: 'mydriatics', genericName: 'Atropine Sulfate Ophthalmic', nameAr: 'قطرة أتروبين للعين', nameEn: 'Atropine Ophthalmic Drops', dosageForm: 'قطرة عين', defaultRoute: 'OD', allergyKeywords: ['atropine'], isActive: true, isSystem: true },
  // H. Other
  { id: 'med-033', code: 'MED-H01', category: 'other', genericName: 'Hypertonic Sodium Chloride Ophthalmic', nameAr: 'قطرة / مرهم محلول ملحي عالي التركيز لوذمة القرنية', nameEn: 'Hypertonic Saline Ophthalmic', dosageForm: 'قطرة / مرهم عين', defaultRoute: 'OD', allergyKeywords: [], isActive: true, isSystem: true },
  { id: 'med-034', code: 'MED-H02', category: 'other', genericName: 'Lutein / Zeaxanthin / AREDS2 Supplement', nameAr: 'مكمل غذائي لصحة الشبكية ومركز الإبصار', nameEn: 'Retinal Antioxidant Supplement', dosageForm: 'كبسولات', defaultRoute: 'oral', allergyKeywords: [], isActive: true, isSystem: true },
  // Additional Corticosteroids, Antibiotic+Steroid combinations & Miotics
  { id: 'med-035', code: 'MED-S01', category: 'corticosteroids', genericName: 'Prednisolone Acetate', nameAr: 'كورتيكوستيرويد موضعي (بريدنيزولون أسيتات)', nameEn: 'Prednisolone Acetate Ophthalmic Suspension', dosageForm: 'قطرة عين معلقة', defaultRoute: 'OD', allergyKeywords: ['prednisolone', 'steroid', 'كورتيزون'], isActive: true, isSystem: true },
  { id: 'med-036', code: 'MED-S02', category: 'corticosteroids', genericName: 'Fluorometholone', nameAr: 'كورتيكوستيرويد موضعي لطيف (فلوروميثولون)', nameEn: 'Fluorometholone Ophthalmic Suspension', dosageForm: 'قطرة عين معلقة', defaultRoute: 'OU', allergyKeywords: ['fluorometholone', 'steroid', 'كورتيزون'], isActive: true, isSystem: true },
  { id: 'med-037', code: 'MED-S03', category: 'corticosteroids', genericName: 'Dexamethasone Sodium Phosphate', nameAr: 'كورتيكوستيرويد موضعي (ديكساميثازون للعين)', nameEn: 'Dexamethasone Ophthalmic Drops / Ointment', dosageForm: 'قطرة / مرهم عين', defaultRoute: 'OD', allergyKeywords: ['dexamethasone', 'steroid', 'كورتيزون'], isActive: true, isSystem: true },
  { id: 'med-038', code: 'MED-AC01', category: 'antibiotic_corticosteroid', genericName: 'Tobramycin / Dexamethasone', nameAr: 'مركب مضاد حيوي + كورتيكوستيرويد (توبراميسين / ديكساميثازون)', nameEn: 'Tobramycin + Dexamethasone Ophthalmic', dosageForm: 'قطرة / مرهم عين', defaultRoute: 'OD', allergyKeywords: ['tobramycin', 'dexamethasone', 'aminoglycoside', 'steroid'], isActive: true, isSystem: true },
  { id: 'med-039', code: 'MED-AC02', category: 'antibiotic_corticosteroid', genericName: 'Moxifloxacin / Dexamethasone', nameAr: 'مركب مضاد حيوي + كورتيكوستيرويد (موكسيفلوكساسين / ديكساميثازون)', nameEn: 'Moxifloxacin + Dexamethasone Eye Drops', dosageForm: 'قطرة عين', defaultRoute: 'OD', allergyKeywords: ['moxifloxacin', 'dexamethasone', 'fluoroquinolone', 'steroid'], isActive: true, isSystem: true },
  { id: 'med-040', code: 'MED-M01', category: 'miotics', genericName: 'Pilocarpine Hydrochloride', nameAr: 'قطرة مقبضة للحدقة (بيلوكاربين)', nameEn: 'Pilocarpine Ophthalmic Solution', dosageForm: 'قطرة عين', defaultRoute: 'OD', allergyKeywords: ['pilocarpine'], isActive: true, isSystem: true },
];

// Pre-seeded Medical Procedures Catalog
export const SEED_PROCEDURES_CATALOG: EmrProcedureCatalogItem[] = [
  // A. Cataract
  { id: 'proc-001', code: 'PR-A01', category: 'cataract', nameAr: 'إزالة المياه البيضاء بالموجات فوق الصوتية وزرع عدسة (فاكو)', nameEn: 'Phacoemulsification + IOL Implantation', isActive: true, isSystem: true },
  { id: 'proc-002', code: 'PR-A02', category: 'cataract', nameAr: 'مسح عتامة المحفظة الخلفية بالياج ليزر', nameEn: 'YAG Laser Capsulotomy', isActive: true, isSystem: true },
  // B. Refractive
  { id: 'proc-003', code: 'PR-B01', category: 'refractive', nameAr: 'تصحيح إبصار بالليزك / الفيمتو ليزك', nameEn: 'LASIK / Femto-LASIK', isActive: true, isSystem: true },
  { id: 'proc-004', code: 'PR-B02', category: 'refractive', nameAr: 'ليزر سطحي للقرنية', nameEn: 'PRK / Trans-PRK', isActive: true, isSystem: true },
  { id: 'proc-005', code: 'PR-B03', category: 'refractive', nameAr: 'زراعة عدسة داخل العين لتصحيح الإبصار', nameEn: 'Phakic IOL Implantation (ICL)', isActive: true, isSystem: true },
  // C. Retina & Vitreous
  { id: 'proc-006', code: 'PR-C01', category: 'retina', nameAr: 'حقن مادة دوائية داخل الجسم الزجاجي', nameEn: 'Intravitreal Injection', isActive: true, isSystem: true },
  { id: 'proc-007', code: 'PR-C02', category: 'retina', nameAr: 'ليزر شبكية شامل أو بؤري (أرجون)', nameEn: 'Retinal Laser Photocoagulation (PRP / Focal)', isActive: true, isSystem: true },
  { id: 'proc-008', code: 'PR-C03', category: 'retina', nameAr: 'عملية استئصال الجسم الزجاجي وإصلاح الشبكية', nameEn: 'Pars Plana Vitrectomy (PPV)', isActive: true, isSystem: true },
  // D. Glaucoma
  { id: 'proc-009', code: 'PR-D01', category: 'glaucoma', nameAr: 'ثقب القزحية بالياج ليزر', nameEn: 'YAG Laser Peripheral Iridotomy (LPI)', isActive: true, isSystem: true },
  { id: 'proc-010', code: 'PR-D02', category: 'glaucoma', nameAr: 'توسيع الشبكة التربيقية بالليزر (SLT)', nameEn: 'Selective Laser Trabeculoplasty (SLT)', isActive: true, isSystem: true },
  { id: 'proc-011', code: 'PR-D03', category: 'glaucoma', nameAr: 'عملية تسليك وتصريف ضغط العين / تركيب صمام', nameEn: 'Trabeculectomy / Glaucoma Drainage Device', isActive: true, isSystem: true },
  // E. Cornea
  { id: 'proc-012', code: 'PR-E01', category: 'cornea', nameAr: 'تثبيت القرنية بالأشعة والريبوفلافين', nameEn: 'Corneal Collagen Cross-Linking (CXL)', isActive: true, isSystem: true },
  { id: 'proc-013', code: 'PR-E02', category: 'cornea', nameAr: 'زراعة حلقات للقرنية المخروطية', nameEn: 'Intrastromal Corneal Ring Segments', isActive: true, isSystem: true },
  { id: 'proc-014', code: 'PR-E03', category: 'cornea', nameAr: 'ترقيع / زراعة قرنية', nameEn: 'Keratoplasty (PKP / DALK / DSAEK)', isActive: true, isSystem: true },
  { id: 'proc-015', code: 'PR-E04', category: 'cornea', nameAr: 'إزالة جسم غريب من القرنية', nameEn: 'Corneal Foreign Body Removal', isActive: true, isSystem: true },
  // F. Strabismus
  { id: 'proc-016', code: 'PR-F01', category: 'strabismus', nameAr: 'عملية إصلاح وتعديل عضلات العين للحول', nameEn: 'Strabismus Muscle Surgery', isActive: true, isSystem: true },
  { id: 'proc-017', code: 'PR-F02', category: 'strabismus', nameAr: 'تسليك القناة الدمعية للأطفال', nameEn: 'Nasolacrimal Duct Probing', isActive: true, isSystem: true },
  // G. Eyelid & Oculoplastic
  { id: 'proc-018', code: 'PR-G01', category: 'oculoplastic', nameAr: 'تفريغ كيس دهني بالجفن', nameEn: 'Chalazion Incision & Curettage', isActive: true, isSystem: true },
  { id: 'proc-019', code: 'PR-G02', category: 'oculoplastic', nameAr: 'استئصال ظفرة بالعين مع ترقيع ملتحمة', nameEn: 'Pterygium Excision with Conjunctival Autograft', isActive: true, isSystem: true },
  { id: 'proc-020', code: 'PR-G03', category: 'oculoplastic', nameAr: 'عملية إصلاح ارتخاء أو انقلاب الجفن', nameEn: 'Ptosis / Entropion / Ectropion Repair', isActive: true, isSystem: true },
  { id: 'proc-021', code: 'PR-G04', category: 'oculoplastic', nameAr: 'عملية تحويل مسار القناة الدمعية', nameEn: 'Dacryocystorhinostomy (DCR)', isActive: true, isSystem: true },
  // H. Other
  { id: 'proc-022', code: 'PR-H01', category: 'other', nameAr: 'غسيل وتنظيف سطح العين وحالات الطوارئ', nameEn: 'Ocular Irrigation & Emergency Dressing', isActive: true, isSystem: true },
  { id: 'proc-023', code: 'PR-H02', category: 'other', nameAr: 'إزالة غرز جراحية من العين', nameEn: 'Ophthalmic Suture Removal', isActive: true, isSystem: true },
  // I. LASIK / Trauma / Laser Procedures
  { id: 'proc-024', code: 'PR-B04', category: 'lasik', nameAr: 'فيمتو ليزك لتصحيح الإبصار', nameEn: 'Femtosecond LASIK (Femto-LASIK)', isActive: true, isSystem: true },
  { id: 'proc-025', code: 'PR-B05', category: 'lasik', nameAr: 'فيمتو سمايل لتصحيح الإبصار', nameEn: 'SMILE (Small Incision Lenticule Extraction)', isActive: true, isSystem: true },
  { id: 'proc-026', code: 'PR-J01', category: 'trauma', nameAr: 'إصلاح ورتق جرح نافذ بالقرنية أو الصلبة', nameEn: 'Primary Corneal / Scleral Laceration Repair', isActive: true, isSystem: true },
  { id: 'proc-027', code: 'PR-J02', category: 'trauma', nameAr: 'استخراج جسم غريب داخل مقلة العين', nameEn: 'Intraocular Foreign Body (IOFB) Removal', isActive: true, isSystem: true },
  { id: 'proc-028', code: 'PR-L01', category: 'laser_procedures', nameAr: 'كي بؤري بالليزر أو ليزر الشبكية المحيطي', nameEn: 'Retinal Argon Laser Photocoagulation', isActive: true, isSystem: true },
  { id: 'proc-029', code: 'PR-L02', category: 'laser_procedures', nameAr: 'فتح المحفظة الخلفية أو القزحية بالياج ليزر', nameEn: 'Nd:YAG Laser Capsulotomy / Iridotomy', isActive: true, isSystem: true },
];

export const SEED_NOTE_TEMPLATES: EmrNoteTemplate[] = [
  {
    id: 'tpl-001',
    title: 'كشف عيون روتيني وفحص نظر',
    category: 'عام',
    chiefComplaintTemplate: 'تقييم عام للإبصار وفحص روتيني للعين',
    assessmentTemplate: 'تقييم الجزء الأمامي وقاع العين وضغط العين',
    planTemplate: 'مراجعة مقاس النظارة والمتابعة عند اللزوم',
    isActive: true,
  },
  {
    id: 'tpl-002',
    title: 'متابعة ما بعد المياه البيضاء',
    category: 'جراحة',
    chiefComplaintTemplate: 'متابعة دورية بعد جراحة المياه البيضاء وزرع العدسة',
    assessmentTemplate: 'القرنية صافية، العدسة في موضعها الطبيعي، التهاب ما بعد الجراحة هادئ',
    planTemplate: 'استكمال القطرات حسب الجدول التدريجي وتحديد موعد المتابعة القادم',
    isActive: true,
  },
  {
    id: 'tpl-003',
    title: 'تقييم مريض سكري / قاع عين',
    category: 'شبكية',
    chiefComplaintTemplate: 'فحص قاع العين لمتابعة تأثيرات مرض السكري',
    assessmentTemplate: 'فحص قاع العين بعد توسيع الحدقة وتقييم مركز الإبصار والأوعية الشبكية',
    planTemplate: 'ضبط السكر التراكمي وضغط الدم، وطلب أشعة OCT لمركز الإبصار عند اللزوم',
    isActive: true,
  },
  {
    id: 'tpl-004',
    title: 'تقييم جفاف وحساسية سطح العين',
    category: 'قرنية',
    chiefComplaintTemplate: 'حرقان وإدماع واحمرار بالعينين مع إحساس بجسم غريب',
    assessmentTemplate: 'تقييم طبقة الدمع والملتحمة والجفون',
    planTemplate: 'الالتزام بالمرطبات الخالية من المواد الحافظة والكمادات الدافئة وتجنب المهيجات',
    isActive: true,
  },
];

export const SEED_ANESTHESIA_OPTIONS: EmrAnesthesiaOption[] = [
  { id: 'anes-001', code: 'ANES-01', nameAr: 'تخدير موضعي (Local Anesthesia)', nameEn: 'Local Anesthesia', isActive: true, isSystem: true },
  { id: 'anes-002', code: 'ANES-02', nameAr: 'تخدير سطحي بالقطرة (Topical)', nameEn: 'Topical Anesthesia', isActive: true, isSystem: true },
  { id: 'anes-003', code: 'ANES-03', nameAr: 'تخدير كلي (General Anesthesia)', nameEn: 'General Anesthesia', isActive: true, isSystem: true },
  { id: 'anes-004', code: 'ANES-04', nameAr: 'تخدير خلف المقلة (Retrobulbar Block)', nameEn: 'Retrobulbar Anesthesia', isActive: true, isSystem: true },
  { id: 'anes-005', code: 'ANES-05', nameAr: 'تخدير حول المقلة (Peribulbar Block)', nameEn: 'Peribulbar Anesthesia', isActive: true, isSystem: true },
  { id: 'anes-006', code: 'ANES-06', nameAr: 'تخدير تحت محفظة تينون (Sub-Tenon)', nameEn: 'Sub-Tenon Anesthesia', isActive: true, isSystem: true },
  { id: 'anes-007', code: 'ANES-07', nameAr: 'تخدير تحت الملتحمة (Subconjunctival)', nameEn: 'Subconjunctival Anesthesia', isActive: true, isSystem: true },
  { id: 'anes-008', code: 'ANES-08', nameAr: 'إحصار العصب الوجهي (Van Lint / Facial Nerve Block)', nameEn: 'Van Lint / Facial Nerve Block', isActive: true, isSystem: true },
];

// Reusable medication scaffolds (NO auto-generated doses/instructions; physician fills/confirms every prescription)
export const SEED_PRESCRIPTION_TEMPLATES: EmrPrescriptionTemplate[] = [
  {
    id: 'rxtpl-001',
    title: 'حزمة جفاف العين والسطح الأمامي (مسودة للطبيب)',
    category: 'lubricants',
    description: 'قالب مسودة يضم مرطبات العين — يحدد الطبيب الجرعة والتكرار والمدة قبل الإصدار',
    items: [
      {
        medicationCatalogId: 'med-002',
        medicationName: 'قطرة مرطبة (هيالورونات الصوديوم)',
        genericName: 'Sodium Hyaluronate',
        dosageForm: 'قطرة عين',
        eyeRoute: 'OU',
      },
      {
        medicationCatalogId: 'med-004',
        medicationName: 'جل مرطب للعين (كاربومير)',
        genericName: 'Carbomer / Lubricating Eye Gel',
        dosageForm: 'جل عيني',
        eyeRoute: 'OU',
      },
    ],
    isActive: true,
  },
  {
    id: 'rxtpl-002',
    title: 'حزمة تحضير/ما بعد جراحة المياه البيضاء (مسودة للطبيب)',
    category: 'corticosteroids',
    description: 'قالب مسودة مضاد حيوي + ستيرويد + مرطب — يراجع الطبيب الجرعة والتدريج قبل الإصدار',
    items: [
      {
        medicationCatalogId: 'med-006',
        medicationName: 'مضاد حيوي موضعى (موكسيفلوكساسين)',
        genericName: 'Moxifloxacin',
        dosageForm: 'قطرة عين',
        eyeRoute: 'OD',
      },
      {
        medicationCatalogId: 'med-035',
        medicationName: 'كورتيكوستيرويد موضعي (بريدنيزولون أسيتات)',
        genericName: 'Prednisolone Acetate',
        dosageForm: 'قطرة عين معلقة',
        eyeRoute: 'OD',
      },
      {
        medicationCatalogId: 'med-002',
        medicationName: 'قطرة مرطبة (هيالورونات الصوديوم)',
        genericName: 'Sodium Hyaluronate',
        dosageForm: 'قطرة عين',
        eyeRoute: 'OD',
      },
    ],
    isActive: true,
  },
];

// Reusable surgical plan scaffolds (populate draft surgery plan only; never auto-schedule or auto-confirm)
export const SEED_SURGICAL_PRESETS: EmrSurgicalPreset[] = [
  {
    id: 'spx-001',
    title: 'حزمة عملية المياه البيضاء (فاكو + زرع عدسة)',
    category: 'cataract',
    procedureCatalogId: 'proc-001',
    procedureName: 'إزالة المياه البيضاء بالموجات فوق الصوتية وزرع عدسة (فاكو)',
    defaultLaterality: 'OD',
    defaultAnesthesiaType: 'تخدير سطحي بالقطرة (Topical)',
    defaultPlannedDuration: '25 - 35 دقيقة',
    defaultPrerequisites: [
      { category: 'ocular', name: 'قياس قوة العدسة المراد زرعها (IOL Master / A-Scan)' },
      { category: 'ocular', name: 'أشعة مقطعية على مركز الإبصار (OCT Macula) عند اللزوم' },
      { category: 'laboratory', name: 'صورة دم كاملة + سكر صائم وتراكمي + سيولة الدم + فيروسات' },
      { category: 'cardiology', name: 'رسم قلب كهربائي (ECG) وتقييم الباطنة' },
      { category: 'preoperative', name: 'موافقة كتابية وإقرار ما قبل الجراحة' },
    ],
    isActive: true,
  },
  {
    id: 'spx-002',
    title: 'حزمة عملية تصحيح الإبصار (Femto-LASIK)',
    category: 'lasik',
    procedureCatalogId: 'proc-024',
    procedureName: 'فيمتو ليزك لتصحيح الإبصار',
    defaultLaterality: 'OU',
    defaultAnesthesiaType: 'تخدير سطحي بالقطرة (Topical)',
    defaultPlannedDuration: '15 - 20 دقيقة',
    defaultPrerequisites: [
      { category: 'ocular', name: 'طبوغرافية القرنية / بنتاكام (Pentacam)' },
      { category: 'ocular', name: 'قياس سمك القرنية (Pachymetry)' },
      { category: 'preoperative', name: 'إيقاف العدسات اللاصقة قبل الفحص والجراحة حسب تعليمات الطبيب' },
    ],
    isActive: true,
  },
  {
    id: 'spx-003',
    title: 'حزمة الحقن داخل الجسم الزجاجي (Intravitreal Injection)',
    category: 'posterior_segment',
    procedureCatalogId: 'proc-006',
    procedureName: 'حقن مادة دوائية داخل الجسم الزجاجي',
    defaultLaterality: 'OD',
    defaultAnesthesiaType: 'تخدير سطحي بالقطرة (Topical)',
    defaultPlannedDuration: '10 - 15 دقيقة',
    defaultPrerequisites: [
      { category: 'ocular', name: 'أشعة مقطعية على مركز الإبصار (OCT Macula)' },
      { category: 'systemic_imaging', name: 'قياس ضغط الدم والسكر قبل الإجراء' },
      { category: 'preoperative', name: 'توقيع إقرار الموافقة الطبية للحقن' },
    ],
    isActive: true,
  },
];
