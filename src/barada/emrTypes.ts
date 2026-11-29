export type EyeSideCode = 'OD' | 'OS';
export type EyeLaterality = 'OD' | 'OS' | 'OU' | 'systemic';
export type EncounterType = 'consultation' | 'followup' | 'preop' | 'postop' | 'emergency';
export type ClinicalNoteStatus = 'draft' | 'finalized';

export interface EmrMedicalRecord {
  id: string;
  patientId: string;
  mrn: string;
  bloodGroup?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  generalSummary?: string;
  isActive: boolean;
  createdByStaffId?: string;
  createdByStaffName?: string;
  updatedByStaffId?: string;
  updatedByStaffName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmrAllergyItem {
  id: string;
  allergen: string;
  reaction?: string;
  severity?: 'mild' | 'moderate' | 'severe';
  recordedAt?: string;
}

export interface EmrMedicalHistory {
  id: string;
  medicalRecordId: string;
  patientId: string;
  conditions: {
    diabetes: boolean;
    diabetesNotes?: string;
    hypertension: boolean;
    cardiovascular: boolean;
    autoimmune: boolean;
    neurological: boolean;
    thyroid: boolean;
    renal: boolean;
    otherChronic?: string;
  };
  drugAllergies: EmrAllergyItem[];
  otherAllergies?: string;
  previousOcularSurgeries?: string;
  previousOcularTrauma?: string;
  chronicEyeConditions?: string;
  currentSystemicMedications?: string;
  currentOcularMedications?: string;
  contactLensUse?: string;
  smokingStatus?: 'never' | 'former' | 'current' | 'unknown';
  familyOcularHistory: {
    glaucoma: boolean;
    retinalDisease: boolean;
    keratoconus: boolean;
    highMyopia: boolean;
    cataractEarly: boolean;
    notes?: string;
  };
  freeTextNotes?: string;
  recordedByStaffId?: string;
  recordedByStaffName?: string;
  recordedAt: string;
  updatedAt: string;
}

export interface EmrEncounter {
  id: string;
  medicalRecordId: string;
  patientId: string;
  bookingId?: string;
  operationId?: string;
  doctorId?: string;
  doctorName?: string;
  encounterType: EncounterType;
  visitDate: string;
  chiefComplaint?: string;
  presentIllness?: string;
  clinicalAssessment?: string;
  clinicalPlan?: string;
  doctorPrivateNotes?: string;
  clinicalNotesStatus: ClinicalNoteStatus;
  finalizedAt?: string;
  finalizedByStaffId?: string;
  finalizedByStaffName?: string;
  allowMultipleForBooking: boolean;
  createdByStaffId?: string;
  createdByStaffName?: string;
  updatedByStaffId?: string;
  updatedByStaffName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmrDiagnosisCatalogItem {
  id: string;
  code?: string;
  icd10Code?: string;
  category: string;
  nameAr: string;
  nameEn: string;
  description?: string;
  isActive: boolean;
  isSystem: boolean;
  createdAt?: string;
}

export interface EmrEncounterDiagnosis {
  id: string;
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
  status: 'confirmed' | 'suspected' | 'ruled_out' | 'resolved';
  notes?: string;
  diagnosedByStaffId?: string;
  diagnosedByName?: string;
  createdAt: string;
}

export type VaMeasurementType =
  | 'ucva'
  | 'bcva'
  | 'near'
  | 'pinhole'
  | 'presenting'
  | 'with_glasses'
  | 'with_contact_lenses';

export interface EmrVisualAcuity {
  id: string;
  medicalRecordId: string;
  encounterId: string;
  patientId: string;
  eye: EyeSideCode;
  measurementType: VaMeasurementType;
  value: string;
  customValue?: string;
  notes?: string;
  recordedByStaffId?: string;
  recordedByName?: string;
  recordedAt: string;
}

export type RefractionType = 'objective' | 'subjective' | 'cycloplegic' | 'final_glasses';

export interface EmrRefraction {
  id: string;
  medicalRecordId: string;
  encounterId: string;
  patientId: string;
  eye: EyeSideCode;
  refractionType: RefractionType;
  sph?: number | null;
  cyl?: number | null;
  axis?: number | null;
  sphericalEquivalent?: number | null;
  addPower?: number | null;
  prism?: string;
  distanceVa?: string;
  nearVa?: string;
  pd?: number | null;
  notes?: string;
  recordedByStaffId?: string;
  recordedByName?: string;
  recordedAt: string;
}

export type IopMethod = 'goldmann' | 'nct' | 'rebound' | 'other';

export interface EmrIopMeasurement {
  id: string;
  medicalRecordId: string;
  encounterId: string;
  patientId: string;
  eye: EyeSideCode;
  valueMmhg: number;
  method: IopMethod;
  methodOther?: string;
  measuredAt: string;
  examinerStaffId?: string;
  examinerName?: string;
  notes?: string;
}

export interface EmrSlitLampEyeData {
  lidsAndLashes?: string;
  conjunctiva?: string;
  cornea?: string;
  anteriorChamber?: string;
  iris?: string;
  pupil?: string;
  lens?: string;
  notes?: string;
}

export interface EmrFundusEyeData {
  vitreous?: string;
  opticDisc?: string;
  cupDiscRatio?: string;
  macula?: string;
  vessels?: string;
  periphery?: string;
  notes?: string;
}

export interface EmrAdditionalExamData {
  extraocularMovements?: string;
  pupillaryReactions?: string;
  colorVision?: string;
  visualFields?: string;
  coverTest?: string;
  cornealSensation?: string;
  tearFilm?: string;
}

export interface EmrCustomExamField {
  key: string;
  label: string;
  eye?: 'OD' | 'OS' | 'OU' | 'general';
  value: string;
}

export interface EmrOphthalmicExamination {
  id: string;
  medicalRecordId: string;
  encounterId: string;
  patientId: string;
  slitLampOd: EmrSlitLampEyeData;
  slitLampOs: EmrSlitLampEyeData;
  fundusOd: EmrFundusEyeData;
  fundusOs: EmrFundusEyeData;
  additionalExam: EmrAdditionalExamData;
  customFields: EmrCustomExamField[];
  examinedByStaffId?: string;
  examinedByName?: string;
  examinedAt: string;
  updatedAt: string;
}

export type InvestigationCategory = 'ophthalmic_imaging' | 'functional_diagnostic' | 'laboratory';
export type InvestigationStatus = 'requested' | 'scheduled' | 'completed' | 'cancelled';

export interface EmrInvestigationCatalogItem {
  id: string;
  code?: string;
  category: InvestigationCategory;
  nameAr: string;
  nameEn: string;
  defaultUnit?: string;
  defaultReferenceRange?: string;
  isActive: boolean;
  isSystem: boolean;
}

export interface EmrInvestigationPreviousResult {
  resultText?: string;
  resultUnit?: string;
  referenceRange?: string;
  recordedAt: string;
  recordedByName?: string;
}

export interface EmrInvestigation {
  id: string;
  medicalRecordId: string;
  encounterId: string;
  patientId: string;
  catalogId?: string;
  testName: string;
  testNameEn?: string;
  category: InvestigationCategory;
  eye: 'OD' | 'OS' | 'OU' | 'N/A';
  operationId?: string;
  diagnosisId?: string;
  status: InvestigationStatus;
  resultText?: string;
  resultUnit?: string;
  referenceRange?: string;
  isAbnormal?: boolean;
  interpretationNotes?: string;
  attachmentId?: string;
  previousResults: EmrInvestigationPreviousResult[];
  requestedByStaffId?: string;
  requestedByName?: string;
  requestedAt: string;
  completedByName?: string;
  completedAt?: string;
}

export interface EmrMedicationCatalogItem {
  id: string;
  code?: string;
  category: string;
  genericName: string;
  nameAr: string;
  nameEn: string;
  dosageForm: string;
  defaultRoute: 'OD' | 'OS' | 'OU' | 'oral' | 'topical' | 'systemic' | 'other';
  allergyKeywords: string[];
  isActive: boolean;
  isSystem: boolean;
}

export interface EmrPrescriptionItem {
  id?: string;
  prescriptionId?: string;
  medicationCatalogId?: string;
  medicationName: string;
  genericName?: string;
  dosageForm?: string;
  eyeRoute: 'OD' | 'OS' | 'OU' | 'oral' | 'topical' | 'systemic' | 'other';
  dosage: string;
  frequency: string;
  duration: string;
  startDate?: string;
  endDate?: string;
  instructions?: string;
  allergyAlert?: boolean;
  allergyMatchText?: string;
}

export interface EmrPrescription {
  id: string;
  medicalRecordId: string;
  encounterId: string;
  patientId: string;
  prescriptionNumber: string;
  doctorName?: string;
  prescribedByStaffId?: string;
  doctorReviewed: boolean;
  allergyWarningsAcknowledged: string[];
  status: 'draft' | 'issued' | 'cancelled';
  notes?: string;
  issuedAt: string;
  createdAt: string;
  items: EmrPrescriptionItem[];
}

export interface EmrProcedureCatalogItem {
  id: string;
  code?: string;
  category: string;
  nameAr: string;
  nameEn: string;
  description?: string;
  isActive: boolean;
  isSystem: boolean;
}

export interface EmrEncounterProcedure {
  id: string;
  medicalRecordId: string;
  encounterId: string;
  patientId: string;
  procedureCatalogId?: string;
  procedureName: string;
  laterality: 'OD' | 'OS' | 'OU' | 'N/A';
  operationId?: string;
  status: 'planned' | 'performed' | 'cancelled';
  performedAt?: string;
  performedByName?: string;
  notes?: string;
  createdAt: string;
}

export interface EmrFollowup {
  id: string;
  medicalRecordId: string;
  encounterId: string;
  patientId: string;
  operationId?: string;
  scheduledDate: string;
  followupType: 'routine' | 'postop' | 'glaucoma' | 'retina' | 'refraction' | 'other';
  isPostoperative: boolean;
  status: 'scheduled' | 'completed' | 'missed' | 'cancelled';
  reason?: string;
  notes?: string;
  createdByName?: string;
  createdAt: string;
}

export interface EmrClinicalNoteAmendment {
  id: string;
  encounterId: string;
  medicalRecordId: string;
  patientId: string;
  previousSnapshot: Record<string, unknown>;
  amendedFields: Record<string, unknown>;
  reason: string;
  amendedByStaffId?: string;
  amendedByName: string;
  amendedAt: string;
}

export type AttachmentCategory =
  | 'oct'
  | 'fundus_photo'
  | 'topography'
  | 'visual_field'
  | 'b_scan'
  | 'lab_report'
  | 'external_report'
  | 'consent'
  | 'other';

export interface EmrAttachment {
  id: string;
  medicalRecordId: string;
  encounterId?: string;
  patientId: string;
  operationId?: string;
  investigationId?: string;
  storageBucket: string;
  storagePath: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  category: AttachmentCategory;
  eye: 'OD' | 'OS' | 'OU' | 'N/A';
  description?: string;
  isArchived: boolean;
  uploadedByStaffId?: string;
  uploadedByName?: string;
  createdAt: string;
}

export interface EmrNoteTemplate {
  id: string;
  title: string;
  category: string;
  chiefComplaintTemplate?: string;
  assessmentTemplate?: string;
  planTemplate?: string;
  isActive: boolean;
}

export interface EmrAuditLog {
  id: string;
  patientId?: string;
  medicalRecordId?: string;
  encounterId?: string;
  actorUserId?: string;
  actorName: string;
  actionType: string;
  entityType: string;
  entityId?: string;
  reason?: string;
  previousValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  createdAt: string;
}

export interface EmrSettings {
  id: number;
  allowMultipleEncountersPerBooking: boolean;
  requireDiagnosisBeforeFinalize: boolean;
  requireAllergyCheckOnPrescription: boolean;
  defaultIopMethod: IopMethod;
  showClinicLogoOnPrint: boolean;
  printFooterNote?: string;
  customExamSchema: Array<{ key: string; label: string; defaultEye: 'OD' | 'OS' | 'OU' | 'general' }>;
  updatedAt: string;
}

export interface EmrPatientBundle {
  record: EmrMedicalRecord;
  history: EmrMedicalHistory | null;
  encounters: EmrEncounter[];
  diagnoses: EmrEncounterDiagnosis[];
  visualAcuity: EmrVisualAcuity[];
  refraction: EmrRefraction[];
  iopMeasurements: EmrIopMeasurement[];
  examinations: EmrOphthalmicExamination[];
  investigations: EmrInvestigation[];
  prescriptions: EmrPrescription[];
  procedures: EmrEncounterProcedure[];
  followups: EmrFollowup[];
  amendments: EmrClinicalNoteAmendment[];
  attachments: EmrAttachment[];
  auditLogs: EmrAuditLog[];
}
