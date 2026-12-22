export type EyeSideCode = 'OD' | 'OS';
export type EyeLaterality = 'OD' | 'OS' | 'OU' | 'systemic';
export type EncounterType = 'consultation' | 'followup' | 'preop' | 'postop' | 'emergency';
export type ClinicalNoteStatus = 'draft' | 'finalized';
export type EncounterReleaseStatus = 'draft' | 'confirmed' | 'released';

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
  branchId?: string;
  doctorId?: string;
  doctorName?: string;
  encounterType: EncounterType;
  visitDate: string;
  visitTime?: string;
  chiefComplaint?: string;
  presentIllness?: string;
  clinicalAssessment?: string;
  clinicalPlan?: string;
  followupInstructions?: string;
  doctorPrivateNotes?: string;
  clinicalNotesStatus: ClinicalNoteStatus;
  releaseStatus: EncounterReleaseStatus;
  finalizedAt?: string;
  finalizedByStaffId?: string;
  finalizedByStaffName?: string;
  releasedAt?: string;
  releasedByStaffId?: string;
  releasedByStaffName?: string;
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

export type RefractionType = 'old_glasses' | 'objective' | 'subjective' | 'cycloplegic' | 'final_glasses';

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

export type InvestigationCategory =
  | 'ophthalmic_imaging'
  | 'functional_diagnostic'
  | 'systemic_investigations'
  | 'imaging'
  | 'cardiology'
  | 'preoperative'
  | 'laboratory';

export type InvestigationStatus = 'requested' | 'scheduled' | 'completed' | 'reviewed' | 'cancelled';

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
  clinicalIndication?: string;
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
  reviewedByStaffId?: string;
  reviewedByName?: string;
  reviewedAt?: string;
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
  concentration?: string;
  dosageForm?: string;
  eyeRoute: 'OD' | 'OS' | 'OU' | 'oral' | 'topical' | 'systemic' | 'other';
  dosage: string;
  frequency: string;
  duration: string;
  quantity?: string;
  startDate?: string;
  endDate?: string;
  taperingSchedule?: string;
  instructions?: string;
  physicianNotes?: string;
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

export interface EmrPrescriptionTemplateItem {
  medicationCatalogId?: string;
  medicationName: string;
  genericName?: string;
  concentration?: string;
  dosageForm?: string;
  eyeRoute: EmrPrescriptionItem['eyeRoute'];
  dosage?: string;
  frequency?: string;
  duration?: string;
  quantity?: string;
  taperingSchedule?: string;
  instructions?: string;
  physicianNotes?: string;
}

export interface EmrPrescriptionTemplate {
  id: string;
  title: string;
  category: string;
  description?: string;
  items: EmrPrescriptionTemplateItem[];
  defaultNotes?: string;
  isActive: boolean;
  createdAt?: string;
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

export type SurgicalSequence = 'od_first' | 'simultaneous' | 'os_first' | 'single_eye' | 'staged' | 'N/A';

export type SurgeryPrerequisiteCategory =
  | 'ocular'
  | 'systemic_imaging'
  | 'cardiology'
  | 'preoperative'
  | 'laboratory';

export interface EmrSurgicalPrerequisiteItem {
  id: string;
  category: SurgeryPrerequisiteCategory;
  name: string;
  investigationId?: string;
  completed: boolean;
  completedAt?: string;
  remarks?: string;
}

export type EncounterProcedureStatus = 'proposed' | 'planned' | 'scheduled' | 'performed' | 'completed' | 'cancelled';

export interface EmrEncounterProcedure {
  id: string;
  medicalRecordId: string;
  encounterId: string;
  patientId: string;
  procedureCatalogId?: string;
  procedureName: string;
  category?: string;
  laterality: 'OD' | 'OS' | 'OU' | 'N/A';
  surgicalSequence?: SurgicalSequence;
  proposedDate?: string;
  scheduledDate?: string;
  surgeonId?: string;
  surgeonName?: string;
  anesthesiaType?: string;
  prerequisites?: EmrSurgicalPrerequisiteItem[];
  operationId?: string;
  status: EncounterProcedureStatus;
  performedAt?: string;
  performedByName?: string;
  notes?: string;
  procedureComments?: string;
  plannedDuration?: string;
  postoperativeInstructions?: string;
  followupSchedule?: string;
  createdAt: string;
}

export interface EmrAnesthesiaOption {
  id: string;
  code?: string;
  nameAr: string;
  nameEn: string;
  description?: string;
  isActive: boolean;
  isSystem: boolean;
}

export interface EmrSurgicalPreset {
  id: string;
  title: string;
  category: string;
  procedureCatalogId?: string;
  procedureName: string;
  defaultLaterality: 'OD' | 'OS' | 'OU' | 'N/A';
  defaultAnesthesiaType?: string;
  defaultPlannedDuration?: string;
  defaultPrerequisites: Array<{ category: SurgeryPrerequisiteCategory; name: string; remarks?: string }>;
  defaultPostoperativeInstructions?: string;
  defaultFollowupSchedule?: string;
  notes?: string;
  isActive: boolean;
}

export interface EmrFollowup {
  id: string;
  medicalRecordId: string;
  encounterId: string;
  patientId: string;
  operationId?: string;
  doctorName?: string;
  scheduledDate: string;
  followupType: 'routine' | 'postop' | 'glaucoma' | 'retina' | 'refraction' | 'other';
  isPostoperative: boolean;
  status: 'scheduled' | 'completed' | 'missed' | 'cancelled';
  reason?: string;
  notes?: string;
  reminderSent?: boolean;
  reminderSentAt?: string;
  reminderType?: string;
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
  medicalCodePrefix?: string;
  medicalCodeNextNumber?: number;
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
