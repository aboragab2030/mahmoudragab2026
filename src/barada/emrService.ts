import { supabase } from '@/integrations/supabase/client';
import {
  DEFAULT_MEDICAL_CODE_PREFIX,
  ensureClinicErpSchemaReady,
  normalizeMedicalCodePrefix,
  normalizeMedicalCodeStartNumber,
  type StaffActor,
} from './patientsService';
import type {
  AttachmentCategory,
  EmrAnesthesiaOption,
  EmrAttachment,
  EmrAuditLog,
  EmrClinicalNoteAmendment,
  EmrDiagnosisCatalogItem,
  EmrEncounter,
  EmrEncounterDiagnosis,
  EmrEncounterProcedure,
  EmrFollowup,
  EmrInvestigation,
  EmrInvestigationCatalogItem,
  EmrInvestigationPreviousResult,
  EmrIopMeasurement,
  EmrMedicalHistory,
  EmrMedicalRecord,
  EmrMedicationCatalogItem,
  EmrNoteTemplate,
  EmrOphthalmicExamination,
  EmrPatientBundle,
  EmrPrescription,
  EmrPrescriptionItem,
  EmrPrescriptionTemplate,
  EmrProcedureCatalogItem,
  EmrRefraction,
  EmrSettings,
  EmrSurgicalPreset,
  EmrSurgicalPrerequisiteItem,
  EmrVisualAcuity,
  EncounterReleaseStatus,
  EncounterType,
  EyeLaterality,
  EyeSideCode,
  InvestigationCategory,
  InvestigationStatus,
  IopMethod,
  RefractionType,
  SurgicalSequence,
  VaMeasurementType,
} from './emrTypes';

export const ALLOWED_EMR_ATTACHMENT_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
] as const;

export const MAX_EMR_ATTACHMENT_BYTES = 15 * 1024 * 1024; // 15 MB

const EXTENSION_MIME_MAP: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

export function resolveAttachmentMimeType(
  rawMimeType?: string | null,
  fileName?: string | null,
): string {
  const cleaned = String(rawMimeType || '')
    .trim()
    .toLowerCase()
    .split(';')[0];
  if (cleaned === 'image/jpg') return 'image/jpeg';
  if (cleaned === 'application/x-pdf') return 'application/pdf';
  if (
    ALLOWED_EMR_ATTACHMENT_MIMES.includes(
      cleaned as (typeof ALLOWED_EMR_ATTACHMENT_MIMES)[number],
    )
  ) {
    return cleaned;
  }
  const cleanName = String(fileName || '').trim().toLowerCase();
  const dotIdx = cleanName.lastIndexOf('.');
  if (dotIdx >= 0) {
    const ext = cleanName.slice(dotIdx + 1);
    if (EXTENSION_MIME_MAP[ext]) return EXTENSION_MIME_MAP[ext];
  }
  return cleaned || 'application/octet-stream';
}

export function isImageAttachment(
  attachment: Pick<EmrAttachment, 'mimeType' | 'fileName'>,
): boolean {
  return resolveAttachmentMimeType(attachment.mimeType, attachment.fileName).startsWith('image/');
}

export function isPdfAttachment(
  attachment: Pick<EmrAttachment, 'mimeType' | 'fileName'>,
): boolean {
  return resolveAttachmentMimeType(attachment.mimeType, attachment.fileName) === 'application/pdf';
}

export function normalizeAttachmentStoragePath(
  rawPath: string,
  bucket = 'emr-attachments',
): string {
  const cleanBucket = String(bucket || 'emr-attachments').trim().replace(/^\/+|\/+$/g, '');
  let cleanPath = String(rawPath || '').trim().replace(/^\/+/, '');
  if (cleanBucket && cleanPath.startsWith(`${cleanBucket}/`)) {
    cleanPath = cleanPath.slice(cleanBucket.length + 1);
  }
  return cleanPath;
}

export function calculateSphericalEquivalent(
  sph: number | null | undefined,
  cyl: number | null | undefined,
): number | null {
  if (sph === null || sph === undefined || !Number.isFinite(sph)) return null;
  const safeCyl = cyl !== null && cyl !== undefined && Number.isFinite(cyl) ? cyl : 0;
  return Math.round((sph + safeCyl / 2) * 100) / 100;
}

export function validateIopMmhg(value: number): { valid: boolean; error?: string } {
  if (!Number.isFinite(value)) {
    return { valid: false, error: 'يجب إدخال قيمة رقمية صحيحة لضغط العين' };
  }
  if (value < 0 || value > 90) {
    return { valid: false, error: 'قيمة ضغط العين يجب أن تكون بين 0 و 90 mmHg' };
  }
  return { valid: true };
}

export function validateAxisDegrees(axis: number | null | undefined): { valid: boolean; error?: string } {
  if (axis === null || axis === undefined) return { valid: true };
  if (!Number.isFinite(axis) || axis < 0 || axis > 180) {
    return { valid: false, error: 'محور الاستجماتيزم (Axis) يجب أن يكون بين 0 و 180 درجة' };
  }
  return { valid: true };
}

export function checkMedicationAllergyConflicts(
  item: {
    medicationName: string;
    genericName?: string;
    allergyKeywords?: string[];
  },
  history: EmrMedicalHistory | null,
): string[] {
  if (!history) return [];
  const warnings: string[] = [];
  const searchTerms = [
    item.medicationName,
    item.genericName || '',
    ...(item.allergyKeywords || []),
  ]
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (searchTerms.length === 0) return [];

  for (const allergy of history.drugAllergies || []) {
    const allergenLower = String(allergy.allergen || '').trim().toLowerCase();
    if (!allergenLower) continue;
    const matched = searchTerms.some(
      (term) => term.includes(allergenLower) || allergenLower.includes(term),
    );
    if (matched) {
      warnings.push(
        `تحذير حساسية دوائية مسجلة: ${allergy.allergen}${allergy.reaction ? ` (${allergy.reaction})` : ''}`,
      );
    }
  }

  const otherLower = String(history.otherAllergies || '').trim().toLowerCase();
  if (otherLower) {
    for (const term of searchTerms) {
      if (term.length >= 3 && otherLower.includes(term)) {
        warnings.push(`تطابق محتمل مع الحساسية المسجلة: ${history.otherAllergies}`);
        break;
      }
    }
  }

  return Array.from(new Set(warnings));
}

// ---------------------------------------------------------------------------
// Row Mappers
// ---------------------------------------------------------------------------
const mapRecordRow = (r: Record<string, unknown>): EmrMedicalRecord => ({
  id: String(r.id || ''),
  patientId: String(r.patient_id || ''),
  mrn: String(r.mrn || ''),
  bloodGroup: r.blood_group ? String(r.blood_group) : undefined,
  emergencyContactName: r.emergency_contact_name ? String(r.emergency_contact_name) : undefined,
  emergencyContactPhone: r.emergency_contact_phone ? String(r.emergency_contact_phone) : undefined,
  generalSummary: r.general_summary ? String(r.general_summary) : undefined,
  isActive: r.is_active !== false,
  createdByStaffId: r.created_by_staff_id ? String(r.created_by_staff_id) : undefined,
  createdByStaffName: r.created_by_staff_name ? String(r.created_by_staff_name) : undefined,
  updatedByStaffId: r.updated_by_staff_id ? String(r.updated_by_staff_id) : undefined,
  updatedByStaffName: r.updated_by_staff_name ? String(r.updated_by_staff_name) : undefined,
  createdAt: String(r.created_at || ''),
  updatedAt: String(r.updated_at || ''),
});

const mapHistoryRow = (r: Record<string, unknown>): EmrMedicalHistory => {
  const cond = (r.conditions || {}) as Record<string, unknown>;
  const fam = (r.family_ocular_history || {}) as Record<string, unknown>;
  return {
    id: String(r.id || ''),
    medicalRecordId: String(r.medical_record_id || ''),
    patientId: String(r.patient_id || ''),
    conditions: {
      diabetes: Boolean(cond.diabetes),
      diabetesNotes: cond.diabetesNotes ? String(cond.diabetesNotes) : undefined,
      hypertension: Boolean(cond.hypertension),
      cardiovascular: Boolean(cond.cardiovascular),
      autoimmune: Boolean(cond.autoimmune),
      neurological: Boolean(cond.neurological),
      thyroid: Boolean(cond.thyroid),
      renal: Boolean(cond.renal),
      otherChronic: cond.otherChronic ? String(cond.otherChronic) : undefined,
    },
    drugAllergies: Array.isArray(r.drug_allergies) ? (r.drug_allergies as EmrMedicalHistory['drugAllergies']) : [],
    otherAllergies: r.other_allergies ? String(r.other_allergies) : undefined,
    previousOcularSurgeries: r.previous_ocular_surgeries ? String(r.previous_ocular_surgeries) : undefined,
    previousOcularTrauma: r.previous_ocular_trauma ? String(r.previous_ocular_trauma) : undefined,
    chronicEyeConditions: r.chronic_eye_conditions ? String(r.chronic_eye_conditions) : undefined,
    currentSystemicMedications: r.current_systemic_medications ? String(r.current_systemic_medications) : undefined,
    currentOcularMedications: r.current_ocular_medications ? String(r.current_ocular_medications) : undefined,
    contactLensUse: r.contact_lens_use ? String(r.contact_lens_use) : undefined,
    smokingStatus: (r.smoking_status as EmrMedicalHistory['smokingStatus']) || 'unknown',
    familyOcularHistory: {
      glaucoma: Boolean(fam.glaucoma),
      retinalDisease: Boolean(fam.retinalDisease),
      keratoconus: Boolean(fam.keratoconus),
      highMyopia: Boolean(fam.highMyopia),
      cataractEarly: Boolean(fam.cataractEarly),
      notes: fam.notes ? String(fam.notes) : undefined,
    },
    freeTextNotes: r.free_text_notes ? String(r.free_text_notes) : undefined,
    recordedByStaffId: r.recorded_by_staff_id ? String(r.recorded_by_staff_id) : undefined,
    recordedByStaffName: r.recorded_by_staff_name ? String(r.recorded_by_staff_name) : undefined,
    recordedAt: String(r.recorded_at || ''),
    updatedAt: String(r.updated_at || ''),
  };
};

const mapEncounterRow = (r: Record<string, unknown>): EmrEncounter => ({
  id: String(r.id || ''),
  medicalRecordId: String(r.medical_record_id || ''),
  patientId: String(r.patient_id || ''),
  bookingId: r.booking_id ? String(r.booking_id) : undefined,
  operationId: r.operation_id ? String(r.operation_id) : undefined,
  branchId: r.branch_id ? String(r.branch_id) : undefined,
  doctorId: r.doctor_id ? String(r.doctor_id) : undefined,
  doctorName: r.doctor_name ? String(r.doctor_name) : undefined,
  encounterType: (r.encounter_type as EncounterType) || 'consultation',
  visitDate: String(r.visit_date || ''),
  visitTime: r.visit_time ? String(r.visit_time) : undefined,
  chiefComplaint: r.chief_complaint ? String(r.chief_complaint) : undefined,
  presentIllness: r.present_illness ? String(r.present_illness) : undefined,
  clinicalAssessment: r.clinical_assessment ? String(r.clinical_assessment) : undefined,
  clinicalPlan: r.clinical_plan ? String(r.clinical_plan) : undefined,
  followupInstructions: r.followup_instructions ? String(r.followup_instructions) : undefined,
  doctorPrivateNotes: r.doctor_private_notes ? String(r.doctor_private_notes) : undefined,
  clinicalNotesStatus: r.clinical_notes_status === 'finalized' ? 'finalized' : 'draft',
  releaseStatus:
    (r.release_status as EncounterReleaseStatus) ||
    (r.clinical_notes_status === 'finalized' ? 'confirmed' : 'draft'),
  finalizedAt: r.finalized_at ? String(r.finalized_at) : undefined,
  finalizedByStaffId: r.finalized_by_staff_id ? String(r.finalized_by_staff_id) : undefined,
  finalizedByStaffName: r.finalized_by_staff_name ? String(r.finalized_by_staff_name) : undefined,
  releasedAt: r.released_at ? String(r.released_at) : undefined,
  releasedByStaffId: r.released_by_staff_id ? String(r.released_by_staff_id) : undefined,
  releasedByStaffName: r.released_by_staff_name ? String(r.released_by_staff_name) : undefined,
  allowMultipleForBooking: Boolean(r.allow_multiple_for_booking),
  createdByStaffId: r.created_by_staff_id ? String(r.created_by_staff_id) : undefined,
  createdByStaffName: r.created_by_staff_name ? String(r.created_by_staff_name) : undefined,
  updatedByStaffId: r.updated_by_staff_id ? String(r.updated_by_staff_id) : undefined,
  updatedByStaffName: r.updated_by_staff_name ? String(r.updated_by_staff_name) : undefined,
  createdAt: String(r.created_at || ''),
  updatedAt: String(r.updated_at || ''),
});

const mapDiagnosisCatalogRow = (r: Record<string, unknown>): EmrDiagnosisCatalogItem => ({
  id: String(r.id || ''),
  code: r.code ? String(r.code) : undefined,
  icd10Code: r.icd10_code ? String(r.icd10_code) : undefined,
  category: String(r.category || ''),
  nameAr: String(r.name_ar || ''),
  nameEn: String(r.name_en || ''),
  description: r.description ? String(r.description) : undefined,
  isActive: r.is_active !== false,
  isSystem: Boolean(r.is_system),
  createdAt: r.created_at ? String(r.created_at) : undefined,
});

const mapEncounterDiagnosisRow = (r: Record<string, unknown>): EmrEncounterDiagnosis => ({
  id: String(r.id || ''),
  medicalRecordId: String(r.medical_record_id || ''),
  encounterId: String(r.encounter_id || ''),
  patientId: String(r.patient_id || ''),
  diagnosisCatalogId: r.diagnosis_catalog_id ? String(r.diagnosis_catalog_id) : undefined,
  diagnosisName: String(r.diagnosis_name || ''),
  diagnosisNameEn: r.diagnosis_name_en ? String(r.diagnosis_name_en) : undefined,
  icd10Code: r.icd10_code ? String(r.icd10_code) : undefined,
  category: r.category ? String(r.category) : undefined,
  laterality: (r.laterality as EyeLaterality) || 'OU',
  isPrimary: Boolean(r.is_primary),
  status: (r.status as EmrEncounterDiagnosis['status']) || 'confirmed',
  notes: r.notes ? String(r.notes) : undefined,
  diagnosedByStaffId: r.diagnosed_by_staff_id ? String(r.diagnosed_by_staff_id) : undefined,
  diagnosedByName: r.diagnosed_by_name ? String(r.diagnosed_by_name) : undefined,
  createdAt: String(r.created_at || ''),
});

const mapVaRow = (r: Record<string, unknown>): EmrVisualAcuity => ({
  id: String(r.id || ''),
  medicalRecordId: String(r.medical_record_id || ''),
  encounterId: String(r.encounter_id || ''),
  patientId: String(r.patient_id || ''),
  eye: (r.eye as EyeSideCode) || 'OD',
  measurementType: (r.measurement_type as VaMeasurementType) || 'ucva',
  value: String(r.value || ''),
  customValue: r.custom_value ? String(r.custom_value) : undefined,
  notes: r.notes ? String(r.notes) : undefined,
  recordedByStaffId: r.recorded_by_staff_id ? String(r.recorded_by_staff_id) : undefined,
  recordedByName: r.recorded_by_name ? String(r.recorded_by_name) : undefined,
  recordedAt: String(r.recorded_at || ''),
});

const mapRefractionRow = (r: Record<string, unknown>): EmrRefraction => ({
  id: String(r.id || ''),
  medicalRecordId: String(r.medical_record_id || ''),
  encounterId: String(r.encounter_id || ''),
  patientId: String(r.patient_id || ''),
  eye: (r.eye as EyeSideCode) || 'OD',
  refractionType: (r.refraction_type as RefractionType) || 'subjective',
  sph: r.sph !== null && r.sph !== undefined ? Number(r.sph) : null,
  cyl: r.cyl !== null && r.cyl !== undefined ? Number(r.cyl) : null,
  axis: r.axis !== null && r.axis !== undefined ? Number(r.axis) : null,
  sphericalEquivalent:
    r.spherical_equivalent !== null && r.spherical_equivalent !== undefined ? Number(r.spherical_equivalent) : null,
  addPower: r.add_power !== null && r.add_power !== undefined ? Number(r.add_power) : null,
  prism: r.prism ? String(r.prism) : undefined,
  distanceVa: r.distance_va ? String(r.distance_va) : undefined,
  nearVa: r.near_va ? String(r.near_va) : undefined,
  pd: r.pd !== null && r.pd !== undefined ? Number(r.pd) : null,
  notes: r.notes ? String(r.notes) : undefined,
  recordedByStaffId: r.recorded_by_staff_id ? String(r.recorded_by_staff_id) : undefined,
  recordedByName: r.recorded_by_name ? String(r.recorded_by_name) : undefined,
  recordedAt: String(r.recorded_at || ''),
});

const mapIopRow = (r: Record<string, unknown>): EmrIopMeasurement => ({
  id: String(r.id || ''),
  medicalRecordId: String(r.medical_record_id || ''),
  encounterId: String(r.encounter_id || ''),
  patientId: String(r.patient_id || ''),
  eye: (r.eye as EyeSideCode) || 'OD',
  valueMmhg: Number(r.value_mmhg || 0),
  method: (r.method as IopMethod) || 'goldmann',
  methodOther: r.method_other ? String(r.method_other) : undefined,
  measuredAt: String(r.measured_at || ''),
  examinerStaffId: r.examiner_staff_id ? String(r.examiner_staff_id) : undefined,
  examinerName: r.examiner_name ? String(r.examiner_name) : undefined,
  notes: r.notes ? String(r.notes) : undefined,
});

const mapExaminationRow = (r: Record<string, unknown>): EmrOphthalmicExamination => ({
  id: String(r.id || ''),
  medicalRecordId: String(r.medical_record_id || ''),
  encounterId: String(r.encounter_id || ''),
  patientId: String(r.patient_id || ''),
  slitLampOd: (r.slit_lamp_od || {}) as EmrOphthalmicExamination['slitLampOd'],
  slitLampOs: (r.slit_lamp_os || {}) as EmrOphthalmicExamination['slitLampOs'],
  fundusOd: (r.fundus_od || {}) as EmrOphthalmicExamination['fundusOd'],
  fundusOs: (r.fundus_os || {}) as EmrOphthalmicExamination['fundusOs'],
  additionalExam: (r.additional_exam || {}) as EmrOphthalmicExamination['additionalExam'],
  customFields: Array.isArray(r.custom_fields) ? (r.custom_fields as EmrOphthalmicExamination['customFields']) : [],
  examinedByStaffId: r.examined_by_staff_id ? String(r.examined_by_staff_id) : undefined,
  examinedByName: r.examined_by_name ? String(r.examined_by_name) : undefined,
  examinedAt: String(r.examined_at || ''),
  updatedAt: String(r.updated_at || ''),
});

const mapInvestigationCatalogRow = (r: Record<string, unknown>): EmrInvestigationCatalogItem => ({
  id: String(r.id || ''),
  code: r.code ? String(r.code) : undefined,
  category: (r.category as InvestigationCategory) || 'ophthalmic_imaging',
  nameAr: String(r.name_ar || ''),
  nameEn: String(r.name_en || ''),
  defaultUnit: r.default_unit ? String(r.default_unit) : undefined,
  defaultReferenceRange: r.default_reference_range ? String(r.default_reference_range) : undefined,
  isActive: r.is_active !== false,
  isSystem: Boolean(r.is_system),
});

const mapInvestigationRow = (r: Record<string, unknown>): EmrInvestigation => ({
  id: String(r.id || ''),
  medicalRecordId: String(r.medical_record_id || ''),
  encounterId: String(r.encounter_id || ''),
  patientId: String(r.patient_id || ''),
  catalogId: r.catalog_id ? String(r.catalog_id) : undefined,
  testName: String(r.test_name || ''),
  testNameEn: r.test_name_en ? String(r.test_name_en) : undefined,
  category: (r.category as InvestigationCategory) || 'ophthalmic_imaging',
  eye: (r.eye as EmrInvestigation['eye']) || 'N/A',
  operationId: r.operation_id ? String(r.operation_id) : undefined,
  diagnosisId: r.diagnosis_id ? String(r.diagnosis_id) : undefined,
  clinicalIndication: r.clinical_indication ? String(r.clinical_indication) : undefined,
  status: (r.status as InvestigationStatus) || 'requested',
  resultText: r.result_text ? String(r.result_text) : undefined,
  resultUnit: r.result_unit ? String(r.result_unit) : undefined,
  referenceRange: r.reference_range ? String(r.reference_range) : undefined,
  isAbnormal: Boolean(r.is_abnormal),
  interpretationNotes: r.interpretation_notes ? String(r.interpretation_notes) : undefined,
  attachmentId: r.attachment_id ? String(r.attachment_id) : undefined,
  previousResults: Array.isArray(r.previous_results) ? (r.previous_results as EmrInvestigationPreviousResult[]) : [],
  requestedByStaffId: r.requested_by_staff_id ? String(r.requested_by_staff_id) : undefined,
  requestedByName: r.requested_by_name ? String(r.requested_by_name) : undefined,
  requestedAt: String(r.requested_at || ''),
  completedByName: r.completed_by_name ? String(r.completed_by_name) : undefined,
  completedAt: r.completed_at ? String(r.completed_at) : undefined,
  reviewedByStaffId: r.reviewed_by_staff_id ? String(r.reviewed_by_staff_id) : undefined,
  reviewedByName: r.reviewed_by_name ? String(r.reviewed_by_name) : undefined,
  reviewedAt: r.reviewed_at ? String(r.reviewed_at) : undefined,
});

const mapMedicationCatalogRow = (r: Record<string, unknown>): EmrMedicationCatalogItem => ({
  id: String(r.id || ''),
  code: r.code ? String(r.code) : undefined,
  category: String(r.category || 'other'),
  genericName: String(r.generic_name || ''),
  nameAr: String(r.name_ar || ''),
  nameEn: String(r.name_en || ''),
  dosageForm: String(r.dosage_form || ''),
  defaultRoute: (r.default_route as EmrMedicationCatalogItem['defaultRoute']) || 'OU',
  allergyKeywords: Array.isArray(r.allergy_keywords) ? (r.allergy_keywords as string[]) : [],
  isActive: r.is_active !== false,
  isSystem: Boolean(r.is_system),
});

const mapPrescriptionItemRow = (r: Record<string, unknown>): EmrPrescriptionItem => ({
  id: String(r.id || ''),
  prescriptionId: String(r.prescription_id || ''),
  medicationCatalogId: r.medication_catalog_id ? String(r.medication_catalog_id) : undefined,
  medicationName: String(r.medication_name || ''),
  genericName: r.generic_name ? String(r.generic_name) : undefined,
  concentration: r.concentration ? String(r.concentration) : undefined,
  dosageForm: r.dosage_form ? String(r.dosage_form) : undefined,
  eyeRoute: (r.eye_route as EmrPrescriptionItem['eyeRoute']) || 'OU',
  dosage: String(r.dosage || ''),
  frequency: String(r.frequency || ''),
  duration: String(r.duration || ''),
  quantity: r.quantity ? String(r.quantity) : undefined,
  startDate: r.start_date ? String(r.start_date) : undefined,
  endDate: r.end_date ? String(r.end_date) : undefined,
  taperingSchedule: r.tapering_schedule ? String(r.tapering_schedule) : undefined,
  instructions: r.instructions ? String(r.instructions) : undefined,
  physicianNotes: r.physician_notes ? String(r.physician_notes) : undefined,
  allergyAlert: Boolean(r.allergy_alert),
  allergyMatchText: r.allergy_match_text ? String(r.allergy_match_text) : undefined,
});

const mapPrescriptionTemplateRow = (r: Record<string, unknown>): EmrPrescriptionTemplate => ({
  id: String(r.id || ''),
  title: String(r.title || ''),
  category: String(r.category || 'عام'),
  description: r.description ? String(r.description) : undefined,
  items: Array.isArray(r.items) ? (r.items as EmrPrescriptionTemplate['items']) : [],
  defaultNotes: r.default_notes ? String(r.default_notes) : undefined,
  isActive: r.is_active !== false,
  createdAt: r.created_at ? String(r.created_at) : undefined,
});

const mapProcedureCatalogRow = (r: Record<string, unknown>): EmrProcedureCatalogItem => ({
  id: String(r.id || ''),
  code: r.code ? String(r.code) : undefined,
  category: String(r.category || 'other'),
  nameAr: String(r.name_ar || ''),
  nameEn: String(r.name_en || ''),
  description: r.description ? String(r.description) : undefined,
  isActive: r.is_active !== false,
  isSystem: Boolean(r.is_system),
});

const mapEncounterProcedureRow = (r: Record<string, unknown>): EmrEncounterProcedure => ({
  id: String(r.id || ''),
  medicalRecordId: String(r.medical_record_id || ''),
  encounterId: String(r.encounter_id || ''),
  patientId: String(r.patient_id || ''),
  procedureCatalogId: r.procedure_catalog_id ? String(r.procedure_catalog_id) : undefined,
  procedureName: String(r.procedure_name || ''),
  category: r.category ? String(r.category) : undefined,
  laterality: (r.laterality as EmrEncounterProcedure['laterality']) || 'OU',
  surgicalSequence: (r.surgical_sequence as SurgicalSequence) || 'N/A',
  proposedDate: r.proposed_date ? String(r.proposed_date) : undefined,
  scheduledDate: r.scheduled_date ? String(r.scheduled_date) : undefined,
  surgeonId: r.surgeon_id ? String(r.surgeon_id) : undefined,
  surgeonName: r.surgeon_name ? String(r.surgeon_name) : undefined,
  anesthesiaType: r.anesthesia_type ? String(r.anesthesia_type) : undefined,
  prerequisites: Array.isArray(r.prerequisites) ? (r.prerequisites as EmrSurgicalPrerequisiteItem[]) : [],
  operationId: r.operation_id ? String(r.operation_id) : undefined,
  status: (r.status as EmrEncounterProcedure['status']) || 'planned',
  performedAt: r.performed_at ? String(r.performed_at) : undefined,
  performedByName: r.performed_by_name ? String(r.performed_by_name) : undefined,
  notes: r.notes ? String(r.notes) : undefined,
  procedureComments: r.procedure_comments ? String(r.procedure_comments) : undefined,
  plannedDuration: r.planned_duration ? String(r.planned_duration) : undefined,
  postoperativeInstructions: r.postoperative_instructions ? String(r.postoperative_instructions) : undefined,
  followupSchedule: r.followup_schedule ? String(r.followup_schedule) : undefined,
  createdAt: String(r.created_at || ''),
});

const mapAnesthesiaOptionRow = (r: Record<string, unknown>): EmrAnesthesiaOption => ({
  id: String(r.id || ''),
  code: r.code ? String(r.code) : undefined,
  nameAr: String(r.name_ar || ''),
  nameEn: String(r.name_en || ''),
  description: r.description ? String(r.description) : undefined,
  isActive: r.is_active !== false,
  isSystem: Boolean(r.is_system),
});

const mapSurgicalPresetRow = (r: Record<string, unknown>): EmrSurgicalPreset => ({
  id: String(r.id || ''),
  title: String(r.title || ''),
  category: String(r.category || 'other'),
  procedureCatalogId: r.procedure_catalog_id ? String(r.procedure_catalog_id) : undefined,
  procedureName: String(r.procedure_name || ''),
  defaultLaterality: (r.default_laterality as EmrSurgicalPreset['defaultLaterality']) || 'OD',
  defaultAnesthesiaType: r.default_anesthesia_type ? String(r.default_anesthesia_type) : undefined,
  defaultPlannedDuration: r.default_planned_duration ? String(r.default_planned_duration) : undefined,
  defaultPrerequisites: Array.isArray(r.default_prerequisites)
    ? (r.default_prerequisites as EmrSurgicalPreset['defaultPrerequisites'])
    : [],
  defaultPostoperativeInstructions: r.default_postoperative_instructions
    ? String(r.default_postoperative_instructions)
    : undefined,
  defaultFollowupSchedule: r.default_followup_schedule ? String(r.default_followup_schedule) : undefined,
  notes: r.notes ? String(r.notes) : undefined,
  isActive: r.is_active !== false,
});

const mapFollowupRow = (r: Record<string, unknown>): EmrFollowup => ({
  id: String(r.id || ''),
  medicalRecordId: String(r.medical_record_id || ''),
  encounterId: String(r.encounter_id || ''),
  patientId: String(r.patient_id || ''),
  operationId: r.operation_id ? String(r.operation_id) : undefined,
  doctorName: r.doctor_name ? String(r.doctor_name) : undefined,
  scheduledDate: String(r.scheduled_date || ''),
  followupType: (r.followup_type as EmrFollowup['followupType']) || 'routine',
  isPostoperative: Boolean(r.is_postoperative),
  status: (r.status as EmrFollowup['status']) || 'scheduled',
  reason: r.reason ? String(r.reason) : undefined,
  notes: r.notes ? String(r.notes) : undefined,
  reminderSent: Boolean(r.reminder_sent),
  reminderSentAt: r.reminder_sent_at ? String(r.reminder_sent_at) : undefined,
  reminderType: r.reminder_type ? String(r.reminder_type) : undefined,
  createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
  createdAt: String(r.created_at || ''),
});

const mapAmendmentRow = (r: Record<string, unknown>): EmrClinicalNoteAmendment => ({
  id: String(r.id || ''),
  encounterId: String(r.encounter_id || ''),
  medicalRecordId: String(r.medical_record_id || ''),
  patientId: String(r.patient_id || ''),
  previousSnapshot: (r.previous_snapshot || {}) as Record<string, unknown>,
  amendedFields: (r.amended_fields || {}) as Record<string, unknown>,
  reason: String(r.reason || ''),
  amendedByStaffId: r.amended_by_staff_id ? String(r.amended_by_staff_id) : undefined,
  amendedByName: String(r.amended_by_name || ''),
  amendedAt: String(r.amended_at || ''),
});

const mapAttachmentRow = (r: Record<string, unknown>): EmrAttachment => ({
  id: String(r.id || ''),
  medicalRecordId: String(r.medical_record_id || ''),
  encounterId: r.encounter_id ? String(r.encounter_id) : undefined,
  patientId: String(r.patient_id || ''),
  operationId: r.operation_id ? String(r.operation_id) : undefined,
  investigationId: r.investigation_id ? String(r.investigation_id) : undefined,
  storageBucket: String(r.storage_bucket || 'emr-attachments'),
  storagePath: String(r.storage_path || ''),
  fileName: String(r.file_name || ''),
  mimeType: String(r.mime_type || ''),
  fileSize: Number(r.file_size || 0),
  category: (r.category as AttachmentCategory) || 'other',
  eye: (r.eye as EmrAttachment['eye']) || 'N/A',
  description: r.description ? String(r.description) : undefined,
  isArchived: Boolean(r.is_archived),
  uploadedByStaffId: r.uploaded_by_staff_id ? String(r.uploaded_by_staff_id) : undefined,
  uploadedByName: r.uploaded_by_name ? String(r.uploaded_by_name) : undefined,
  createdAt: String(r.created_at || ''),
});

const mapAuditRow = (r: Record<string, unknown>): EmrAuditLog => ({
  id: String(r.id || ''),
  patientId: r.patient_id ? String(r.patient_id) : undefined,
  medicalRecordId: r.medical_record_id ? String(r.medical_record_id) : undefined,
  encounterId: r.encounter_id ? String(r.encounter_id) : undefined,
  actorUserId: r.actor_user_id ? String(r.actor_user_id) : undefined,
  actorName: String(r.actor_name || ''),
  actionType: String(r.action_type || ''),
  entityType: String(r.entity_type || ''),
  entityId: r.entity_id ? String(r.entity_id) : undefined,
  reason: r.reason ? String(r.reason) : undefined,
  previousValues: (r.previous_values as Record<string, unknown> | null) || null,
  newValues: (r.new_values as Record<string, unknown> | null) || null,
  createdAt: String(r.created_at || ''),
});

// ---------------------------------------------------------------------------
// Audit Helper
// ---------------------------------------------------------------------------
export async function recordEmrAudit(entry: {
  patientId?: string;
  medicalRecordId?: string;
  encounterId?: string;
  actor: StaffActor;
  actionType: string;
  entityType: string;
  entityId?: string;
  reason?: string;
  previousValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
}): Promise<void> {
  try {
    await supabase.from('emr_audit_logs' as any).insert({
      patient_id: entry.patientId || null,
      medical_record_id: entry.medicalRecordId || null,
      encounter_id: entry.encounterId || null,
      actor_user_id: entry.actor.userId || null,
      actor_name: entry.actor.name || 'موظف',
      action_type: entry.actionType,
      entity_type: entry.entityType,
      entity_id: entry.entityId || null,
      reason: entry.reason || null,
      previous_values: entry.previousValues || null,
      new_values: entry.newValues || null,
    } as any);
  } catch {
    // Non-blocking audit insertion
  }
}

// ---------------------------------------------------------------------------
// Core Medical Record & Longitudinal Bundle
// ---------------------------------------------------------------------------
export async function getOrCreateEmrRecord(
  patientId: string,
  actor: StaffActor,
): Promise<EmrMedicalRecord> {
  await ensureClinicErpSchemaReady();
  const { data, error } = await (supabase as any).rpc('get_or_create_emr_record', {
    _patient_id: patientId,
    _actor_name: actor.name || 'موظف',
  });
  if (error || !data) {
    throw new Error(error?.message || 'تعذر فتح أو إنشاء الملف الطبي الإلكتروني للمريض');
  }
  return mapRecordRow(data as Record<string, unknown>);
}

export async function listEmrRecords(): Promise<EmrMedicalRecord[]> {
  await ensureClinicErpSchemaReady();
  const { data, error } = await supabase
    .from('emr_medical_records' as any)
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(500);
  if (error) throw error;
  return Array.isArray(data) ? (data as unknown as Record<string, unknown>[]).map(mapRecordRow) : [];
}

export async function loadPatientEmrBundle(
  patientId: string,
  actor: StaffActor,
): Promise<EmrPatientBundle> {
  const record = await getOrCreateEmrRecord(patientId, actor);

  const [
    histRes,
    encRes,
    diagRes,
    vaRes,
    refRes,
    iopRes,
    examRes,
    invRes,
    rxRes,
    procRes,
    fuRes,
    amendRes,
    attRes,
    auditRes,
  ] = await Promise.all([
    supabase.from('emr_medical_history' as any).select('*').eq('medical_record_id', record.id).maybeSingle(),
    supabase.from('emr_encounters' as any).select('*').eq('patient_id', patientId).order('visit_date', { ascending: false }).order('created_at', { ascending: false }),
    supabase.from('emr_encounter_diagnoses' as any).select('*').eq('patient_id', patientId).order('created_at', { ascending: false }),
    supabase.from('emr_visual_acuity' as any).select('*').eq('patient_id', patientId).order('recorded_at', { ascending: false }),
    supabase.from('emr_refraction' as any).select('*').eq('patient_id', patientId).order('recorded_at', { ascending: false }),
    supabase.from('emr_iop_measurements' as any).select('*').eq('patient_id', patientId).order('measured_at', { ascending: false }),
    supabase.from('emr_ophthalmic_examinations' as any).select('*').eq('patient_id', patientId).order('examined_at', { ascending: false }),
    supabase.from('emr_investigations' as any).select('*').eq('patient_id', patientId).order('requested_at', { ascending: false }),
    supabase.from('emr_prescriptions' as any).select('*').eq('patient_id', patientId).order('issued_at', { ascending: false }),
    supabase.from('emr_encounter_procedures' as any).select('*').eq('patient_id', patientId).order('created_at', { ascending: false }),
    supabase.from('emr_followups' as any).select('*').eq('patient_id', patientId).order('scheduled_date', { ascending: false }),
    supabase.from('emr_clinical_note_amendments' as any).select('*').eq('patient_id', patientId).order('amended_at', { ascending: false }),
    supabase
      .from('emr_attachments' as any)
      .select('*')
      .or(`patient_id.eq.${patientId},medical_record_id.eq.${record.id}`)
      .neq('is_archived', true)
      .order('created_at', { ascending: false }),
    supabase.from('emr_audit_logs' as any).select('*').eq('patient_id', patientId).order('created_at', { ascending: false }).limit(200),
  ]);

  const rawRx = Array.isArray(rxRes.data) ? (rxRes.data as unknown as Record<string, unknown>[]) : [];
  let rxItems: EmrPrescriptionItem[] = [];
  if (rawRx.length > 0) {
    const rxIds = rawRx.map((r) => String(r.id));
    const { data: itemsData } = await supabase
      .from('emr_prescription_items' as any)
      .select('*')
      .in('prescription_id', rxIds);
    rxItems = Array.isArray(itemsData)
      ? (itemsData as unknown as Record<string, unknown>[]).map(mapPrescriptionItemRow)
      : [];
  }

  const prescriptions: EmrPrescription[] = rawRx.map((r) => ({
    id: String(r.id || ''),
    medicalRecordId: String(r.medical_record_id || ''),
    encounterId: String(r.encounter_id || ''),
    patientId: String(r.patient_id || ''),
    prescriptionNumber: String(r.prescription_number || ''),
    doctorName: r.doctor_name ? String(r.doctor_name) : undefined,
    prescribedByStaffId: r.prescribed_by_staff_id ? String(r.prescribed_by_staff_id) : undefined,
    doctorReviewed: Boolean(r.doctor_reviewed),
    allergyWarningsAcknowledged: Array.isArray(r.allergy_warnings_acknowledged)
      ? (r.allergy_warnings_acknowledged as string[])
      : [],
    status: (r.status as EmrPrescription['status']) || 'issued',
    notes: r.notes ? String(r.notes) : undefined,
    issuedAt: String(r.issued_at || ''),
    createdAt: String(r.created_at || ''),
    items: rxItems.filter((it) => it.prescriptionId === String(r.id)),
  }));

  return {
    record,
    history: histRes.data ? mapHistoryRow(histRes.data as unknown as Record<string, unknown>) : null,
    encounters: Array.isArray(encRes.data) ? (encRes.data as unknown as Record<string, unknown>[]).map(mapEncounterRow) : [],
    diagnoses: Array.isArray(diagRes.data) ? (diagRes.data as unknown as Record<string, unknown>[]).map(mapEncounterDiagnosisRow) : [],
    visualAcuity: Array.isArray(vaRes.data) ? (vaRes.data as unknown as Record<string, unknown>[]).map(mapVaRow) : [],
    refraction: Array.isArray(refRes.data) ? (refRes.data as unknown as Record<string, unknown>[]).map(mapRefractionRow) : [],
    iopMeasurements: Array.isArray(iopRes.data) ? (iopRes.data as unknown as Record<string, unknown>[]).map(mapIopRow) : [],
    examinations: Array.isArray(examRes.data) ? (examRes.data as unknown as Record<string, unknown>[]).map(mapExaminationRow) : [],
    investigations: Array.isArray(invRes.data) ? (invRes.data as unknown as Record<string, unknown>[]).map(mapInvestigationRow) : [],
    prescriptions,
    procedures: Array.isArray(procRes.data) ? (procRes.data as unknown as Record<string, unknown>[]).map(mapEncounterProcedureRow) : [],
    followups: Array.isArray(fuRes.data) ? (fuRes.data as unknown as Record<string, unknown>[]).map(mapFollowupRow) : [],
    amendments: Array.isArray(amendRes.data) ? (amendRes.data as unknown as Record<string, unknown>[]).map(mapAmendmentRow) : [],
    attachments: Array.isArray(attRes.data) ? (attRes.data as unknown as Record<string, unknown>[]).map(mapAttachmentRow) : [],
    auditLogs: Array.isArray(auditRes.data) ? (auditRes.data as unknown as Record<string, unknown>[]).map(mapAuditRow) : [],
  };
}

// ---------------------------------------------------------------------------
// Medical History
// ---------------------------------------------------------------------------
export async function saveMedicalHistory(
  medicalRecordId: string,
  patientId: string,
  payload: Omit<EmrMedicalHistory, 'id' | 'medicalRecordId' | 'patientId' | 'recordedAt' | 'updatedAt'>,
  actor: StaffActor,
): Promise<EmrMedicalHistory> {
  const rowPayload = {
    medical_record_id: medicalRecordId,
    patient_id: patientId,
    conditions: payload.conditions,
    drug_allergies: payload.drugAllergies,
    other_allergies: payload.otherAllergies?.trim() || null,
    previous_ocular_surgeries: payload.previousOcularSurgeries?.trim() || null,
    previous_ocular_trauma: payload.previousOcularTrauma?.trim() || null,
    chronic_eye_conditions: payload.chronicEyeConditions?.trim() || null,
    current_systemic_medications: payload.currentSystemicMedications?.trim() || null,
    current_ocular_medications: payload.currentOcularMedications?.trim() || null,
    contact_lens_use: payload.contactLensUse?.trim() || null,
    smoking_status: payload.smokingStatus || 'unknown',
    family_ocular_history: payload.familyOcularHistory,
    free_text_notes: payload.freeTextNotes?.trim() || null,
    recorded_by_staff_id: actor.userId || null,
    recorded_by_staff_name: actor.name || 'موظف',
    recorded_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const { data: existing } = await supabase
    .from('emr_medical_history' as any)
    .select('id')
    .eq('medical_record_id', medicalRecordId)
    .maybeSingle();

  const res = existing
    ? await supabase
        .from('emr_medical_history' as any)
        .update(rowPayload as any)
        .eq('id', (existing as any).id)
        .select()
        .single()
    : await supabase
        .from('emr_medical_history' as any)
        .insert({ id: crypto.randomUUID(), ...rowPayload } as any)
        .select()
        .single();

  if (res.error || !res.data) {
    throw new Error(res.error?.message || 'تعذر حفظ التاريخ المرضي');
  }

  await recordEmrAudit({
    patientId,
    medicalRecordId,
    actor,
    actionType: 'MEDICAL_HISTORY_UPDATED',
    entityType: 'emr_medical_history',
    entityId: String((res.data as any).id),
    newValues: { allergiesCount: payload.drugAllergies.length, conditions: payload.conditions },
  });

  return mapHistoryRow(res.data as unknown as Record<string, unknown>);
}

// ---------------------------------------------------------------------------
// Encounters & Clinical Notes (Draft / Finalize / Documented Amendment)
// ---------------------------------------------------------------------------
export async function createOrFindEncounterForContext(
  input: {
    medicalRecordId: string;
    patientId: string;
    bookingId?: string;
    operationId?: string;
    doctorId?: string;
    doctorName?: string;
    encounterType: EncounterType;
    visitDate?: string;
    visitTime?: string;
    chiefComplaint?: string;
    allowMultipleForBooking?: boolean;
  },
  actor: StaffActor,
): Promise<{ encounter: EmrEncounter; reusedExisting: boolean }> {
  if (input.bookingId && !input.allowMultipleForBooking) {
    const { data: existing } = await supabase
      .from('emr_encounters' as any)
      .select('*')
      .eq('booking_id', input.bookingId)
      .eq('allow_multiple_for_booking', false)
      .maybeSingle();
    if (existing) {
      return {
        encounter: mapEncounterRow(existing as unknown as Record<string, unknown>),
        reusedExisting: true,
      };
    }
  }

  const now = new Date();
  const defaultTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const insertPayload = {
    id: crypto.randomUUID(),
    medical_record_id: input.medicalRecordId,
    patient_id: input.patientId,
    booking_id: input.bookingId || null,
    operation_id: input.operationId || null,
    doctor_id: input.doctorId || null,
    doctor_name: input.doctorName || null,
    encounter_type: input.encounterType || 'consultation',
    visit_date: input.visitDate || now.toISOString().slice(0, 10),
    visit_time: input.visitTime?.trim() || defaultTime,
    chief_complaint: input.chiefComplaint?.trim() || null,
    clinical_notes_status: 'draft',
    release_status: 'draft',
    allow_multiple_for_booking: Boolean(input.allowMultipleForBooking),
    created_by_staff_id: actor.userId || null,
    created_by_staff_name: actor.name || 'موظف',
    updated_by_staff_id: actor.userId || null,
    updated_by_staff_name: actor.name || 'موظف',
  };

  const { data, error } = await supabase
    .from('emr_encounters' as any)
    .insert(insertPayload as any)
    .select()
    .single();
  if (error || !data) {
    throw new Error(error?.message || 'تعذر إنشاء زيارة طبية جديدة');
  }

  const mapped = mapEncounterRow(data as unknown as Record<string, unknown>);
  await recordEmrAudit({
    patientId: input.patientId,
    medicalRecordId: input.medicalRecordId,
    encounterId: mapped.id,
    actor,
    actionType: 'ENCOUNTER_CREATED',
    entityType: 'emr_encounter',
    entityId: mapped.id,
    newValues: {
      encounterType: mapped.encounterType,
      visitDate: mapped.visitDate,
      visitTime: mapped.visitTime,
      bookingId: mapped.bookingId,
      operationId: mapped.operationId,
    },
  });
  return { encounter: mapped, reusedExisting: false };
}

export async function updateDraftClinicalNotes(
  encounterId: string,
  notes: {
    chiefComplaint?: string;
    presentIllness?: string;
    clinicalAssessment?: string;
    clinicalPlan?: string;
    followupInstructions?: string;
    doctorPrivateNotes?: string;
    doctorName?: string;
    encounterType?: EncounterType;
    operationId?: string;
    visitTime?: string;
  },
  actor: StaffActor,
): Promise<EmrEncounter> {
  const { data, error } = await supabase
    .from('emr_encounters' as any)
    .update({
      chief_complaint: notes.chiefComplaint ?? null,
      present_illness: notes.presentIllness ?? null,
      clinical_assessment: notes.clinicalAssessment ?? null,
      clinical_plan: notes.clinicalPlan ?? null,
      ...(notes.followupInstructions !== undefined
        ? { followup_instructions: notes.followupInstructions || null }
        : {}),
      doctor_private_notes: notes.doctorPrivateNotes ?? null,
      ...(notes.doctorName !== undefined ? { doctor_name: notes.doctorName || null } : {}),
      ...(notes.encounterType ? { encounter_type: notes.encounterType } : {}),
      ...(notes.operationId !== undefined ? { operation_id: notes.operationId || null } : {}),
      ...(notes.visitTime !== undefined ? { visit_time: notes.visitTime || null } : {}),
      updated_by_staff_id: actor.userId || null,
      updated_by_staff_name: actor.name || 'طبيب',
      updated_at: new Date().toISOString(),
    } as any)
    .eq('id', encounterId)
    .select()
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'تعذر حفظ مسودة الملاحظات الطبية');
  }
  const mapped = mapEncounterRow(data as unknown as Record<string, unknown>);
  await recordEmrAudit({
    patientId: mapped.patientId,
    medicalRecordId: mapped.medicalRecordId,
    encounterId: mapped.id,
    actor,
    actionType: 'CLINICAL_NOTE_DRAFT_SAVED',
    entityType: 'emr_encounter',
    entityId: mapped.id,
  });
  return mapped;
}

export async function finalizeClinicalNote(encounterId: string, actor: StaffActor): Promise<EmrEncounter> {
  const { data, error } = await (supabase as any).rpc('finalize_emr_clinical_note', {
    _encounter_id: encounterId,
    _actor_name: actor.name || 'طبيب',
  });
  if (error || !data) {
    throw new Error(error?.message || 'تعذر اعتماد الملاحظات الطبية نهائياً');
  }
  return mapEncounterRow(data as Record<string, unknown>);
}

export async function releaseEncounter(encounterId: string, actor: StaffActor): Promise<EmrEncounter> {
  const { data, error } = await (supabase as any).rpc('release_emr_encounter', {
    _encounter_id: encounterId,
    _actor_name: actor.name || 'طبيب',
  });
  if (error || !data) {
    throw new Error(error?.message || 'تعذر اعتماد وإفراج ملخص الزيارة الطبية');
  }
  return mapEncounterRow(data as Record<string, unknown>);
}

export async function amendClinicalNote(
  encounterId: string,
  notes: {
    chiefComplaint?: string;
    presentIllness?: string;
    clinicalAssessment?: string;
    clinicalPlan?: string;
    doctorPrivateNotes?: string;
  },
  reason: string,
  actor: StaffActor,
): Promise<EmrEncounter> {
  if (!reason.trim()) {
    throw new Error('يجب كتابة سبب موثق لتعديل ملاحظات زيارة معتمدة');
  }
  const { data, error } = await (supabase as any).rpc('amend_emr_clinical_note', {
    _encounter_id: encounterId,
    _chief_complaint: notes.chiefComplaint ?? null,
    _present_illness: notes.presentIllness ?? null,
    _clinical_assessment: notes.clinicalAssessment ?? null,
    _clinical_plan: notes.clinicalPlan ?? null,
    _doctor_private_notes: notes.doctorPrivateNotes ?? null,
    _reason: reason.trim(),
    _actor_name: actor.name || 'طبيب',
  });
  if (error || !data) {
    throw new Error(error?.message || 'تعذر حفظ التعديل الموثق للملاحظات الطبية');
  }
  return mapEncounterRow(data as Record<string, unknown>);
}

// ---------------------------------------------------------------------------
// Diagnoses, VA, Refraction, IOP, Slit Lamp & Fundus
// ---------------------------------------------------------------------------
export async function addEncounterDiagnosis(
  input: {
    medicalRecordId: string;
    encounterId: string;
    patientId: string;
    diagnosisCatalogId?: string;
    diagnosisName: string;
    diagnosisNameEn?: string;
    icd10Code?: string;
    category?: string;
    laterality: EyeLaterality;
    isPrimary: boolean;
    status: EmrEncounterDiagnosis['status'];
    notes?: string;
  },
  actor: StaffActor,
): Promise<EmrEncounterDiagnosis> {
  const { data, error } = await supabase
    .from('emr_encounter_diagnoses' as any)
    .insert({
      id: crypto.randomUUID(),
      medical_record_id: input.medicalRecordId,
      encounter_id: input.encounterId,
      patient_id: input.patientId,
      diagnosis_catalog_id: input.diagnosisCatalogId || null,
      diagnosis_name: input.diagnosisName.trim(),
      diagnosis_name_en: input.diagnosisNameEn?.trim() || null,
      icd10_code: input.icd10Code?.trim() || null,
      category: input.category || null,
      laterality: input.laterality,
      is_primary: input.isPrimary,
      status: input.status,
      notes: input.notes?.trim() || null,
      diagnosed_by_staff_id: actor.userId || null,
      diagnosed_by_name: actor.name || 'طبيب',
    } as any)
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر إضافة التشخيص');
  const mapped = mapEncounterDiagnosisRow(data as unknown as Record<string, unknown>);
  await recordEmrAudit({
    patientId: input.patientId,
    medicalRecordId: input.medicalRecordId,
    encounterId: input.encounterId,
    actor,
    actionType: 'DIAGNOSIS_ADDED',
    entityType: 'emr_encounter_diagnosis',
    entityId: mapped.id,
    newValues: { diagnosisName: mapped.diagnosisName, laterality: mapped.laterality, isPrimary: mapped.isPrimary },
  });
  return mapped;
}

export async function removeEncounterDiagnosis(
  diagnosis: EmrEncounterDiagnosis,
  actor: StaffActor,
): Promise<void> {
  const { error } = await supabase.from('emr_encounter_diagnoses' as any).delete().eq('id', diagnosis.id);
  if (error) throw new Error(error.message || 'تعذر حذف التشخيص');
  await recordEmrAudit({
    patientId: diagnosis.patientId,
    medicalRecordId: diagnosis.medicalRecordId,
    encounterId: diagnosis.encounterId,
    actor,
    actionType: 'DIAGNOSIS_REMOVED',
    entityType: 'emr_encounter_diagnosis',
    entityId: diagnosis.id,
    previousValues: { diagnosisName: diagnosis.diagnosisName, laterality: diagnosis.laterality },
  });
}

export async function saveVisualAcuity(
  input: {
    medicalRecordId: string;
    encounterId: string;
    patientId: string;
    eye: EyeSideCode;
    measurementType: VaMeasurementType;
    value: string;
    customValue?: string;
    notes?: string;
  },
  actor: StaffActor,
): Promise<EmrVisualAcuity> {
  const { data, error } = await supabase
    .from('emr_visual_acuity' as any)
    .insert({
      id: crypto.randomUUID(),
      medical_record_id: input.medicalRecordId,
      encounter_id: input.encounterId,
      patient_id: input.patientId,
      eye: input.eye,
      measurement_type: input.measurementType,
      value: input.value.trim(),
      custom_value: input.customValue?.trim() || null,
      notes: input.notes?.trim() || null,
      recorded_by_staff_id: actor.userId || null,
      recorded_by_name: actor.name || 'طبيب',
      recorded_at: new Date().toISOString(),
    } as any)
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر حفظ قياس حدة الإبصار');
  const mapped = mapVaRow(data as unknown as Record<string, unknown>);
  await recordEmrAudit({
    patientId: input.patientId,
    medicalRecordId: input.medicalRecordId,
    encounterId: input.encounterId,
    actor,
    actionType: 'VISUAL_ACUITY_RECORDED',
    entityType: 'emr_visual_acuity',
    entityId: mapped.id,
    newValues: { eye: mapped.eye, measurementType: mapped.measurementType, value: mapped.value },
  });
  return mapped;
}

export async function updateVisualAcuity(
  vaId: string,
  input: {
    eye: EyeSideCode;
    measurementType: VaMeasurementType;
    value: string;
    customValue?: string;
    notes?: string;
  },
  actor: StaffActor,
): Promise<EmrVisualAcuity> {
  const { data: existing } = await supabase
    .from('emr_visual_acuity' as any)
    .select('*')
    .eq('id', vaId)
    .maybeSingle();
  if (!existing) throw new Error('قياس حدة الإبصار غير موجود');

  const { data, error } = await supabase
    .from('emr_visual_acuity' as any)
    .update({
      eye: input.eye,
      measurement_type: input.measurementType,
      value: input.value.trim(),
      custom_value: input.customValue?.trim() || null,
      notes: input.notes?.trim() || null,
    } as any)
    .eq('id', vaId)
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر تعديل قياس حدة الإبصار');
  const mapped = mapVaRow(data as unknown as Record<string, unknown>);
  await recordEmrAudit({
    patientId: mapped.patientId,
    medicalRecordId: mapped.medicalRecordId,
    encounterId: mapped.encounterId,
    actor,
    actionType: 'VISUAL_ACUITY_UPDATED',
    entityType: 'emr_visual_acuity',
    entityId: mapped.id,
    previousValues: {
      eye: (existing as any).eye,
      measurementType: (existing as any).measurement_type,
      value: (existing as any).value,
      customValue: (existing as any).custom_value,
    },
    newValues: {
      eye: mapped.eye,
      measurementType: mapped.measurementType,
      value: mapped.value,
      customValue: mapped.customValue,
    },
  });
  return mapped;
}

export async function deleteVisualAcuity(
  va: EmrVisualAcuity,
  actor: StaffActor,
): Promise<void> {
  const { error } = await supabase
    .from('emr_visual_acuity' as any)
    .delete()
    .eq('id', va.id);
  if (error) throw new Error(error.message || 'تعذر حذف قياس حدة الإبصار');
  await recordEmrAudit({
    patientId: va.patientId,
    medicalRecordId: va.medicalRecordId,
    encounterId: va.encounterId,
    actor,
    actionType: 'VISUAL_ACUITY_DELETED',
    entityType: 'emr_visual_acuity',
    entityId: va.id,
    previousValues: {
      eye: va.eye,
      measurementType: va.measurementType,
      value: va.value,
      customValue: va.customValue,
    },
  });
}

export async function saveRefraction(
  input: {
    medicalRecordId: string;
    encounterId: string;
    patientId: string;
    eye: EyeSideCode;
    refractionType: RefractionType;
    sph?: number | null;
    cyl?: number | null;
    axis?: number | null;
    addPower?: number | null;
    prism?: string;
    distanceVa?: string;
    nearVa?: string;
    pd?: number | null;
    notes?: string;
  },
  actor: StaffActor,
): Promise<EmrRefraction> {
  const axisCheck = validateAxisDegrees(input.axis);
  if (!axisCheck.valid) throw new Error(axisCheck.error);
  const se = calculateSphericalEquivalent(input.sph, input.cyl);

  const { data, error } = await supabase
    .from('emr_refraction' as any)
    .insert({
      id: crypto.randomUUID(),
      medical_record_id: input.medicalRecordId,
      encounter_id: input.encounterId,
      patient_id: input.patientId,
      eye: input.eye,
      refraction_type: input.refractionType,
      sph: input.sph ?? null,
      cyl: input.cyl ?? null,
      axis: input.axis ?? null,
      spherical_equivalent: se,
      add_power: input.addPower ?? null,
      prism: input.prism?.trim() || null,
      distance_va: input.distanceVa?.trim() || null,
      near_va: input.nearVa?.trim() || null,
      pd: input.pd ?? null,
      notes: input.notes?.trim() || null,
      recorded_by_staff_id: actor.userId || null,
      recorded_by_name: actor.name || 'طبيب',
      recorded_at: new Date().toISOString(),
    } as any)
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر حفظ قياس الانكسار');
  const mapped = mapRefractionRow(data as unknown as Record<string, unknown>);
  await recordEmrAudit({
    patientId: input.patientId,
    medicalRecordId: input.medicalRecordId,
    encounterId: input.encounterId,
    actor,
    actionType: 'REFRACTION_RECORDED',
    entityType: 'emr_refraction',
    entityId: mapped.id,
    newValues: { eye: mapped.eye, refractionType: mapped.refractionType, sph: mapped.sph, cyl: mapped.cyl, axis: mapped.axis, se },
  });
  return mapped;
}

export async function updateRefraction(
  refractionId: string,
  input: {
    eye: EyeSideCode;
    refractionType: RefractionType;
    sph?: number | null;
    cyl?: number | null;
    axis?: number | null;
    addPower?: number | null;
    prism?: string;
    distanceVa?: string;
    nearVa?: string;
    pd?: number | null;
    notes?: string;
  },
  actor: StaffActor,
): Promise<EmrRefraction> {
  const axisCheck = validateAxisDegrees(input.axis);
  if (!axisCheck.valid) throw new Error(axisCheck.error);
  const se = calculateSphericalEquivalent(input.sph, input.cyl);

  const { data: existing } = await supabase
    .from('emr_refraction' as any)
    .select('*')
    .eq('id', refractionId)
    .maybeSingle();
  if (!existing) throw new Error('قياس الانكسار غير موجود');

  const { data, error } = await supabase
    .from('emr_refraction' as any)
    .update({
      eye: input.eye,
      refraction_type: input.refractionType,
      sph: input.sph ?? null,
      cyl: input.cyl ?? null,
      axis: input.axis ?? null,
      spherical_equivalent: se,
      add_power: input.addPower ?? null,
      prism: input.prism?.trim() || null,
      distance_va: input.distanceVa?.trim() || null,
      near_va: input.nearVa?.trim() || null,
      pd: input.pd ?? null,
      notes: input.notes?.trim() || null,
    } as any)
    .eq('id', refractionId)
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر تعديل قياس الانكسار');
  const mapped = mapRefractionRow(data as unknown as Record<string, unknown>);
  await recordEmrAudit({
    patientId: mapped.patientId,
    medicalRecordId: mapped.medicalRecordId,
    encounterId: mapped.encounterId,
    actor,
    actionType: 'REFRACTION_UPDATED',
    entityType: 'emr_refraction',
    entityId: mapped.id,
    previousValues: {
      eye: (existing as any).eye,
      refractionType: (existing as any).refraction_type,
      sph: (existing as any).sph,
      cyl: (existing as any).cyl,
      axis: (existing as any).axis,
      se: (existing as any).spherical_equivalent,
    },
    newValues: {
      eye: mapped.eye,
      refractionType: mapped.refractionType,
      sph: mapped.sph,
      cyl: mapped.cyl,
      axis: mapped.axis,
      se,
    },
  });
  return mapped;
}

export async function deleteRefraction(
  refraction: EmrRefraction,
  actor: StaffActor,
): Promise<void> {
  const { error } = await supabase
    .from('emr_refraction' as any)
    .delete()
    .eq('id', refraction.id);
  if (error) throw new Error(error.message || 'تعذر حذف قياس الانكسار');
  await recordEmrAudit({
    patientId: refraction.patientId,
    medicalRecordId: refraction.medicalRecordId,
    encounterId: refraction.encounterId,
    actor,
    actionType: 'REFRACTION_DELETED',
    entityType: 'emr_refraction',
    entityId: refraction.id,
    previousValues: {
      eye: refraction.eye,
      refractionType: refraction.refractionType,
      sph: refraction.sph,
      cyl: refraction.cyl,
      axis: refraction.axis,
      se: refraction.sphericalEquivalent,
    },
  });
}

export async function saveIopMeasurement(
  input: {
    medicalRecordId: string;
    encounterId: string;
    patientId: string;
    eye: EyeSideCode;
    valueMmhg: number;
    method: IopMethod;
    methodOther?: string;
    measuredAt?: string;
    notes?: string;
  },
  actor: StaffActor,
): Promise<EmrIopMeasurement> {
  const check = validateIopMmhg(input.valueMmhg);
  if (!check.valid) throw new Error(check.error);

  const { data, error } = await supabase
    .from('emr_iop_measurements' as any)
    .insert({
      id: crypto.randomUUID(),
      medical_record_id: input.medicalRecordId,
      encounter_id: input.encounterId,
      patient_id: input.patientId,
      eye: input.eye,
      value_mmhg: Math.round(input.valueMmhg * 10) / 10,
      method: input.method,
      method_other: input.method === 'other' ? input.methodOther?.trim() || null : null,
      measured_at: input.measuredAt || new Date().toISOString(),
      examiner_staff_id: actor.userId || null,
      examiner_name: actor.name || 'طبيب',
      notes: input.notes?.trim() || null,
    } as any)
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر حفظ قياس ضغط العين');
  const mapped = mapIopRow(data as unknown as Record<string, unknown>);
  await recordEmrAudit({
    patientId: input.patientId,
    medicalRecordId: input.medicalRecordId,
    encounterId: input.encounterId,
    actor,
    actionType: 'IOP_RECORDED',
    entityType: 'emr_iop_measurement',
    entityId: mapped.id,
    newValues: { eye: mapped.eye, valueMmhg: mapped.valueMmhg, method: mapped.method },
  });
  return mapped;
}

export async function updateIopMeasurement(
  iopId: string,
  input: {
    eye: EyeSideCode;
    valueMmhg: number;
    method: IopMethod;
    methodOther?: string;
    notes?: string;
  },
  actor: StaffActor,
): Promise<EmrIopMeasurement> {
  const check = validateIopMmhg(input.valueMmhg);
  if (!check.valid) throw new Error(check.error);

  const { data: existing } = await supabase
    .from('emr_iop_measurements' as any)
    .select('*')
    .eq('id', iopId)
    .maybeSingle();
  if (!existing) throw new Error('قياس ضغط العين غير موجود');

  const { data, error } = await supabase
    .from('emr_iop_measurements' as any)
    .update({
      eye: input.eye,
      value_mmhg: Math.round(input.valueMmhg * 10) / 10,
      method: input.method,
      method_other: input.method === 'other' ? input.methodOther?.trim() || null : null,
      notes: input.notes?.trim() || null,
    } as any)
    .eq('id', iopId)
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر تعديل قياس ضغط العين');
  const mapped = mapIopRow(data as unknown as Record<string, unknown>);
  await recordEmrAudit({
    patientId: mapped.patientId,
    medicalRecordId: mapped.medicalRecordId,
    encounterId: mapped.encounterId,
    actor,
    actionType: 'IOP_UPDATED',
    entityType: 'emr_iop_measurement',
    entityId: mapped.id,
    previousValues: { eye: (existing as any).eye, valueMmhg: (existing as any).value_mmhg, method: (existing as any).method },
    newValues: { eye: mapped.eye, valueMmhg: mapped.valueMmhg, method: mapped.method },
  });
  return mapped;
}

export async function deleteIopMeasurement(
  iop: EmrIopMeasurement,
  actor: StaffActor,
): Promise<void> {
  const { error } = await supabase
    .from('emr_iop_measurements' as any)
    .delete()
    .eq('id', iop.id);
  if (error) throw new Error(error.message || 'تعذر حذف قياس ضغط العين');
  await recordEmrAudit({
    patientId: iop.patientId,
    medicalRecordId: iop.medicalRecordId,
    encounterId: iop.encounterId,
    actor,
    actionType: 'IOP_DELETED',
    entityType: 'emr_iop_measurement',
    entityId: iop.id,
    previousValues: { eye: iop.eye, valueMmhg: iop.valueMmhg, method: iop.method },
  });
}

export async function saveOphthalmicExamination(
  input: {
    medicalRecordId: string;
    encounterId: string;
    patientId: string;
    slitLampOd: EmrOphthalmicExamination['slitLampOd'];
    slitLampOs: EmrOphthalmicExamination['slitLampOs'];
    fundusOd: EmrOphthalmicExamination['fundusOd'];
    fundusOs: EmrOphthalmicExamination['fundusOs'];
    additionalExam: EmrOphthalmicExamination['additionalExam'];
    customFields: EmrOphthalmicExamination['customFields'];
  },
  actor: StaffActor,
): Promise<EmrOphthalmicExamination> {
  const rowPayload = {
    medical_record_id: input.medicalRecordId,
    encounter_id: input.encounterId,
    patient_id: input.patientId,
    slit_lamp_od: input.slitLampOd,
    slit_lamp_os: input.slitLampOs,
    fundus_od: input.fundusOd,
    fundus_os: input.fundusOs,
    additional_exam: input.additionalExam,
    custom_fields: input.customFields,
    examined_by_staff_id: actor.userId || null,
    examined_by_name: actor.name || 'طبيب',
    examined_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const { data: existing } = await supabase
    .from('emr_ophthalmic_examinations' as any)
    .select('id')
    .eq('encounter_id', input.encounterId)
    .maybeSingle();

  const res = existing
    ? await supabase
        .from('emr_ophthalmic_examinations' as any)
        .update(rowPayload as any)
        .eq('id', (existing as any).id)
        .select()
        .single()
    : await supabase
        .from('emr_ophthalmic_examinations' as any)
        .insert({ id: crypto.randomUUID(), ...rowPayload } as any)
        .select()
        .single();

  if (res.error || !res.data) throw new Error(res.error?.message || 'تعذر حفظ الفحص الإكلينيكي للعين');
  const mapped = mapExaminationRow(res.data as unknown as Record<string, unknown>);
  await recordEmrAudit({
    patientId: input.patientId,
    medicalRecordId: input.medicalRecordId,
    encounterId: input.encounterId,
    actor,
    actionType: 'OPHTHALMIC_EXAM_SAVED',
    entityType: 'emr_ophthalmic_examination',
    entityId: mapped.id,
  });
  return mapped;
}

// ---------------------------------------------------------------------------
// Investigations & Laboratory Results (Preserves Historical Results)
// ---------------------------------------------------------------------------
export async function createInvestigationRequest(
  input: {
    medicalRecordId: string;
    encounterId: string;
    patientId: string;
    catalogId?: string;
    testName: string;
    testNameEn?: string;
    category: InvestigationCategory;
    eye: EmrInvestigation['eye'];
    operationId?: string;
    diagnosisId?: string;
    clinicalIndication?: string;
    status?: InvestigationStatus;
    resultText?: string;
    resultUnit?: string;
    referenceRange?: string;
    isAbnormal?: boolean;
    interpretationNotes?: string;
  },
  actor: StaffActor,
): Promise<EmrInvestigation> {
  // Never auto-mark completed or reviewed without actual clinician entry/confirmation
  const status = input.status || (input.resultText?.trim() ? 'completed' : 'requested');
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('emr_investigations' as any)
    .insert({
      id: crypto.randomUUID(),
      medical_record_id: input.medicalRecordId,
      encounter_id: input.encounterId,
      patient_id: input.patientId,
      catalog_id: input.catalogId || null,
      test_name: input.testName.trim(),
      test_name_en: input.testNameEn?.trim() || null,
      category: input.category,
      eye: input.eye || 'N/A',
      operation_id: input.operationId || null,
      diagnosis_id: input.diagnosisId || null,
      clinical_indication: input.clinicalIndication?.trim() || null,
      status,
      result_text: input.resultText?.trim() || null,
      result_unit: input.resultUnit?.trim() || null,
      reference_range: input.referenceRange?.trim() || null,
      is_abnormal: Boolean(input.isAbnormal),
      interpretation_notes: input.interpretationNotes?.trim() || null,
      previous_results: [],
      requested_by_staff_id: actor.userId || null,
      requested_by_name: actor.name || 'طبيب',
      requested_at: nowIso,
      completed_by_name: status === 'completed' ? actor.name || 'طبيب' : null,
      completed_at: status === 'completed' ? nowIso : null,
    } as any)
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر تسجيل طلب الفحص');
  const mapped = mapInvestigationRow(data as unknown as Record<string, unknown>);
  await recordEmrAudit({
    patientId: input.patientId,
    medicalRecordId: input.medicalRecordId,
    encounterId: input.encounterId,
    actor,
    actionType: 'INVESTIGATION_CREATED',
    entityType: 'emr_investigation',
    entityId: mapped.id,
    newValues: {
      testName: mapped.testName,
      category: mapped.category,
      status: mapped.status,
      eye: mapped.eye,
      clinicalIndication: mapped.clinicalIndication,
    },
  });
  return mapped;
}

export async function createInvestigationRequestsBatch(
  items: Array<{
    medicalRecordId: string;
    encounterId: string;
    patientId: string;
    catalogId?: string;
    testName: string;
    testNameEn?: string;
    category: InvestigationCategory;
    eye: EmrInvestigation['eye'];
    operationId?: string;
    diagnosisId?: string;
    clinicalIndication?: string;
    interpretationNotes?: string;
    resultUnit?: string;
    referenceRange?: string;
  }>,
  actor: StaffActor,
): Promise<EmrInvestigation[]> {
  if (!items || items.length === 0) return [];
  const created: EmrInvestigation[] = [];
  for (const item of items) {
    const res = await createInvestigationRequest(
      {
        ...item,
        status: 'requested',
      },
      actor,
    );
    created.push(res);
  }
  return created;
}

export async function updateInvestigationResult(
  existing: EmrInvestigation,
  update: {
    status: InvestigationStatus;
    clinicalIndication?: string;
    resultText?: string;
    resultUnit?: string;
    referenceRange?: string;
    isAbnormal?: boolean;
    interpretationNotes?: string;
    attachmentId?: string;
  },
  actor: StaffActor,
): Promise<EmrInvestigation> {
  const nextPrev = [...(existing.previousResults || [])];
  if (existing.resultText && existing.resultText !== (update.resultText?.trim() || '')) {
    nextPrev.push({
      resultText: existing.resultText,
      resultUnit: existing.resultUnit,
      referenceRange: existing.referenceRange,
      recordedAt: existing.completedAt || existing.requestedAt,
      recordedByName: existing.completedByName || existing.requestedByName,
    });
  }

  const nowIso = new Date().toISOString();
  const isCompletedOrReviewed = update.status === 'completed' || update.status === 'reviewed';
  const { data, error } = await supabase
    .from('emr_investigations' as any)
    .update({
      status: update.status,
      clinical_indication:
        update.clinicalIndication !== undefined
          ? update.clinicalIndication.trim() || null
          : existing.clinicalIndication || null,
      result_text: update.resultText?.trim() || null,
      result_unit: update.resultUnit?.trim() || null,
      reference_range: update.referenceRange?.trim() || null,
      is_abnormal: Boolean(update.isAbnormal),
      interpretation_notes: update.interpretationNotes?.trim() || null,
      attachment_id: update.attachmentId !== undefined ? update.attachmentId || null : existing.attachmentId || null,
      previous_results: nextPrev,
      completed_by_name: isCompletedOrReviewed
        ? existing.completedByName || actor.name || 'طبيب'
        : existing.completedByName || null,
      completed_at: isCompletedOrReviewed ? existing.completedAt || nowIso : existing.completedAt || null,
      reviewed_by_staff_id: update.status === 'reviewed' ? actor.userId || null : existing.reviewedByStaffId || null,
      reviewed_by_name: update.status === 'reviewed' ? actor.name || 'طبيب' : existing.reviewedByName || null,
      reviewed_at: update.status === 'reviewed' ? nowIso : existing.reviewedAt || null,
    } as any)
    .eq('id', existing.id)
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر تحديث نتيجة الفحص');
  const mapped = mapInvestigationRow(data as unknown as Record<string, unknown>);
  await recordEmrAudit({
    patientId: existing.patientId,
    medicalRecordId: existing.medicalRecordId,
    encounterId: existing.encounterId,
    actor,
    actionType: update.status === 'reviewed' ? 'INVESTIGATION_REVIEWED' : 'INVESTIGATION_RESULT_UPDATED',
    entityType: 'emr_investigation',
    entityId: existing.id,
    previousValues: { status: existing.status, resultText: existing.resultText },
    newValues: { status: mapped.status, resultText: mapped.resultText, isAbnormal: mapped.isAbnormal },
  });
  return mapped;
}

// ---------------------------------------------------------------------------
// Prescriptions & Medications (Draft + Requires Doctor Review & Preserves History)
// ---------------------------------------------------------------------------
const buildPrescriptionItemPayloads = (rxId: string, items: EmrPrescriptionItem[]) =>
  items.map((it) => ({
    id: crypto.randomUUID(),
    prescription_id: rxId,
    medication_catalog_id: it.medicationCatalogId || null,
    medication_name: it.medicationName.trim(),
    generic_name: it.genericName?.trim() || null,
    concentration: it.concentration?.trim() || null,
    dosage_form: it.dosageForm?.trim() || null,
    eye_route: it.eyeRoute || 'OU',
    dosage: (it.dosage || '').trim(),
    frequency: (it.frequency || '').trim(),
    duration: (it.duration || '').trim(),
    quantity: it.quantity?.trim() || null,
    start_date: it.startDate || null,
    end_date: it.endDate || null,
    tapering_schedule: it.taperingSchedule?.trim() || null,
    instructions: it.instructions?.trim() || null,
    physician_notes: it.physicianNotes?.trim() || null,
    allergy_alert: Boolean(it.allergyAlert),
    allergy_match_text: it.allergyMatchText || null,
  }));

export async function saveDraftPrescription(
  input: {
    medicalRecordId: string;
    encounterId: string;
    patientId: string;
    doctorName?: string;
    allergyWarningsAcknowledged: string[];
    notes?: string;
    items: EmrPrescriptionItem[];
  },
  actor: StaffActor,
): Promise<EmrPrescription> {
  if (!input.items || input.items.length === 0) {
    throw new Error('يجب إضافة دواء واحد على الأقل لحفظ مسودة الروشتة');
  }

  const rxId = crypto.randomUUID();
  const rxNumber = `DRF-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${rxId.slice(0, 6).toUpperCase()}`;
  const nowIso = new Date().toISOString();

  const { data: rxData, error: rxErr } = await supabase
    .from('emr_prescriptions' as any)
    .insert({
      id: rxId,
      medical_record_id: input.medicalRecordId,
      encounter_id: input.encounterId,
      patient_id: input.patientId,
      prescription_number: rxNumber,
      doctor_name: input.doctorName || actor.name || 'طبيب',
      prescribed_by_staff_id: actor.userId || null,
      doctor_reviewed: false,
      allergy_warnings_acknowledged: input.allergyWarningsAcknowledged,
      status: 'draft',
      notes: input.notes?.trim() || null,
      issued_at: nowIso,
    } as any)
    .select()
    .single();
  if (rxErr || !rxData) throw new Error(rxErr?.message || 'تعذر حفظ مسودة الروشتة');

  const itemPayloads = buildPrescriptionItemPayloads(rxId, input.items);
  const { data: itemsData, error: itemsErr } = await supabase
    .from('emr_prescription_items' as any)
    .insert(itemPayloads as any)
    .select();
  if (itemsErr) throw new Error(itemsErr.message || 'تعذر حفظ بنود مسودة الروشتة');

  await recordEmrAudit({
    patientId: input.patientId,
    medicalRecordId: input.medicalRecordId,
    encounterId: input.encounterId,
    actor,
    actionType: 'PRESCRIPTION_DRAFT_SAVED',
    entityType: 'emr_prescription',
    entityId: rxId,
    newValues: { prescriptionNumber: rxNumber, itemsCount: itemPayloads.length },
  });

  return {
    id: rxId,
    medicalRecordId: input.medicalRecordId,
    encounterId: input.encounterId,
    patientId: input.patientId,
    prescriptionNumber: rxNumber,
    doctorName: String((rxData as any).doctor_name || ''),
    prescribedByStaffId: actor.userId,
    doctorReviewed: false,
    allergyWarningsAcknowledged: input.allergyWarningsAcknowledged,
    status: 'draft',
    notes: input.notes?.trim() || undefined,
    issuedAt: nowIso,
    createdAt: String((rxData as any).created_at || nowIso),
    items: Array.isArray(itemsData)
      ? (itemsData as unknown as Record<string, unknown>[]).map(mapPrescriptionItemRow)
      : itemPayloads.map((p) => mapPrescriptionItemRow(p as unknown as Record<string, unknown>)),
  };
}

export async function updateDraftPrescription(
  existing: EmrPrescription,
  input: {
    doctorName?: string;
    allergyWarningsAcknowledged: string[];
    notes?: string;
    items: EmrPrescriptionItem[];
  },
  actor: StaffActor,
): Promise<EmrPrescription> {
  if (existing.status !== 'draft') {
    throw new Error('لا يمكن تعديل روشتة معتمدة ومصدرة. يرجى إصدار روشتة جديدة.');
  }
  if (!input.items || input.items.length === 0) {
    throw new Error('يجب أن تحتوي مسودة الروشتة على دواء واحد على الأقل');
  }

  const { data: rxData, error: rxErr } = await supabase
    .from('emr_prescriptions' as any)
    .update({
      doctor_name: input.doctorName || existing.doctorName || actor.name || 'طبيب',
      allergy_warnings_acknowledged: input.allergyWarningsAcknowledged,
      notes: input.notes?.trim() || null,
    } as any)
    .eq('id', existing.id)
    .select()
    .single();
  if (rxErr || !rxData) throw new Error(rxErr?.message || 'تعذر تحديث مسودة الروشتة');

  const { error: delErr } = await supabase
    .from('emr_prescription_items' as any)
    .delete()
    .eq('prescription_id', existing.id);
  if (delErr) throw new Error(delErr.message || 'تعذر تحديث بنود مسودة الروشتة');

  const itemPayloads = buildPrescriptionItemPayloads(existing.id, input.items);
  const { data: itemsData, error: insErr } = await supabase
    .from('emr_prescription_items' as any)
    .insert(itemPayloads as any)
    .select();
  if (insErr) throw new Error(insErr.message || 'تعذر حفظ البنود المحدثة لمسودة الروشتة');

  await recordEmrAudit({
    patientId: existing.patientId,
    medicalRecordId: existing.medicalRecordId,
    encounterId: existing.encounterId,
    actor,
    actionType: 'PRESCRIPTION_DRAFT_UPDATED',
    entityType: 'emr_prescription',
    entityId: existing.id,
    newValues: { itemsCount: itemPayloads.length },
  });

  return {
    ...existing,
    doctorName: String((rxData as any).doctor_name || ''),
    allergyWarningsAcknowledged: input.allergyWarningsAcknowledged,
    notes: input.notes?.trim() || undefined,
    items: Array.isArray(itemsData)
      ? (itemsData as unknown as Record<string, unknown>[]).map(mapPrescriptionItemRow)
      : itemPayloads.map((p) => mapPrescriptionItemRow(p as unknown as Record<string, unknown>)),
  };
}

export async function deleteDraftPrescription(existing: EmrPrescription, actor: StaffActor): Promise<void> {
  if (existing.status !== 'draft') {
    throw new Error('لا يمكن حذف روشتة مصدرة نهائياً. يمكن فقط إلغاؤها أو حفظ السجل.');
  }
  const { error: itemsDelErr } = await supabase
    .from('emr_prescription_items' as any)
    .delete()
    .eq('prescription_id', existing.id);
  if (itemsDelErr) throw new Error(itemsDelErr.message || 'تعذر حذف بنود المسودة');

  const { error: rxDelErr } = await supabase
    .from('emr_prescriptions' as any)
    .delete()
    .eq('id', existing.id);
  if (rxDelErr) throw new Error(rxDelErr.message || 'تعذر حذف مسودة الروشتة');

  await recordEmrAudit({
    patientId: existing.patientId,
    medicalRecordId: existing.medicalRecordId,
    encounterId: existing.encounterId,
    actor,
    actionType: 'PRESCRIPTION_DRAFT_DELETED',
    entityType: 'emr_prescription',
    entityId: existing.id,
    previousValues: { prescriptionNumber: existing.prescriptionNumber },
  });
}

export async function updatePrescription(
  existing: EmrPrescription,
  input: {
    doctorName?: string;
    doctorReviewed?: boolean;
    status?: EmrPrescription['status'];
    allergyWarningsAcknowledged: string[];
    notes?: string;
    items: EmrPrescriptionItem[];
  },
  actor: StaffActor,
): Promise<EmrPrescription> {
  if (!input.items || input.items.length === 0) {
    throw new Error('يجب أن تحتوي الروشتة على صنف دوائي واحد على الأقل');
  }

  const nextStatus: EmrPrescription['status'] = input.status || existing.status || 'issued';
  const nextReviewed =
    input.doctorReviewed !== undefined ? input.doctorReviewed : existing.doctorReviewed;
  if (nextStatus === 'issued' && !nextReviewed) {
    throw new Error('يجب تأكيد مراجعة واعتماد الطبيب قبل حفظ الروشتة المعتمدة');
  }

  const itemPayloads = buildPrescriptionItemPayloads(existing.id, input.items);
  const { data, error } = await (supabase as any).rpc('update_emr_prescription', {
    _prescription_id: existing.id,
    _doctor_name: input.doctorName || existing.doctorName || actor.name || 'طبيب',
    _doctor_reviewed: nextReviewed,
    _status: nextStatus,
    _allergy_warnings_acknowledged: input.allergyWarningsAcknowledged || [],
    _notes: input.notes?.trim() || null,
    _items: itemPayloads,
    _actor_name: actor.name || 'طبيب / موظف',
  });

  if (error) {
    const errMsg = String(error.message || '');
    if (
      (error.code === 'PGRST202' || error.code === '42883' || errMsg.includes('update_emr_prescription')) &&
      existing.status === 'draft' &&
      nextStatus === 'draft'
    ) {
      return updateDraftPrescription(
        existing,
        {
          doctorName: input.doctorName,
          allergyWarningsAcknowledged: input.allergyWarningsAcknowledged,
          notes: input.notes,
          items: input.items,
        },
        actor,
      );
    }
    throw new Error(error.message || 'تعذر تعديل الروشتة الطبية');
  }

  const resObj = (data || {}) as { prescription?: Record<string, unknown>; items?: Record<string, unknown>[] };
  const rxRow = resObj.prescription || {};
  const mappedItems = Array.isArray(resObj.items)
    ? resObj.items.map(mapPrescriptionItemRow)
    : itemPayloads.map((p) => mapPrescriptionItemRow(p as unknown as Record<string, unknown>));

  return {
    ...existing,
    prescriptionNumber: String(rxRow.prescription_number || existing.prescriptionNumber),
    doctorName: rxRow.doctor_name ? String(rxRow.doctor_name) : input.doctorName || existing.doctorName,
    doctorReviewed:
      rxRow.doctor_reviewed !== undefined ? Boolean(rxRow.doctor_reviewed) : nextReviewed,
    allergyWarningsAcknowledged: Array.isArray(rxRow.allergy_warnings_acknowledged)
      ? (rxRow.allergy_warnings_acknowledged as string[])
      : input.allergyWarningsAcknowledged,
    status: (rxRow.status as EmrPrescription['status']) || nextStatus,
    notes: rxRow.notes ? String(rxRow.notes) : input.notes?.trim() || undefined,
    issuedAt: rxRow.issued_at ? String(rxRow.issued_at) : existing.issuedAt,
    items: mappedItems,
  };
}

export async function deletePrescription(existing: EmrPrescription, actor: StaffActor): Promise<void> {
  const { error } = await (supabase as any).rpc('delete_emr_prescription', {
    _prescription_id: existing.id,
    _actor_name: actor.name || 'طبيب / موظف',
  });

  if (error) {
    const errMsg = String(error.message || '');
    if (
      (error.code === 'PGRST202' || error.code === '42883' || errMsg.includes('delete_emr_prescription')) &&
      existing.status !== 'issued'
    ) {
      const { error: itemsDelErr } = await supabase
        .from('emr_prescription_items' as any)
        .delete()
        .eq('prescription_id', existing.id);
      if (itemsDelErr) throw new Error(itemsDelErr.message || 'تعذر حذف بنود الروشتة');

      const { error: rxDelErr } = await supabase
        .from('emr_prescriptions' as any)
        .delete()
        .eq('id', existing.id);
      if (rxDelErr) throw new Error(rxDelErr.message || 'تعذر حذف الروشتة');

      await recordEmrAudit({
        patientId: existing.patientId,
        medicalRecordId: existing.medicalRecordId,
        encounterId: existing.encounterId,
        actor,
        actionType: 'PRESCRIPTION_DELETED',
        entityType: 'emr_prescription',
        entityId: existing.id,
        previousValues: { prescriptionNumber: existing.prescriptionNumber, status: existing.status },
      });
      return;
    }
    throw new Error(error.message || 'تعذر حذف الروشتة الطبية');
  }
}

export async function finalizeDraftPrescription(
  existing: EmrPrescription,
  doctorReviewed: boolean,
  actor: StaffActor,
): Promise<EmrPrescription> {
  if (!doctorReviewed) {
    throw new Error('يجب تأكيد مراجعة واعتماد الطبيب قبل إصدار الروشتة');
  }
  if (!existing.items || existing.items.length === 0) {
    throw new Error('يجب إضافة دواء واحد على الأقل للروشتة');
  }
  for (const it of existing.items) {
    if (!it.dosage?.trim() || !it.frequency?.trim() || !it.duration?.trim()) {
      throw new Error(`يرجى استكمال الجرعة والتكرار والمدة للدواء "${it.medicationName}" قبل الاعتماد`);
    }
  }

  const nowIso = new Date().toISOString();
  const finalNumber = existing.prescriptionNumber.startsWith('DRF-')
    ? existing.prescriptionNumber.replace(/^DRF-/, 'RX-')
    : existing.prescriptionNumber;

  const { data: rxData, error: rxErr } = await supabase
    .from('emr_prescriptions' as any)
    .update({
      prescription_number: finalNumber,
      doctor_reviewed: true,
      status: 'issued',
      issued_at: nowIso,
    } as any)
    .eq('id', existing.id)
    .select()
    .single();
  if (rxErr || !rxData) throw new Error(rxErr?.message || 'تعذر اعتماد وإصدار الروشتة');

  await recordEmrAudit({
    patientId: existing.patientId,
    medicalRecordId: existing.medicalRecordId,
    encounterId: existing.encounterId,
    actor,
    actionType: 'PRESCRIPTION_ISSUED',
    entityType: 'emr_prescription',
    entityId: existing.id,
    newValues: { prescriptionNumber: finalNumber, itemsCount: existing.items.length },
  });

  return {
    ...existing,
    prescriptionNumber: finalNumber,
    doctorReviewed: true,
    status: 'issued',
    issuedAt: nowIso,
  };
}

export async function issuePrescription(
  input: {
    medicalRecordId: string;
    encounterId: string;
    patientId: string;
    doctorName?: string;
    doctorReviewed: boolean;
    allergyWarningsAcknowledged: string[];
    notes?: string;
    items: EmrPrescriptionItem[];
  },
  actor: StaffActor,
): Promise<EmrPrescription> {
  if (!input.doctorReviewed) {
    throw new Error('يجب تأكيد مراجعة واعتماد الطبيب قبل إصدار الروشتة');
  }
  if (!input.items || input.items.length === 0) {
    throw new Error('يجب إضافة دواء واحد على الأقل للروشتة');
  }

  const rxId = crypto.randomUUID();
  const rxNumber = `RX-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${rxId.slice(0, 6).toUpperCase()}`;
  const nowIso = new Date().toISOString();

  const { data: rxData, error: rxErr } = await supabase
    .from('emr_prescriptions' as any)
    .insert({
      id: rxId,
      medical_record_id: input.medicalRecordId,
      encounter_id: input.encounterId,
      patient_id: input.patientId,
      prescription_number: rxNumber,
      doctor_name: input.doctorName || actor.name || 'طبيب',
      prescribed_by_staff_id: actor.userId || null,
      doctor_reviewed: true,
      allergy_warnings_acknowledged: input.allergyWarningsAcknowledged,
      status: 'issued',
      notes: input.notes?.trim() || null,
      issued_at: nowIso,
    } as any)
    .select()
    .single();
  if (rxErr || !rxData) throw new Error(rxErr?.message || 'تعذر إصدار الروشتة الطبية');

  const itemPayloads = buildPrescriptionItemPayloads(rxId, input.items);

  const { data: itemsData, error: itemsErr } = await supabase
    .from('emr_prescription_items' as any)
    .insert(itemPayloads as any)
    .select();
  if (itemsErr) throw new Error(itemsErr.message || 'تعذر حفظ بنود الروشتة');

  await recordEmrAudit({
    patientId: input.patientId,
    medicalRecordId: input.medicalRecordId,
    encounterId: input.encounterId,
    actor,
    actionType: 'PRESCRIPTION_ISSUED',
    entityType: 'emr_prescription',
    entityId: rxId,
    newValues: {
      prescriptionNumber: rxNumber,
      itemsCount: itemPayloads.length,
      allergyWarningsAcknowledged: input.allergyWarningsAcknowledged,
    },
  });

  return {
    id: rxId,
    medicalRecordId: input.medicalRecordId,
    encounterId: input.encounterId,
    patientId: input.patientId,
    prescriptionNumber: rxNumber,
    doctorName: String((rxData as any).doctor_name || ''),
    prescribedByStaffId: actor.userId,
    doctorReviewed: true,
    allergyWarningsAcknowledged: input.allergyWarningsAcknowledged,
    status: 'issued',
    notes: input.notes?.trim() || undefined,
    issuedAt: nowIso,
    createdAt: String((rxData as any).created_at || nowIso),
    items: Array.isArray(itemsData)
      ? (itemsData as unknown as Record<string, unknown>[]).map(mapPrescriptionItemRow)
      : itemPayloads.map((p) => mapPrescriptionItemRow(p as unknown as Record<string, unknown>)),
  };
}

// ---------------------------------------------------------------------------
// Encounter Procedures & Ophthalmic Surgery Plans
// ---------------------------------------------------------------------------
export async function addEncounterProcedure(
  input: {
    medicalRecordId: string;
    encounterId: string;
    patientId: string;
    procedureCatalogId?: string;
    procedureName: string;
    category?: string;
    laterality: EmrEncounterProcedure['laterality'];
    surgicalSequence?: SurgicalSequence;
    proposedDate?: string;
    scheduledDate?: string;
    surgeonId?: string;
    surgeonName?: string;
    anesthesiaType?: string;
    prerequisites?: EmrSurgicalPrerequisiteItem[];
    operationId?: string;
    status: EmrEncounterProcedure['status'];
    notes?: string;
    procedureComments?: string;
    plannedDuration?: string;
    postoperativeInstructions?: string;
    followupSchedule?: string;
  },
  actor: StaffActor,
): Promise<EmrEncounterProcedure> {
  const isCompletedStatus = input.status === 'performed' || input.status === 'completed';
  const { data, error } = await supabase
    .from('emr_encounter_procedures' as any)
    .insert({
      id: crypto.randomUUID(),
      medical_record_id: input.medicalRecordId,
      encounter_id: input.encounterId,
      patient_id: input.patientId,
      procedure_catalog_id: input.procedureCatalogId || null,
      procedure_name: input.procedureName.trim(),
      category: input.category || null,
      laterality: input.laterality,
      surgical_sequence: input.surgicalSequence || 'N/A',
      proposed_date: input.proposedDate || null,
      scheduled_date: input.scheduledDate || null,
      surgeon_id: input.surgeonId || null,
      surgeon_name: input.surgeonName?.trim() || null,
      anesthesia_type: input.anesthesiaType?.trim() || null,
      prerequisites: input.prerequisites || [],
      operation_id: input.operationId || null,
      status: input.status,
      performed_at: isCompletedStatus ? new Date().toISOString() : null,
      performed_by_name: isCompletedStatus ? actor.name || 'طبيب' : null,
      notes: input.notes?.trim() || null,
      procedure_comments: input.procedureComments?.trim() || null,
      planned_duration: input.plannedDuration?.trim() || null,
      postoperative_instructions: input.postoperativeInstructions?.trim() || null,
      followup_schedule: input.followupSchedule?.trim() || null,
    } as any)
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر تسجيل الإجراء أو الخطة الجراحية');
  const mapped = mapEncounterProcedureRow(data as unknown as Record<string, unknown>);
  await recordEmrAudit({
    patientId: input.patientId,
    medicalRecordId: input.medicalRecordId,
    encounterId: input.encounterId,
    actor,
    actionType: 'PROCEDURE_RECORDED',
    entityType: 'emr_encounter_procedure',
    entityId: mapped.id,
    newValues: {
      procedureName: mapped.procedureName,
      category: mapped.category,
      laterality: mapped.laterality,
      surgicalSequence: mapped.surgicalSequence,
      status: mapped.status,
    },
  });
  return mapped;
}

export async function updateEncounterProcedure(
  existing: EmrEncounterProcedure,
  update: Partial<{
    status: EmrEncounterProcedure['status'];
    laterality: EmrEncounterProcedure['laterality'];
    surgicalSequence: SurgicalSequence;
    proposedDate: string;
    scheduledDate: string;
    surgeonId: string;
    surgeonName: string;
    anesthesiaType: string;
    prerequisites: EmrSurgicalPrerequisiteItem[];
    operationId: string;
    notes: string;
    procedureComments: string;
    plannedDuration: string;
    postoperativeInstructions: string;
    followupSchedule: string;
  }>,
  actor: StaffActor,
): Promise<EmrEncounterProcedure> {
  const nextStatus = update.status || existing.status;
  const isCompletedStatus = nextStatus === 'performed' || nextStatus === 'completed';
  const payload = {
    status: nextStatus,
    laterality: update.laterality || existing.laterality,
    surgical_sequence: update.surgicalSequence ?? existing.surgicalSequence ?? 'N/A',
    proposed_date: update.proposedDate !== undefined ? update.proposedDate || null : existing.proposedDate || null,
    scheduled_date: update.scheduledDate !== undefined ? update.scheduledDate || null : existing.scheduledDate || null,
    surgeon_id: update.surgeonId !== undefined ? update.surgeonId || null : existing.surgeonId || null,
    surgeon_name: update.surgeonName !== undefined ? update.surgeonName.trim() || null : existing.surgeonName || null,
    anesthesia_type:
      update.anesthesiaType !== undefined ? update.anesthesiaType.trim() || null : existing.anesthesiaType || null,
    prerequisites: update.prerequisites !== undefined ? update.prerequisites : existing.prerequisites || [],
    operation_id: update.operationId !== undefined ? update.operationId || null : existing.operationId || null,
    notes: update.notes !== undefined ? update.notes.trim() || null : existing.notes || null,
    procedure_comments:
      update.procedureComments !== undefined ? update.procedureComments.trim() || null : existing.procedureComments || null,
    planned_duration:
      update.plannedDuration !== undefined ? update.plannedDuration.trim() || null : existing.plannedDuration || null,
    postoperative_instructions:
      update.postoperativeInstructions !== undefined
        ? update.postoperativeInstructions.trim() || null
        : existing.postoperativeInstructions || null,
    followup_schedule:
      update.followupSchedule !== undefined ? update.followupSchedule.trim() || null : existing.followupSchedule || null,
    performed_at: isCompletedStatus ? existing.performedAt || new Date().toISOString() : existing.performedAt || null,
    performed_by_name: isCompletedStatus ? existing.performedByName || actor.name || 'طبيب' : existing.performedByName || null,
  };

  const { data, error } = await supabase
    .from('emr_encounter_procedures' as any)
    .update(payload as any)
    .eq('id', existing.id)
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر تحديث الخطة الجراحية');

  const mapped = mapEncounterProcedureRow(data as unknown as Record<string, unknown>);
  await recordEmrAudit({
    patientId: existing.patientId,
    medicalRecordId: existing.medicalRecordId,
    encounterId: existing.encounterId,
    actor,
    actionType: 'PROCEDURE_UPDATED',
    entityType: 'emr_encounter_procedure',
    entityId: existing.id,
    previousValues: { status: existing.status, scheduledDate: existing.scheduledDate },
    newValues: { status: mapped.status, scheduledDate: mapped.scheduledDate },
  });
  return mapped;
}

export async function createEmrFollowup(
  input: {
    medicalRecordId: string;
    encounterId: string;
    patientId: string;
    operationId?: string;
    doctorName?: string;
    scheduledDate: string;
    followupType: EmrFollowup['followupType'];
    isPostoperative: boolean;
    reason?: string;
    notes?: string;
  },
  actor: StaffActor,
): Promise<EmrFollowup> {
  const { data, error } = await supabase
    .from('emr_followups' as any)
    .insert({
      id: crypto.randomUUID(),
      medical_record_id: input.medicalRecordId,
      encounter_id: input.encounterId,
      patient_id: input.patientId,
      operation_id: input.operationId || null,
      doctor_name: input.doctorName?.trim() || null,
      scheduled_date: input.scheduledDate,
      followup_type: input.followupType,
      is_postoperative: input.isPostoperative,
      status: 'scheduled',
      reason: input.reason?.trim() || null,
      notes: input.notes?.trim() || null,
      reminder_sent: false,
      created_by_name: actor.name || 'طبيب',
    } as any)
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر جدولة المتابعة الطبية');
  const mapped = mapFollowupRow(data as unknown as Record<string, unknown>);
  await recordEmrAudit({
    patientId: input.patientId,
    medicalRecordId: input.medicalRecordId,
    encounterId: input.encounterId,
    actor,
    actionType: 'FOLLOWUP_CREATED',
    entityType: 'emr_followup',
    entityId: mapped.id,
    newValues: { scheduledDate: mapped.scheduledDate, followupType: mapped.followupType },
  });
  return mapped;
}

export async function updateEmrFollowupStatus(
  followup: EmrFollowup,
  status: EmrFollowup['status'],
  actor: StaffActor,
): Promise<EmrFollowup> {
  const { data, error } = await supabase
    .from('emr_followups' as any)
    .update({ status } as any)
    .eq('id', followup.id)
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر تحديث حالة المتابعة');
  await recordEmrAudit({
    patientId: followup.patientId,
    medicalRecordId: followup.medicalRecordId,
    encounterId: followup.encounterId,
    actor,
    actionType: 'FOLLOWUP_STATUS_UPDATED',
    entityType: 'emr_followup',
    entityId: followup.id,
    previousValues: { status: followup.status },
    newValues: { status },
  });
  return mapFollowupRow(data as unknown as Record<string, unknown>);
}

export async function deleteEmrFollowup(followup: EmrFollowup, actor: StaffActor): Promise<void> {
  const { error } = await supabase
    .from('emr_followups' as any)
    .delete()
    .eq('id', followup.id);
  if (error) {
    if (error.code === '42501') {
      throw new Error('ليس لديك صلاحية حذف سجل المتابعة المجدولة');
    }
    throw new Error(error.message || 'تعذر حذف سجل المتابعة');
  }
  await recordEmrAudit({
    patientId: followup.patientId,
    medicalRecordId: followup.medicalRecordId,
    encounterId: followup.encounterId,
    actor,
    actionType: 'FOLLOWUP_DELETED',
    entityType: 'emr_followup',
    entityId: followup.id,
    previousValues: {
      scheduledDate: followup.scheduledDate,
      followupType: followup.followupType,
      status: followup.status,
      reason: followup.reason,
    },
  });
}

export async function markEmrFollowupReminderSent(
  followupId: string,
  reminderType: 'sms' | 'whatsapp' = 'whatsapp',
): Promise<void> {
  const cleanId = String(followupId || '').trim();
  if (!cleanId) return;
  const { error } = await (supabase as any).rpc('mark_emr_followup_reminder_sent', {
    _followup_id: cleanId,
    _reminder_type: reminderType,
  });
  if (error) {
    const errMsg = String(error.message || '');
    const isMissingRpc =
      error.code === '42883' ||
      error.code === 'PGRST202' ||
      /mark_emr_followup_reminder_sent|could not find the function/i.test(errMsg);
    if (isMissingRpc) {
      const { error: updErr } = await supabase
        .from('emr_followups' as any)
        .update({
          reminder_sent: true,
          reminder_sent_at: new Date().toISOString(),
          reminder_type: reminderType,
        } as any)
        .eq('id', cleanId);
      if (updErr) {
        console.error('Follow-up reminder update failed:', updErr);
      }
      return;
    }
    console.error('Follow-up reminder RPC failed:', error);
  }
}

// ---------------------------------------------------------------------------
// Private Medical Attachments (Private Bucket + Signed URLs Only)
// ---------------------------------------------------------------------------
export async function uploadEmrAttachment(
  input: {
    file: File;
    medicalRecordId: string;
    patientId: string;
    encounterId?: string;
    operationId?: string;
    investigationId?: string;
    category: AttachmentCategory;
    eye: EmrAttachment['eye'];
    description?: string;
  },
  actor: StaffActor,
): Promise<EmrAttachment> {
  const normalizedMime = resolveAttachmentMimeType(input.file.type, input.file.name);
  if (!ALLOWED_EMR_ATTACHMENT_MIMES.includes(normalizedMime as (typeof ALLOWED_EMR_ATTACHMENT_MIMES)[number])) {
    throw new Error('نوع الملف غير مدعوم. الأنواع المسموحة: PDF, JPG, PNG, WEBP, GIF');
  }
  if (input.file.size <= 0 || input.file.size > MAX_EMR_ATTACHMENT_BYTES) {
    throw new Error('حجم الملف يجب أن يكون أكبر من 0 وألا يتجاوز 15 ميجابايت');
  }

  const safeName = input.file.name.replace(/[^a-zA-Z0-9._-]/g, '_') || `attachment_${Date.now()}`;
  const storagePath = `${input.patientId}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeName}`;

  const { error: uploadErr } = await supabase.storage
    .from('emr-attachments')
    .upload(storagePath, input.file, { contentType: normalizedMime, upsert: false });
  if (uploadErr) {
    throw new Error(uploadErr.message || 'تعذر رفع الملف الطبي إلى المخزن الخاص');
  }

  const { data, error } = await supabase
    .from('emr_attachments' as any)
    .insert({
      id: crypto.randomUUID(),
      medical_record_id: input.medicalRecordId,
      encounter_id: input.encounterId || null,
      patient_id: input.patientId,
      operation_id: input.operationId || null,
      investigation_id: input.investigationId || null,
      storage_bucket: 'emr-attachments',
      storage_path: storagePath,
      file_name: input.file.name,
      mime_type: normalizedMime,
      file_size: input.file.size,
      category: input.category,
      eye: input.eye,
      description: input.description?.trim() || null,
      is_archived: false,
      uploaded_by_staff_id: actor.userId || null,
      uploaded_by_name: actor.name || 'موظف',
    } as any)
    .select()
    .single();
  if (error || !data) {
    try {
      await supabase.storage.from('emr-attachments').remove([storagePath]);
    } catch {
      // Best-effort cleanup of orphan upload
    }
    throw new Error(error?.message || 'تعذر حفظ بيانات المرفق الطبي');
  }

  const mapped = mapAttachmentRow(data as unknown as Record<string, unknown>);
  await recordEmrAudit({
    patientId: input.patientId,
    medicalRecordId: input.medicalRecordId,
    encounterId: input.encounterId,
    actor,
    actionType: 'ATTACHMENT_UPLOADED',
    entityType: 'emr_attachment',
    entityId: mapped.id,
    newValues: { fileName: mapped.fileName, category: mapped.category, eye: mapped.eye },
  });
  return mapped;
}

export async function getEmrAttachmentSignedUrl(
  attachment: EmrAttachment,
  expiresInSeconds = 300,
): Promise<string> {
  const bucket = attachment.storageBucket || 'emr-attachments';
  const cleanPath = normalizeAttachmentStoragePath(attachment.storagePath, bucket);
  if (!cleanPath || cleanPath.includes('..')) {
    throw new Error('مسار المرفق الطبي غير صالح');
  }
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(cleanPath, expiresInSeconds);
  if (error || !data?.signedUrl) {
    throw new Error(error?.message || 'تعذر إنشاء رابط مؤقت آمن لعرض المرفق الطبي');
  }
  return data.signedUrl;
}

export interface EmrAttachmentPreviewResult {
  url: string;
  downloadUrl: string;
  isObjectUrl: boolean;
  mimeType: string;
}

const isRenderableAttachmentUrl = (url?: string | null): url is string =>
  typeof url === 'string' && /^(https?:\/\/|data:|blob:)/i.test(url.trim());

export async function getEmrAttachmentPreview(
  attachment: EmrAttachment,
  expiresInSeconds = 300,
): Promise<EmrAttachmentPreviewResult> {
  const bucket = attachment.storageBucket || 'emr-attachments';
  const cleanPath = normalizeAttachmentStoragePath(attachment.storagePath, bucket);
  if (!cleanPath || cleanPath.includes('..')) {
    throw new Error('مسار المرفق الطبي غير صالح');
  }
  const resolvedMime = resolveAttachmentMimeType(attachment.mimeType, attachment.fileName);
  const canCreateObjectUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';

  // Prefer authenticated storage download -> typed same-origin Blob URL
  // so both images and PDFs render cleanly without iframe/CORS/Content-Disposition blocks.
  const storageBucket = supabase.storage.from(bucket);
  let lastErrorMsg = '';
  if (typeof storageBucket?.download === 'function') {
    const { data: dlBlob, error: dlErr } = await storageBucket.download(cleanPath);
    if (!dlErr && dlBlob instanceof Blob) {
      if (canCreateObjectUrl) {
        const typedBlob =
          resolvedMime && dlBlob.type !== resolvedMime
            ? new Blob([dlBlob], { type: resolvedMime })
            : dlBlob;
        const objUrl = URL.createObjectURL(typedBlob);
        return {
          url: objUrl,
          downloadUrl: objUrl,
          isObjectUrl: true,
          mimeType: resolvedMime,
        };
      }
    } else if (dlErr?.message) {
      lastErrorMsg = dlErr.message;
    }
  }

  // Fallback to signed URL if download() was unavailable or returned an error
  const { data: signedData, error: signedErr } = await storageBucket.createSignedUrl(
    cleanPath,
    expiresInSeconds,
  );
  if (!signedErr && isRenderableAttachmentUrl(signedData?.signedUrl)) {
    const signedUrl = signedData!.signedUrl.trim();
    if (/^https?:\/\//i.test(signedUrl) && typeof fetch === 'function' && canCreateObjectUrl) {
      try {
        const res = await fetch(signedUrl);
        if (res.ok) {
          const fetchedBlob = await res.blob();
          const typedBlob =
            resolvedMime && fetchedBlob.type !== resolvedMime
              ? new Blob([fetchedBlob], { type: resolvedMime })
              : fetchedBlob;
          const objUrl = URL.createObjectURL(typedBlob);
          return {
            url: objUrl,
            downloadUrl: objUrl,
            isObjectUrl: true,
            mimeType: resolvedMime,
          };
        }
      } catch {
        // Fall through to direct signedUrl if fetch CORS fails
      }
    }
    return {
      url: signedUrl,
      downloadUrl: signedUrl,
      isObjectUrl: false,
      mimeType: resolvedMime,
    };
  }

  throw new Error(
    signedErr?.message ||
      lastErrorMsg ||
      'تعذر فتح المرفق الطبي أو تحميله من المخزن الخاص',
  );
}

export async function archiveEmrAttachment(attachment: EmrAttachment, actor: StaffActor): Promise<void> {
  const { error } = await supabase
    .from('emr_attachments' as any)
    .update({ is_archived: true } as any)
    .eq('id', attachment.id);
  if (error) throw new Error(error.message || 'تعذر أرشفة المرفق الطبي');
  await recordEmrAudit({
    patientId: attachment.patientId,
    medicalRecordId: attachment.medicalRecordId,
    encounterId: attachment.encounterId,
    actor,
    actionType: 'ATTACHMENT_ARCHIVED',
    entityType: 'emr_attachment',
    entityId: attachment.id,
    previousValues: { fileName: attachment.fileName },
  });
}

// ---------------------------------------------------------------------------
// Catalogs & Settings Management
// ---------------------------------------------------------------------------
export async function loadAllEmrCatalogs(): Promise<{
  diagnoses: EmrDiagnosisCatalogItem[];
  investigations: EmrInvestigationCatalogItem[];
  medications: EmrMedicationCatalogItem[];
  procedures: EmrProcedureCatalogItem[];
  templates: EmrNoteTemplate[];
  prescriptionTemplates: EmrPrescriptionTemplate[];
  anesthesiaOptions: EmrAnesthesiaOption[];
  surgicalPresets: EmrSurgicalPreset[];
  settings: EmrSettings;
}> {
  await ensureClinicErpSchemaReady();
  const [diagRes, invRes, medRes, procRes, tplRes, rxTplRes, anesRes, spxRes, setRes] = await Promise.all([
    supabase.from('emr_diagnoses_catalog' as any).select('*').order('category').order('name_ar'),
    supabase.from('emr_investigations_catalog' as any).select('*').order('category').order('name_ar'),
    supabase.from('emr_medications_catalog' as any).select('*').order('category').order('name_ar'),
    supabase.from('emr_procedures_catalog' as any).select('*').order('category').order('name_ar'),
    supabase.from('emr_note_templates' as any).select('*').order('title'),
    supabase.from('emr_prescription_templates' as any).select('*').order('title'),
    supabase.from('emr_anesthesia_options' as any).select('*').order('name_ar'),
    supabase.from('emr_surgical_presets' as any).select('*').order('title'),
    supabase.from('emr_settings' as any).select('*').eq('id', 1).maybeSingle(),
  ]);

  const rawSet = (setRes.data || {}) as Record<string, unknown>;
  return {
    diagnoses: Array.isArray(diagRes.data) ? (diagRes.data as unknown as Record<string, unknown>[]).map(mapDiagnosisCatalogRow) : [],
    investigations: Array.isArray(invRes.data) ? (invRes.data as unknown as Record<string, unknown>[]).map(mapInvestigationCatalogRow) : [],
    medications: Array.isArray(medRes.data) ? (medRes.data as unknown as Record<string, unknown>[]).map(mapMedicationCatalogRow) : [],
    procedures: Array.isArray(procRes.data) ? (procRes.data as unknown as Record<string, unknown>[]).map(mapProcedureCatalogRow) : [],
    templates: Array.isArray(tplRes.data)
      ? (tplRes.data as unknown as Record<string, unknown>[]).map((t) => ({
          id: String(t.id || ''),
          title: String(t.title || ''),
          category: String(t.category || 'عام'),
          chiefComplaintTemplate: t.chief_complaint_template ? String(t.chief_complaint_template) : undefined,
          assessmentTemplate: t.assessment_template ? String(t.assessment_template) : undefined,
          planTemplate: t.plan_template ? String(t.plan_template) : undefined,
          isActive: t.is_active !== false,
        }))
      : [],
    prescriptionTemplates: Array.isArray(rxTplRes.data)
      ? (rxTplRes.data as unknown as Record<string, unknown>[]).map(mapPrescriptionTemplateRow)
      : [],
    anesthesiaOptions: Array.isArray(anesRes.data)
      ? (anesRes.data as unknown as Record<string, unknown>[]).map(mapAnesthesiaOptionRow)
      : [],
    surgicalPresets: Array.isArray(spxRes.data)
      ? (spxRes.data as unknown as Record<string, unknown>[]).map(mapSurgicalPresetRow)
      : [],
    settings: {
      id: 1,
      allowMultipleEncountersPerBooking: Boolean(rawSet.allow_multiple_encounters_per_booking),
      requireDiagnosisBeforeFinalize: Boolean(rawSet.require_diagnosis_before_finalize),
      requireAllergyCheckOnPrescription: rawSet.require_allergy_check_on_prescription !== false,
      defaultIopMethod: (rawSet.default_iop_method as IopMethod) || 'goldmann',
      showClinicLogoOnPrint: rawSet.show_clinic_logo_on_print !== false,
      printFooterNote: rawSet.print_footer_note ? String(rawSet.print_footer_note) : undefined,
      medicalCodePrefix:
        rawSet.medical_code_prefix !== undefined && rawSet.medical_code_prefix !== null
          ? normalizeMedicalCodePrefix(String(rawSet.medical_code_prefix))
          : DEFAULT_MEDICAL_CODE_PREFIX,
      medicalCodeNextNumber: normalizeMedicalCodeStartNumber(rawSet.medical_code_next_number as number | string | null),
      customExamSchema: Array.isArray(rawSet.custom_exam_schema)
        ? (rawSet.custom_exam_schema as EmrSettings['customExamSchema'])
        : [],
      updatedAt: String(rawSet.updated_at || ''),
    },
  };
}

export async function saveDiagnosisCatalogEntry(
  item: Partial<EmrDiagnosisCatalogItem> & { nameAr: string; nameEn: string; category: string },
): Promise<EmrDiagnosisCatalogItem> {
  const payload = {
    code: item.code?.trim() || null,
    icd10_code: item.icd10Code?.trim() || null,
    category: item.category,
    name_ar: item.nameAr.trim(),
    name_en: item.nameEn.trim(),
    description: item.description?.trim() || null,
    is_active: item.isActive !== false,
    updated_at: new Date().toISOString(),
  };
  const res = item.id
    ? await supabase.from('emr_diagnoses_catalog' as any).update(payload as any).eq('id', item.id).select().single()
    : await supabase.from('emr_diagnoses_catalog' as any).insert({ id: crypto.randomUUID(), is_system: false, ...payload } as any).select().single();
  if (res.error || !res.data) throw new Error(res.error?.message || 'تعذر حفظ التشخيص في القاموس');
  return mapDiagnosisCatalogRow(res.data as unknown as Record<string, unknown>);
}

export async function saveInvestigationCatalogEntry(
  item: Partial<EmrInvestigationCatalogItem> & { nameAr: string; nameEn: string; category: InvestigationCategory },
): Promise<EmrInvestigationCatalogItem> {
  const payload = {
    code: item.code?.trim() || null,
    category: item.category,
    name_ar: item.nameAr.trim(),
    name_en: item.nameEn.trim(),
    default_unit: item.defaultUnit?.trim() || null,
    default_reference_range: item.defaultReferenceRange?.trim() || null,
    is_active: item.isActive !== false,
    updated_at: new Date().toISOString(),
  };
  const res = item.id
    ? await supabase.from('emr_investigations_catalog' as any).update(payload as any).eq('id', item.id).select().single()
    : await supabase.from('emr_investigations_catalog' as any).insert({ id: crypto.randomUUID(), is_system: false, ...payload } as any).select().single();
  if (res.error || !res.data) throw new Error(res.error?.message || 'تعذر حفظ الفحص في القاموس');
  return mapInvestigationCatalogRow(res.data as unknown as Record<string, unknown>);
}

export async function saveMedicationCatalogEntry(
  item: Partial<EmrMedicationCatalogItem> & {
    genericName: string;
    nameAr: string;
    nameEn: string;
    category: string;
    dosageForm: string;
    defaultRoute: EmrMedicationCatalogItem['defaultRoute'];
  },
): Promise<EmrMedicationCatalogItem> {
  const payload = {
    code: item.code?.trim() || null,
    category: item.category,
    generic_name: item.genericName.trim(),
    name_ar: item.nameAr.trim(),
    name_en: item.nameEn.trim(),
    dosage_form: item.dosageForm.trim(),
    default_route: item.defaultRoute,
    allergy_keywords: item.allergyKeywords || [],
    is_active: item.isActive !== false,
    updated_at: new Date().toISOString(),
  };
  const res = item.id
    ? await supabase.from('emr_medications_catalog' as any).update(payload as any).eq('id', item.id).select().single()
    : await supabase.from('emr_medications_catalog' as any).insert({ id: crypto.randomUUID(), is_system: false, ...payload } as any).select().single();
  if (res.error || !res.data) throw new Error(res.error?.message || 'تعذر حفظ الدواء في القاموس');
  return mapMedicationCatalogRow(res.data as unknown as Record<string, unknown>);
}

export async function saveProcedureCatalogEntry(
  item: Partial<EmrProcedureCatalogItem> & { nameAr: string; nameEn: string; category: string },
): Promise<EmrProcedureCatalogItem> {
  const payload = {
    code: item.code?.trim() || null,
    category: item.category,
    name_ar: item.nameAr.trim(),
    name_en: item.nameEn.trim(),
    description: item.description?.trim() || null,
    is_active: item.isActive !== false,
    updated_at: new Date().toISOString(),
  };
  const res = item.id
    ? await supabase.from('emr_procedures_catalog' as any).update(payload as any).eq('id', item.id).select().single()
    : await supabase.from('emr_procedures_catalog' as any).insert({ id: crypto.randomUUID(), is_system: false, ...payload } as any).select().single();
  if (res.error || !res.data) throw new Error(res.error?.message || 'تعذر حفظ الإجراء في القاموس');
  return mapProcedureCatalogRow(res.data as unknown as Record<string, unknown>);
}

export async function toggleCatalogActiveState(
  table:
    | 'emr_diagnoses_catalog'
    | 'emr_investigations_catalog'
    | 'emr_medications_catalog'
    | 'emr_procedures_catalog'
    | 'emr_note_templates'
    | 'emr_anesthesia_options'
    | 'emr_prescription_templates'
    | 'emr_surgical_presets',
  id: string,
  isActive: boolean,
): Promise<void> {
  const { error } = await supabase
    .from(table as any)
    .update({ is_active: isActive, updated_at: new Date().toISOString() } as any)
    .eq('id', id);
  if (error) throw new Error(error.message || 'تعذر تحديث حالة التفعيل');
}

export async function saveAnesthesiaOption(
  item: Partial<EmrAnesthesiaOption> & { nameAr: string; nameEn: string },
): Promise<EmrAnesthesiaOption> {
  const payload = {
    code: item.code?.trim() || null,
    name_ar: item.nameAr.trim(),
    name_en: item.nameEn.trim(),
    description: item.description?.trim() || null,
    is_active: item.isActive !== false,
    updated_at: new Date().toISOString(),
  };
  const res = item.id
    ? await supabase.from('emr_anesthesia_options' as any).update(payload as any).eq('id', item.id).select().single()
    : await supabase.from('emr_anesthesia_options' as any).insert({ id: crypto.randomUUID(), is_system: false, ...payload } as any).select().single();
  if (res.error || !res.data) throw new Error(res.error?.message || 'تعذر حفظ نوع التخدير في القاموس');
  return mapAnesthesiaOptionRow(res.data as unknown as Record<string, unknown>);
}

export async function savePrescriptionTemplate(
  tpl: Partial<EmrPrescriptionTemplate> & { title: string; category: string; items: EmrPrescriptionTemplate['items'] },
): Promise<EmrPrescriptionTemplate> {
  const payload = {
    title: tpl.title.trim(),
    category: tpl.category.trim() || 'عام',
    description: tpl.description?.trim() || null,
    items: tpl.items || [],
    default_notes: tpl.defaultNotes?.trim() || null,
    is_active: tpl.isActive !== false,
    updated_at: new Date().toISOString(),
  };
  const res = tpl.id
    ? await supabase.from('emr_prescription_templates' as any).update(payload as any).eq('id', tpl.id).select().single()
    : await supabase.from('emr_prescription_templates' as any).insert({ id: crypto.randomUUID(), ...payload } as any).select().single();
  if (res.error || !res.data) throw new Error(res.error?.message || 'تعذر حفظ قالب الروشتة');
  return mapPrescriptionTemplateRow(res.data as unknown as Record<string, unknown>);
}

export async function saveSurgicalPreset(
  preset: Partial<EmrSurgicalPreset> & {
    title: string;
    category: string;
    procedureName: string;
    defaultLaterality: EmrSurgicalPreset['defaultLaterality'];
  },
): Promise<EmrSurgicalPreset> {
  const payload = {
    title: preset.title.trim(),
    category: preset.category || 'other',
    procedure_catalog_id: preset.procedureCatalogId || null,
    procedure_name: preset.procedureName.trim(),
    default_laterality: preset.defaultLaterality || 'OD',
    default_anesthesia_type: preset.defaultAnesthesiaType?.trim() || null,
    default_planned_duration: preset.defaultPlannedDuration?.trim() || null,
    default_prerequisites: preset.defaultPrerequisites || [],
    default_postoperative_instructions: preset.defaultPostoperativeInstructions?.trim() || null,
    default_followup_schedule: preset.defaultFollowupSchedule?.trim() || null,
    notes: preset.notes?.trim() || null,
    is_active: preset.isActive !== false,
    updated_at: new Date().toISOString(),
  };
  const res = preset.id
    ? await supabase.from('emr_surgical_presets' as any).update(payload as any).eq('id', preset.id).select().single()
    : await supabase.from('emr_surgical_presets' as any).insert({ id: crypto.randomUUID(), ...payload } as any).select().single();
  if (res.error || !res.data) throw new Error(res.error?.message || 'تعذر حفظ الحزمة الجراحية');
  return mapSurgicalPresetRow(res.data as unknown as Record<string, unknown>);
}

export async function saveEmrNoteTemplate(
  tpl: Partial<EmrNoteTemplate> & { title: string; category: string },
): Promise<EmrNoteTemplate> {
  const payload = {
    title: tpl.title.trim(),
    category: tpl.category.trim() || 'عام',
    chief_complaint_template: tpl.chiefComplaintTemplate?.trim() || null,
    assessment_template: tpl.assessmentTemplate?.trim() || null,
    plan_template: tpl.planTemplate?.trim() || null,
    is_active: tpl.isActive !== false,
    updated_at: new Date().toISOString(),
  };
  const res = tpl.id
    ? await supabase.from('emr_note_templates' as any).update(payload as any).eq('id', tpl.id).select().single()
    : await supabase.from('emr_note_templates' as any).insert({ id: crypto.randomUUID(), ...payload } as any).select().single();
  if (res.error || !res.data) throw new Error(res.error?.message || 'تعذر حفظ القالب');
  const t = res.data as any;
  return {
    id: String(t.id),
    title: String(t.title),
    category: String(t.category),
    chiefComplaintTemplate: t.chief_complaint_template || undefined,
    assessmentTemplate: t.assessment_template || undefined,
    planTemplate: t.plan_template || undefined,
    isActive: t.is_active !== false,
  };
}

export async function saveEmrSettings(settings: EmrSettings, actor: StaffActor): Promise<EmrSettings> {
  const medicalCodePrefix = normalizeMedicalCodePrefix(settings.medicalCodePrefix);
  const medicalCodeNextNumber = normalizeMedicalCodeStartNumber(settings.medicalCodeNextNumber);
  const payload = {
    id: 1,
    allow_multiple_encounters_per_booking: settings.allowMultipleEncountersPerBooking,
    require_diagnosis_before_finalize: settings.requireDiagnosisBeforeFinalize,
    require_allergy_check_on_prescription: settings.requireAllergyCheckOnPrescription,
    default_iop_method: settings.defaultIopMethod,
    show_clinic_logo_on_print: settings.showClinicLogoOnPrint,
    print_footer_note: settings.printFooterNote?.trim() || null,
    medical_code_prefix: medicalCodePrefix,
    medical_code_next_number: medicalCodeNextNumber,
    custom_exam_schema: settings.customExamSchema || [],
    updated_by_staff_id: actor.userId || null,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await supabase
    .from('emr_settings' as any)
    .upsert(payload as any)
    .select()
    .single();
  if (error || !data) {
    const missingCols =
      error?.code === '42703' ||
      error?.code === 'PGRST204' ||
      /medical_code_(prefix|next_number)/i.test(error?.message || '');
    throw new Error(
      missingCols
        ? 'يرجى تطبيق آخر تحديث لقاعدة البيانات لحفظ إعدادات بداية الأكواد الطبية.'
        : error?.message || 'تعذر حفظ إعدادات الملف الطبي الإلكتروني',
    );
  }
  await recordEmrAudit({
    actor,
    actionType: 'EMR_SETTINGS_UPDATED',
    entityType: 'emr_settings',
    entityId: '1',
    newValues: payload,
  });
  return {
    ...settings,
    medicalCodePrefix,
    medicalCodeNextNumber,
    updatedAt: String((data as any).updated_at || new Date().toISOString()),
  };
}

export async function loadEmrOverviewSummary(): Promise<{
  totalRecords: number;
  totalEncounters: number;
  pendingInvestigations: number;
  upcomingFollowups: number;
  recentEncounters: EmrEncounter[];
  recentFollowups: EmrFollowup[];
  recentInvestigations: EmrInvestigation[];
}> {
  await ensureClinicErpSchemaReady();
  const [recRes, encRes, invRes, fuRes] = await Promise.all([
    supabase.from('emr_medical_records' as any).select('id'),
    supabase.from('emr_encounters' as any).select('*').order('visit_date', { ascending: false }).order('created_at', { ascending: false }).limit(50),
    supabase.from('emr_investigations' as any).select('*').order('requested_at', { ascending: false }).limit(100),
    supabase.from('emr_followups' as any).select('*').order('scheduled_date', { ascending: true }).limit(100),
  ]);

  const records = Array.isArray(recRes.data) ? recRes.data : [];
  const encounters = Array.isArray(encRes.data)
    ? (encRes.data as unknown as Record<string, unknown>[]).map(mapEncounterRow)
    : [];
  const investigations = Array.isArray(invRes.data)
    ? (invRes.data as unknown as Record<string, unknown>[]).map(mapInvestigationRow)
    : [];
  const followups = Array.isArray(fuRes.data)
    ? (fuRes.data as unknown as Record<string, unknown>[]).map(mapFollowupRow)
    : [];

  return {
    totalRecords: records.length,
    totalEncounters: encounters.length,
    pendingInvestigations: investigations.filter((i) => i.status === 'requested' || i.status === 'scheduled').length,
    upcomingFollowups: followups.filter((f) => f.status === 'scheduled').length,
    recentEncounters: encounters.slice(0, 10),
    recentFollowups: followups.filter((f) => f.status === 'scheduled').slice(0, 10),
    recentInvestigations: investigations.slice(0, 15),
  };
}

export interface DeleteMedicalFileResult {
  deleted: boolean;
  patientId: string;
  medicalRecordId: string | null;
  mrn: string | null;
  fileNumber: string | null;
  deletedPatientProfile: boolean;
}

export async function deletePatientMedicalFile(
  patientId: string,
  actor: StaffActor,
  options?: { deletePatientProfile?: boolean },
): Promise<DeleteMedicalFileResult> {
  await ensureClinicErpSchemaReady();
  const cleanPatientId = String(patientId || '').trim();
  if (!cleanPatientId) {
    throw new Error('معرّف المريض غير صالح');
  }
  const deletePatientProfile = options?.deletePatientProfile !== false;
  const { data, error } = await (supabase as any).rpc('delete_emr_medical_record', {
    _patient_id: cleanPatientId,
    _delete_patient_profile: deletePatientProfile,
    _actor_name: (actor?.name || 'مدير / موظف').trim().slice(0, 160),
  });

  if (error) {
    const isMissingRpc =
      error.code === '42883' ||
      error.code === 'PGRST202' ||
      /could not find the function/i.test(error.message || '');
    if (isMissingRpc) {
      throw new Error('ميزة حذف الملف الطبي تتطلب تطبيق آخر تحديث لقاعدة البيانات أولاً');
    }
    if (error.code === '42501') {
      throw new Error('ليس لديك صلاحية حذف الملف الطبي');
    }
    if (error.code === 'P0002') {
      throw new Error('الملف الطبي غير موجود أو تم حذفه مسبقاً');
    }
    throw new Error(error.message || 'تعذر حذف الملف الطبي');
  }

  const rawPaths = Array.isArray(data?.storage_paths) ? (data.storage_paths as unknown[]) : [];
  const safePaths = rawPaths
    .map((p) => String(p || '').trim())
    .filter((p) => p.length > 0 && !p.includes('..') && !p.startsWith('/'));
  if (safePaths.length > 0) {
    try {
      await supabase.storage.from('emr-attachments').remove(safePaths);
    } catch {
      // Storage cleanup is best-effort once the database transaction succeeds.
    }
  }

  return {
    deleted: Boolean(data?.deleted ?? true),
    patientId: String(data?.patient_id || cleanPatientId),
    medicalRecordId: data?.medical_record_id ? String(data.medical_record_id) : null,
    mrn: data?.mrn ? String(data.mrn) : null,
    fileNumber: data?.file_number ? String(data.file_number) : null,
    deletedPatientProfile: Boolean(data?.deleted_patient_profile ?? deletePatientProfile),
  };
}

