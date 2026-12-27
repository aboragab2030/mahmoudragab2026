import React, { useEffect, useMemo, useState } from 'react';
import { calculatePatientAge } from './operationsPatientLink';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit2,
  Eye,
  FileText,
  History,
  Lock,
  Paperclip,
  Pill,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Scissors,
  Search,
  ShieldAlert,
  Stethoscope,
  TestTube2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { withMinSpin } from '@/lib/refreshSpin';
import {
  ATTACHMENT_CATEGORY_LABELS,
  DIAGNOSIS_CATEGORIES,
  ENCOUNTER_TYPE_LABELS,
  FOLLOWUP_TYPE_LABELS,
  INVESTIGATION_CATEGORY_LABELS,
  INVESTIGATION_STATUS_LABELS,
  IOP_METHOD_LABELS,
  LATERALITY_LABELS,
  MEDICATION_CATEGORIES,
  PROCEDURE_CATEGORIES,
  PROCEDURE_STATUS_LABELS,
  REFRACTION_TYPE_LABELS,
  RELEASE_STATUS_LABELS,
  ROUTE_LABELS,
  SEED_ANESTHESIA_OPTIONS,
  SEED_PRESCRIPTION_TEMPLATES,
  SEED_SURGICAL_PRESETS,
  SURGERY_PREREQUISITE_CATEGORY_LABELS,
  SURGICAL_SEQUENCE_LABELS,
  VA_MEASUREMENT_LABELS,
  VA_SNELLEN_OPTIONS,
} from './emrCatalogSeeds';
import {
  buildCompleteEmrReportHtml,
  buildEncounterReportHtml,
  buildInvestigationRequestHtml,
  buildMedicalSummaryHtml,
  buildPrescriptionReportHtml,
  buildSurgeryPlanReportHtml,
} from './EmrPrintService';
import {
  addEncounterDiagnosis,
  addEncounterProcedure,
  amendClinicalNote,
  archiveEmrAttachment,
  calculateSphericalEquivalent,
  checkMedicationAllergyConflicts,
  createEmrFollowup,
  createInvestigationRequest,
  createInvestigationRequestsBatch,
  createOrFindEncounterForContext,
  deleteDraftPrescription,
  deleteEmrFollowup,
  deleteIopMeasurement,
  deletePrescription,
  deleteRefraction,
  deleteVisualAcuity,
  finalizeClinicalNote,
  finalizeDraftPrescription,
  getEmrAttachmentPreview,
  isImageAttachment,
  isPdfAttachment,
  issuePrescription,
  loadPatientEmrBundle,
  recordEmrAudit,
  releaseEncounter,
  removeEncounterDiagnosis,
  saveDiagnosisCatalogEntry,
  saveDraftPrescription,
  saveInvestigationCatalogEntry,
  saveIopMeasurement,
  saveMedicalHistory,
  saveOphthalmicExamination,
  saveRefraction,
  saveVisualAcuity,
  updateDraftClinicalNotes,
  updateDraftPrescription,
  updateEmrFollowupStatus,
  updateEncounterProcedure,
  updateInvestigationResult,
  updateIopMeasurement,
  updatePrescription,
  updateRefraction,
  updateVisualAcuity,
  uploadEmrAttachment,
} from './emrService';
import type {
  AttachmentCategory,
  EmrAllergyItem,
  EmrAnesthesiaOption,
  EmrAttachment,
  EmrDiagnosisCatalogItem,
  EmrEncounter,
  EmrEncounterDiagnosis,
  EmrEncounterProcedure,
  EmrFollowup,
  EmrInvestigation,
  EmrInvestigationCatalogItem,
  EmrMedicalHistory,
  EmrMedicationCatalogItem,
  EmrNoteTemplate,
  EmrOphthalmicExamination,
  EmrPatientBundle,
  EmrPrescription,
  EmrPrescriptionItem,
  EmrPrescriptionTemplate,
  EmrProcedureCatalogItem,
  EmrSettings,
  EmrSurgicalPrerequisiteItem,
  EmrSurgicalPreset,
  EncounterProcedureStatus,
  EncounterType,
  EyeLaterality,
  EyeSideCode,
  InvestigationCategory,
  InvestigationStatus,
  IopMethod,
  RefractionType,
  SurgeryPrerequisiteCategory,
  SurgicalSequence,
  VaMeasurementType,
} from './emrTypes';
import type { PatientRecord, StaffActor } from './patientsService';
import { hasEmrPermission, type PermissionUser } from './permissions';
import { EmrClinicalStageBar } from './EmrClinicalStageBar';
import { StructuredExamField } from './StructuredExamField';
import {
  ADDITIONAL_EXAM_STRUCTURED_OPTIONS,
  FUNDUS_STRUCTURED_OPTIONS,
  HISTORY_STRUCTURED_OPTIONS,
  INVESTIGATION_STRUCTURED_OPTIONS,
  PRESCRIPTION_STRUCTURED_OPTIONS,
  PROCEDURE_STRUCTURED_OPTIONS,
  SLIT_LAMP_STRUCTURED_OPTIONS,
} from './emrStructuredFieldOptions';
import { addCustomFieldValue, normalizeFieldTokenKey, parseFieldValues } from './emrStructuredFieldUtils';

export interface EmrBookingSummary {
  id: number;
  databaseId?: string;
  patientId?: string;
  patientName: string;
  phone: string;
  doctorName: string;
  service: string;
  date: string;
  time: string;
  status: string;
}

export interface EmrOperationSummary {
  id: number;
  dbId?: string;
  patientId?: string;
  patientName: string;
  patientPhone: string;
  doctorName: string;
  surgeryType: string;
  date: string;
  status: string;
  eyeSide?: 'right' | 'left' | 'both';
  notes?: string;
}

interface EmrPatientFileViewProps {
  patient: PatientRecord;
  currentUser: PermissionUser;
  actor: StaffActor;
  doctors: Array<{ id: number; name: string }>;
  patientBookings: EmrBookingSummary[];
  patientOperations: EmrOperationSummary[];
  diagnosesCatalog: EmrDiagnosisCatalogItem[];
  investigationsCatalog: EmrInvestigationCatalogItem[];
  medicationsCatalog: EmrMedicationCatalogItem[];
  proceduresCatalog: EmrProcedureCatalogItem[];
  noteTemplates: EmrNoteTemplate[];
  prescriptionTemplates?: EmrPrescriptionTemplate[];
  anesthesiaOptions?: EmrAnesthesiaOption[];
  surgicalPresets?: EmrSurgicalPreset[];
  emrSettings: EmrSettings;
  cardClass: string;
  inputClass: string;
  initialContext?: {
    bookingId?: string;
    operationId?: string;
    doctorName?: string;
    visitDate?: string;
    encounterType?: EncounterType;
    branchId?: string;
    queueEntryId?: string;
    clinicalStage?: string;
    autoCreateEncounter?: boolean;
  } | null;
  onBack: () => void;
  onRequestDelete?: (mrn?: string) => void;
  onPrintReport: (title: string, html: string) => void;
  onCatalogUpdated?: () => void;
  onCreateLinkedOperation?: (opInput: {
    patientId?: string;
    patientName: string;
    patientPhone: string;
    patientPhone2?: string;
    patientEmail?: string;
    patientAge?: number;
    doctorName: string;
    surgeryType: string;
    eyeSide?: 'right' | 'left' | 'both';
    date: string;
    notes?: string;
  }) => Promise<string | null>;
}

type InnerTab =
  | 'timeline'
  | 'history'
  | 'clinical_exam'
  | 'diagnoses'
  | 'investigations'
  | 'prescriptions'
  | 'notes_followup'
  | 'attachments';

const EMPTY_SLIT_LAMP = {
  lidsAndLashes: '',
  conjunctiva: '',
  cornea: '',
  anteriorChamber: '',
  iris: '',
  pupil: '',
  lens: '',
  notes: '',
};

const EMPTY_FUNDUS = {
  vitreous: '',
  opticDisc: '',
  cupDiscRatio: '',
  macula: '',
  vessels: '',
  periphery: '',
  notes: '',
};

export function EmrPatientFileView({
  patient,
  currentUser,
  actor,
  doctors,
  patientBookings,
  patientOperations,
  diagnosesCatalog,
  investigationsCatalog,
  medicationsCatalog,
  proceduresCatalog,
  noteTemplates,
  prescriptionTemplates,
  anesthesiaOptions,
  surgicalPresets,
  emrSettings,
  cardClass,
  inputClass,
  initialContext,
  onBack,
  onRequestDelete,
  onPrintReport,
  onCatalogUpdated,
  onCreateLinkedOperation,
}: EmrPatientFileViewProps) {
  const canView = hasEmrPermission(currentUser, 'emr_view');
  const canCreate = hasEmrPermission(currentUser, 'emr_create');
  const canEdit = hasEmrPermission(currentUser, 'emr_edit');
  const canDeleteEmr = hasEmrPermission(currentUser, 'emr_delete');
  const canViewHistory = hasEmrPermission(currentUser, 'emr_view_patient_history') || canView;
  const canManageHistory = hasEmrPermission(currentUser, 'emr_manage_medical_history');
  const canManageDiagnoses = hasEmrPermission(currentUser, 'emr_manage_diagnoses');
  const canManageExam = hasEmrPermission(currentUser, 'emr_manage_examinations');
  const canManageVa = hasEmrPermission(currentUser, 'emr_manage_visual_acuity');
  const canManageRefraction = hasEmrPermission(currentUser, 'emr_manage_refraction');
  const canManageIop = hasEmrPermission(currentUser, 'emr_manage_iop');
  const canManageInvestigations = hasEmrPermission(currentUser, 'emr_manage_investigations');
  const canManageLabs = hasEmrPermission(currentUser, 'emr_manage_lab_results');
  const canManageRx = hasEmrPermission(currentUser, 'emr_manage_prescriptions');
  const canManageNotes = hasEmrPermission(currentUser, 'emr_manage_clinical_notes');
  const canFinalizeNotes = hasEmrPermission(currentUser, 'emr_finalize_clinical_notes');
  const canManageAttachments = hasEmrPermission(currentUser, 'emr_manage_attachments');
  const canViewOperations = hasEmrPermission(currentUser, 'emr_view_operations_history');
  const canManageCatalogs = hasEmrPermission(currentUser, 'emr_manage_catalogs');
  const canPrint = hasEmrPermission(currentUser, 'emr_print');
  const canPrintRx = canPrint || canManageRx;
  const canCreateOperation =
    Boolean(onCreateLinkedOperation) &&
    (currentUser?.role === 'admin' || (currentUser?.permissions || []).includes('manage_operations'));

  const effectiveRxTemplates =
    prescriptionTemplates && prescriptionTemplates.length > 0
      ? prescriptionTemplates
      : SEED_PRESCRIPTION_TEMPLATES;
  const effectiveAnesthesiaOptions =
    anesthesiaOptions && anesthesiaOptions.length > 0
      ? anesthesiaOptions
      : SEED_ANESTHESIA_OPTIONS;
  const effectiveSurgicalPresets =
    surgicalPresets && surgicalPresets.length > 0
      ? surgicalPresets
      : SEED_SURGICAL_PRESETS;

  const [bundle, setBundle] = useState<EmrPatientBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<InnerTab>('timeline');
  const [selectedEncounterId, setSelectedEncounterId] = useState<string>('');
  const [contextBanner, setContextBanner] = useState<string | null>(null);

  // Patient history & longitudinal lookup filters (additive)
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyDoctorFilter, setHistoryDoctorFilter] = useState('all');
  const [historyTypeFilter, setHistoryTypeFilter] = useState('all');
  const [historyStatusFilter, setHistoryStatusFilter] = useState('all');
  const [historyDateFrom, setHistoryDateFrom] = useState('');
  const [historyDateTo, setHistoryDateTo] = useState('');
  const [opHistoryQuery, setOpHistoryQuery] = useState('');
  const [bookingHistoryQuery, setBookingHistoryQuery] = useState('');
  const [diagRecordQuery, setDiagRecordQuery] = useState('');
  const [diagRecordEyeFilter, setDiagRecordEyeFilter] = useState('all');
  const [diagRecordPrimaryFilter, setDiagRecordPrimaryFilter] = useState<'all' | 'primary' | 'secondary'>('all');
  const [invRecordQuery, setInvRecordQuery] = useState('');
  const [invRecordStatusFilter, setInvRecordStatusFilter] = useState('all');
  const [invRecordEyeFilter, setInvRecordEyeFilter] = useState('all');
  const [invRecordAbnormalOnly, setInvRecordAbnormalOnly] = useState(false);
  const [rxRecordQuery, setRxRecordQuery] = useState('');
  const [rxRecordStatusFilter, setRxRecordStatusFilter] = useState('all');
  const [attRecordQuery, setAttRecordQuery] = useState('');
  const [attRecordCategoryFilter, setAttRecordCategoryFilter] = useState('all');
  const [attRecordEyeFilter, setAttRecordEyeFilter] = useState('all');

  // New encounter form modal
  const [showNewEncounterModal, setShowNewEncounterModal] = useState(false);
  const [newEncForm, setNewEncForm] = useState<{
    encounterType: EncounterType;
    visitDate: string;
    visitTime: string;
    doctorName: string;
    bookingId: string;
    operationId: string;
    chiefComplaint: string;
  }>({
    encounterType: 'consultation',
    visitDate: new Date().toISOString().slice(0, 10),
    visitTime: new Date().toTimeString().slice(0, 5),
    doctorName: doctors[0]?.name || '',
    bookingId: '',
    operationId: '',
    chiefComplaint: '',
  });

  // Medical history draft
  const [historyDraft, setHistoryDraft] = useState<
    Omit<EmrMedicalHistory, 'id' | 'medicalRecordId' | 'patientId' | 'recordedAt' | 'updatedAt'>
  >({
    conditions: {
      diabetes: false,
      hypertension: false,
      cardiovascular: false,
      autoimmune: false,
      neurological: false,
      thyroid: false,
      renal: false,
      otherChronic: '',
    },
    drugAllergies: [],
    otherAllergies: '',
    previousOcularSurgeries: '',
    previousOcularTrauma: '',
    chronicEyeConditions: '',
    currentSystemicMedications: '',
    currentOcularMedications: '',
    contactLensUse: '',
    smokingStatus: 'unknown',
    familyOcularHistory: {
      glaucoma: false,
      retinalDisease: false,
      keratoconus: false,
      highMyopia: false,
      cataractEarly: false,
      notes: '',
    },
    freeTextNotes: '',
  });
  const [newAllergy, setNewAllergy] = useState<{ allergen: string; reaction: string; severity: 'mild' | 'moderate' | 'severe' }>({
    allergen: '',
    reaction: '',
    severity: 'moderate',
  });

  // VA form
  const [editingVaId, setEditingVaId] = useState<string | null>(null);
  const [vaForm, setVaForm] = useState<{
    eye: EyeSideCode;
    measurementType: VaMeasurementType;
    value: string;
    customValue: string;
    notes: string;
  }>({ eye: 'OD', measurementType: 'ucva', value: '6/6', customValue: '', notes: '' });

  // Refraction form
  const [editingRefractionId, setEditingRefractionId] = useState<string | null>(null);
  const [refForm, setRefForm] = useState<{
    eye: EyeSideCode;
    refractionType: RefractionType;
    sph: string;
    cyl: string;
    axis: string;
    addPower: string;
    prism: string;
    distanceVa: string;
    nearVa: string;
    pd: string;
    notes: string;
  }>({
    eye: 'OD',
    refractionType: 'subjective',
    sph: '',
    cyl: '',
    axis: '',
    addPower: '',
    prism: '',
    distanceVa: '',
    nearVa: '',
    pd: '',
    notes: '',
  });

  // IOP form
  const [editingIopId, setEditingIopId] = useState<string | null>(null);
  const [iopForm, setIopForm] = useState<{
    eye: EyeSideCode;
    valueMmhg: string;
    method: IopMethod;
    methodOther: string;
    notes: string;
  }>({
    eye: 'OD',
    valueMmhg: '',
    method: emrSettings.defaultIopMethod || 'goldmann',
    methodOther: '',
    notes: '',
  });

  // Slit lamp + Fundus + Additional + Custom form
  const [examDraft, setExamDraft] = useState<{
    slitLampOd: typeof EMPTY_SLIT_LAMP;
    slitLampOs: typeof EMPTY_SLIT_LAMP;
    fundusOd: typeof EMPTY_FUNDUS;
    fundusOs: typeof EMPTY_FUNDUS;
    additionalExam: EmrOphthalmicExamination['additionalExam'];
    customFields: EmrOphthalmicExamination['customFields'];
  }>({
    slitLampOd: { ...EMPTY_SLIT_LAMP },
    slitLampOs: { ...EMPTY_SLIT_LAMP },
    fundusOd: { ...EMPTY_FUNDUS },
    fundusOs: { ...EMPTY_FUNDUS },
    additionalExam: {},
    customFields: [],
  });
  const [customExamInput, setCustomExamInput] = useState<{ label: string; eye: 'OD' | 'OS' | 'OU' | 'general'; value: string }>({
    label: '',
    eye: 'OU',
    value: '',
  });

  // Diagnosis form
  const [diagSearch, setDiagSearch] = useState('');
  const [diagCategoryFilter, setDiagCategoryFilter] = useState('');
  const [diagForm, setDiagForm] = useState<{
    catalogId: string;
    customName: string;
    customNameEn: string;
    icd10Code: string;
    laterality: EyeLaterality;
    isPrimary: boolean;
    status: EmrEncounterDiagnosis['status'];
    notes: string;
    saveToCatalog: boolean;
  }>({
    catalogId: '',
    customName: '',
    customNameEn: '',
    icd10Code: '',
    laterality: 'OU',
    isPrimary: true,
    status: 'confirmed',
    notes: '',
    saveToCatalog: false,
  });

  // Investigation form
  const [invSearch, setInvSearch] = useState('');
  const [invCategoryFilter, setInvCategoryFilter] = useState<'all' | InvestigationCategory>('all');
  const [selectedInvCatalogIds, setSelectedInvCatalogIds] = useState<string[]>([]);
  const [selectedCustomInvestigations, setSelectedCustomInvestigations] = useState<
    Array<{ name: string; category: InvestigationCategory }>
  >([]);
  const [customInvInlineDraft, setCustomInvInlineDraft] = useState('');
  const [invReqForm, setInvReqForm] = useState<{
    catalogId: string;
    customName: string;
    category: InvestigationCategory;
    eye: EmrInvestigation['eye'];
    operationId: string;
    diagnosisId: string;
    clinicalIndication: string;
    notes: string;
    saveToCatalog: boolean;
  }>({
    catalogId: '',
    customName: '',
    category: 'ophthalmic_imaging',
    eye: 'OU',
    operationId: '',
    diagnosisId: '',
    clinicalIndication: '',
    notes: '',
    saveToCatalog: false,
  });
  const [editingInvestigation, setEditingInvestigation] = useState<EmrInvestigation | null>(null);
  const [invResultForm, setInvResultForm] = useState<{
    status: InvestigationStatus;
    clinicalIndication: string;
    resultText: string;
    resultUnit: string;
    referenceRange: string;
    isAbnormal: boolean;
    interpretationNotes: string;
    attachmentId: string;
  }>({
    status: 'completed',
    clinicalIndication: '',
    resultText: '',
    resultUnit: '',
    referenceRange: '',
    isAbnormal: false,
    interpretationNotes: '',
    attachmentId: '',
  });

  // Prescription builder
  const [medSearch, setMedSearch] = useState('');
  const [medCategoryFilter, setMedCategoryFilter] = useState('');
  const [rxDraftItems, setRxDraftItems] = useState<EmrPrescriptionItem[]>([]);
  const [editingRx, setEditingRx] = useState<EmrPrescription | null>(null);
  const [editingRxItemIdx, setEditingRxItemIdx] = useState<number | null>(null);
  const [confirmDeleteRxId, setConfirmDeleteRxId] = useState<string | null>(null);
  const createEmptyRxItemInput = () => ({
    catalogId: '',
    customName: '',
    genericName: '',
    concentration: '',
    dosageForm: 'قطرة عين',
    eyeRoute: 'OU' as EmrPrescriptionItem['eyeRoute'],
    dosage: '',
    frequency: '',
    duration: '',
    quantity: '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: '',
    taperingSchedule: '',
    instructions: '',
    physicianNotes: '',
  });
  const [rxItemInput, setRxItemInput] = useState<{
    catalogId: string;
    customName: string;
    genericName: string;
    concentration: string;
    dosageForm: string;
    eyeRoute: EmrPrescriptionItem['eyeRoute'];
    dosage: string;
    frequency: string;
    duration: string;
    quantity: string;
    startDate: string;
    endDate: string;
    taperingSchedule: string;
    instructions: string;
    physicianNotes: string;
  }>(createEmptyRxItemInput);
  const [rxNotes, setRxNotes] = useState('');
  const [rxDoctorReviewed, setRxDoctorReviewed] = useState(false);

  // Ophthalmic Surgery & Procedure builder
  const [procCategoryFilter, setProcCategoryFilter] = useState('');
  const [procSearch, setProcSearch] = useState('');
  const [prereqInvSearch, setPrereqInvSearch] = useState('');
  const [editingProc, setEditingProc] = useState<EmrEncounterProcedure | null>(null);
  const [procForm, setProcForm] = useState<{
    catalogId: string;
    customName: string;
    category: string;
    laterality: 'OD' | 'OS' | 'OU' | 'N/A';
    surgicalSequence: SurgicalSequence;
    status: EncounterProcedureStatus;
    proposedDate: string;
    scheduledDate: string;
    surgeonName: string;
    anesthesiaType: string;
    plannedDuration: string;
    operationId: string;
    notes: string;
    procedureComments: string;
    postoperativeInstructions: string;
    followupSchedule: string;
    prerequisites: EmrSurgicalPrerequisiteItem[];
  }>({
    catalogId: '',
    customName: '',
    category: 'cataract',
    laterality: 'OD',
    surgicalSequence: 'N/A',
    status: 'proposed',
    proposedDate: new Date().toISOString().slice(0, 10),
    scheduledDate: '',
    surgeonName: doctors[0]?.name || '',
    anesthesiaType: '',
    plannedDuration: '',
    operationId: '',
    notes: '',
    procedureComments: '',
    postoperativeInstructions: '',
    followupSchedule: '',
    prerequisites: [],
  });
  const [newPrereqInput, setNewPrereqInput] = useState<{
    category: SurgeryPrerequisiteCategory;
    catalogInvId: string;
    title: string;
    remarks: string;
  }>({ category: 'ocular', catalogInvId: '', title: '', remarks: '' });

  // Clinical notes draft & amendment modal
  const [noteDraft, setNoteDraft] = useState<{
    chiefComplaint: string;
    presentIllness: string;
    clinicalAssessment: string;
    clinicalPlan: string;
    followupInstructions: string;
    doctorPrivateNotes: string;
  }>({
    chiefComplaint: '',
    presentIllness: '',
    clinicalAssessment: '',
    clinicalPlan: '',
    followupInstructions: '',
    doctorPrivateNotes: '',
  });
  const [showAmendModal, setShowAmendModal] = useState(false);
  const [amendReason, setAmendReason] = useState('');

  // Follow-up form
  const [followupForm, setFollowupForm] = useState<{
    scheduledDate: string;
    followupType: EmrFollowup['followupType'];
    isPostoperative: boolean;
    operationId: string;
    reason: string;
    notes: string;
  }>({
    scheduledDate: new Date().toISOString().slice(0, 10),
    followupType: 'routine',
    isPostoperative: false,
    operationId: '',
    reason: '',
    notes: '',
  });
  const [confirmDeleteFollowupId, setConfirmDeleteFollowupId] = useState<string | null>(null);
  const [deletingFollowupId, setDeletingFollowupId] = useState<string | null>(null);

  // Attachment upload & signed preview modal
  const [attForm, setAttForm] = useState<{
    category: AttachmentCategory;
    eye: EmrAttachment['eye'];
    description: string;
    operationId: string;
  }>({ category: 'oct', eye: 'OU', description: '', operationId: '' });
  const [uploadingFile, setUploadingFile] = useState(false);
  const [openingAttachmentId, setOpeningAttachmentId] = useState<string | null>(null);
  const [previewLoadError, setPreviewLoadError] = useState(false);
  const [previewData, setPreviewData] = useState<{
    attachment: EmrAttachment;
    url: string;
    downloadUrl: string;
    isObjectUrl: boolean;
    mimeType: string;
  } | null>(null);

  const revokePreviewObjectUrl = (
    target: { url: string; isObjectUrl: boolean } | null,
  ) => {
    if (
      target?.isObjectUrl &&
      typeof URL !== 'undefined' &&
      typeof URL.revokeObjectURL === 'function'
    ) {
      URL.revokeObjectURL(target.url);
    }
  };

  useEffect(() => {
    return () => {
      revokePreviewObjectUrl(previewData);
    };
  }, [previewData]);

  const openAttachmentPreview = async (att: EmrAttachment) => {
    setOpeningAttachmentId(att.id);
    setPreviewLoadError(false);
    try {
      const resolved = await getEmrAttachmentPreview(att);
      setPreviewData((prev) => {
        revokePreviewObjectUrl(prev);
        return { attachment: att, ...resolved };
      });
    } catch (err: any) {
      toast.error(err?.message || 'تعذر فتح المرفق');
    } finally {
      setOpeningAttachmentId((prev) => (prev === att.id ? null : prev));
    }
  };

  const closeAttachmentPreview = () => {
    setPreviewLoadError(false);
    setPreviewData((prev) => {
      revokePreviewObjectUrl(prev);
      return null;
    });
  };

  const loadBundle = async (manualSpin = false) => {
    if (manualSpin) setRefreshing(true);
    else setLoading(true);
    try {
      const work = async () => {
        const loaded = await loadPatientEmrBundle(patient.id, actor);
        setBundle(loaded);

        if (loaded.history) {
          setHistoryDraft({
            conditions: loaded.history.conditions,
            drugAllergies: loaded.history.drugAllergies,
            otherAllergies: loaded.history.otherAllergies || '',
            previousOcularSurgeries: loaded.history.previousOcularSurgeries || '',
            previousOcularTrauma: loaded.history.previousOcularTrauma || '',
            chronicEyeConditions: loaded.history.chronicEyeConditions || '',
            currentSystemicMedications: loaded.history.currentSystemicMedications || '',
            currentOcularMedications: loaded.history.currentOcularMedications || '',
            contactLensUse: loaded.history.contactLensUse || '',
            smokingStatus: loaded.history.smokingStatus || 'unknown',
            familyOcularHistory: loaded.history.familyOcularHistory,
            freeTextNotes: loaded.history.freeTextNotes || '',
          });
        }

        // If opened from a booking/operation deep-link, find or safely create encounter once
        if (initialContext && (initialContext.bookingId || initialContext.operationId)) {
          const matchedByBooking = initialContext.bookingId
            ? loaded.encounters.find((e) => e.bookingId === initialContext.bookingId)
            : undefined;
          const matchedByOp = initialContext.operationId
            ? loaded.encounters.find((e) => e.operationId === initialContext.operationId)
            : undefined;

          if (matchedByBooking) {
            setSelectedEncounterId(matchedByBooking.id);
            setContextBanner(`تم ربط الزيارة الحالية بالحجز (${matchedByBooking.visitDate})`);
          } else if (matchedByOp) {
            setSelectedEncounterId(matchedByOp.id);
            setContextBanner(`تم فتح الزيارة المرتبطة بالعملية الجراحية (${matchedByOp.visitDate})`);
          } else if (canCreate) {
            const { encounter, reusedExisting } = await createOrFindEncounterForContext(
              {
                medicalRecordId: loaded.record.id,
                patientId: patient.id,
                bookingId: initialContext.bookingId,
                operationId: initialContext.operationId,
                doctorName: initialContext.doctorName || doctors[0]?.name,
                encounterType: initialContext.encounterType || (initialContext.operationId ? 'postop' : 'consultation'),
                visitDate: initialContext.visitDate || new Date().toISOString().slice(0, 10),
                allowMultipleForBooking: emrSettings.allowMultipleEncountersPerBooking,
              },
              actor,
            );
            const refreshed = await loadPatientEmrBundle(patient.id, actor);
            setBundle(refreshed);
            setSelectedEncounterId(encounter.id);
            setContextBanner(
              reusedExisting
                ? `تم فتح الزيارة المسجلة مسبقاً لهذا الحجز (${encounter.visitDate})`
                : `تم إنشاء زيارة طبية مرتبطة (${encounter.visitDate})`,
            );
          } else if (loaded.encounters[0]) {
            setSelectedEncounterId(loaded.encounters[0].id);
          }
        } else if (!selectedEncounterId && loaded.encounters[0]) {
          setSelectedEncounterId(loaded.encounters[0].id);
        }
      };

      if (manualSpin) await withMinSpin(work);
      else await work();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تحميل الملف الطبي الإلكتروني للمريض');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadBundle(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient.id]);

  const currentEncounter: EmrEncounter | null = useMemo(() => {
    if (!bundle) return null;
    return bundle.encounters.find((e) => e.id === selectedEncounterId) || bundle.encounters[0] || null;
  }, [bundle, selectedEncounterId]);

  useEffect(() => {
    if (!bundle || !currentEncounter) return;
    setNoteDraft({
      chiefComplaint: currentEncounter.chiefComplaint || '',
      presentIllness: currentEncounter.presentIllness || '',
      clinicalAssessment: currentEncounter.clinicalAssessment || '',
      clinicalPlan: currentEncounter.clinicalPlan || '',
      followupInstructions: currentEncounter.followupInstructions || '',
      doctorPrivateNotes: currentEncounter.doctorPrivateNotes || '',
    });
    const ex = bundle.examinations.find((e) => e.encounterId === currentEncounter.id);
    if (ex) {
      setExamDraft({
        slitLampOd: { ...EMPTY_SLIT_LAMP, ...ex.slitLampOd },
        slitLampOs: { ...EMPTY_SLIT_LAMP, ...ex.slitLampOs },
        fundusOd: { ...EMPTY_FUNDUS, ...ex.fundusOd },
        fundusOs: { ...EMPTY_FUNDUS, ...ex.fundusOs },
        additionalExam: { ...ex.additionalExam },
        customFields: ex.customFields || [],
      });
    } else {
      setExamDraft({
        slitLampOd: { ...EMPTY_SLIT_LAMP },
        slitLampOs: { ...EMPTY_SLIT_LAMP },
        fundusOd: { ...EMPTY_FUNDUS },
        fundusOs: { ...EMPTY_FUNDUS },
        additionalExam: {},
        customFields: (emrSettings.customExamSchema || []).map((f) => ({
          key: f.key,
          label: f.label,
          eye: f.defaultEye,
          value: '',
        })),
      });
    }
  }, [bundle, currentEncounter, emrSettings.customExamSchema]);

  useEffect(() => {
    setEditingVaId(null);
    setEditingRefractionId(null);
    setEditingIopId(null);
  }, [selectedEncounterId]);

  const allergyWarnings = useMemo(() => {
    const h = bundle?.history || null;
    if (!h) return [];
    const list: string[] = [];
    for (const a of h.drugAllergies || []) {
      list.push(`${a.allergen}${a.reaction ? ` (${a.reaction})` : ''}`);
    }
    if (h.otherAllergies) list.push(h.otherAllergies);
    return list;
  }, [bundle?.history]);

  const buildPendingRxItemsFromInput = (): EmrPrescriptionItem[] => {
    const selectedMed = rxItemInput.catalogId
      ? medicationsCatalog.find((m) => m.id === rxItemInput.catalogId)
      : undefined;
    const rawNames = parseFieldValues(rxItemInput.customName);
    const names = rawNames.length > 0 ? rawNames : selectedMed?.nameAr ? [selectedMed.nameAr] : [];
    if (names.length === 0) return [];

    return names.map((medName) => {
      const matchedCatalog =
        (selectedMed &&
        (names.length === 1 ||
          normalizeFieldTokenKey(selectedMed.nameAr) === normalizeFieldTokenKey(medName)))
          ? selectedMed
          : medicationsCatalog.find(
              (m) =>
                normalizeFieldTokenKey(m.nameAr) === normalizeFieldTokenKey(medName) ||
                normalizeFieldTokenKey(m.nameEn) === normalizeFieldTokenKey(medName),
            );
      const conflicts = checkMedicationAllergyConflicts(
        {
          medicationName: medName,
          genericName: (names.length === 1 ? rxItemInput.genericName : '') || matchedCatalog?.genericName,
          allergyKeywords: matchedCatalog?.allergyKeywords,
        },
        bundle?.history || null,
      );
      return {
        medicationCatalogId: matchedCatalog?.id,
        medicationName: medName,
        genericName: (names.length === 1 ? rxItemInput.genericName : '') || matchedCatalog?.genericName,
        concentration: rxItemInput.concentration.trim() || undefined,
        dosageForm: rxItemInput.dosageForm.trim() || matchedCatalog?.dosageForm,
        eyeRoute: rxItemInput.eyeRoute,
        dosage: rxItemInput.dosage.trim(),
        frequency: rxItemInput.frequency.trim(),
        duration: rxItemInput.duration.trim(),
        quantity: rxItemInput.quantity.trim() || undefined,
        startDate: rxItemInput.startDate || undefined,
        endDate: rxItemInput.endDate || undefined,
        taperingSchedule: rxItemInput.taperingSchedule.trim() || undefined,
        instructions: rxItemInput.instructions.trim() || undefined,
        physicianNotes: rxItemInput.physicianNotes.trim() || undefined,
        allergyAlert: conflicts.length > 0,
        allergyMatchText: conflicts.join(' | '),
      };
    });
  };

  const pendingRxItems = useMemo(
    () => (editingRxItemIdx !== null ? [] : buildPendingRxItemsFromInput()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rxItemInput, editingRxItemIdx, medicationsCatalog, bundle?.history],
  );

  const effectiveDraftRxItems = useMemo(
    () => [...rxDraftItems, ...pendingRxItems],
    [rxDraftItems, pendingRxItems],
  );

  const activeRxItemAllergyConflicts = useMemo(() => {
    const allWarnings: string[] = [];
    for (const it of effectiveDraftRxItems) {
      if (it.allergyMatchText) allWarnings.push(it.allergyMatchText);
    }
    return Array.from(new Set(allWarnings));
  }, [effectiveDraftRxItems]);

  const computedSePreview = useMemo(() => {
    const sph = refForm.sph !== '' ? Number(refForm.sph) : null;
    const cyl = refForm.cyl !== '' ? Number(refForm.cyl) : null;
    return calculateSphericalEquivalent(sph, cyl);
  }, [refForm.sph, refForm.cyl]);

  const handlePrint = async (
    type: 'complete' | 'encounter' | 'summary' | 'investigations' | 'prescription',
    rxIndex = 0,
    customPrescription?: EmrPrescription,
  ) => {
    if (!bundle) return;
    if (type === 'prescription' ? !canPrintRx : !canPrint) return;
    let doc: { title: string; html: string };
    if (type === 'complete') {
      doc = buildCompleteEmrReportHtml(patient, bundle, emrSettings.printFooterNote);
    } else if (type === 'encounter' && currentEncounter) {
      doc = buildEncounterReportHtml(patient, currentEncounter, bundle);
    } else if (type === 'investigations') {
      doc = buildInvestigationRequestHtml(patient, bundle.record.mrn, currentEncounter || undefined, bundle);
    } else if (type === 'prescription') {
      const rx = customPrescription || bundle.prescriptions[rxIndex];
      if (!rx) return;
      doc = buildPrescriptionReportHtml(patient, bundle.record.mrn, rx);
    } else {
      doc = buildMedicalSummaryHtml(patient, bundle);
    }
    onPrintReport(doc.title, doc.html);
    await recordEmrAudit({
      patientId: patient.id,
      medicalRecordId: bundle.record.id,
      encounterId: currentEncounter?.id,
      actor,
      actionType: 'REPORT_PRINTED',
      entityType: 'emr_report',
      newValues: { reportType: type, title: doc.title },
    });
  };

  if (loading || !bundle) {
    return (
      <div className={`${cardClass} py-16 text-center`}>
        <RefreshCw className="w-8 h-8 animate-spin text-[#087F8C] mx-auto mb-3" />
        <p className="text-sm font-bold text-[#718394]">جاري تحميل الملف الطبي الإلكتروني للمريض...</p>
      </div>
    );
  }

  const filteredDiagCatalog = diagnosesCatalog.filter(
    (d) =>
      d.isActive &&
      (!diagCategoryFilter || d.category === diagCategoryFilter) &&
      (!diagSearch.trim() ||
        d.nameAr.toLowerCase().includes(diagSearch.toLowerCase()) ||
        d.nameEn.toLowerCase().includes(diagSearch.toLowerCase()) ||
        (d.icd10Code || '').toLowerCase().includes(diagSearch.toLowerCase())),
  );

  const filteredInvCatalog = investigationsCatalog.filter(
    (i) =>
      i.isActive &&
      (invCategoryFilter === 'all' || i.category === invCategoryFilter) &&
      (!invSearch.trim() ||
        i.nameAr.toLowerCase().includes(invSearch.toLowerCase()) ||
        i.nameEn.toLowerCase().includes(invSearch.toLowerCase())),
  );

  const filteredMedCatalog = medicationsCatalog.filter(
    (m) =>
      m.isActive &&
      (!medCategoryFilter || m.category === medCategoryFilter) &&
      (!medSearch.trim() ||
        m.nameAr.toLowerCase().includes(medSearch.toLowerCase()) ||
        m.nameEn.toLowerCase().includes(medSearch.toLowerCase()) ||
        m.genericName.toLowerCase().includes(medSearch.toLowerCase())),
  );

  const filteredProcCatalog = proceduresCatalog.filter(
    (p) =>
      p.isActive &&
      (!procCategoryFilter || p.category === procCategoryFilter) &&
      (!procSearch.trim() ||
        p.nameAr.toLowerCase().includes(procSearch.toLowerCase()) ||
        p.nameEn.toLowerCase().includes(procSearch.toLowerCase())),
  );

  const filteredPrereqInvestigations = investigationsCatalog.filter(
    (i) =>
      i.isActive &&
      (!prereqInvSearch.trim() ||
        i.nameAr.toLowerCase().includes(prereqInvSearch.toLowerCase()) ||
        i.nameEn.toLowerCase().includes(prereqInvSearch.toLowerCase())),
  );

  return (
    <div className="space-y-6">
      {/* Top Patient Header + Allergy Alert + Print Controls */}
      <div className={cardClass}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <button
              type="button"
              onClick={onBack}
              className="p-2.5 bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl text-[#172B3A] hover:bg-white cursor-pointer"
              title="رجوع لقائمة المرضى"
            >
              <ArrowRight size={18} />
            </button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-black text-[#172B3A]">{patient.fullName}</h2>
                <span className="px-2.5 py-0.5 rounded-lg bg-[#087F8C]/10 text-[#087F8C] text-xs font-black fv-mono border border-[#087F8C]/20">
                  {bundle.record.mrn}
                </span>
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-[#718394] font-bold mt-1 fv-num">
                <span dir="ltr">{patient.phone}</span>
                {patient.age ? <span>• السن: {patient.age} سنة</span> : null}
                {patient.address ? <span>• {patient.address}</span> : null}
                <span>• الزيارات: {bundle.encounters.length}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadBundle(true)}
              disabled={refreshing}
              className="px-3.5 py-2 bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl text-xs font-bold text-[#1769AA] flex items-center gap-1.5 hover:bg-white cursor-pointer"
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /> تحديث
            </button>

            {canCreate && (
              <button
                type="button"
                onClick={() => setShowNewEncounterModal(true)}
                className="fv-btn-primary px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Plus size={15} /> زيارة طبية جديدة
              </button>
            )}

            {canPrint && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => void handlePrint('complete')}
                  className="px-3 py-2 bg-[#F5FAFC] border border-[#DFEAF0] text-[#087F8C] rounded-xl text-xs font-bold flex items-center gap-1.5 hover:bg-white cursor-pointer"
                >
                  <Printer size={14} /> الملف الشامل
                </button>
                <button
                  type="button"
                  onClick={() => void handlePrint('summary')}
                  className="px-3 py-2 bg-[#F5FAFC] border border-[#DFEAF0] text-[#1769AA] rounded-xl text-xs font-bold flex items-center gap-1.5 hover:bg-white cursor-pointer"
                >
                  <Printer size={14} /> ملخص الحالة
                </button>
                {currentEncounter && (
                  <button
                    type="button"
                    onClick={() => void handlePrint('encounter')}
                    className="px-3 py-2 bg-[#F5FAFC] border border-[#DFEAF0] text-[#172B3A] rounded-xl text-xs font-bold flex items-center gap-1.5 hover:bg-white cursor-pointer"
                  >
                    <Printer size={14} /> تقرير الزيارة
                  </button>
                )}
              </div>
            )}
            {onRequestDelete && (
              <button
                type="button"
                onClick={() => onRequestDelete(bundle.record.mrn)}
                className="px-3 py-2 bg-red-50 border border-red-200 text-red-600 rounded-xl text-xs font-black flex items-center gap-1.5 hover:bg-red-100 cursor-pointer transition-colors"
              >
                <Trash2 size={14} /> حذف الملف الطبي
              </button>
            )}
          </div>
        </div>

        {contextBanner && (
          <div className="mt-4 p-3 rounded-xl bg-[#087F8C]/8 border border-[#087F8C]/25 text-xs font-bold text-[#087F8C] flex items-center justify-between">
            <span>{contextBanner}</span>
            <button type="button" onClick={() => setContextBanner(null)} className="text-[#087F8C]">
              <X size={14} />
            </button>
          </div>
        )}

        <div className="mt-4">
          <EmrClinicalStageBar
            currentUser={currentUser}
            actor={actor}
            patientId={patient.id}
            medicalRecordId={bundle.record.id}
            encounterId={currentEncounter?.id}
            bookingId={currentEncounter?.bookingId || initialContext?.bookingId}
            queueEntryId={initialContext?.queueEntryId}
            vaCount={
              currentEncounter
                ? bundle.visualAcuity.filter((v) => v.encounterId === currentEncounter.id).length
                : 0
            }
            refractionCount={
              currentEncounter
                ? bundle.refraction.filter((r) => r.encounterId === currentEncounter.id).length
                : 0
            }
            iopCount={
              currentEncounter
                ? bundle.iopMeasurements.filter((i) => i.encounterId === currentEncounter.id).length
                : 0
            }
            onMeasurementsChanged={() => {
              void loadBundle(false);
            }}
          />
        </div>

        {allergyWarnings.length > 0 && (
          <div className="mt-4 p-3.5 rounded-2xl bg-red-50 border border-red-200 text-red-800 flex items-start gap-2.5">
            <ShieldAlert size={18} className="shrink-0 mt-0.5 text-red-600" />
            <div className="text-xs">
              <div className="font-black">تنبيه حساسية دوائية / طبية مسجلة:</div>
              <div className="font-bold mt-0.5">{allergyWarnings.join(' • ')}</div>
            </div>
          </div>
        )}

        {/* Active Encounter Switcher */}
        <div className="mt-4 pt-4 border-t border-[#DFEAF0] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-black text-[#718394]">الزيارة النشطة:</span>
            {bundle.encounters.length === 0 ? (
              <span className="text-xs font-bold text-amber-700 bg-amber-50 px-3 py-1 rounded-lg border border-amber-200">
                لا توجد زيارات بعد — أنشئ زيارة طبية جديدة للبدء
              </span>
            ) : (
              <select
                value={currentEncounter?.id || ''}
                onChange={(e) => setSelectedEncounterId(e.target.value)}
                className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl px-3 py-2 text-xs font-bold text-[#172B3A]"
              >
                {bundle.encounters.map((enc) => (
                  <option key={enc.id} value={enc.id}>
                    {enc.visitDate}
                    {enc.visitTime ? ` ${enc.visitTime}` : ''} — {ENCOUNTER_TYPE_LABELS[enc.encounterType] || enc.encounterType}
                    {enc.doctorName ? ` (${enc.doctorName})` : ''}
                    {enc.releaseStatus === 'released'
                      ? ' ✓ مُفرَجة'
                      : enc.clinicalNotesStatus === 'finalized'
                        ? ' ✓ معتمدة'
                        : ' (مسودة)'}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {currentEncounter && (
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-black ${
                  currentEncounter.releaseStatus === 'released'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : currentEncounter.clinicalNotesStatus === 'finalized'
                      ? 'bg-blue-50 text-blue-700 border-blue-200'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                }`}
              >
                {currentEncounter.clinicalNotesStatus === 'finalized' && <Lock size={12} />}
                {RELEASE_STATUS_LABELS[currentEncounter.releaseStatus] ||
                  (currentEncounter.clinicalNotesStatus === 'finalized' ? 'معتمدة طبياً' : 'مسودة')}
                {currentEncounter.finalizedByStaffName && currentEncounter.clinicalNotesStatus === 'finalized'
                  ? ` (${currentEncounter.finalizedByStaffName})`
                  : ''}
              </span>
            )}
            {currentEncounter?.clinicalNotesStatus === 'finalized' &&
              currentEncounter.releaseStatus !== 'released' &&
              canFinalizeNotes && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await releaseEncounter(currentEncounter.id, actor);
                      toast.success('تم اعتماد وإفراج ملخص الزيارة بنجاح');
                      await loadBundle(false);
                    } catch (err: any) {
                      toast.error(err?.message || 'تعذر إفراج الزيارة');
                    }
                  }}
                  className="px-3.5 py-1.5 bg-emerald-600 text-white rounded-xl text-xs font-black hover:bg-emerald-700 flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 size={13} /> إفراج واعتماد ملخص الزيارة
                </button>
              )}
          </div>
        </div>
      </div>

      {/* Clinical Navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'timeline', label: 'الخط الزمني والعمليات', icon: History },
          { id: 'history', label: 'التاريخ المرضي والحساسية', icon: ClipboardList },
          { id: 'clinical_exam', label: 'الإبصار والانكسار وضغط العين والفحص', icon: Eye },
          { id: 'diagnoses', label: `التشخيصات (${bundle.diagnoses.length})`, icon: Stethoscope },
          { id: 'investigations', label: `الفحوصات والتحاليل (${bundle.investigations.length})`, icon: TestTube2 },
          { id: 'prescriptions', label: `الروشتة والإجراءات (${bundle.prescriptions.length})`, icon: Pill },
          { id: 'notes_followup', label: `ملاحظات الطبيب والمتابعات (${bundle.followups.length})`, icon: FileText },
          { id: 'attachments', label: `المرفقات الخاصة (${bundle.attachments.length})`, icon: Paperclip },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id as InnerTab)}
              className={`px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer ${
                activeTab === item.id
                  ? 'bg-[#087F8C] text-white shadow-xs'
                  : 'bg-white text-[#718394] border border-[#DFEAF0] hover:text-[#172B3A]'
              }`}
            >
              <Icon size={14} /> {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Timeline, Linked Bookings & Operations + Audit Log */}
      {activeTab === 'timeline' && (() => {
        const timelineDoctors = Array.from(
          new Set(bundle.encounters.map((enc) => (enc.doctorName || '').trim()).filter(Boolean)),
        );
        const hq = historyQuery.trim().toLowerCase();
        const filteredEncounters = bundle.encounters.filter((enc) => {
          if (historyDoctorFilter !== 'all' && (enc.doctorName || '') !== historyDoctorFilter) return false;
          if (historyTypeFilter !== 'all' && enc.encounterType !== historyTypeFilter) return false;
          if (historyStatusFilter !== 'all') {
            if (historyStatusFilter === 'released' && enc.releaseStatus !== 'released') return false;
            if (
              historyStatusFilter === 'finalized' &&
              !(enc.clinicalNotesStatus === 'finalized' && enc.releaseStatus !== 'released')
            )
              return false;
            if (
              historyStatusFilter === 'draft' &&
              !(enc.clinicalNotesStatus !== 'finalized' && enc.releaseStatus !== 'released')
            )
              return false;
          }
          if (historyDateFrom && enc.visitDate < historyDateFrom) return false;
          if (historyDateTo && enc.visitDate > historyDateTo) return false;
          if (hq) {
            const linkedDiags = bundle.diagnoses
              .filter((d) => d.encounterId === enc.id)
              .map((d) => `${d.diagnosisName} ${d.diagnosisNameEn || ''} ${d.icd10Code || ''}`)
              .join(' ');
            const linkedRxs = bundle.prescriptions
              .filter((p) => p.encounterId === enc.id)
              .map(
                (p) =>
                  `${p.prescriptionNumber} ${p.items.map((it) => `${it.medicationName} ${it.genericName || ''}`).join(' ')}`,
              )
              .join(' ');
            const hay =
              `${enc.visitDate} ${enc.doctorName || ''} ${ENCOUNTER_TYPE_LABELS[enc.encounterType] || ''} ${enc.chiefComplaint || ''} ${enc.presentIllness || ''} ${enc.clinicalAssessment || ''} ${enc.clinicalPlan || ''} ${linkedDiags} ${linkedRxs}`.toLowerCase();
            if (!hay.includes(hq)) return false;
          }
          return true;
        });
        const hasHistoryFilters =
          Boolean(hq) ||
          historyDoctorFilter !== 'all' ||
          historyTypeFilter !== 'all' ||
          historyStatusFilter !== 'all' ||
          Boolean(historyDateFrom) ||
          Boolean(historyDateTo);

        const oq = opHistoryQuery.trim().toLowerCase();
        const filteredPatientOperations = patientOperations.filter((op) => {
          if (!oq) return true;
          const hay = `${op.surgeryType} ${op.doctorName} ${op.date} ${op.notes || ''}`.toLowerCase();
          return hay.includes(oq);
        });

        const bq = bookingHistoryQuery.trim().toLowerCase();
        const filteredPatientBookings = patientBookings.filter((b) => {
          if (!bq) return true;
          const hay = `${b.service} ${b.doctorName} ${b.date} ${b.time} ${b.status}`.toLowerCase();
          return hay.includes(bq);
        });

        return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
                <History size={18} className="text-[#087F8C]" /> الخط الزمني للزيارات الطبية ({filteredEncounters.length}
                {filteredEncounters.length !== bundle.encounters.length ? ` / ${bundle.encounters.length}` : ''})
              </h3>
              {hasHistoryFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setHistoryQuery('');
                    setHistoryDoctorFilter('all');
                    setHistoryTypeFilter('all');
                    setHistoryStatusFilter('all');
                    setHistoryDateFrom('');
                    setHistoryDateTo('');
                  }}
                  className="text-[11px] font-black text-[#087F8C] hover:underline"
                >
                  إعادة ضبط الفلاتر
                </button>
              )}
            </div>

            {bundle.encounters.length > 0 && (
              <div className="p-3 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] space-y-2 mb-4">
                <div className="relative">
                  <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#718394]" />
                  <input
                    type="text"
                    value={historyQuery}
                    onChange={(e) => setHistoryQuery(e.target.value)}
                    placeholder="بحث في التاريخ المرضي للزيارات: الشكوى، التقييم، الخطة، التشخيص، أو الدواء..."
                    className={`${inputClass} pr-9 text-xs`}
                    aria-label="بحث في التاريخ الطبي للزيارات"
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <select
                    value={historyTypeFilter}
                    onChange={(e) => setHistoryTypeFilter(e.target.value)}
                    className={`${inputClass} text-xs`}
                    aria-label="تصفية حسب نوع الزيارة"
                  >
                    <option value="all">كل أنواع الزيارات</option>
                    {Object.entries(ENCOUNTER_TYPE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <select
                    value={historyDoctorFilter}
                    onChange={(e) => setHistoryDoctorFilter(e.target.value)}
                    className={`${inputClass} text-xs`}
                    aria-label="تصفية حسب الطبيب"
                  >
                    <option value="all">كل الأطباء</option>
                    {timelineDoctors.map((doc) => (
                      <option key={doc} value={doc}>
                        {doc}
                      </option>
                    ))}
                  </select>
                  <select
                    value={historyStatusFilter}
                    onChange={(e) => setHistoryStatusFilter(e.target.value)}
                    className={`${inputClass} text-xs`}
                    aria-label="تصفية حسب حالة الزيارة"
                  >
                    <option value="all">كل الحالات</option>
                    <option value="draft">مسودة</option>
                    <option value="finalized">معتمد</option>
                    <option value="released">مُصدر للمريض</option>
                  </select>
                  <input
                    type="date"
                    value={historyDateFrom}
                    onChange={(e) => setHistoryDateFrom(e.target.value)}
                    className={`${inputClass} text-xs fv-num`}
                    title="من تاريخ"
                    aria-label="من تاريخ الزيارة"
                  />
                  <input
                    type="date"
                    value={historyDateTo}
                    onChange={(e) => setHistoryDateTo(e.target.value)}
                    className={`${inputClass} text-xs fv-num`}
                    title="إلى تاريخ"
                    aria-label="إلى تاريخ الزيارة"
                  />
                </div>
              </div>
            )}

            {bundle.encounters.length === 0 ? (
              <p className="text-xs text-[#718394] py-8 text-center">لم يتم تسجيل زيارات في الملف الطبي بعد.</p>
            ) : filteredEncounters.length === 0 ? (
              <p className="text-xs text-[#718394] py-8 text-center">لا توجد زيارات مطابقة لمعايير البحث الحالية.</p>
            ) : (
              <div className="space-y-3">
                {filteredEncounters.map((enc) => {
                  const diags = bundle.diagnoses.filter((d) => d.encounterId === enc.id);
                  const rxs = bundle.prescriptions.filter((p) => p.encounterId === enc.id);
                  return (
                    <div
                      key={enc.id}
                      onClick={() => setSelectedEncounterId(enc.id)}
                      className={`p-4 rounded-2xl border cursor-pointer transition-all ${
                        currentEncounter?.id === enc.id
                          ? 'bg-[#087F8C]/6 border-[#087F8C]'
                          : 'bg-[#F5FAFC] border-[#DFEAF0] hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-black text-sm text-[#172B3A] fv-num">
                          {enc.visitDate}
                          {enc.visitTime ? ` (${enc.visitTime})` : ''} • {ENCOUNTER_TYPE_LABELS[enc.encounterType]}
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                            enc.releaseStatus === 'released'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : enc.clinicalNotesStatus === 'finalized'
                                ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {RELEASE_STATUS_LABELS[enc.releaseStatus] ||
                            (enc.clinicalNotesStatus === 'finalized' ? 'معتمد' : 'مسودة')}
                        </span>
                      </div>
                      <div className="text-xs text-[#718394] mt-1">
                        الطبيب: {enc.doctorName || '-'} {enc.chiefComplaint ? `• الشكوى: ${enc.chiefComplaint}` : ''}
                      </div>
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {diags.map((d) => (
                          <span key={d.id} className="px-2 py-0.5 rounded-md bg-white border border-[#DFEAF0] text-[10px] font-bold text-[#1769AA]">
                            {d.diagnosisName} ({d.laterality})
                          </span>
                        ))}
                        {rxs.length > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                            {rxs.length} روشتة
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-6">
            {canViewOperations && (
              <div className={cardClass}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
                    <Scissors size={18} className="text-[#087F8C]" /> سجل العمليات الجراحية المرتبط ({filteredPatientOperations.length}
                    {filteredPatientOperations.length !== patientOperations.length ? ` / ${patientOperations.length}` : ''})
                  </h3>
                </div>
                {patientOperations.length > 0 && (
                  <div className="relative mb-3">
                    <Search size={13} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#718394]" />
                    <input
                      type="text"
                      value={opHistoryQuery}
                      onChange={(e) => setOpHistoryQuery(e.target.value)}
                      placeholder="بحث في سجل العمليات: نوع العملية أو الطبيب أو التاريخ..."
                      className={`${inputClass} pr-8 text-xs`}
                      aria-label="بحث في سجل العمليات المرتبط"
                    />
                  </div>
                )}
                {patientOperations.length === 0 ? (
                  <p className="text-xs text-[#718394] py-4">لا توجد عمليات مسجلة لهذا المريض في سجل العمليات.</p>
                ) : filteredPatientOperations.length === 0 ? (
                  <p className="text-xs text-[#718394] py-4">لا توجد عمليات مطابقة للبحث.</p>
                ) : (
                  <div className="space-y-2.5">
                    {filteredPatientOperations.map((op) => (
                      <div key={op.id} className="p-3.5 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] flex items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-black text-[#172B3A]">{op.surgeryType}</div>
                          <div className="text-xs text-[#718394] fv-num">
                            {op.date} • د. {op.doctorName} • {op.status === 'confirmed' ? 'ناجحة/مؤكدة' : op.status === 'cancelled' ? 'ملغاة' : 'مجدولة'}
                          </div>
                          {op.notes && <div className="text-[11px] text-[#718394] mt-1">{op.notes}</div>}
                        </div>
                        {canCreate && op.dbId && (
                          <button
                            type="button"
                            onClick={() => {
                              setNewEncForm({
                                encounterType: 'postop',
                                visitDate: new Date().toISOString().slice(0, 10),
                                visitTime: new Date().toTimeString().slice(0, 5),
                                doctorName: op.doctorName || doctors[0]?.name || '',
                                bookingId: '',
                                operationId: op.dbId || '',
                                chiefComplaint: `متابعة ما بعد عملية ${op.surgeryType}`,
                              });
                              setShowNewEncounterModal(true);
                            }}
                            className="px-3 py-1.5 bg-white border border-[#DFEAF0] rounded-lg text-[11px] font-bold text-[#087F8C] hover:bg-[#087F8C]/10 shrink-0"
                          >
                            + متابعة للعملية
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className={cardClass}>
              <h3 className="text-base font-black text-[#172B3A] mb-3 flex items-center gap-2">
                <CalendarDays size={18} className="text-[#1769AA]" /> الحجوزات المرتبطة ({filteredPatientBookings.length}
                {filteredPatientBookings.length !== patientBookings.length ? ` / ${patientBookings.length}` : ''})
              </h3>
              {patientBookings.length > 0 && (
                <div className="relative mb-3">
                  <Search size={13} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#718394]" />
                  <input
                    type="text"
                    value={bookingHistoryQuery}
                    onChange={(e) => setBookingHistoryQuery(e.target.value)}
                    placeholder="بحث في الحجوزات: الخدمة أو الطبيب أو التاريخ..."
                    className={`${inputClass} pr-8 text-xs`}
                    aria-label="بحث في الحجوزات المرتبطة"
                  />
                </div>
              )}
              {patientBookings.length === 0 ? (
                <p className="text-xs text-[#718394]">لا توجد حجوزات مسجلة.</p>
              ) : filteredPatientBookings.length === 0 ? (
                <p className="text-xs text-[#718394]">لا توجد حجوزات مطابقة للبحث.</p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {filteredPatientBookings.map((b) => (
                    <div key={b.id} className="p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] text-xs flex items-center justify-between">
                      <div>
                        <div className="font-black text-[#172B3A]">{b.service} — د. {b.doctorName}</div>
                        <div className="text-[#718394] fv-num">{b.date} في {b.time}</div>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-[#DFEAF0] font-bold">{b.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {canViewHistory && bundle.auditLogs.length > 0 && (
              <div className={cardClass}>
                <h3 className="text-base font-black text-[#172B3A] mb-3">سجل التدقيق الطبي ({bundle.auditLogs.length})</h3>
                <div className="space-y-2 max-h-48 overflow-y-auto text-xs">
                  {bundle.auditLogs.slice(0, 20).map((log) => (
                    <div key={log.id} className="p-2.5 bg-[#F5FAFC] rounded-lg border border-[#DFEAF0] flex items-center justify-between gap-2">
                      <div>
                        <span className="font-black text-[#172B3A]">{log.actionType}</span>
                        <span className="text-[#718394]"> • {log.actorName}</span>
                        {log.reason && <div className="text-[11px] text-amber-700">السبب: {log.reason}</div>}
                      </div>
                      <span className="text-[10px] text-[#718394] fv-num">{String(log.createdAt).slice(0, 16).replace('T', ' ')}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
        );
      })()}

      {/* TAB 2: Medical History & Allergies */}
      {activeTab === 'history' && (
        <div className={cardClass}>
          <div className="flex items-center justify-between mb-5">
            <h3 className="text-base font-black text-[#172B3A]">التاريخ المرضي العام والعيني والحساسية</h3>
            {bundle.history?.recordedByStaffName && (
              <span className="text-xs text-[#718394] font-bold">
                آخر تحديث: {bundle.history.recordedByStaffName} ({String(bundle.history.updatedAt).slice(0, 10)})
              </span>
            )}
          </div>

          <div className="space-y-6">
            <div>
              <h4 className="text-xs font-black text-[#087F8C] mb-3">الأمراض المزمنة والحالة الصحية العامة</h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { key: 'diabetes', label: 'السكري (Diabetes)' },
                  { key: 'hypertension', label: 'ارتفاع ضغط الدم' },
                  { key: 'cardiovascular', label: 'أمراض القلب والأوعية' },
                  { key: 'autoimmune', label: 'أمراض مناعية' },
                  { key: 'neurological', label: 'أمراض عصبية' },
                  { key: 'thyroid', label: 'الغدة الدرقية' },
                  { key: 'renal', label: 'أمراض الكلى' },
                ].map((c) => (
                  <label key={c.key} className="flex items-center gap-2 p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] text-xs font-bold text-[#172B3A] cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canManageHistory}
                      checked={Boolean((historyDraft.conditions as any)[c.key])}
                      onChange={(e) =>
                        setHistoryDraft({
                          ...historyDraft,
                          conditions: { ...historyDraft.conditions, [c.key]: e.target.checked },
                        })
                      }
                      className="w-4 h-4 text-[#087F8C] rounded-sm"
                    />
                    {c.label}
                  </label>
                ))}
              </div>
            </div>

            <div className="p-4 bg-red-50/50 border border-red-200 rounded-2xl space-y-3">
              <h4 className="text-xs font-black text-red-700 flex items-center gap-1.5">
                <AlertTriangle size={15} /> حساسية الأدوية والمواد الطبية
              </h4>
              {canManageHistory && (
                <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={newAllergy.allergen}
                    onChange={(e) => setNewAllergy({ ...newAllergy, allergen: e.target.value })}
                    placeholder="اسم الدواء / المادة (مثال: Sulfa أو Penicillin)"
                    className={inputClass}
                  />
                  <input
                    type="text"
                    value={newAllergy.reaction}
                    onChange={(e) => setNewAllergy({ ...newAllergy, reaction: e.target.value })}
                    placeholder="الأعراض / رد الفعل"
                    className={inputClass}
                  />
                  <select
                    value={newAllergy.severity}
                    onChange={(e) => setNewAllergy({ ...newAllergy, severity: e.target.value as 'mild' | 'moderate' | 'severe' })}
                    className={inputClass}
                  >
                    <option value="mild">بسيطة</option>
                    <option value="moderate">متوسطة</option>
                    <option value="severe">شديدة</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      if (!newAllergy.allergen.trim()) return;
                      const entry: EmrAllergyItem = {
                        id: crypto.randomUUID(),
                        allergen: newAllergy.allergen.trim(),
                        reaction: newAllergy.reaction.trim() || undefined,
                        severity: newAllergy.severity,
                        recordedAt: new Date().toISOString().slice(0, 10),
                      };
                      setHistoryDraft({
                        ...historyDraft,
                        drugAllergies: [...historyDraft.drugAllergies, entry],
                      });
                      setNewAllergy({ allergen: '', reaction: '', severity: 'moderate' });
                    }}
                    className="bg-red-600 text-white px-4 py-2 rounded-xl text-xs font-black hover:bg-red-700"
                  >
                    + إضافة حساسية
                  </button>
                </div>
              )}
              {historyDraft.drugAllergies.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {historyDraft.drugAllergies.map((a) => (
                    <span
                      key={a.id}
                      className="inline-flex items-center gap-2 bg-white border border-red-200 px-3 py-1.5 rounded-xl text-xs font-bold text-red-700"
                    >
                      {a.allergen} {a.reaction ? `(${a.reaction})` : ''}
                      {canManageHistory && (
                        <button
                          type="button"
                          onClick={() =>
                            setHistoryDraft({
                              ...historyDraft,
                              drugAllergies: historyDraft.drugAllergies.filter((x) => x.id !== a.id),
                            })
                          }
                          className="text-red-500 hover:text-red-800"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}
              <input
                type="text"
                disabled={!canManageHistory}
                value={historyDraft.otherAllergies || ''}
                onChange={(e) => setHistoryDraft({ ...historyDraft, otherAllergies: e.target.value })}
                placeholder="حساسيات أخرى (أطعمة، لاصق، مواد صبغية...)"
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <StructuredExamField
                label="عمليات عيون سابقة"
                disabled={!canManageHistory}
                enableEyeSelector
                value={historyDraft.previousOcularSurgeries || ''}
                options={HISTORY_STRUCTURED_OPTIONS.previousOcularSurgeries}
                onChange={(val) =>
                  setHistoryDraft((prev) => ({ ...prev, previousOcularSurgeries: val }))
                }
                placeholder="أضف عملية سابقة أو تفاصيل إضافية في نفس الخانة..."
              />
              <StructuredExamField
                label="إصابات عيون سابقة"
                disabled={!canManageHistory}
                enableEyeSelector
                value={historyDraft.previousOcularTrauma || ''}
                options={HISTORY_STRUCTURED_OPTIONS.previousOcularTrauma}
                onChange={(val) =>
                  setHistoryDraft((prev) => ({ ...prev, previousOcularTrauma: val }))
                }
                placeholder="أضف إصابة سابقة أو تفاصيل إضافية في نفس الخانة..."
              />
              <StructuredExamField
                label="أمراض عيون مزمنة (جلوكوما، قرنية مخروطية...)"
                disabled={!canManageHistory}
                enableEyeSelector
                value={historyDraft.chronicEyeConditions || ''}
                options={HISTORY_STRUCTURED_OPTIONS.chronicEyeConditions}
                onChange={(val) =>
                  setHistoryDraft((prev) => ({ ...prev, chronicEyeConditions: val }))
                }
                placeholder="أضف مرضاً عينياً مزمناً في نفس الخانة..."
              />
              <StructuredExamField
                label="الأدوية الحالية والسابقة (جهازية أو عينية)"
                disabled={!canManageHistory}
                enableEyeSelector
                value={historyDraft.currentSystemicMedications || ''}
                options={HISTORY_STRUCTURED_OPTIONS.currentSystemicMedications}
                onChange={(val) =>
                  setHistoryDraft((prev) => ({ ...prev, currentSystemicMedications: val }))
                }
                placeholder="أضف دواءً حالياً أو سابقاً أو جرعة في نفس الخانة..."
              />
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1 block">استخدام العدسات اللاصقة</label>
                <input
                  type="text"
                  disabled={!canManageHistory}
                  value={historyDraft.contactLensUse || ''}
                  onChange={(e) => setHistoryDraft({ ...historyDraft, contactLensUse: e.target.value })}
                  className={inputClass}
                  placeholder="النوع ومدة الاستخدام..."
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1 block">حالة التدخين</label>
                <select
                  disabled={!canManageHistory}
                  value={historyDraft.smokingStatus || 'unknown'}
                  onChange={(e) => setHistoryDraft({ ...historyDraft, smokingStatus: e.target.value as any })}
                  className={inputClass}
                >
                  <option value="unknown">غير محدد</option>
                  <option value="never">غير مدخن</option>
                  <option value="former">مدخن سابق</option>
                  <option value="current">مدخن حالي</option>
                </select>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-black text-[#087F8C] mb-2">التاريخ العائلي لأمراض العيون</h4>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {[
                  { key: 'glaucoma', label: 'المياه الزرقاء' },
                  { key: 'retinalDisease', label: 'أمراض الشبكية' },
                  { key: 'keratoconus', label: 'القرنية المخروطية' },
                  { key: 'highMyopia', label: 'قصر نظر شديد' },
                  { key: 'cataractEarly', label: 'مياه بيضاء مبكرة' },
                ].map((f) => (
                  <label key={f.key} className="flex items-center gap-2 p-2.5 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] text-xs font-bold">
                    <input
                      type="checkbox"
                      disabled={!canManageHistory}
                      checked={Boolean((historyDraft.familyOcularHistory as any)[f.key])}
                      onChange={(e) =>
                        setHistoryDraft({
                          ...historyDraft,
                          familyOcularHistory: { ...historyDraft.familyOcularHistory, [f.key]: e.target.checked },
                        })
                      }
                    />
                    {f.label}
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-[#718394] mb-1 block">ملاحظات التاريخ المرضي</label>
              <textarea
                disabled={!canManageHistory}
                value={historyDraft.freeTextNotes || ''}
                onChange={(e) => setHistoryDraft({ ...historyDraft, freeTextNotes: e.target.value })}
                className={inputClass}
                rows={2}
              />
            </div>

            {canManageHistory && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await saveMedicalHistory(bundle.record.id, patient.id, historyDraft, actor);
                    toast.success('تم حفظ التاريخ المرضي بنجاح');
                    await loadBundle(false);
                  } catch (err: any) {
                    toast.error(err?.message || 'تعذر الحفظ');
                  }
                }}
                className="fv-btn-primary px-6 py-2.5 rounded-xl text-xs font-black flex items-center gap-2"
              >
                <Save size={15} /> حفظ التاريخ المرضي
              </button>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Visual Acuity, Refraction, IOP, Slit Lamp & Fundus (OD / OS Separate) */}
      {activeTab === 'clinical_exam' && (
        <div className="space-y-6">
          {!currentEncounter ? (
            <div className={`${cardClass} text-center py-10 text-sm font-bold text-[#718394]`}>
              أنشئ زيارة طبية أولاً لتسجيل قياسات النظر وضغط العين والفحص الإكلينيكي.
            </div>
          ) : (
            <>
              {/* Visual Acuity */}
              <div className={cardClass}>
                <h3 className="text-base font-black text-[#172B3A] mb-4">حدة الإبصار (Visual Acuity — OD / OS)</h3>
                {canManageVa && (
                  <div className="grid grid-cols-1 md:grid-cols-5 gap-3 mb-4 p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0]">
                    <select
                      value={vaForm.eye}
                      onChange={(e) => setVaForm({ ...vaForm, eye: e.target.value as EyeSideCode })}
                      className={inputClass}
                    >
                      <option value="OD">العين اليمنى (OD)</option>
                      <option value="OS">العين اليسرى (OS)</option>
                    </select>
                    <select
                      value={vaForm.measurementType}
                      onChange={(e) => setVaForm({ ...vaForm, measurementType: e.target.value as VaMeasurementType })}
                      className={inputClass}
                    >
                      {Object.entries(VA_MEASUREMENT_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <select
                      value={vaForm.value}
                      onChange={(e) => setVaForm({ ...vaForm, value: e.target.value })}
                      className={inputClass}
                    >
                      {VA_SNELLEN_OPTIONS.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={vaForm.customValue}
                      onChange={(e) => setVaForm({ ...vaForm, customValue: e.target.value })}
                      placeholder="قيمة مخصصة (مثال: CF @ 2m)"
                      className={inputClass}
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            if (editingVaId) {
                              await updateVisualAcuity(
                                editingVaId,
                                {
                                  eye: vaForm.eye,
                                  measurementType: vaForm.measurementType,
                                  value: vaForm.value,
                                  customValue: vaForm.customValue,
                                  notes: vaForm.notes,
                                },
                                actor,
                              );
                              toast.success('تم تعديل قياس حدة الإبصار');
                              setEditingVaId(null);
                            } else {
                              await saveVisualAcuity(
                                {
                                  medicalRecordId: bundle.record.id,
                                  encounterId: currentEncounter.id,
                                  patientId: patient.id,
                                  eye: vaForm.eye,
                                  measurementType: vaForm.measurementType,
                                  value: vaForm.value,
                                  customValue: vaForm.customValue,
                                  notes: vaForm.notes,
                                },
                                actor,
                              );
                              toast.success('تم تسجيل قياس حدة الإبصار');
                            }
                            setVaForm({ ...vaForm, customValue: '', notes: '' });
                            await loadBundle(false);
                          } catch (err: any) {
                            toast.error(err?.message || 'تعذر الحفظ');
                          }
                        }}
                        className="fv-btn-primary px-4 py-2 rounded-xl text-xs font-black flex-1"
                      >
                        {editingVaId ? 'حفظ تعديل VA' : '+ إضافة قياس VA'}
                      </button>
                      {editingVaId && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingVaId(null);
                            setVaForm({ eye: 'OD', measurementType: 'ucva', value: '6/6', customValue: '', notes: '' });
                          }}
                          className="px-3 py-2 rounded-xl text-xs font-bold border border-[#DFEAF0] bg-white text-[#718394] hover:text-[#172B3A]"
                          title="إلغاء التعديل"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {(['OD', 'OS'] as EyeSideCode[]).map((eye) => {
                    const list = bundle.visualAcuity.filter((v) => v.encounterId === currentEncounter.id && v.eye === eye);
                    return (
                      <div key={eye} className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0]">
                        <div className="text-xs font-black text-[#087F8C] mb-2">
                          {eye === 'OD' ? 'العين اليمنى (OD)' : 'العين اليسرى (OS)'}
                        </div>
                        {list.length === 0 ? (
                          <p className="text-xs text-[#718394]">لا توجد قياسات مسجلة لهذه الزيارة</p>
                        ) : (
                          <div className="space-y-1.5">
                            {list.map((v) => (
                              <div key={v.id} className="flex justify-between items-center gap-2 bg-white px-3 py-1.5 rounded-lg border border-[#DFEAF0] text-xs">
                                <span className="font-bold text-[#172B3A]">{VA_MEASUREMENT_LABELS[v.measurementType]}</span>
                                <div className="flex items-center gap-2">
                                  <span className="font-black text-[#087F8C] fv-mono">{v.customValue || v.value}</span>
                                  {canManageVa && (
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingVaId(v.id);
                                          setVaForm({
                                            eye: v.eye,
                                            measurementType: v.measurementType,
                                            value: v.value || '6/6',
                                            customValue: v.customValue || '',
                                            notes: v.notes || '',
                                          });
                                        }}
                                        className="p-1 text-[#087F8C] hover:bg-[#F5FAFC] rounded"
                                        title="تعديل قياس حدة الإبصار"
                                      >
                                        <Edit2 size={13} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          try {
                                            await deleteVisualAcuity(v, actor);
                                            if (editingVaId === v.id) {
                                              setEditingVaId(null);
                                              setVaForm({ eye: 'OD', measurementType: 'ucva', value: '6/6', customValue: '', notes: '' });
                                            }
                                            toast.success('تم حذف قياس حدة الإبصار');
                                            await loadBundle(false);
                                          } catch (err: any) {
                                            toast.error(err?.message || 'تعذر الحذف');
                                          }
                                        }}
                                        className="p-1 text-red-500 hover:bg-red-50 rounded"
                                        title="حذف قياس حدة الإبصار"
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Refraction */}
              <div className={cardClass}>
                <h3 className="text-base font-black text-[#172B3A] mb-4">قياس الانكسار والنظارة (Refraction & Auto-SE)</h3>
                {canManageRefraction && (
                  <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] space-y-3 mb-4">
                    <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                      <select
                        value={refForm.eye}
                        onChange={(e) => setRefForm({ ...refForm, eye: e.target.value as EyeSideCode })}
                        className={inputClass}
                      >
                        <option value="OD">العين اليمنى (OD)</option>
                        <option value="OS">العين اليسرى (OS)</option>
                      </select>
                      <select
                        value={refForm.refractionType}
                        onChange={(e) => setRefForm({ ...refForm, refractionType: e.target.value as RefractionType })}
                        className={`${inputClass} md:col-span-2`}
                      >
                        {Object.entries(REFRACTION_TYPE_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.25"
                        value={refForm.sph}
                        onChange={(e) => setRefForm({ ...refForm, sph: e.target.value })}
                        placeholder="SPH"
                        dir="ltr"
                        className={`${inputClass} fv-num`}
                      />
                      <input
                        type="number"
                        step="0.25"
                        value={refForm.cyl}
                        onChange={(e) => setRefForm({ ...refForm, cyl: e.target.value })}
                        placeholder="CYL"
                        dir="ltr"
                        className={`${inputClass} fv-num`}
                      />
                      <input
                        type="number"
                        min={0}
                        max={180}
                        value={refForm.axis}
                        onChange={(e) => setRefForm({ ...refForm, axis: e.target.value })}
                        placeholder="Axis (0-180)"
                        dir="ltr"
                        className={`${inputClass} fv-num`}
                      />
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-6 gap-3 items-center">
                      <div className="px-3 py-2 bg-white border border-[#DFEAF0] rounded-xl text-xs font-bold text-[#172B3A]">
                        SE المحسوب: <span className="text-[#087F8C] fv-mono">{computedSePreview ?? '-'}</span>
                      </div>
                      <input
                        type="number"
                        step="0.25"
                        value={refForm.addPower}
                        onChange={(e) => setRefForm({ ...refForm, addPower: e.target.value })}
                        placeholder="Add"
                        dir="ltr"
                        className={`${inputClass} fv-num`}
                      />
                      <input
                        type="text"
                        value={refForm.prism}
                        onChange={(e) => setRefForm({ ...refForm, prism: e.target.value })}
                        placeholder="Prism"
                        className={inputClass}
                      />
                      <input
                        type="text"
                        value={refForm.distanceVa}
                        onChange={(e) => setRefForm({ ...refForm, distanceVa: e.target.value })}
                        placeholder="Distance VA"
                        className={inputClass}
                      />
                      <input
                        type="number"
                        step="0.5"
                        value={refForm.pd}
                        onChange={(e) => setRefForm({ ...refForm, pd: e.target.value })}
                        placeholder="PD (mm)"
                        dir="ltr"
                        className={`${inputClass} fv-num`}
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              if (editingRefractionId) {
                                await updateRefraction(
                                  editingRefractionId,
                                  {
                                    eye: refForm.eye,
                                    refractionType: refForm.refractionType,
                                    sph: refForm.sph !== '' ? Number(refForm.sph) : null,
                                    cyl: refForm.cyl !== '' ? Number(refForm.cyl) : null,
                                    axis: refForm.axis !== '' ? Number(refForm.axis) : null,
                                    addPower: refForm.addPower !== '' ? Number(refForm.addPower) : null,
                                    prism: refForm.prism,
                                    distanceVa: refForm.distanceVa,
                                    nearVa: refForm.nearVa,
                                    pd: refForm.pd !== '' ? Number(refForm.pd) : null,
                                    notes: refForm.notes,
                                  },
                                  actor,
                                );
                                toast.success('تم تعديل مقاس الانكسار والنظارة');
                                setEditingRefractionId(null);
                              } else {
                                await saveRefraction(
                                  {
                                    medicalRecordId: bundle.record.id,
                                    encounterId: currentEncounter.id,
                                    patientId: patient.id,
                                    eye: refForm.eye,
                                    refractionType: refForm.refractionType,
                                    sph: refForm.sph !== '' ? Number(refForm.sph) : null,
                                    cyl: refForm.cyl !== '' ? Number(refForm.cyl) : null,
                                    axis: refForm.axis !== '' ? Number(refForm.axis) : null,
                                    addPower: refForm.addPower !== '' ? Number(refForm.addPower) : null,
                                    prism: refForm.prism,
                                    distanceVa: refForm.distanceVa,
                                    nearVa: refForm.nearVa,
                                    pd: refForm.pd !== '' ? Number(refForm.pd) : null,
                                    notes: refForm.notes,
                                  },
                                  actor,
                                );
                                toast.success('تم تسجيل قياس الانكسار');
                              }
                              setRefForm({ ...refForm, sph: '', cyl: '', axis: '', addPower: '', prism: '', distanceVa: '', nearVa: '', pd: '', notes: '' });
                              await loadBundle(false);
                            } catch (err: any) {
                              toast.error(err?.message || 'تعذر الحفظ');
                            }
                          }}
                          className="fv-btn-primary px-4 py-2 rounded-xl text-xs font-black flex-1"
                        >
                          {editingRefractionId ? 'حفظ تعديل المقاس' : '+ حفظ الانكسار'}
                        </button>
                        {editingRefractionId && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRefractionId(null);
                              setRefForm({
                                eye: 'OD',
                                refractionType: 'subjective',
                                sph: '',
                                cyl: '',
                                axis: '',
                                addPower: '',
                                prism: '',
                                distanceVa: '',
                                nearVa: '',
                                pd: '',
                                notes: '',
                              });
                            }}
                            className="px-3 py-2 rounded-xl text-xs font-bold border border-[#DFEAF0] bg-white text-[#718394] hover:text-[#172B3A]"
                            title="إلغاء التعديل"
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto border border-[#DFEAF0] rounded-2xl">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0]">
                      <tr>
                        <th className="p-2.5">العين</th>
                        <th className="p-2.5">النوع</th>
                        <th className="p-2.5">SPH</th>
                        <th className="p-2.5">CYL</th>
                        <th className="p-2.5">Axis</th>
                        <th className="p-2.5">SE</th>
                        <th className="p-2.5">Add</th>
                        <th className="p-2.5">VA</th>
                        {canManageRefraction && <th className="p-2.5">إجراءات</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DFEAF0]">
                      {bundle.refraction
                        .filter((r) => r.encounterId === currentEncounter.id)
                        .map((r) => (
                          <tr key={r.id}>
                            <td className="p-2.5 font-black text-[#087F8C]">{r.eye}</td>
                            <td className="p-2.5 font-bold">{REFRACTION_TYPE_LABELS[r.refractionType]}</td>
                            <td className="p-2.5 fv-mono" dir="ltr">{r.sph ?? '-'}</td>
                            <td className="p-2.5 fv-mono" dir="ltr">{r.cyl ?? '-'}</td>
                            <td className="p-2.5 fv-mono" dir="ltr">{r.axis ?? '-'}</td>
                            <td className="p-2.5 fv-mono font-black text-[#1769AA]" dir="ltr">{r.sphericalEquivalent ?? '-'}</td>
                            <td className="p-2.5 fv-mono" dir="ltr">{r.addPower ?? '-'}</td>
                            <td className="p-2.5 fv-mono">{r.distanceVa || '-'}</td>
                            {canManageRefraction && (
                              <td className="p-2.5">
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingRefractionId(r.id);
                                      setRefForm({
                                        eye: r.eye,
                                        refractionType: r.refractionType,
                                        sph: r.sph != null ? String(r.sph) : '',
                                        cyl: r.cyl != null ? String(r.cyl) : '',
                                        axis: r.axis != null ? String(r.axis) : '',
                                        addPower: r.addPower != null ? String(r.addPower) : '',
                                        prism: r.prism || '',
                                        distanceVa: r.distanceVa || '',
                                        nearVa: r.nearVa || '',
                                        pd: r.pd != null ? String(r.pd) : '',
                                        notes: r.notes || '',
                                      });
                                    }}
                                    className="p-1.5 text-[#087F8C] hover:bg-[#F5FAFC] rounded-lg"
                                    title="تعديل المقاس"
                                  >
                                    <Edit2 size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await deleteRefraction(r, actor);
                                        if (editingRefractionId === r.id) {
                                          setEditingRefractionId(null);
                                          setRefForm({
                                            eye: 'OD',
                                            refractionType: 'subjective',
                                            sph: '',
                                            cyl: '',
                                            axis: '',
                                            addPower: '',
                                            prism: '',
                                            distanceVa: '',
                                            nearVa: '',
                                            pd: '',
                                            notes: '',
                                          });
                                        }
                                        toast.success('تم حذف المقاس');
                                        await loadBundle(false);
                                      } catch (err: any) {
                                        toast.error(err?.message || 'تعذر الحذف');
                                      }
                                    }}
                                    className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                                    title="حذف المقاس"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* IOP */}
              <div className={cardClass}>
                <h3 className="text-base font-black text-[#172B3A] mb-4 flex items-center gap-2">
                  <Activity size={18} className="text-[#087F8C]" /> قياس ضغط العين (IOP — mmHg)
                </h3>
                {canManageIop && (
                  <div className="grid grid-cols-1 md:grid-cols-5 gap-3 mb-4 p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0]">
                    <select
                      value={iopForm.eye}
                      onChange={(e) => setIopForm({ ...iopForm, eye: e.target.value as EyeSideCode })}
                      className={inputClass}
                    >
                      <option value="OD">العين اليمنى (OD)</option>
                      <option value="OS">العين اليسرى (OS)</option>
                    </select>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={90}
                      value={iopForm.valueMmhg}
                      onChange={(e) => setIopForm({ ...iopForm, valueMmhg: e.target.value })}
                      placeholder="القراءة (mmHg)"
                      className={`${inputClass} fv-num`}
                    />
                    <select
                      value={iopForm.method}
                      onChange={(e) => setIopForm({ ...iopForm, method: e.target.value as IopMethod })}
                      className={inputClass}
                    >
                      {Object.entries(IOP_METHOD_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={iopForm.notes}
                      onChange={(e) => setIopForm({ ...iopForm, notes: e.target.value })}
                      placeholder="ملاحظات (اختياري)"
                      className={inputClass}
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            if (editingIopId) {
                              await updateIopMeasurement(
                                editingIopId,
                                {
                                  eye: iopForm.eye,
                                  valueMmhg: Number(iopForm.valueMmhg),
                                  method: iopForm.method,
                                  methodOther: iopForm.methodOther,
                                  notes: iopForm.notes,
                                },
                                actor,
                              );
                              toast.success('تم تعديل قياس ضغط العين');
                              setEditingIopId(null);
                            } else {
                              await saveIopMeasurement(
                                {
                                  medicalRecordId: bundle.record.id,
                                  encounterId: currentEncounter.id,
                                  patientId: patient.id,
                                  eye: iopForm.eye,
                                  valueMmhg: Number(iopForm.valueMmhg),
                                  method: iopForm.method,
                                  methodOther: iopForm.methodOther,
                                  notes: iopForm.notes,
                                },
                                actor,
                              );
                              toast.success('تم تسجيل قياس ضغط العين');
                            }
                            setIopForm({ ...iopForm, valueMmhg: '', notes: '' });
                            await loadBundle(false);
                          } catch (err: any) {
                            toast.error(err?.message || 'تعذر حفظ قياس ضغط العين');
                          }
                        }}
                        className="fv-btn-primary px-4 py-2 rounded-xl text-xs font-black flex-1"
                      >
                        {editingIopId ? 'حفظ تعديل IOP' : '+ تسجيل IOP'}
                      </button>
                      {editingIopId && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingIopId(null);
                            setIopForm({
                              eye: 'OD',
                              valueMmhg: '',
                              method: emrSettings.defaultIopMethod || 'goldmann',
                              methodOther: '',
                              notes: '',
                            });
                          }}
                          className="px-3 py-2 rounded-xl text-xs font-bold border border-[#DFEAF0] bg-white text-[#718394] hover:text-[#172B3A]"
                          title="إلغاء التعديل"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {(['OD', 'OS'] as EyeSideCode[]).map((eye) => {
                    const list = bundle.iopMeasurements.filter((i) => i.encounterId === currentEncounter.id && i.eye === eye);
                    return (
                      <div key={eye} className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0]">
                        <div className="text-xs font-black text-[#087F8C] mb-2">
                          {eye === 'OD' ? 'ضغط العين اليمنى (OD)' : 'ضغط العين اليسرى (OS)'}
                        </div>
                        {list.length === 0 ? (
                          <p className="text-xs text-[#718394]">لم يتم قياس ضغط العين في هذه الزيارة</p>
                        ) : (
                          <div className="space-y-1.5">
                            {list.map((i) => (
                              <div key={i.id} className="flex justify-between items-center gap-2 bg-white px-3 py-2 rounded-lg border border-[#DFEAF0] text-xs">
                                <div>
                                  <span className="font-black text-[#172B3A] fv-mono">{i.valueMmhg} mmHg</span>
                                  <span className="text-[#718394] mr-2">({IOP_METHOD_LABELS[i.method]})</span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-[11px] text-[#718394] fv-num">{String(i.measuredAt).slice(11, 16)}</span>
                                  {canManageIop && (
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingIopId(i.id);
                                          setIopForm({
                                            eye: i.eye,
                                            valueMmhg: String(i.valueMmhg),
                                            method: i.method,
                                            methodOther: i.methodOther || '',
                                            notes: i.notes || '',
                                          });
                                        }}
                                        className="p-1 text-[#087F8C] hover:bg-[#F5FAFC] rounded"
                                        title="تعديل قياس ضغط العين"
                                      >
                                        <Edit2 size={13} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          try {
                                            await deleteIopMeasurement(i, actor);
                                            if (editingIopId === i.id) {
                                              setEditingIopId(null);
                                              setIopForm({
                                                eye: 'OD',
                                                valueMmhg: '',
                                                method: emrSettings.defaultIopMethod || 'goldmann',
                                                methodOther: '',
                                                notes: '',
                                              });
                                            }
                                            toast.success('تم حذف قياس ضغط العين');
                                            await loadBundle(false);
                                          } catch (err: any) {
                                            toast.error(err?.message || 'تعذر الحذف');
                                          }
                                        }}
                                        className="p-1 text-red-500 hover:bg-red-50 rounded"
                                        title="حذف قياس ضغط العين"
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Ophthalmic Exam: Slit Lamp + Fundus + Additional + Custom */}
              <div className={cardClass}>
                <h3 className="text-base font-black text-[#172B3A] mb-4">الفحص الإكلينيكي للعين (Slit Lamp & Fundus OD/OS)</h3>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {(['OD', 'OS'] as EyeSideCode[]).map((eye) => {
                    const slitKey = eye === 'OD' ? 'slitLampOd' : 'slitLampOs';
                    const fundusKey = eye === 'OD' ? 'fundusOd' : 'fundusOs';
                    const slit = examDraft[slitKey];
                    const fundus = examDraft[fundusKey];
                    const setSlit = (field: keyof typeof EMPTY_SLIT_LAMP, val: string) =>
                      setExamDraft((prev) => ({
                        ...prev,
                        [slitKey]: { ...prev[slitKey], [field]: val },
                      }));
                    const setFundus = (field: keyof typeof EMPTY_FUNDUS, val: string) =>
                      setExamDraft((prev) => ({
                        ...prev,
                        [fundusKey]: { ...prev[fundusKey], [field]: val },
                      }));

                    return (
                      <div key={eye} className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] space-y-3">
                        <div className="text-sm font-black text-[#087F8C]">
                          {eye === 'OD' ? 'العين اليمنى (OD)' : 'العين اليسرى (OS)'}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <StructuredExamField
                            label="الجفون والرموش"
                            disabled={!canManageExam}
                            value={slit.lidsAndLashes || ''}
                            options={SLIT_LAMP_STRUCTURED_OPTIONS.lidsAndLashes}
                            onChange={(val) => setSlit('lidsAndLashes', val)}
                          />
                          <StructuredExamField
                            label="الملتحمة"
                            disabled={!canManageExam}
                            value={slit.conjunctiva || ''}
                            options={SLIT_LAMP_STRUCTURED_OPTIONS.conjunctiva}
                            onChange={(val) => setSlit('conjunctiva', val)}
                          />
                          <StructuredExamField
                            label="القرنية"
                            disabled={!canManageExam}
                            value={slit.cornea || ''}
                            options={SLIT_LAMP_STRUCTURED_OPTIONS.cornea}
                            onChange={(val) => setSlit('cornea', val)}
                          />
                          <StructuredExamField
                            label="الغرفة الأمامية (AC)"
                            disabled={!canManageExam}
                            value={slit.anteriorChamber || ''}
                            options={SLIT_LAMP_STRUCTURED_OPTIONS.anteriorChamber}
                            onChange={(val) => setSlit('anteriorChamber', val)}
                          />
                          <StructuredExamField
                            label="القزحية"
                            disabled={!canManageExam}
                            value={slit.iris || ''}
                            options={SLIT_LAMP_STRUCTURED_OPTIONS.iris}
                            onChange={(val) => setSlit('iris', val)}
                          />
                          <StructuredExamField
                            label="الحدقة"
                            disabled={!canManageExam}
                            value={slit.pupil || ''}
                            options={SLIT_LAMP_STRUCTURED_OPTIONS.pupil}
                            onChange={(val) => setSlit('pupil', val)}
                          />
                          <StructuredExamField
                            label="العدسة (Lens)"
                            disabled={!canManageExam}
                            value={slit.lens || ''}
                            options={SLIT_LAMP_STRUCTURED_OPTIONS.lens}
                            onChange={(val) => setSlit('lens', val)}
                            className="sm:col-span-2"
                          />
                        </div>

                        <div className="pt-2 border-t border-[#DFEAF0] text-xs font-black text-[#1769AA]">فحص قاع العين (Fundus)</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <StructuredExamField
                            label="العصب البصري"
                            disabled={!canManageExam}
                            value={fundus.opticDisc || ''}
                            options={FUNDUS_STRUCTURED_OPTIONS.opticDisc}
                            onChange={(val) => setFundus('opticDisc', val)}
                          />
                          <StructuredExamField
                            label="نسبة C/D Ratio"
                            disabled={!canManageExam}
                            value={fundus.cupDiscRatio || ''}
                            options={FUNDUS_STRUCTURED_OPTIONS.cupDiscRatio}
                            onChange={(val) => setFundus('cupDiscRatio', val)}
                          />
                          <StructuredExamField
                            label="مركز الإبصار (Macula)"
                            disabled={!canManageExam}
                            value={fundus.macula || ''}
                            options={FUNDUS_STRUCTURED_OPTIONS.macula}
                            onChange={(val) => setFundus('macula', val)}
                          />
                          <StructuredExamField
                            label="الأوعية الدموية"
                            disabled={!canManageExam}
                            value={fundus.vessels || ''}
                            options={FUNDUS_STRUCTURED_OPTIONS.vessels}
                            onChange={(val) => setFundus('vessels', val)}
                          />
                          <StructuredExamField
                            label="أطراف الشبكية"
                            disabled={!canManageExam}
                            value={fundus.periphery || ''}
                            options={FUNDUS_STRUCTURED_OPTIONS.periphery}
                            onChange={(val) => setFundus('periphery', val)}
                          />
                          <StructuredExamField
                            label="الجسم الزجاجي"
                            disabled={!canManageExam}
                            value={fundus.vitreous || ''}
                            options={FUNDUS_STRUCTURED_OPTIONS.vitreous}
                            onChange={(val) => setFundus('vitreous', val)}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Additional & Custom Fields */}
                <div className="mt-5 p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] space-y-3">
                  <div className="text-xs font-black text-[#172B3A]">فحوصات إضافية وحقول مخصصة</div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <StructuredExamField
                      label="حركة العين (EOM)"
                      disabled={!canManageExam}
                      value={examDraft.additionalExam.extraocularMovements || ''}
                      options={ADDITIONAL_EXAM_STRUCTURED_OPTIONS.extraocularMovements}
                      onChange={(val) =>
                        setExamDraft((prev) => ({
                          ...prev,
                          additionalExam: { ...prev.additionalExam, extraocularMovements: val },
                        }))
                      }
                    />
                    <StructuredExamField
                      label="اختبار الغطاء والحول (Cover Test)"
                      disabled={!canManageExam}
                      value={examDraft.additionalExam.coverTest || ''}
                      options={ADDITIONAL_EXAM_STRUCTURED_OPTIONS.coverTest}
                      onChange={(val) =>
                        setExamDraft((prev) => ({
                          ...prev,
                          additionalExam: { ...prev.additionalExam, coverTest: val },
                        }))
                      }
                    />
                    <StructuredExamField
                      label="طبقة الدمع (Tear Film / TBUT)"
                      disabled={!canManageExam}
                      value={examDraft.additionalExam.tearFilm || ''}
                      options={ADDITIONAL_EXAM_STRUCTURED_OPTIONS.tearFilm}
                      onChange={(val) =>
                        setExamDraft((prev) => ({
                          ...prev,
                          additionalExam: { ...prev.additionalExam, tearFilm: val },
                        }))
                      }
                    />
                  </div>

                  {canManageExam && (
                    <div className="flex flex-wrap gap-2 pt-2">
                      <input
                        type="text"
                        value={customExamInput.label}
                        onChange={(e) => setCustomExamInput({ ...customExamInput, label: e.target.value })}
                        placeholder="حقل فحص مخصص إضافي..."
                        className={`${inputClass} flex-1 min-w-[180px]`}
                      />
                      <select
                        value={customExamInput.eye}
                        onChange={(e) => setCustomExamInput({ ...customExamInput, eye: e.target.value as any })}
                        className="bg-white border border-[#DFEAF0] rounded-xl px-3 py-2 text-xs font-bold"
                      >
                        <option value="OU">OU</option>
                        <option value="OD">OD</option>
                        <option value="OS">OS</option>
                        <option value="general">عام</option>
                      </select>
                      <input
                        type="text"
                        value={customExamInput.value}
                        onChange={(e) => setCustomExamInput({ ...customExamInput, value: e.target.value })}
                        placeholder="النتيجة / الملاحظة..."
                        className={`${inputClass} flex-1 min-w-[180px]`}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!customExamInput.label.trim()) return;
                          setExamDraft({
                            ...examDraft,
                            customFields: [
                              ...examDraft.customFields,
                              {
                                key: `cf_${Date.now()}`,
                                label: customExamInput.label.trim(),
                                eye: customExamInput.eye,
                                value: customExamInput.value.trim(),
                              },
                            ],
                          });
                          setCustomExamInput({ label: '', eye: 'OU', value: '' });
                        }}
                        className="px-4 py-2 bg-white border border-[#DFEAF0] rounded-xl text-xs font-black text-[#087F8C]"
                      >
                        + إضافة حقل
                      </button>
                    </div>
                  )}

                  {examDraft.customFields.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {examDraft.customFields.map((cf, idx) => (
                        <div key={cf.key} className="flex items-center gap-2 bg-white p-2.5 rounded-xl border border-[#DFEAF0]">
                          <span className="text-xs font-black text-[#087F8C] shrink-0">
                            {cf.label} ({cf.eye || 'OU'}):
                          </span>
                          <input
                            type="text"
                            disabled={!canManageExam}
                            value={cf.value}
                            onChange={(e) => {
                              const next = [...examDraft.customFields];
                              next[idx] = { ...next[idx], value: e.target.value };
                              setExamDraft({ ...examDraft, customFields: next });
                            }}
                            className="flex-1 text-xs font-bold text-[#172B3A] outline-hidden"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {canManageExam && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await saveOphthalmicExamination(
                          {
                            medicalRecordId: bundle.record.id,
                            encounterId: currentEncounter.id,
                            patientId: patient.id,
                            slitLampOd: examDraft.slitLampOd,
                            slitLampOs: examDraft.slitLampOs,
                            fundusOd: examDraft.fundusOd,
                            fundusOs: examDraft.fundusOs,
                            additionalExam: examDraft.additionalExam,
                            customFields: examDraft.customFields,
                          },
                          actor,
                        );
                        toast.success('تم حفظ الفحص الإكلينيكي للعين');
                        await loadBundle(false);
                      } catch (err: any) {
                        toast.error(err?.message || 'تعذر الحفظ');
                      }
                    }}
                    className="mt-4 fv-btn-primary px-6 py-2.5 rounded-xl text-xs font-black flex items-center gap-2"
                  >
                    <Save size={15} /> حفظ الفحص الإكلينيكي
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 4: Diagnoses */}
      {activeTab === 'diagnoses' && (
        <div className={cardClass}>
          <h3 className="text-base font-black text-[#172B3A] mb-4">التشخيصات الطبية المسجلة</h3>
          {canManageDiagnoses && currentEncounter && (
            <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] space-y-3 mb-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={diagSearch}
                  onChange={(e) => setDiagSearch(e.target.value)}
                  placeholder="بحث في قاموس أمراض العيون (عربي / إنجليزي / ICD-10)..."
                  className={inputClass}
                />
                <select
                  value={diagCategoryFilter}
                  onChange={(e) => setDiagCategoryFilter(e.target.value)}
                  className={inputClass}
                >
                  <option value="">كل التصنيفات</option>
                  {Object.entries(DIAGNOSIS_CATEGORIES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <select
                  value={diagForm.catalogId}
                  onChange={(e) => setDiagForm({ ...diagForm, catalogId: e.target.value })}
                  className={inputClass}
                >
                  <option value="">اختر من القاموس أو اكتب تشخيصاً مخصصاً أدناه...</option>
                  {filteredDiagCatalog.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nameAr} — {d.nameEn} {d.icd10Code ? `[${d.icd10Code}]` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                <input
                  type="text"
                  value={diagForm.customName}
                  onChange={(e) => setDiagForm({ ...diagForm, customName: e.target.value })}
                  placeholder="أو تشخيص حر / إضافي..."
                  className={`${inputClass} md:col-span-2`}
                />
                <select
                  value={diagForm.laterality}
                  onChange={(e) => setDiagForm({ ...diagForm, laterality: e.target.value as EyeLaterality })}
                  className={inputClass}
                >
                  {Object.entries(LATERALITY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <select
                  value={diagForm.status}
                  onChange={(e) => setDiagForm({ ...diagForm, status: e.target.value as any })}
                  className={inputClass}
                >
                  <option value="confirmed">مؤكد</option>
                  <option value="suspected">مشتبه به</option>
                  <option value="resolved">تم التعافي</option>
                  <option value="ruled_out">مستبعد</option>
                </select>
                <label className="flex items-center gap-2 px-3 py-2 bg-white border border-[#DFEAF0] rounded-xl text-xs font-bold">
                  <input
                    type="checkbox"
                    checked={diagForm.isPrimary}
                    onChange={(e) => setDiagForm({ ...diagForm, isPrimary: e.target.checked })}
                  />
                  تشخيص أساسي
                </label>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={diagForm.notes}
                  onChange={(e) => setDiagForm({ ...diagForm, notes: e.target.value })}
                  placeholder="ملاحظات الطبيب على التشخيص (المرحلة / الشدة / تفاصيل)..."
                  className={`${inputClass} md:col-span-2`}
                />
                <input
                  type="text"
                  value={diagForm.customNameEn}
                  onChange={(e) => setDiagForm({ ...diagForm, customNameEn: e.target.value })}
                  placeholder="الاسم الإنجليزي للتشخيص المخصص (اختياري)..."
                  className={inputClass}
                />
                <input
                  type="text"
                  value={diagForm.icd10Code}
                  onChange={(e) => setDiagForm({ ...diagForm, icd10Code: e.target.value })}
                  placeholder="كود ICD-10 (اختياري)..."
                  className={`${inputClass} fv-mono`}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={async () => {
                    const chosen = diagnosesCatalog.find((d) => d.id === diagForm.catalogId);
                    const name = diagForm.customName.trim() || chosen?.nameAr || '';
                    if (!name) {
                      toast.error('اختر تشخيصاً من القاموس أو اكتب اسم التشخيص');
                      return;
                    }
                    try {
                      let catalogId = chosen?.id;
                      if (canManageCatalogs && diagForm.saveToCatalog && diagForm.customName.trim() && !chosen) {
                        const savedCatalog = await saveDiagnosisCatalogEntry({
                          nameAr: diagForm.customName.trim(),
                          nameEn: diagForm.customNameEn.trim() || diagForm.customName.trim(),
                          icd10Code: diagForm.icd10Code.trim() || undefined,
                          category: diagCategoryFilter || 'other',
                          isActive: true,
                        });
                        catalogId = savedCatalog.id;
                        onCatalogUpdated?.();
                      }
                      await addEncounterDiagnosis(
                        {
                          medicalRecordId: bundle.record.id,
                          encounterId: currentEncounter.id,
                          patientId: patient.id,
                          diagnosisCatalogId: catalogId,
                          diagnosisName: name,
                          diagnosisNameEn: diagForm.customNameEn.trim() || chosen?.nameEn,
                          icd10Code: diagForm.icd10Code.trim() || chosen?.icd10Code,
                          category: chosen?.category || diagCategoryFilter || undefined,
                          laterality: diagForm.laterality,
                          isPrimary: diagForm.isPrimary,
                          status: diagForm.status,
                          notes: diagForm.notes,
                        },
                        actor,
                      );
                      toast.success('تم إضافة التشخيص للزيارة');
                      setDiagForm({
                        ...diagForm,
                        catalogId: '',
                        customName: '',
                        customNameEn: '',
                        icd10Code: '',
                        notes: '',
                        saveToCatalog: false,
                      });
                      await loadBundle(false);
                    } catch (err: any) {
                      toast.error(err?.message || 'تعذر الحفظ');
                    }
                  }}
                  className="fv-btn-primary px-5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5"
                >
                  <Plus size={14} /> إضافة التشخيص للزيارة الحالية
                </button>
                {canManageCatalogs && diagForm.customName.trim() && !diagForm.catalogId && (
                  <label className="flex items-center gap-2 text-xs font-bold text-[#087F8C] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={diagForm.saveToCatalog}
                      onChange={(e) => setDiagForm({ ...diagForm, saveToCatalog: e.target.checked })}
                    />
                    حفظ التشخيص المخصص أيضاً في قاموس التشخيصات
                  </label>
                )}
              </div>
            </div>
          )}

          {(() => {
            const dq = diagRecordQuery.trim().toLowerCase();
            const matchesDiagFilter = (d: EmrEncounterDiagnosis) => {
              if (diagRecordEyeFilter !== 'all' && d.laterality !== diagRecordEyeFilter) return false;
              if (diagRecordPrimaryFilter === 'primary' && !d.isPrimary) return false;
              if (diagRecordPrimaryFilter === 'secondary' && d.isPrimary) return false;
              if (dq) {
                const hay =
                  `${d.diagnosisName} ${d.diagnosisNameEn || ''} ${d.icd10Code || ''} ${d.notes || ''} ${d.diagnosedByName || ''}`.toLowerCase();
                if (!hay.includes(dq)) return false;
              }
              return true;
            };
            const currentVisitDiagnoses = (currentEncounter
              ? bundle.diagnoses.filter((d) => d.encounterId === currentEncounter.id)
              : []
            ).filter(matchesDiagFilter);
            const previousDiagnoses = (currentEncounter
              ? bundle.diagnoses.filter((d) => d.encounterId !== currentEncounter.id)
              : bundle.diagnoses
            ).filter(matchesDiagFilter);

            const renderDiagCard = (d: EmrEncounterDiagnosis, isHistorical: boolean) => (
              <div
                key={d.id}
                className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 ${
                  isHistorical ? 'bg-white border-[#DFEAF0]' : 'bg-[#F5FAFC] border-[#DFEAF0]'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-black text-sm text-[#172B3A]">{d.diagnosisName}</span>
                    {d.diagnosisNameEn && <span className="text-xs text-[#718394]" dir="ltr">({d.diagnosisNameEn})</span>}
                    {d.icd10Code && (
                      <span className="px-2 py-0.5 rounded-md bg-white border border-[#DFEAF0] text-[10px] font-bold fv-mono">
                        {d.icd10Code}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-md bg-[#087F8C]/10 text-[#087F8C] text-[10px] font-black">
                      {LATERALITY_LABELS[d.laterality] || d.laterality}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                        d.isPrimary ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {d.isPrimary ? 'تشخيص أساسي' : 'تشخيص ثانوي'}
                    </span>
                  </div>
                  {d.notes && (
                    <div className="text-xs text-[#172B3A] mt-1 font-semibold">ملاحظات: {d.notes}</div>
                  )}
                  <div className="text-[11px] text-[#718394] mt-1">
                    سجله: {d.diagnosedByName || '-'} • {String(d.createdAt).slice(0, 10)}
                  </div>
                </div>
                {canManageDiagnoses && !isHistorical && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await removeEncounterDiagnosis(d, actor);
                        toast.success('تم إزالة التشخيص');
                        await loadBundle(false);
                      } catch (err: any) {
                        toast.error(err?.message || 'تعذر الحذف');
                      }
                    }}
                    className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                    title="حذف التشخيص"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            );

            if (bundle.diagnoses.length === 0) {
              return <p className="text-xs text-[#718394] text-center py-6">لا توجد تشخيصات مسجلة حتى الآن.</p>;
            }

            return (
              <div className="space-y-5">
                <div className="p-3 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] grid grid-cols-1 md:grid-cols-3 gap-2">
                  <div className="relative">
                    <Search size={13} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#718394]" />
                    <input
                      type="text"
                      value={diagRecordQuery}
                      onChange={(e) => setDiagRecordQuery(e.target.value)}
                      placeholder="بحث في التشخيصات المسجلة أو كود ICD-10..."
                      className={`${inputClass} pr-8 text-xs`}
                      aria-label="بحث في التشخيصات المسجلة"
                    />
                  </div>
                  <select
                    value={diagRecordEyeFilter}
                    onChange={(e) => setDiagRecordEyeFilter(e.target.value)}
                    className={`${inputClass} text-xs`}
                    aria-label="تصفية التشخيصات حسب العين"
                  >
                    <option value="all">كل العيون (OD / OS / OU)</option>
                    {Object.entries(LATERALITY_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <select
                    value={diagRecordPrimaryFilter}
                    onChange={(e) => setDiagRecordPrimaryFilter(e.target.value as 'all' | 'primary' | 'secondary')}
                    className={`${inputClass} text-xs`}
                    aria-label="تصفية التشخيصات حسب الأولوية"
                  >
                    <option value="all">أساسي وثانوي</option>
                    <option value="primary">تشخيص أساسي فقط</option>
                    <option value="secondary">تشخيص ثانوي فقط</option>
                  </select>
                </div>

                {currentEncounter && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-black text-[#087F8C]">
                      تشخيصات الزيارة الحالية ({currentVisitDiagnoses.length})
                    </h4>
                    {currentVisitDiagnoses.length === 0 ? (
                      <p className="text-xs text-[#718394] py-3">لم يتم تسجيل تشخيصات مطابقة لهذه الزيارة.</p>
                    ) : (
                      currentVisitDiagnoses.map((d) => renderDiagCard(d, false))
                    )}
                  </div>
                )}
                {previousDiagnoses.length > 0 && (
                  <div className="space-y-2.5 pt-4 border-t border-[#DFEAF0]">
                    <h4 className="text-xs font-black text-[#718394]">
                      التشخيصات السابقة في السجل الطولي ({previousDiagnoses.length})
                    </h4>
                    {previousDiagnoses.map((d) => renderDiagCard(d, true))}
                  </div>
                )}
                {currentVisitDiagnoses.length === 0 && previousDiagnoses.length === 0 && (
                  <p className="text-xs text-[#718394] text-center py-4">لا توجد تشخيصات مطابقة لمعايير التصفية.</p>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* TAB 5: Investigations & Laboratory Results */}
      {activeTab === 'investigations' && (
        <div className={cardClass}>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-black text-[#172B3A]">الفحوصات والأشعة والتحاليل المعملية</h3>
            {canPrint && (
              <button
                type="button"
                onClick={() => void handlePrint('investigations')}
                className="px-3.5 py-2 bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl text-xs font-bold text-[#087F8C] flex items-center gap-1.5"
              >
                <Printer size={14} /> طباعة طلب الفحوصات
              </button>
            )}
          </div>

          {(canManageInvestigations || canManageLabs) && currentEncounter && (
            <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] space-y-3 mb-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <select
                  value={invCategoryFilter}
                  onChange={(e) => {
                    const val = e.target.value as 'all' | InvestigationCategory;
                    setInvCategoryFilter(val);
                    if (val !== 'all') {
                      setInvReqForm((prev) => ({ ...prev, category: val }));
                    }
                  }}
                  className={inputClass}
                >
                  <option value="all">كل تصنيفات الفحوصات والتحاليل</option>
                  {Object.entries(INVESTIGATION_CATEGORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={invSearch}
                  onChange={(e) => setInvSearch(e.target.value)}
                  placeholder="بحث في قاموس الفحوصات والتحاليل..."
                  className={inputClass}
                />
                <select
                  value={invReqForm.eye}
                  onChange={(e) => setInvReqForm({ ...invReqForm, eye: e.target.value as any })}
                  className={inputClass}
                >
                  <option value="OU">كلتا العينين (OU)</option>
                  <option value="OD">العين اليمنى (OD)</option>
                  <option value="OS">العين اليسرى (OS)</option>
                  <option value="N/A">عام / تحليل معملي أو فحص جهازي</option>
                </select>
              </div>

              {/* Multi-select investigation catalog grid + inline same-place add */}
              {(() => {
                const addInlineCustomInvestigation = (rawText: string) => {
                  const clean = rawText.trim().replace(/\s+/g, ' ');
                  if (!clean) return false;
                  const targetKey = normalizeFieldTokenKey(clean);
                  const dupCatalog = selectedInvCatalogIds.some((id) => {
                    const catItem = investigationsCatalog.find((x) => x.id === id);
                    return catItem && normalizeFieldTokenKey(catItem.nameAr) === targetKey;
                  });
                  const dupCustom = selectedCustomInvestigations.some(
                    (c) => normalizeFieldTokenKey(c.name) === targetKey,
                  );
                  if (dupCatalog || dupCustom) {
                    toast.info('هذا الفحص مضاف بالفعل في القائمة المحددة');
                    return false;
                  }
                  const activeCat: InvestigationCategory =
                    invCategoryFilter !== 'all' ? invCategoryFilter : invReqForm.category;
                  setSelectedCustomInvestigations((prev) => [
                    ...prev,
                    { name: clean, category: activeCat },
                  ]);
                  return true;
                };

                const totalSelectedCount =
                  selectedInvCatalogIds.length + selectedCustomInvestigations.length;

                return (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-black text-[#087F8C]">
                        تحديد فحوصات متعددة أو إضافتها من نفس المكان ({totalSelectedCount} محدد):
                      </span>
                      {totalSelectedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedInvCatalogIds([]);
                            setSelectedCustomInvestigations([]);
                          }}
                          className="text-[11px] font-bold text-red-600 hover:underline"
                        >
                          مسح التحديد
                        </button>
                      )}
                    </div>

                    {/* Inline add investigation directly in the same selection block */}
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={customInvInlineDraft}
                        onChange={(e) => setCustomInvInlineDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (addInlineCustomInvestigation(customInvInlineDraft)) {
                              setCustomInvInlineDraft('');
                            }
                          }
                        }}
                        placeholder="أضف فحصاً أو تحليلاً إضافياً في نفس المكان دون تكرار..."
                        aria-label="إضافة فحص في نفس المكان"
                        className={`${inputClass} flex-1 min-w-[200px]`}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (addInlineCustomInvestigation(customInvInlineDraft)) {
                            setCustomInvInlineDraft('');
                          }
                        }}
                        disabled={!customInvInlineDraft.trim()}
                        className="px-3.5 py-2 bg-white border border-[#087F8C] text-[#087F8C] hover:bg-[#087F8C] hover:text-white disabled:opacity-40 rounded-xl text-xs font-black shrink-0 transition"
                      >
                        + إضافة فحص
                      </button>
                    </div>

                    {selectedCustomInvestigations.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedCustomInvestigations.map((c) => (
                          <span
                            key={c.name}
                            className="inline-flex items-center gap-1.5 bg-[#087F8C] text-white px-2.5 py-1 rounded-lg text-[11px] font-bold"
                          >
                            <span>{c.name}</span>
                            <span className="opacity-80 text-[10px]">
                              ({INVESTIGATION_CATEGORY_LABELS[c.category] || c.category})
                            </span>
                            <button
                              type="button"
                              aria-label={`حذف فحص ${c.name}`}
                              onClick={() =>
                                setSelectedCustomInvestigations((prev) =>
                                  prev.filter((item) => item.name !== c.name),
                                )
                              }
                              className="hover:text-red-200"
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 p-2.5 bg-white rounded-xl border border-[#DFEAF0]">
                      {filteredInvCatalog.length === 0 ? (
                        <div className="col-span-full text-xs text-[#718394] text-center py-3 space-y-2">
                          <div>لا توجد فحوصات مطابقة للبحث.</div>
                          {invSearch.trim() && (
                            <button
                              type="button"
                              onClick={() => {
                                if (addInlineCustomInvestigation(invSearch)) {
                                  setInvSearch('');
                                }
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1 bg-[#087F8C]/10 text-[#087F8C] rounded-lg text-xs font-black hover:bg-[#087F8C] hover:text-white transition"
                            >
                              + إضافة "{invSearch.trim()}" في نفس المكان
                            </button>
                          )}
                        </div>
                      ) : (
                        filteredInvCatalog.map((item) => {
                          const checked = selectedInvCatalogIds.includes(item.id);
                          return (
                            <label
                              key={item.id}
                              className={`flex items-start gap-2 p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                                checked ? 'bg-[#087F8C]/8 border-[#087F8C] text-[#172B3A]' : 'bg-[#F5FAFC] border-[#DFEAF0] text-[#172B3A]'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setSelectedInvCatalogIds((prev) =>
                                    e.target.checked ? [...prev, item.id] : prev.filter((id) => id !== item.id),
                                  )
                                }
                                className="mt-0.5"
                              />
                              <div className="min-w-0">
                                <div className="font-black truncate">{item.nameAr}</div>
                                <div className="text-[10px] text-[#718394] truncate">
                                  {item.nameEn} • {INVESTIGATION_CATEGORY_LABELS[item.category]}
                                </div>
                              </div>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={invReqForm.customName}
                  onChange={(e) => setInvReqForm({ ...invReqForm, customName: e.target.value })}
                  placeholder="أو اكتب اسم فحص مخصص إضافي..."
                  className={inputClass}
                />
                {invReqForm.customName.trim() && (
                  <select
                    value={invReqForm.category}
                    onChange={(e) => setInvReqForm({ ...invReqForm, category: e.target.value as InvestigationCategory })}
                    className={inputClass}
                  >
                    {Object.entries(INVESTIGATION_CATEGORY_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        تصنيف الفحص المخصص: {v}
                      </option>
                    ))}
                  </select>
                )}
                <StructuredExamField
                  label="الدواعي السريرية للفحص"
                  value={invReqForm.clinicalIndication}
                  options={INVESTIGATION_STRUCTURED_OPTIONS.clinicalIndications}
                  onChange={(val) => setInvReqForm((prev) => ({ ...prev, clinicalIndication: val }))}
                  placeholder="أضف داعي سريري في نفس الخانة..."
                />
                <StructuredExamField
                  label="ملاحظات الطبيب للطلب"
                  value={invReqForm.notes}
                  options={INVESTIGATION_STRUCTURED_OPTIONS.notes}
                  onChange={(val) => setInvReqForm((prev) => ({ ...prev, notes: val }))}
                  placeholder="أضف ملاحظة للطلب في نفس الخانة..."
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={async () => {
                    const selectedItems = investigationsCatalog.filter((i) => selectedInvCatalogIds.includes(i.id));
                    const customName = invReqForm.customName.trim();
                    if (
                      selectedItems.length === 0 &&
                      selectedCustomInvestigations.length === 0 &&
                      !customName
                    ) {
                      toast.error('يرجى تحديد فحص واحد على الأقل أو إضافة فحص مخصص');
                      return;
                    }
                    try {
                      const seenNames = new Set<string>();
                      const batchPayloads: Parameters<typeof createInvestigationRequestsBatch>[0] = [];

                      for (const chosen of selectedItems) {
                        const key = normalizeFieldTokenKey(chosen.nameAr);
                        if (seenNames.has(key)) continue;
                        seenNames.add(key);
                        batchPayloads.push({
                          medicalRecordId: bundle.record.id,
                          encounterId: currentEncounter.id,
                          patientId: patient.id,
                          catalogId: chosen.id,
                          testName: chosen.nameAr,
                          testNameEn: chosen.nameEn,
                          category: chosen.category,
                          eye:
                            chosen.category === 'laboratory' ||
                            chosen.category === 'cardiology' ||
                            chosen.category === 'preoperative' ||
                            chosen.category === 'systemic_investigations'
                              ? invReqForm.eye === 'N/A'
                                ? 'N/A'
                                : invReqForm.eye
                              : invReqForm.eye,
                          clinicalIndication: invReqForm.clinicalIndication || undefined,
                          resultUnit: chosen.defaultUnit,
                          referenceRange: chosen.defaultReferenceRange,
                          interpretationNotes: invReqForm.notes || undefined,
                        });
                      }

                      for (const customItem of selectedCustomInvestigations) {
                        const key = normalizeFieldTokenKey(customItem.name);
                        if (seenNames.has(key)) continue;
                        seenNames.add(key);
                        batchPayloads.push({
                          medicalRecordId: bundle.record.id,
                          encounterId: currentEncounter.id,
                          patientId: patient.id,
                          catalogId: undefined,
                          testName: customItem.name,
                          testNameEn: undefined,
                          category: customItem.category,
                          eye: invReqForm.eye,
                          clinicalIndication: invReqForm.clinicalIndication || undefined,
                          resultUnit: undefined,
                          referenceRange: undefined,
                          interpretationNotes: invReqForm.notes || undefined,
                        });
                      }

                      if (customName && !seenNames.has(normalizeFieldTokenKey(customName))) {
                        seenNames.add(normalizeFieldTokenKey(customName));
                        let customCatalogId: string | undefined;
                        if (canManageCatalogs && invReqForm.saveToCatalog) {
                          const savedCat = await saveInvestigationCatalogEntry({
                            nameAr: customName,
                            nameEn: customName,
                            category: invReqForm.category,
                            isActive: true,
                          });
                          customCatalogId = savedCat.id;
                          onCatalogUpdated?.();
                        }
                        batchPayloads.push({
                          medicalRecordId: bundle.record.id,
                          encounterId: currentEncounter.id,
                          patientId: patient.id,
                          catalogId: customCatalogId,
                          testName: customName,
                          testNameEn: undefined,
                          category: invReqForm.category,
                          eye: invReqForm.eye,
                          clinicalIndication: invReqForm.clinicalIndication || undefined,
                          resultUnit: undefined,
                          referenceRange: undefined,
                          interpretationNotes: invReqForm.notes || undefined,
                        });
                      }

                      if (batchPayloads.length === 1) {
                        await createInvestigationRequest(batchPayloads[0], actor);
                      } else {
                        await createInvestigationRequestsBatch(batchPayloads, actor);
                      }
                      toast.success(`تم تسجيل ${batchPayloads.length} طلب فحص بنجاح`);
                      setSelectedInvCatalogIds([]);
                      setSelectedCustomInvestigations([]);
                      setCustomInvInlineDraft('');
                      setInvReqForm({
                        ...invReqForm,
                        catalogId: '',
                        customName: '',
                        clinicalIndication: '',
                        notes: '',
                        saveToCatalog: false,
                      });
                      await loadBundle(false);
                    } catch (err: any) {
                      toast.error(err?.message || 'تعذر الحفظ');
                    }
                  }}
                  className="fv-btn-primary px-5 py-2.5 rounded-xl text-xs font-black"
                >
                  + طلب الفحوصات المحددة{' '}
                  {selectedInvCatalogIds.length +
                    selectedCustomInvestigations.length +
                    (invReqForm.customName.trim() ? 1 : 0) >
                  0
                    ? `(${
                        selectedInvCatalogIds.length +
                        selectedCustomInvestigations.length +
                        (invReqForm.customName.trim() ? 1 : 0)
                      })`
                    : ''}
                </button>
                {canManageCatalogs && invReqForm.customName.trim() && (
                  <label className="flex items-center gap-2 text-xs font-bold text-[#087F8C] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={invReqForm.saveToCatalog}
                      onChange={(e) => setInvReqForm({ ...invReqForm, saveToCatalog: e.target.checked })}
                    />
                    حفظ الفحص المخصص في قاموس الفحوصات
                  </label>
                )}
              </div>
            </div>
          )}

          {editingInvestigation && (
            <div className="p-4 bg-blue-50/60 border border-blue-200 rounded-2xl mb-5 space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-sm font-black text-[#172B3A]">تسجيل / تحديث نتيجة: {editingInvestigation.testName}</span>
                <button type="button" onClick={() => setEditingInvestigation(null)} className="text-xs font-bold text-[#718394]">
                  إغلاق
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <select
                  value={invResultForm.status}
                  onChange={(e) => setInvResultForm({ ...invResultForm, status: e.target.value as InvestigationStatus })}
                  className={inputClass}
                >
                  <option value="requested">مطلوب</option>
                  <option value="scheduled">مجدول</option>
                  <option value="completed">مكتمل النتيجة</option>
                  <option value="reviewed">تمت المراجعة والاعتماد</option>
                  <option value="cancelled">ملغي</option>
                </select>
                <input
                  type="text"
                  value={invResultForm.resultText}
                  onChange={(e) => setInvResultForm({ ...invResultForm, resultText: e.target.value })}
                  placeholder="النتيجة الفعلية"
                  className={inputClass}
                />
                <input
                  type="text"
                  value={invResultForm.resultUnit}
                  onChange={(e) => setInvResultForm({ ...invResultForm, resultUnit: e.target.value })}
                  placeholder="الوحدة (مثال: % أو µm)"
                  className={inputClass}
                />
                <input
                  type="text"
                  value={invResultForm.referenceRange}
                  onChange={(e) => setInvResultForm({ ...invResultForm, referenceRange: e.target.value })}
                  placeholder="المعدل الطبيعي"
                  className={inputClass}
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={invResultForm.clinicalIndication}
                  onChange={(e) => setInvResultForm({ ...invResultForm, clinicalIndication: e.target.value })}
                  placeholder="الدواعي السريرية..."
                  className={inputClass}
                />
                <select
                  value={invResultForm.attachmentId}
                  onChange={(e) => setInvResultForm({ ...invResultForm, attachmentId: e.target.value })}
                  className={inputClass}
                >
                  <option value="">ربط بمرفق من ملف المريض (اختياري)...</option>
                  {bundle.attachments.map((att) => (
                    <option key={att.id} value={att.id}>
                      {att.fileName} ({ATTACHMENT_CATEGORY_LABELS[att.category] || att.category})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-xs font-bold text-red-700">
                  <input
                    type="checkbox"
                    checked={invResultForm.isAbnormal}
                    onChange={(e) => setInvResultForm({ ...invResultForm, isAbnormal: e.target.checked })}
                  />
                  نتيجة غير طبيعية (Abnormal)
                </label>
                <input
                  type="text"
                  value={invResultForm.interpretationNotes}
                  onChange={(e) => setInvResultForm({ ...invResultForm, interpretationNotes: e.target.value })}
                  placeholder="ملاحظات وتفسير الطبيب على النتيجة..."
                  className={`${inputClass} flex-1`}
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await updateInvestigationResult(editingInvestigation, invResultForm, actor);
                      toast.success('تم حفظ النتيجة مع الاحتفاظ بالنتائج السابقة في السجل');
                      setEditingInvestigation(null);
                      await loadBundle(false);
                    } catch (err: any) {
                      toast.error(err?.message || 'تعذر حفظ النتيجة');
                    }
                  }}
                  className="fv-btn-primary px-5 py-2 rounded-xl text-xs font-black"
                >
                  حفظ النتيجة
                </button>
              </div>
            </div>
          )}

          {bundle.investigations.length > 0 && (
            <div className="p-3 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] grid grid-cols-1 md:grid-cols-4 gap-2 mb-3">
              <div className="relative">
                <Search size={13} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#718394]" />
                <input
                  type="text"
                  value={invRecordQuery}
                  onChange={(e) => setInvRecordQuery(e.target.value)}
                  placeholder="بحث في سجل الفحوصات والنتائج..."
                  className={`${inputClass} pr-8 text-xs`}
                  aria-label="بحث في الفحوصات المسجلة"
                />
              </div>
              <select
                value={invRecordStatusFilter}
                onChange={(e) => setInvRecordStatusFilter(e.target.value)}
                className={`${inputClass} text-xs`}
                aria-label="تصفية الفحوصات حسب الحالة"
              >
                <option value="all">كل حالات الفحص</option>
                {Object.entries(INVESTIGATION_STATUS_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <select
                value={invRecordEyeFilter}
                onChange={(e) => setInvRecordEyeFilter(e.target.value)}
                className={`${inputClass} text-xs`}
                aria-label="تصفية الفحوصات حسب العين"
              >
                <option value="all">كل العيون</option>
                {Object.entries(LATERALITY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-[#DFEAF0] text-xs font-bold text-[#172B3A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={invRecordAbnormalOnly}
                  onChange={(e) => setInvRecordAbnormalOnly(e.target.checked)}
                />
                نتائج غير طبيعية فقط
              </label>
            </div>
          )}

          <div className="space-y-3">
            {bundle.investigations.length === 0 ? (
              <p className="text-xs text-[#718394] text-center py-6">لا توجد فحوصات أو تحاليل مسجلة لهذا المريض بعد.</p>
            ) : (() => {
              const iq = invRecordQuery.trim().toLowerCase();
              const filteredInvestigations = bundle.investigations.filter((inv) => {
                if (invRecordStatusFilter !== 'all' && inv.status !== invRecordStatusFilter) return false;
                if (invRecordEyeFilter !== 'all' && inv.eye !== invRecordEyeFilter) return false;
                if (invRecordAbnormalOnly && !inv.isAbnormal) return false;
                if (iq) {
                  const hay =
                    `${inv.testName} ${inv.clinicalIndication || ''} ${inv.resultText || ''} ${inv.interpretationNotes || ''}`.toLowerCase();
                  if (!hay.includes(iq)) return false;
                }
                return true;
              });
              if (filteredInvestigations.length === 0) {
                return <p className="text-xs text-[#718394] text-center py-6">لا توجد فحوصات مطابقة لمعايير التصفية.</p>;
              }
              return filteredInvestigations.map((inv) => {
                const linkedAtt = inv.attachmentId ? bundle.attachments.find((a) => a.id === inv.attachmentId) : undefined;
                return (
                  <div key={inv.id} className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] flex flex-wrap justify-between items-start gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-sm text-[#172B3A]">{inv.testName}</span>
                        <span className="px-2 py-0.5 rounded-md bg-white border border-[#DFEAF0] text-[10px] font-bold text-[#718394]">
                          {INVESTIGATION_CATEGORY_LABELS[inv.category] || inv.category}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-white border border-[#DFEAF0] text-[10px] font-bold">
                          {LATERALITY_LABELS[inv.eye] || inv.eye}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                            inv.status === 'reviewed'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : inv.status === 'completed'
                                ? 'bg-blue-50 text-blue-700'
                                : inv.status === 'cancelled'
                                  ? 'bg-red-50 text-red-700'
                                  : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {INVESTIGATION_STATUS_LABELS[inv.status] || inv.status}
                        </span>
                        {inv.isAbnormal && (
                          <span className="px-2 py-0.5 rounded-md bg-red-50 text-red-700 border border-red-200 text-[10px] font-black">
                            غير طبيعي
                          </span>
                        )}
                      </div>
                      {inv.clinicalIndication && (
                        <div className="text-xs text-[#172B3A] font-semibold">الداعي السريري: {inv.clinicalIndication}</div>
                      )}
                      {inv.resultText && (
                        <div className="text-xs font-bold text-[#1769AA]">
                          النتيجة: {inv.resultText} {inv.resultUnit || ''} {inv.referenceRange ? `(الطبيعي: ${inv.referenceRange})` : ''}
                        </div>
                      )}
                      {inv.interpretationNotes && (
                        <div className="text-[11px] text-[#718394]">ملاحظات الطبيب: {inv.interpretationNotes}</div>
                      )}
                      {inv.reviewedByName && (
                        <div className="text-[11px] text-emerald-700 font-bold">
                          راجعه: {inv.reviewedByName} {inv.reviewedAt ? `(${String(inv.reviewedAt).slice(0, 10)})` : ''}
                        </div>
                      )}
                      {linkedAtt && (
                        <button
                          type="button"
                          disabled={openingAttachmentId === linkedAtt.id}
                          onClick={() => void openAttachmentPreview(linkedAtt)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#087F8C] hover:underline disabled:opacity-50"
                        >
                          <Paperclip size={12} />{' '}
                          {openingAttachmentId === linkedAtt.id
                            ? 'جاري فتح المرفق...'
                            : `عرض المرفق المرتبط: ${linkedAtt.fileName}`}
                        </button>
                      )}
                      {inv.previousResults.length > 0 && (
                        <div className="text-[11px] text-[#718394]">
                          نتائج سابقة محفوظة ({inv.previousResults.length}): {inv.previousResults.map((pr) => pr.resultText).join(' | ')}
                        </div>
                      )}
                    </div>
                    {(canManageInvestigations || canManageLabs) && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingInvestigation(inv);
                          setInvResultForm({
                            status: inv.status === 'requested' ? 'completed' : inv.status,
                            clinicalIndication: inv.clinicalIndication || '',
                            resultText: inv.resultText || '',
                            resultUnit: inv.resultUnit || '',
                            referenceRange: inv.referenceRange || '',
                            isAbnormal: Boolean(inv.isAbnormal),
                            interpretationNotes: inv.interpretationNotes || '',
                            attachmentId: inv.attachmentId || '',
                          });
                        }}
                        className="px-3 py-1.5 bg-white border border-[#DFEAF0] rounded-lg text-xs font-bold text-[#087F8C]"
                      >
                        إدخال / مراجعة النتيجة
                      </button>
                    )}
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}

      {/* TAB 6: Prescriptions & Procedures */}
      {activeTab === 'prescriptions' && (
        <div className="space-y-6">
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
                <Pill size={18} className="text-[#087F8C]" /> الروشتة الطبية والعلاج الدوائي (بمراجعة واعتماد الطبيب)
              </h3>
              {canManageRx && currentEncounter && (
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const tpl = effectiveRxTemplates.find((t) => t.id === e.target.value);
                    e.target.value = '';
                    if (!tpl) return;
                    const mappedItems: EmrPrescriptionItem[] = tpl.items.map((ti) => {
                      const med = ti.medicationCatalogId
                        ? medicationsCatalog.find((m) => m.id === ti.medicationCatalogId)
                        : undefined;
                      const conflicts = checkMedicationAllergyConflicts(
                        {
                          medicationName: ti.medicationName,
                          genericName: ti.genericName || med?.genericName,
                          allergyKeywords: med?.allergyKeywords,
                        },
                        bundle.history,
                      );
                      return {
                        medicationCatalogId: ti.medicationCatalogId,
                        medicationName: ti.medicationName,
                        genericName: ti.genericName || med?.genericName,
                        concentration: ti.concentration,
                        dosageForm: ti.dosageForm || med?.dosageForm,
                        eyeRoute: ti.eyeRoute || med?.defaultRoute || 'OU',
                        dosage: ti.dosage || '',
                        frequency: ti.frequency || '',
                        duration: ti.duration || '',
                        quantity: ti.quantity,
                        taperingSchedule: ti.taperingSchedule,
                        instructions: ti.instructions,
                        physicianNotes: ti.physicianNotes,
                        allergyAlert: conflicts.length > 0,
                        allergyMatchText: conflicts.join(' | '),
                      };
                    });
                    setRxDraftItems((prev) => [...prev, ...mappedItems]);
                    setRxDoctorReviewed(false);
                    if (tpl.defaultNotes && !rxNotes) setRxNotes(tpl.defaultNotes);
                    toast.info('تم إدراج عناصر القالب في المسودة — يرجى إدخال الجرعة والمراجعة قبل الاعتماد');
                  }}
                  className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl px-3 py-2 text-xs font-bold text-[#087F8C]"
                >
                  <option value="">تطبيق قالب روشتة جاهز...</option>
                  {effectiveRxTemplates
                    .filter((t) => t.isActive)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} ({t.items.length} أصناف)
                      </option>
                    ))}
                </select>
              )}
            </div>

            {canManageRx && (currentEncounter || editingRx) && (
              <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] space-y-4 mb-6">
                {editingRx && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between text-xs font-black text-amber-800">
                    <span>
                      {editingRx.status === 'draft'
                        ? `وضع تعديل مسودة الروشتة: ${editingRx.prescriptionNumber}`
                        : `وضع تعديل الروشتة (${editingRx.status === 'cancelled' ? 'ملغاة' : 'معتمدة'}): ${editingRx.prescriptionNumber}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRx(null);
                        setRxDraftItems([]);
                        setRxNotes('');
                        setRxDoctorReviewed(false);
                        setEditingRxItemIdx(null);
                        setRxItemInput(createEmptyRxItemInput());
                      }}
                      className="text-red-600 hover:underline"
                    >
                      إلغاء وضع التعديل
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <select
                    value={medCategoryFilter}
                    onChange={(e) => setMedCategoryFilter(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">كل تصنيفات الأدوية</option>
                    {Object.entries(MEDICATION_CATEGORIES).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={medSearch}
                    onChange={(e) => setMedSearch(e.target.value)}
                    placeholder="بحث في قاموس الأدوية (عربي / إنجليزي / علمي)..."
                    className={inputClass}
                  />
                  <select
                    value={rxItemInput.catalogId}
                    onChange={(e) => {
                      const med = medicationsCatalog.find((m) => m.id === e.target.value);
                      setRxItemInput((prev) => ({
                        ...prev,
                        catalogId: e.target.value,
                        customName: med
                          ? editingRxItemIdx !== null
                            ? med.nameAr
                            : addCustomFieldValue(prev.customName, med.nameAr).nextValue
                          : prev.customName,
                        genericName: med?.genericName || '',
                        dosageForm: med?.dosageForm || 'قطرة عين',
                        eyeRoute: med?.defaultRoute || 'OU',
                      }));
                    }}
                    className={`${inputClass} md:col-span-2`}
                  >
                    <option value="">اختر دواء من القاموس أو أدخل اسماً مخصصاً...</option>
                    {filteredMedCatalog.map((m) => (
                      <option key={m.id} value={m.id}>
                        [{MEDICATION_CATEGORIES[m.category] || m.category}] {m.nameAr} ({m.genericName})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <StructuredExamField
                    label="اسم الدواء (اختيار / بحث / إضافة مخصصة)"
                    selectionMode={editingRxItemIdx !== null ? 'single' : 'multiple'}
                    value={rxItemInput.customName}
                    options={PRESCRIPTION_STRUCTURED_OPTIONS.medicationNames}
                    onChange={(val) =>
                      setRxItemInput((prev) => ({ ...prev, customName: val }))
                    }
                    placeholder="أو اكتب اسم دواء مخصص في نفس الخانة..."
                  />
                  <StructuredExamField
                    label="التركيز"
                    selectionMode="single"
                    value={rxItemInput.concentration}
                    options={PRESCRIPTION_STRUCTURED_OPTIONS.concentrations}
                    onChange={(val) =>
                      setRxItemInput((prev) => ({ ...prev, concentration: val }))
                    }
                    placeholder="أضف تركيزاً مخصصاً (مثال: 0.5%)..."
                  />
                  <StructuredExamField
                    label="الشكل الصيدلي"
                    selectionMode="single"
                    value={rxItemInput.dosageForm}
                    options={PRESCRIPTION_STRUCTURED_OPTIONS.dosageForms}
                    onChange={(val) =>
                      setRxItemInput((prev) => ({ ...prev, dosageForm: val }))
                    }
                    placeholder="أضف شكلاً صيدلياً في نفس الخانة..."
                  />
                  <StructuredExamField
                    label="الكمية"
                    selectionMode="single"
                    value={rxItemInput.quantity}
                    options={PRESCRIPTION_STRUCTURED_OPTIONS.quantities}
                    onChange={(val) =>
                      setRxItemInput((prev) => ({ ...prev, quantity: val }))
                    }
                    placeholder="أضف كمية مخصصة في نفس الخانة..."
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <StructuredExamField
                    label="الجرعة"
                    selectionMode="single"
                    value={rxItemInput.dosage}
                    options={PRESCRIPTION_STRUCTURED_OPTIONS.dosages}
                    onChange={(val) =>
                      setRxItemInput((prev) => ({ ...prev, dosage: val }))
                    }
                    placeholder="أضف جرعة مخصصة (مثال: نقطة واحدة)..."
                  />
                  <StructuredExamField
                    label="التكرار"
                    selectionMode="single"
                    value={rxItemInput.frequency}
                    options={PRESCRIPTION_STRUCTURED_OPTIONS.frequencies}
                    onChange={(val) =>
                      setRxItemInput((prev) => ({ ...prev, frequency: val }))
                    }
                    placeholder="أضف تكراراً مخصصاً (مثال: 3 مرات/يوم)..."
                  />
                  <StructuredExamField
                    label="المدة"
                    selectionMode="single"
                    value={rxItemInput.duration}
                    options={PRESCRIPTION_STRUCTURED_OPTIONS.durations}
                    onChange={(val) =>
                      setRxItemInput((prev) => ({ ...prev, duration: val }))
                    }
                    placeholder="أضف مدة مخصصة (مثال: 7 أيام)..."
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-[#718394] block mb-1">العين / المسار</label>
                    <select
                      value={rxItemInput.eyeRoute}
                      onChange={(e) => setRxItemInput({ ...rxItemInput, eyeRoute: e.target.value as any })}
                      className={inputClass}
                    >
                      {Object.entries(ROUTE_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[#718394] block mb-1">تاريخ البدء</label>
                    <input
                      type="date"
                      value={rxItemInput.startDate}
                      onChange={(e) => setRxItemInput({ ...rxItemInput, startDate: e.target.value })}
                      className={`${inputClass} fv-num`}
                      title="تاريخ البدء"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[#718394] block mb-1">تاريخ الانتهاء</label>
                    <input
                      type="date"
                      value={rxItemInput.endDate}
                      onChange={(e) => setRxItemInput({ ...rxItemInput, endDate: e.target.value })}
                      className={`${inputClass} fv-num`}
                      title="تاريخ الانتهاء"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <StructuredExamField
                    label="جدول التدرج (Tapering)"
                    value={rxItemInput.taperingSchedule}
                    options={PRESCRIPTION_STRUCTURED_OPTIONS.taperingSchedules}
                    onChange={(val) =>
                      setRxItemInput((prev) => ({ ...prev, taperingSchedule: val }))
                    }
                    placeholder="أضف جدول تدرج في نفس الخانة..."
                  />
                  <StructuredExamField
                    label="تعليمات الاستخدام للمريض"
                    value={rxItemInput.instructions}
                    options={PRESCRIPTION_STRUCTURED_OPTIONS.instructions}
                    onChange={(val) =>
                      setRxItemInput((prev) => ({ ...prev, instructions: val }))
                    }
                    placeholder="أضف تعليمات للمريض في نفس الخانة..."
                  />
                  <StructuredExamField
                    label="ملاحظات الطبيب على الصنف"
                    value={rxItemInput.physicianNotes}
                    options={PRESCRIPTION_STRUCTURED_OPTIONS.physicianNotes}
                    onChange={(val) =>
                      setRxItemInput((prev) => ({ ...prev, physicianNotes: val }))
                    }
                    placeholder="أضف ملاحظة للطبيب في نفس الخانة..."
                  />
                </div>

                <div className="flex justify-end">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const builtItems = buildPendingRxItemsFromInput();
                        if (builtItems.length === 0) {
                          toast.error('يرجى اختيار الدواء أو إدخال اسمه');
                          return;
                        }
                        if (editingRxItemIdx !== null) {
                          const updated = [...rxDraftItems];
                          updated[editingRxItemIdx] = builtItems[0];
                          setRxDraftItems(updated);
                          setEditingRxItemIdx(null);
                        } else {
                          setRxDraftItems([...rxDraftItems, ...builtItems]);
                        }
                        if (editingRx?.status !== 'issued') {
                          setRxDoctorReviewed(false);
                        }
                        setRxItemInput(createEmptyRxItemInput());
                      }}
                      className="flex-1 px-4 py-2.5 bg-white border border-[#087F8C] text-[#087F8C] rounded-xl text-xs font-black hover:bg-[#087F8C]/10"
                    >
                      {editingRxItemIdx !== null ? 'تحديث الدواء في المسودة' : '+ إدراج في مسودة الروشتة'}
                    </button>
                    {editingRxItemIdx !== null && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRxItemIdx(null);
                          setRxItemInput(createEmptyRxItemInput());
                        }}
                        className="px-3 py-2.5 bg-white border border-[#DFEAF0] rounded-xl text-xs font-bold text-[#718394]"
                      >
                        إلغاء
                      </button>
                    )}
                  </div>
                </div>

                {activeRxItemAllergyConflicts.length > 0 && (
                  <div className="p-3.5 bg-red-50 border border-red-300 rounded-xl text-xs font-bold text-red-800 space-y-1">
                    <div className="font-black flex items-center gap-1.5">
                      <AlertTriangle size={15} /> تحذير تعارض حساسية دوائية:
                    </div>
                    {activeRxItemAllergyConflicts.map((w, idx) => (
                      <div key={idx}>{w}</div>
                    ))}
                  </div>
                )}

                {effectiveDraftRxItems.length > 0 && (
                  <div className="space-y-2.5 bg-white p-3.5 rounded-xl border border-[#DFEAF0]">
                    <div className="text-[11px] font-black text-[#087F8C]">
                      الأصناف المحددة في الروشتة ({effectiveDraftRxItems.length}):
                    </div>
                    {effectiveDraftRxItems.map((it, idx) => {
                      const isSavedInDraft = idx < rxDraftItems.length;
                      return (
                        <div key={idx} className="flex items-start justify-between gap-2 text-xs border-b border-[#DFEAF0] pb-2 last:border-0 last:pb-0">
                          <div>
                            <span className="font-black text-[#172B3A]">
                              {it.medicationName}
                              {it.concentration ? ` (${it.concentration})` : ''}
                            </span>
                            {it.genericName && (
                              <span className="text-[11px] text-[#718394] mr-1.5">({it.genericName})</span>
                            )}
                            {!isSavedInDraft && (
                              <span className="mr-1.5 px-1.5 py-0.5 rounded-sm bg-[#E8F7F9] text-[#087F8C] text-[10px] font-black">
                                محدد حالياً
                              </span>
                            )}
                            <span className="text-[#718394]">
                              {' '}
                              {it.dosageForm ? `• ${it.dosageForm}` : ''}
                              {' '}• {ROUTE_LABELS[it.eyeRoute]}
                              {it.dosage ? ` • ${it.dosage}` : ''}
                              {it.frequency ? ` • ${it.frequency}` : ''}
                              {it.duration ? ` • ${it.duration}` : ''}
                              {it.quantity ? ` • الكمية: ${it.quantity}` : ''}
                              {it.startDate || it.endDate ? ` • (${it.startDate || '-'} ← ${it.endDate || '-'})` : ''}
                            </span>
                            {it.taperingSchedule && <div className="text-[11px] text-[#087F8C] mt-0.5">التدرج: {it.taperingSchedule}</div>}
                            {it.instructions && <div className="text-[11px] text-[#718394]">تعليمات: {it.instructions}</div>}
                            {it.physicianNotes && <div className="text-[11px] text-[#1769AA]">ملاحظة الطبيب: {it.physicianNotes}</div>}
                            {it.allergyAlert && <span className="inline-block mt-1 px-2 py-0.5 rounded-md bg-red-100 text-red-700 font-black">تحذير حساسية</span>}
                          </div>
                          {isSavedInDraft ? (
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingRxItemIdx(idx);
                                  setRxItemInput({
                                    catalogId: it.medicationCatalogId || '',
                                    customName: it.medicationName,
                                    genericName: it.genericName || '',
                                    concentration: it.concentration || '',
                                    dosageForm: it.dosageForm || 'قطرة عين',
                                    eyeRoute: it.eyeRoute,
                                    dosage: it.dosage || '',
                                    frequency: it.frequency || '',
                                    duration: it.duration || '',
                                    quantity: it.quantity || '',
                                    startDate: it.startDate || '',
                                    endDate: it.endDate || '',
                                    taperingSchedule: it.taperingSchedule || '',
                                    instructions: it.instructions || '',
                                    physicianNotes: it.physicianNotes || '',
                                  });
                                }}
                                className="text-[#087F8C] font-bold"
                              >
                                تعديل
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRxDraftItems(rxDraftItems.filter((_, i) => i !== idx));
                                  if (editingRxItemIdx === idx) setEditingRxItemIdx(null);
                                }}
                                className="text-red-500 font-bold"
                              >
                                حذف
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                const remainingNames = parseFieldValues(rxItemInput.customName).filter(
                                  (name) => normalizeFieldTokenKey(name) !== normalizeFieldTokenKey(it.medicationName),
                                );
                                setRxItemInput((prev) => ({
                                  ...prev,
                                  catalogId: remainingNames.length === 0 ? '' : prev.catalogId,
                                  customName: remainingNames.join(' • '),
                                }));
                              }}
                              className="text-red-500 font-bold shrink-0"
                            >
                              حذف
                            </button>
                          )}
                        </div>
                      );
                    })}
                    <StructuredExamField
                      label="ملاحظات عامة للروشتة"
                      value={rxNotes}
                      options={PRESCRIPTION_STRUCTURED_OPTIONS.rxNotes}
                      onChange={setRxNotes}
                      placeholder="أضف ملاحظة عامة للروشتة في نفس الخانة..."
                    />
                    <label className="flex items-center gap-2 text-xs font-black text-[#172B3A] pt-1">
                      <input
                        type="checkbox"
                        checked={rxDoctorReviewed}
                        onChange={(e) => setRxDoctorReviewed(e.target.checked)}
                      />
                      أقر بمراجعة الطبيب لخطة العلاج والجرعات وتنبيهات الحساسية قبل إصدار الروشتة النهائية
                    </label>
                    <div className="flex flex-wrap gap-2.5 pt-1">
                      {(!editingRx || editingRx.status === 'draft') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const itemsToSave = effectiveDraftRxItems;
                              if (editingRx) {
                                await updatePrescription(
                                  editingRx,
                                  {
                                    doctorName: currentEncounter?.doctorName || editingRx.doctorName || actor.name,
                                    doctorReviewed: false,
                                    status: 'draft',
                                    allergyWarningsAcknowledged: activeRxItemAllergyConflicts,
                                    notes: rxNotes,
                                    items: itemsToSave,
                                  },
                                  actor,
                                );
                                toast.success('تم تحديث مسودة الروشتة');
                              } else {
                                if (!currentEncounter) return;
                                await saveDraftPrescription(
                                  {
                                    medicalRecordId: bundle.record.id,
                                    encounterId: currentEncounter.id,
                                    patientId: patient.id,
                                    doctorName: currentEncounter.doctorName || actor.name,
                                    allergyWarningsAcknowledged: activeRxItemAllergyConflicts,
                                    notes: rxNotes,
                                    items: itemsToSave,
                                  },
                                  actor,
                                );
                                toast.success('تم حفظ الروشتة كمسودة قابلة للتعديل');
                              }
                              setEditingRx(null);
                              setRxDraftItems([]);
                              setRxNotes('');
                              setRxDoctorReviewed(false);
                              setEditingRxItemIdx(null);
                              setRxItemInput(createEmptyRxItemInput());
                              await loadBundle(false);
                            } catch (err: any) {
                              toast.error(err?.message || 'تعذر حفظ مسودة الروشتة');
                            }
                          }}
                          className="px-4 py-2.5 bg-[#F5FAFC] border border-[#087F8C] text-[#087F8C] rounded-xl text-xs font-black"
                        >
                          <Save size={13} className="inline ml-1" /> {editingRx ? 'تحديث المسودة' : 'حفظ كمسودة'}
                        </button>
                      )}
                      {editingRx && editingRx.status !== 'draft' ? (
                        <button
                          type="button"
                          onClick={async () => {
                            const itemsToSave = effectiveDraftRxItems;
                            if (editingRx.status === 'issued') {
                              if (!rxDoctorReviewed) {
                                toast.error('يرجى التأشير على إقرار مراجعة الطبيب قبل حفظ الروشتة المعتمدة');
                                return;
                              }
                              for (const item of itemsToSave) {
                                if (!item.dosage.trim() || !item.frequency.trim() || !item.duration.trim()) {
                                  toast.error(`يرجى استكمال الجرعة والتكرار والمدة للدواء "${item.medicationName}" قبل الحفظ`);
                                  return;
                                }
                              }
                            }
                            try {
                              await updatePrescription(
                                editingRx,
                                {
                                  doctorName: currentEncounter?.doctorName || editingRx.doctorName || actor.name,
                                  doctorReviewed: rxDoctorReviewed,
                                  status: editingRx.status,
                                  allergyWarningsAcknowledged: activeRxItemAllergyConflicts,
                                  notes: rxNotes,
                                  items: itemsToSave,
                                },
                                actor,
                              );
                              toast.success('تم حفظ تعديل الروشتة الطبية');
                              setEditingRx(null);
                              setRxDraftItems([]);
                              setRxNotes('');
                              setRxDoctorReviewed(false);
                              setEditingRxItemIdx(null);
                              setRxItemInput(createEmptyRxItemInput());
                              await loadBundle(false);
                            } catch (err: any) {
                              toast.error(err?.message || 'تعذر تعديل الروشتة');
                            }
                          }}
                          className="fv-btn-primary px-5 py-2.5 rounded-xl text-xs font-black"
                        >
                          <Save size={13} className="inline ml-1" /> حفظ تعديل الروشتة
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={async () => {
                            const itemsToIssue = effectiveDraftRxItems;
                            if (!rxDoctorReviewed) {
                              toast.error('يرجى التأشير على إقرار مراجعة الطبيب قبل إصدار الروشتة النهائية');
                              return;
                            }
                            for (const item of itemsToIssue) {
                              if (!item.dosage.trim() || !item.frequency.trim() || !item.duration.trim()) {
                                toast.error(`يرجى استكمال الجرعة والتكرار والمدة للدواء "${item.medicationName}" قبل الاعتماد`);
                                return;
                              }
                            }
                            try {
                              if (editingRx) {
                                await updatePrescription(
                                  editingRx,
                                  {
                                    doctorName: currentEncounter?.doctorName || editingRx.doctorName || actor.name,
                                    doctorReviewed: true,
                                    status: 'issued',
                                    allergyWarningsAcknowledged: activeRxItemAllergyConflicts,
                                    notes: rxNotes,
                                    items: itemsToIssue,
                                  },
                                  actor,
                                );
                              } else {
                                if (!currentEncounter) return;
                                await issuePrescription(
                                  {
                                    medicalRecordId: bundle.record.id,
                                    encounterId: currentEncounter.id,
                                    patientId: patient.id,
                                    doctorName: currentEncounter.doctorName || actor.name,
                                    doctorReviewed: rxDoctorReviewed,
                                    allergyWarningsAcknowledged: activeRxItemAllergyConflicts,
                                    notes: rxNotes,
                                    items: itemsToIssue,
                                  },
                                  actor,
                                );
                              }
                              toast.success('تم اعتماد وإصدار الروشتة الطبية');
                              setEditingRx(null);
                              setRxDraftItems([]);
                              setRxNotes('');
                              setRxDoctorReviewed(false);
                              setEditingRxItemIdx(null);
                              setRxItemInput(createEmptyRxItemInput());
                              await loadBundle(false);
                            } catch (err: any) {
                              toast.error(err?.message || 'تعذر إصدار الروشتة');
                            }
                          }}
                          className="fv-btn-primary px-5 py-2.5 rounded-xl text-xs font-black"
                        >
                          اعتماد وإصدار الروشتة النهائية
                        </button>
                      )}
                      {canPrintRx && (
                        <button
                          type="button"
                          onClick={() => {
                            const previewRx: EmrPrescription = {
                              id: editingRx?.id || 'draft-preview',
                              medicalRecordId: bundle.record.id,
                              encounterId: editingRx?.encounterId || currentEncounter?.id || '',
                              patientId: patient.id,
                              prescriptionNumber: editingRx?.prescriptionNumber || 'DRAFT-PREVIEW',
                              doctorName: currentEncounter?.doctorName || editingRx?.doctorName || actor.name,
                              doctorReviewed: rxDoctorReviewed,
                              allergyWarningsAcknowledged: activeRxItemAllergyConflicts,
                              status: editingRx?.status || 'draft',
                              notes: rxNotes.trim() || undefined,
                              issuedAt: editingRx?.issuedAt || new Date().toISOString(),
                              createdAt: editingRx?.createdAt || new Date().toISOString(),
                              items: effectiveDraftRxItems,
                            };
                            void handlePrint('prescription', 0, previewRx);
                          }}
                          className="px-4 py-2.5 bg-white border border-[#DFEAF0] text-[#087F8C] rounded-xl text-xs font-black flex items-center gap-1.5"
                        >
                          <Printer size={13} /> طباعة الروشتة
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {bundle.prescriptions.length > 0 && (
              <div className="p-3 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] grid grid-cols-1 md:grid-cols-2 gap-2">
                <div className="relative">
                  <Search size={13} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#718394]" />
                  <input
                    type="text"
                    value={rxRecordQuery}
                    onChange={(e) => setRxRecordQuery(e.target.value)}
                    placeholder="بحث في سجل الروشتات: رقم الروشتة، الدواء، أو الطبيب..."
                    className={`${inputClass} pr-8 text-xs`}
                    aria-label="بحث في الروشتات المسجلة"
                  />
                </div>
                <select
                  value={rxRecordStatusFilter}
                  onChange={(e) => setRxRecordStatusFilter(e.target.value)}
                  className={`${inputClass} text-xs`}
                  aria-label="تصفية الروشتات حسب الحالة"
                >
                  <option value="all">كل حالات الروشتة</option>
                  <option value="issued">مصدرة ومعتمدة</option>
                  <option value="draft">مسودة غير مصدرة</option>
                  <option value="cancelled">ملغاة</option>
                </select>
              </div>
            )}

            <div className="space-y-3">
              {bundle.prescriptions
                .map((rx, originalIdx) => ({ rx, originalIdx }))
                .filter(({ rx }) => {
                  if (rxRecordStatusFilter !== 'all' && rx.status !== rxRecordStatusFilter) return false;
                  const rq = rxRecordQuery.trim().toLowerCase();
                  if (rq) {
                    const hay =
                      `${rx.prescriptionNumber} ${rx.doctorName || ''} ${rx.notes || ''} ${rx.items.map((it) => `${it.medicationName} ${it.genericName || ''}`).join(' ')}`.toLowerCase();
                    if (!hay.includes(rq)) return false;
                  }
                  return true;
                })
                .map(({ rx, originalIdx: idx }) => (
                <div key={rx.id} className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-black text-sm text-[#172B3A] fv-mono">
                        {rx.prescriptionNumber} • {rx.doctorName || '-'} ({String(rx.issuedAt).slice(0, 10)})
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                          rx.status === 'draft'
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : rx.status === 'cancelled'
                              ? 'bg-red-50 text-red-700'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {rx.status === 'draft' ? 'مسودة غير مصدرة' : rx.status === 'cancelled' ? 'ملغاة' : 'مصدرة ومعتمدة'}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-[#DFEAF0] text-[10px] font-black text-[#087F8C] fv-num">
                        {rx.items.length} أصناف
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {canManageRx && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRx(rx);
                              setRxDraftItems(rx.items.map((it) => ({ ...it })));
                              setRxNotes(rx.notes || '');
                              setRxDoctorReviewed(rx.status === 'issued' ? Boolean(rx.doctorReviewed) : false);
                              setEditingRxItemIdx(null);
                              setRxItemInput(createEmptyRxItemInput());
                              setConfirmDeleteRxId(null);
                            }}
                            className="px-2.5 py-1.5 bg-white border border-amber-300 rounded-lg text-xs font-bold text-amber-800"
                          >
                            {rx.status === 'draft' ? 'تعديل / اعتماد المسودة' : 'تعديل الروشتة'}
                          </button>
                          {confirmDeleteRxId === rx.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await deletePrescription(rx, actor);
                                    toast.success(rx.status === 'draft' ? 'تم حذف مسودة الروشتة' : 'تم حذف الروشتة بنجاح');
                                    setConfirmDeleteRxId(null);
                                    if (editingRx?.id === rx.id) {
                                      setEditingRx(null);
                                      setRxDraftItems([]);
                                      setRxNotes('');
                                      setRxDoctorReviewed(false);
                                      setEditingRxItemIdx(null);
                                    }
                                    await loadBundle(false);
                                  } catch (err: any) {
                                    toast.error(err?.message || 'تعذر حذف الروشتة');
                                  }
                                }}
                                className="px-2.5 py-1.5 bg-red-600 text-white rounded-lg text-xs font-black"
                              >
                                تأكيد الحذف
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteRxId(null)}
                                className="px-2 py-1.5 bg-white border border-[#DFEAF0] rounded-lg text-xs font-bold text-[#718394]"
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteRxId(rx.id)}
                              className="px-2.5 py-1.5 bg-white border border-red-200 rounded-lg text-xs font-bold text-red-600"
                            >
                              {rx.status === 'draft' ? 'حذف المسودة' : 'حذف الروشتة'}
                            </button>
                          )}
                        </>
                      )}
                      {canManageRx && currentEncounter && (
                        <button
                          type="button"
                          onClick={() => {
                            const cloned = rx.items.map((it) => {
                              const med = it.medicationCatalogId
                                ? medicationsCatalog.find((m) => m.id === it.medicationCatalogId)
                                : undefined;
                              const conflicts = checkMedicationAllergyConflicts(
                                {
                                  medicationName: it.medicationName,
                                  genericName: it.genericName || med?.genericName,
                                  allergyKeywords: med?.allergyKeywords,
                                },
                                bundle.history,
                              );
                              return {
                                ...it,
                                id: undefined,
                                allergyAlert: conflicts.length > 0,
                                allergyMatchText: conflicts.join(' | '),
                              };
                            });
                            setEditingRx(null);
                            setRxDraftItems(cloned);
                            setRxNotes(rx.notes || '');
                            setRxDoctorReviewed(false);
                            toast.info('تم نسخ الروشتة إلى مسودة جديدة — يرجى المراجعة قبل الاعتماد');
                          }}
                          className="px-2.5 py-1.5 bg-white border border-[#DFEAF0] rounded-lg text-xs font-bold text-[#1769AA]"
                        >
                          نسخ إلى مسودة
                        </button>
                      )}
                      {canPrintRx && (
                        <button
                          type="button"
                          onClick={() => void handlePrint('prescription', idx)}
                          className="px-3 py-1.5 bg-white border border-[#DFEAF0] rounded-lg text-xs font-bold text-[#087F8C] flex items-center gap-1"
                        >
                          <Printer size={13} /> طباعة الروشتة
                        </button>
                      )}
                    </div>
                  </div>
                  {rx.notes && <div className="text-xs text-[#718394]">ملاحظات: {rx.notes}</div>}
                  <div className="space-y-1">
                    {rx.items.map((it, i) => (
                      <div key={i} className="text-xs bg-white px-3 py-2 rounded-lg border border-[#DFEAF0]">
                        <div>
                          <span className="font-black text-[#172B3A]">
                            {it.medicationName}
                            {it.concentration ? ` (${it.concentration})` : ''}
                          </span>
                          {it.genericName && (
                            <span className="text-[11px] text-[#718394] mr-1.5">({it.genericName})</span>
                          )}
                          <span className="text-[#718394]">
                            {' '}
                            {it.dosageForm ? `— ${it.dosageForm}` : ''}
                            {' '}— {ROUTE_LABELS[it.eyeRoute] || it.eyeRoute}
                            {it.dosage ? ` — ${it.dosage}` : ''}
                            {it.frequency ? ` — ${it.frequency}` : ''}
                            {it.duration ? ` — ${it.duration}` : ''}
                            {it.quantity ? ` — الكمية: ${it.quantity}` : ''}
                            {it.startDate || it.endDate ? ` — (${it.startDate || '-'} ← ${it.endDate || '-'})` : ''}
                          </span>
                        </div>
                        {(it.taperingSchedule || it.instructions || it.physicianNotes || it.allergyAlert) && (
                          <div className="text-[11px] text-[#718394] mt-0.5">
                            {it.taperingSchedule ? `التدرج: ${it.taperingSchedule} ` : ''}
                            {it.instructions ? `• تعليمات: ${it.instructions} ` : ''}
                            {it.physicianNotes ? `• ملاحظة: ${it.physicianNotes} ` : ''}
                            {it.allergyAlert && (
                              <span className="inline-block px-2 py-0.5 rounded-md bg-red-100 text-red-700 font-black">
                                تحذير حساسية{it.allergyMatchText ? `: ${it.allergyMatchText}` : ''}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Ophthalmic Surgery & Procedures Plans */}
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
                <Scissors size={18} className="text-[#087F8C]" /> خطط العمليات الجراحية والإجراءات العينية
              </h3>
              {(canEdit || canCreate) && currentEncounter && (
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const preset = effectiveSurgicalPresets.find((s) => s.id === e.target.value);
                    e.target.value = '';
                    if (!preset) return;
                    setProcForm((prev) => ({
                      ...prev,
                      catalogId: preset.procedureCatalogId || '',
                      customName: preset.procedureName,
                      category: preset.category || prev.category,
                      laterality: preset.defaultLaterality || prev.laterality,
                      anesthesiaType: preset.defaultAnesthesiaType || prev.anesthesiaType,
                      plannedDuration: preset.defaultPlannedDuration || prev.plannedDuration,
                      postoperativeInstructions: preset.defaultPostoperativeInstructions || prev.postoperativeInstructions,
                      followupSchedule: preset.defaultFollowupSchedule || prev.followupSchedule,
                      notes: preset.notes || prev.notes,
                      status: 'proposed',
                      prerequisites: (preset.defaultPrerequisites || []).map((pr) => ({
                        ...pr,
                        id: crypto.randomUUID(),
                        completed: false,
                      })),
                    }));
                    toast.info('تم تطبيق الحزمة الجراحية في النموذج كخطة مقترحة للمراجعة');
                  }}
                  className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl px-3 py-2 text-xs font-bold text-[#087F8C]"
                >
                  <option value="">تطبيق حزمة جراحية استرشادية...</option>
                  {effectiveSurgicalPresets
                    .filter((s) => s.isActive)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                </select>
              )}
            </div>

            {(canEdit || canCreate) && currentEncounter && (
              <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] space-y-3 mb-6">
                {editingProc && (
                  <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between text-xs font-black text-amber-800">
                    <span>تعديل الخطة الجراحية: {editingProc.procedureName}</span>
                    <button
                      type="button"
                      onClick={() => setEditingProc(null)}
                      className="text-red-600 hover:underline"
                    >
                      إلغاء التعديل
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <select
                    value={procCategoryFilter}
                    onChange={(e) => {
                      setProcCategoryFilter(e.target.value);
                      if (e.target.value) setProcForm((prev) => ({ ...prev, category: e.target.value }));
                    }}
                    className={inputClass}
                  >
                    <option value="">كل تصنيفات الجراحات</option>
                    {Object.entries(PROCEDURE_CATEGORIES).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={procSearch}
                    onChange={(e) => setProcSearch(e.target.value)}
                    placeholder="بحث في قاموس الإجراءات والعمليات..."
                    className={inputClass}
                  />
                  <select
                    value={procForm.catalogId}
                    onChange={(e) => {
                      const chosen = proceduresCatalog.find((p) => p.id === e.target.value);
                      setProcForm({
                        ...procForm,
                        catalogId: e.target.value,
                        category: chosen?.category || procForm.category,
                      });
                    }}
                    className={`${inputClass} md:col-span-2`}
                  >
                    <option value="">اختر إجراءً / جراحة من القاموس...</option>
                    {filteredProcCatalog.map((p) => (
                      <option key={p.id} value={p.id}>
                        [{PROCEDURE_CATEGORIES[p.category] || p.category}] {p.nameAr} ({p.nameEn})
                      </option>
                    ))}
                  </select>
                </div>

                <StructuredExamField
                  label="اسم الإجراء / العملية الجراحية (اختيار / بحث / إضافة مخصصة)"
                  selectionMode="single"
                  value={procForm.customName}
                  options={PROCEDURE_STRUCTURED_OPTIONS.procedureNames}
                  onChange={(val) => setProcForm((prev) => ({ ...prev, customName: val }))}
                  placeholder="أو اكتب اسم إجراء مخصص في نفس الخانة..."
                />

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <select
                    value={procForm.laterality}
                    onChange={(e) => setProcForm({ ...procForm, laterality: e.target.value as any })}
                    className={inputClass}
                  >
                    <option value="OD">العين اليمنى (OD)</option>
                    <option value="OS">العين اليسرى (OS)</option>
                    <option value="OU">كلتا العينين (OU)</option>
                    <option value="N/A">غير محدد</option>
                  </select>
                  <select
                    value={procForm.surgicalSequence}
                    onChange={(e) => setProcForm({ ...procForm, surgicalSequence: e.target.value as SurgicalSequence })}
                    className={inputClass}
                  >
                    {Object.entries(SURGICAL_SEQUENCE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <select
                    value={procForm.status}
                    onChange={(e) => setProcForm({ ...procForm, status: e.target.value as EncounterProcedureStatus })}
                    className={inputClass}
                  >
                    {Object.entries(PROCEDURE_STATUS_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <select
                    value={procForm.surgeonName}
                    onChange={(e) => setProcForm({ ...procForm, surgeonName: e.target.value })}
                    className={inputClass}
                  >
                    <option value="">اختر الجراح المسؤول...</option>
                    {doctors.map((d) => (
                      <option key={d.id} value={d.name}>
                        د. {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <StructuredExamField
                    label="نوع التخدير"
                    selectionMode="single"
                    value={procForm.anesthesiaType}
                    options={effectiveAnesthesiaOptions
                      .filter((a) => a.isActive)
                      .map((a) => a.nameAr)}
                    onChange={(val) => setProcForm((prev) => ({ ...prev, anesthesiaType: val }))}
                    placeholder="أضف نوع تخدير مخصص في نفس الخانة..."
                  />
                  <StructuredExamField
                    label="المدة التقديرية"
                    selectionMode="single"
                    value={procForm.plannedDuration}
                    options={PROCEDURE_STRUCTURED_OPTIONS.plannedDurations}
                    onChange={(val) => setProcForm((prev) => ({ ...prev, plannedDuration: val }))}
                    placeholder="أضف المدة التقديرية (مثال: 30 دقيقة)..."
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-bold text-[#718394] block mb-0.5">تاريخ الاقتراح</label>
                    <input
                      type="date"
                      value={procForm.proposedDate}
                      onChange={(e) => setProcForm({ ...procForm, proposedDate: e.target.value })}
                      className={`${inputClass} fv-num`}
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-[#718394] block mb-0.5">التاريخ المجدول (إن وُجد)</label>
                    <input
                      type="date"
                      value={procForm.scheduledDate}
                      onChange={(e) => setProcForm({ ...procForm, scheduledDate: e.target.value })}
                      className={`${inputClass} fv-num`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <StructuredExamField
                    label="تعليقات طبية / تحضيرية"
                    value={procForm.procedureComments}
                    options={PROCEDURE_STRUCTURED_OPTIONS.procedureComments}
                    onChange={(val) => setProcForm((prev) => ({ ...prev, procedureComments: val }))}
                    placeholder="أضف تعليقاً طبياً أو تحضيرياً في نفس الخانة..."
                  />
                  <StructuredExamField
                    label="تعليمات ما بعد الجراحة"
                    value={procForm.postoperativeInstructions}
                    options={PROCEDURE_STRUCTURED_OPTIONS.postoperativeInstructions}
                    onChange={(val) =>
                      setProcForm((prev) => ({ ...prev, postoperativeInstructions: val }))
                    }
                    placeholder="أضف تعليمات ما بعد الجراحة في نفس الخانة..."
                  />
                  <StructuredExamField
                    label="خطة المتابعة بعد الجراحة"
                    value={procForm.followupSchedule}
                    options={PROCEDURE_STRUCTURED_OPTIONS.followupSchedules}
                    onChange={(val) => setProcForm((prev) => ({ ...prev, followupSchedule: val }))}
                    placeholder="أضف خطة متابعة في نفس الخانة..."
                  />
                  <StructuredExamField
                    label="ملاحظات عامة"
                    value={procForm.notes}
                    options={PROCEDURE_STRUCTURED_OPTIONS.notes}
                    onChange={(val) => setProcForm((prev) => ({ ...prev, notes: val }))}
                    placeholder="أضف ملاحظة عامة في نفس الخانة..."
                  />
                </div>

                {/* Preoperative Prerequisites Checklist Builder */}
                <div className="p-3 bg-white rounded-xl border border-[#DFEAF0] space-y-2.5">
                  <div className="text-xs font-black text-[#087F8C]">قائمة التجهيزات والفحوصات السابقة للجراحة:</div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    <select
                      value={newPrereqInput.category}
                      onChange={(e) =>
                        setNewPrereqInput({ ...newPrereqInput, category: e.target.value as SurgeryPrerequisiteCategory })
                      }
                      className={inputClass}
                    >
                      {Object.entries(SURGERY_PREREQUISITE_CATEGORY_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={prereqInvSearch}
                      onChange={(e) => setPrereqInvSearch(e.target.value)}
                      placeholder="بحث في فحوصات القاموس..."
                      className={inputClass}
                    />
                    <select
                      value={newPrereqInput.catalogInvId}
                      onChange={(e) => {
                        const inv = investigationsCatalog.find((i) => i.id === e.target.value);
                        setNewPrereqInput({
                          ...newPrereqInput,
                          catalogInvId: e.target.value,
                          title: inv ? inv.nameAr : newPrereqInput.title,
                        });
                      }}
                      className={inputClass}
                    >
                      <option value="">اختر من فحوصات القاموس...</option>
                      {filteredPrereqInvestigations.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.nameAr}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    <StructuredExamField
                      label="اسم المتطلب / التحليل"
                      selectionMode="single"
                      value={newPrereqInput.title}
                      options={PROCEDURE_STRUCTURED_OPTIONS.prerequisiteTitles}
                      onChange={(val) =>
                        setNewPrereqInput((prev) => ({ ...prev, title: val }))
                      }
                      placeholder="أضف متطلباً أو تحليلاً مخصصاً في نفس الخانة..."
                    />
                    <StructuredExamField
                      label="ملاحظة المتطلب"
                      value={newPrereqInput.remarks}
                      options={PROCEDURE_STRUCTURED_OPTIONS.prerequisiteRemarks}
                      onChange={(val) =>
                        setNewPrereqInput((prev) => ({ ...prev, remarks: val }))
                      }
                      placeholder="أضف ملاحظة للمتطلب في نفس الخانة..."
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        const cleanTitle = newPrereqInput.title.trim();
                        if (!cleanTitle) return;
                        const exists = procForm.prerequisites.some(
                          (pr) =>
                            normalizeFieldTokenKey(pr.name) === normalizeFieldTokenKey(cleanTitle),
                        );
                        if (exists) {
                          toast.info('هذا المتطلب مضاف بالفعل في قائمة التجهيزات');
                          return;
                        }
                        setProcForm((prev) => ({
                          ...prev,
                          prerequisites: [
                            ...prev.prerequisites,
                            {
                              id: crypto.randomUUID(),
                              category: newPrereqInput.category,
                              investigationId: newPrereqInput.catalogInvId || undefined,
                              name: cleanTitle,
                              completed: false,
                              remarks: newPrereqInput.remarks.trim() || undefined,
                            },
                          ],
                        }));
                        setNewPrereqInput({ ...newPrereqInput, catalogInvId: '', title: '', remarks: '' });
                      }}
                      className="px-4 py-2 bg-[#087F8C]/10 text-[#087F8C] hover:bg-[#087F8C] hover:text-white rounded-xl text-xs font-black shrink-0 transition"
                    >
                      + بند في التجهيزات
                    </button>
                  </div>
                  {procForm.prerequisites.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {procForm.prerequisites.map((pr, idx) => (
                        <span
                          key={pr.id}
                          className="inline-flex items-center gap-2 bg-[#F5FAFC] border border-[#DFEAF0] px-2.5 py-1 rounded-lg text-[11px] font-bold"
                        >
                          <span className="text-[#087F8C]">
                            [{SURGERY_PREREQUISITE_CATEGORY_LABELS[pr.category] || pr.category}]
                          </span>
                          <span>{pr.name}{pr.remarks ? ` (${pr.remarks})` : ''}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setProcForm((prev) => ({
                                ...prev,
                                prerequisites: prev.prerequisites.filter((_, i) => i !== idx),
                              }))
                            }
                            className="text-red-500"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    const chosen = proceduresCatalog.find((p) => p.id === procForm.catalogId);
                    const name = procForm.customName.trim() || chosen?.nameAr || '';
                    if (!name) {
                      toast.error('يرجى اختيار الإجراء الجراحي أو كتابته');
                      return;
                    }
                    try {
                      if (editingProc) {
                        await updateEncounterProcedure(
                          editingProc,
                          {
                            status: procForm.status,
                            laterality: procForm.laterality,
                            surgicalSequence: procForm.surgicalSequence,
                            proposedDate: procForm.proposedDate,
                            scheduledDate: procForm.scheduledDate,
                            surgeonName: procForm.surgeonName,
                            anesthesiaType: procForm.anesthesiaType,
                            plannedDuration: procForm.plannedDuration,
                            prerequisites: procForm.prerequisites,
                            notes: procForm.notes,
                            procedureComments: procForm.procedureComments,
                            postoperativeInstructions: procForm.postoperativeInstructions,
                            followupSchedule: procForm.followupSchedule,
                          },
                          actor,
                        );
                        toast.success('تم تحديث الخطة الجراحية');
                      } else {
                        await addEncounterProcedure(
                          {
                            medicalRecordId: bundle.record.id,
                            encounterId: currentEncounter.id,
                            patientId: patient.id,
                            procedureCatalogId: chosen?.id,
                            procedureName: name,
                            category: procForm.category || chosen?.category,
                            laterality: procForm.laterality,
                            surgicalSequence: procForm.surgicalSequence,
                            proposedDate: procForm.proposedDate,
                            scheduledDate: procForm.scheduledDate,
                            surgeonName: procForm.surgeonName,
                            anesthesiaType: procForm.anesthesiaType,
                            plannedDuration: procForm.plannedDuration,
                            prerequisites: procForm.prerequisites,
                            operationId: procForm.operationId || undefined,
                            status: procForm.status,
                            notes: procForm.notes,
                            procedureComments: procForm.procedureComments,
                            postoperativeInstructions: procForm.postoperativeInstructions,
                            followupSchedule: procForm.followupSchedule,
                          },
                          actor,
                        );
                        toast.success('تم تسجيل الخطة الجراحية / الإجراء الطبي');
                      }
                      setEditingProc(null);
                      setProcForm({
                        catalogId: '',
                        customName: '',
                        category: 'cataract',
                        laterality: 'OD',
                        surgicalSequence: 'N/A',
                        status: 'proposed',
                        proposedDate: new Date().toISOString().slice(0, 10),
                        scheduledDate: '',
                        surgeonName: doctors[0]?.name || '',
                        anesthesiaType: '',
                        plannedDuration: '',
                        operationId: '',
                        notes: '',
                        procedureComments: '',
                        postoperativeInstructions: '',
                        followupSchedule: '',
                        prerequisites: [],
                      });
                      await loadBundle(false);
                    } catch (err: any) {
                      toast.error(err?.message || 'تعذر الحفظ');
                    }
                  }}
                  className="fv-btn-primary px-5 py-2.5 rounded-xl text-xs font-black"
                >
                  {editingProc ? 'حفظ تحديثات الخطة الجراحية' : '+ إضافة خطة جراحية / إجراء'}
                </button>
              </div>
            )}

            <div className="space-y-3">
              {bundle.procedures.length === 0 ? (
                <p className="text-xs text-[#718394] text-center py-4">لا توجد خطط جراحية أو إجراءات مسجلة بعد.</p>
              ) : (
                bundle.procedures.map((p) => (
                  <div key={p.id} className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-sm text-[#172B3A]">{p.procedureName}</span>
                        {p.category && (
                          <span className="px-2 py-0.5 rounded-md bg-white border border-[#DFEAF0] text-[10px] font-bold text-[#718394]">
                            {PROCEDURE_CATEGORIES[p.category] || p.category}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-md bg-[#087F8C]/10 text-[#087F8C] text-[10px] font-black">
                          {LATERALITY_LABELS[p.laterality] || p.laterality}
                        </span>
                        {p.surgicalSequence && p.surgicalSequence !== 'N/A' && (
                          <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 text-[10px] font-bold">
                            {SURGICAL_SEQUENCE_LABELS[p.surgicalSequence] || p.surgicalSequence}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                            p.status === 'performed' || p.status === 'completed'
                              ? 'bg-emerald-50 text-emerald-700'
                              : p.status === 'cancelled'
                                ? 'bg-red-50 text-red-700'
                                : p.status === 'scheduled'
                                  ? 'bg-blue-50 text-blue-700'
                                  : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {PROCEDURE_STATUS_LABELS[p.status] || p.status}
                        </span>
                        {p.operationId && (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-black">
                            مرتبطة بسجل العمليات ✓
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {(canEdit || canCreate) && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProc(p);
                              setProcForm({
                                catalogId: p.procedureCatalogId || '',
                                customName: p.procedureName,
                                category: p.category || 'other',
                                laterality: p.laterality,
                                surgicalSequence: p.surgicalSequence || 'N/A',
                                status: p.status,
                                proposedDate: p.proposedDate || '',
                                scheduledDate: p.scheduledDate || '',
                                surgeonName: p.surgeonName || '',
                                anesthesiaType: p.anesthesiaType || '',
                                plannedDuration: p.plannedDuration || '',
                                operationId: p.operationId || '',
                                notes: p.notes || '',
                                procedureComments: p.procedureComments || '',
                                postoperativeInstructions: p.postoperativeInstructions || '',
                                followupSchedule: p.followupSchedule || '',
                                prerequisites: p.prerequisites || [],
                              });
                            }}
                            className="px-2.5 py-1.5 bg-white border border-[#DFEAF0] rounded-lg text-xs font-bold text-[#087F8C]"
                          >
                            تعديل
                          </button>
                        )}
                        {canCreateOperation && !p.operationId && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (!onCreateLinkedOperation) return;
                              const eyeSide =
                                p.laterality === 'OD'
                                  ? 'right'
                                  : p.laterality === 'OS'
                                    ? 'left'
                                    : p.laterality === 'OU'
                                      ? 'both'
                                      : undefined;
                              const targetDate = p.scheduledDate || p.proposedDate || new Date().toISOString().slice(0, 10);
                              try {
                                const opId = await onCreateLinkedOperation({
                                  patientId: patient.id,
                                  patientName: patient.fullName,
                                  patientPhone: patient.phone,
                                  patientPhone2: patient.phone2,
                                  patientEmail: patient.email,
                                  patientAge: calculatePatientAge(patient.dateOfBirth, patient.age),
                                  doctorName: p.surgeonName || currentEncounter?.doctorName || doctors[0]?.name || '',
                                  surgeryType: p.procedureName,
                                  eyeSide,
                                  date: targetDate,
                                  notes: p.notes || p.procedureComments,
                                });
                                if (opId) {
                                  await updateEncounterProcedure(p, { operationId: opId }, actor);
                                  toast.success('تم إدراج العملية في سجل العمليات وربطها بالملف الطبي');
                                  await loadBundle(false);
                                }
                              } catch (err: any) {
                                toast.error(err?.message || 'تعذر الربط بسجل العمليات');
                              }
                            }}
                            className="px-2.5 py-1.5 bg-white border border-blue-200 rounded-lg text-xs font-bold text-[#1769AA]"
                          >
                            + إدراج في سجل العمليات
                          </button>
                        )}
                        {canPrint && (
                          <button
                            type="button"
                            onClick={() => {
                              const doc = buildSurgeryPlanReportHtml(
                                patient,
                                bundle.record.mrn,
                                currentEncounter || undefined,
                                [p],
                              );
                              onPrintReport(doc.title, doc.html);
                            }}
                            className="px-2.5 py-1.5 bg-white border border-[#DFEAF0] rounded-lg text-xs font-bold text-[#087F8C] flex items-center gap-1"
                          >
                            <Printer size={12} /> طباعة الخطة
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-3 text-xs text-[#718394] fv-num">
                      {p.surgeonName && <span>الجراح: د. {p.surgeonName}</span>}
                      {p.anesthesiaType && <span>• التخدير: {p.anesthesiaType}</span>}
                      {p.proposedDate && <span>• الاقتراح: {p.proposedDate}</span>}
                      {p.scheduledDate && <span>• الموعد المجدول: {p.scheduledDate}</span>}
                      {p.plannedDuration && <span>• المدة: {p.plannedDuration}</span>}
                    </div>
                    {(p.procedureComments || p.postoperativeInstructions || p.followupSchedule || p.notes) && (
                      <div className="text-xs text-[#172B3A] space-y-0.5">
                        {p.procedureComments && <div>تعليقات: {p.procedureComments}</div>}
                        {p.postoperativeInstructions && <div>تعليمات ما بعد الجراحة: {p.postoperativeInstructions}</div>}
                        {p.followupSchedule && <div>جدول المتابعة: {p.followupSchedule}</div>}
                        {p.notes && <div>ملاحظات: {p.notes}</div>}
                      </div>
                    )}

                    {p.prerequisites && p.prerequisites.length > 0 && (
                      <div className="pt-2 border-t border-[#DFEAF0] space-y-1">
                        <div className="text-[11px] font-black text-[#087F8C]">المتطلبات والتجهيزات قبل الجراحة:</div>
                        <div className="flex flex-wrap gap-2">
                          {p.prerequisites.map((pr, idx) => (
                            <label
                              key={pr.id || idx}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                                pr.completed
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : 'bg-white border-[#DFEAF0] text-[#172B3A]'
                              }`}
                            >
                              <input
                                type="checkbox"
                                disabled={!canEdit && !canCreate}
                                checked={Boolean(pr.completed)}
                                onChange={async (e) => {
                                  const nextList = p.prerequisites!.map((item, i) =>
                                    i === idx ? { ...item, completed: e.target.checked } : item,
                                  );
                                  try {
                                    await updateEncounterProcedure(p, { prerequisites: nextList }, actor);
                                    await loadBundle(false);
                                  } catch (err: any) {
                                    toast.error(err?.message || 'تعذر تحديث قائمة التجهيزات');
                                  }
                                }}
                              />
                              <span>
                                [{SURGERY_PREREQUISITE_CATEGORY_LABELS[pr.category] || pr.category}] {pr.name}
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: Doctor's Clinical Notes (Draft / Finalize / Amend) + Follow-ups */}
      {activeTab === 'notes_followup' && (
        <div className="space-y-6">
          {currentEncounter && (
            <div className={cardClass}>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h3 className="text-base font-black text-[#172B3A]">ملاحظات الطبيب الإكلينيكية</h3>
                <div className="flex flex-wrap gap-2">
                  {currentEncounter.clinicalNotesStatus === 'draft' && canManageNotes && (
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        const tpl = noteTemplates.find((t) => t.id === e.target.value);
                        if (!tpl) return;
                        setNoteDraft((prev) => ({
                          ...prev,
                          chiefComplaint: tpl.chiefComplaintTemplate || prev.chiefComplaint,
                          clinicalAssessment: tpl.assessmentTemplate || prev.clinicalAssessment,
                          clinicalPlan: tpl.planTemplate || prev.clinicalPlan,
                        }));
                      }}
                      className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl px-3 py-1.5 text-xs font-bold"
                    >
                      <option value="">تطبيق قالب ملاحظات...</option>
                      {noteTemplates
                        .filter((t) => t.isActive)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title}
                          </option>
                        ))}
                    </select>
                  )}
                  {currentEncounter.clinicalNotesStatus === 'finalized' && canManageNotes && (
                    <button
                      type="button"
                      onClick={() => setShowAmendModal(true)}
                      className="px-4 py-1.5 bg-amber-50 border border-amber-300 text-amber-800 rounded-xl text-xs font-black flex items-center gap-1.5"
                    >
                      <Edit2 size={14} /> تعديل موثق (تحت التدقيق)
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="text-xs font-bold text-[#718394] mb-1 block">الشكوى الرئيسية (Chief Complaint)</label>
                  <textarea
                    disabled={currentEncounter.clinicalNotesStatus === 'finalized' || !canManageNotes}
                    value={noteDraft.chiefComplaint}
                    onChange={(e) => setNoteDraft({ ...noteDraft, chiefComplaint: e.target.value })}
                    className={inputClass}
                    rows={2}
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] mb-1 block">تاريخ المرض الحالي (HPI)</label>
                  <textarea
                    disabled={currentEncounter.clinicalNotesStatus === 'finalized' || !canManageNotes}
                    value={noteDraft.presentIllness}
                    onChange={(e) => setNoteDraft({ ...noteDraft, presentIllness: e.target.value })}
                    className={inputClass}
                    rows={2}
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] mb-1 block">التقييم الإكلينيكي (Clinical Assessment)</label>
                  <textarea
                    disabled={currentEncounter.clinicalNotesStatus === 'finalized' || !canManageNotes}
                    value={noteDraft.clinicalAssessment}
                    onChange={(e) => setNoteDraft({ ...noteDraft, clinicalAssessment: e.target.value })}
                    className={inputClass}
                    rows={3}
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] mb-1 block">خطة العلاج والمتابعة (Plan)</label>
                  <textarea
                    disabled={currentEncounter.clinicalNotesStatus === 'finalized' || !canManageNotes}
                    value={noteDraft.clinicalPlan}
                    onChange={(e) => setNoteDraft({ ...noteDraft, clinicalPlan: e.target.value })}
                    className={inputClass}
                    rows={3}
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] mb-1 block">تعليمات المتابعة للمريض (Follow-up Instructions)</label>
                  <textarea
                    disabled={currentEncounter.clinicalNotesStatus === 'finalized' || !canManageNotes}
                    value={noteDraft.followupInstructions}
                    onChange={(e) => setNoteDraft({ ...noteDraft, followupInstructions: e.target.value })}
                    className={inputClass}
                    rows={2}
                    placeholder="تعليمات الحضور للمتابعة، علامات الإنذار، أو تحضيرات الزيارة القادمة..."
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] mb-1 block">ملاحظات داخلية للطبيب</label>
                  <textarea
                    disabled={currentEncounter.clinicalNotesStatus === 'finalized' || !canManageNotes}
                    value={noteDraft.doctorPrivateNotes}
                    onChange={(e) => setNoteDraft({ ...noteDraft, doctorPrivateNotes: e.target.value })}
                    className={inputClass}
                    rows={2}
                  />
                </div>

                {currentEncounter.clinicalNotesStatus === 'draft' && (
                  <div className="flex flex-wrap gap-3 pt-2">
                    {canManageNotes && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await updateDraftClinicalNotes(currentEncounter.id, noteDraft, actor);
                            toast.success('تم حفظ مسودة الملاحظات الطبية');
                            await loadBundle(false);
                          } catch (err: any) {
                            toast.error(err?.message || 'تعذر حفظ المسودة');
                          }
                        }}
                        className="px-5 py-2.5 bg-[#F5FAFC] border border-[#087F8C] text-[#087F8C] rounded-xl text-xs font-black flex items-center gap-1.5"
                      >
                        <Save size={15} /> حفظ كمسودة
                      </button>
                    )}
                    {canFinalizeNotes && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (
                            emrSettings.requireDiagnosisBeforeFinalize &&
                            !bundle.diagnoses.some((d) => d.encounterId === currentEncounter.id)
                          ) {
                            toast.error('إعدادات المركز تشترط تسجيل تشخيص طبي واحد على الأقل قبل الاعتماد النهائي');
                            return;
                          }
                          try {
                            if (canManageNotes) {
                              await updateDraftClinicalNotes(currentEncounter.id, noteDraft, actor);
                            }
                            await finalizeClinicalNote(currentEncounter.id, actor);
                            toast.success('تم اعتماد وإغلاق ملاحظات الزيارة نهائياً');
                            await loadBundle(false);
                          } catch (err: any) {
                            toast.error(err?.message || 'تعذر الاعتماد النهائي');
                          }
                        }}
                        className="fv-btn-primary px-5 py-2.5 rounded-xl text-xs font-black flex items-center gap-1.5"
                      >
                        <Lock size={15} /> اعتماد وإغلاق الملاحظات نهائياً
                      </button>
                    )}
                  </div>
                )}

                {bundle.amendments.filter((a) => a.encounterId === currentEncounter.id).length > 0 && (
                  <div className="mt-4 pt-4 border-t border-[#DFEAF0] space-y-2">
                    <div className="text-xs font-black text-amber-800">سجل التعديلات الموثقة بعد الاعتماد:</div>
                    {bundle.amendments
                      .filter((a) => a.encounterId === currentEncounter.id)
                      .map((am) => (
                        <div key={am.id} className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs">
                          <div className="font-black text-[#172B3A]">
                            {am.amendedByName} • {String(am.amendedAt).slice(0, 16).replace('T', ' ')}
                          </div>
                          <div className="text-amber-900 font-bold mt-0.5">سبب التعديل: {am.reason}</div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Follow-ups */}
          <div className={cardClass}>
            <h3 className="text-base font-black text-[#172B3A] mb-4">سجل المتابعات المجدولة</h3>
            {(canEdit || canCreate) && currentEncounter && (
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3 mb-4 p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0]">
                <input
                  type="date"
                  value={followupForm.scheduledDate}
                  onChange={(e) => setFollowupForm({ ...followupForm, scheduledDate: e.target.value })}
                  className={`${inputClass} fv-num`}
                />
                <select
                  value={followupForm.followupType}
                  onChange={(e) => setFollowupForm({ ...followupForm, followupType: e.target.value as any })}
                  className={inputClass}
                >
                  <option value="routine">متابعة روتينية</option>
                  <option value="postop">متابعة ما بعد العملية</option>
                  <option value="glaucoma">متابعة ضغط العين</option>
                  <option value="retina">متابعة الشبكية</option>
                  <option value="refraction">مراجعة نظارة</option>
                  <option value="other">أخرى</option>
                </select>
                <input
                  type="text"
                  value={followupForm.reason}
                  onChange={(e) => setFollowupForm({ ...followupForm, reason: e.target.value })}
                  placeholder="سبب / هدف المتابعة..."
                  className={`${inputClass} md:col-span-2`}
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await createEmrFollowup(
                        {
                          medicalRecordId: bundle.record.id,
                          encounterId: currentEncounter.id,
                          patientId: patient.id,
                          operationId: followupForm.operationId || undefined,
                          doctorName: currentEncounter.doctorName || doctors[0]?.name || undefined,
                          scheduledDate: followupForm.scheduledDate,
                          followupType: followupForm.followupType,
                          isPostoperative: followupForm.followupType === 'postop' || followupForm.isPostoperative,
                          reason: followupForm.reason,
                          notes: followupForm.notes,
                        },
                        actor,
                      );
                      toast.success('تم جدولة المتابعة الطبية');
                      setFollowupForm({ ...followupForm, reason: '', notes: '' });
                      await loadBundle(false);
                      if (typeof window !== 'undefined') {
                        window.dispatchEvent(new CustomEvent('barada-realtime-refresh'));
                      }
                    } catch (err: any) {
                      toast.error(err?.message || 'تعذر الجدولة');
                    }
                  }}
                  className="fv-btn-primary px-4 py-2 rounded-xl text-xs font-black"
                >
                  + جدولة متابعة
                </button>
              </div>
            )}

            <div className="space-y-2">
              {bundle.followups.map((fu) => (
                <div key={fu.id} className="p-3.5 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] flex items-center justify-between gap-3 flex-wrap">
                  <div className="text-xs">
                    <span className="font-black text-[#172B3A] fv-num">{fu.scheduledDate}</span>
                    <span className="text-[#087F8C] font-bold mr-2">
                      ({FOLLOWUP_TYPE_LABELS[fu.followupType] || fu.followupType})
                    </span>
                    {fu.reason && <span className="text-[#718394]"> • {fu.reason}</span>}
                  </div>
                  {(canEdit || canCreate || canDeleteEmr) && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(canEdit || canCreate) && (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              await updateEmrFollowupStatus(fu, 'completed', actor);
                              await loadBundle(false);
                              if (typeof window !== 'undefined') {
                                window.dispatchEvent(new CustomEvent('barada-realtime-refresh'));
                              }
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                              fu.status === 'completed' ? 'bg-emerald-600 text-white' : 'bg-white border border-[#DFEAF0] text-emerald-700'
                            }`}
                          >
                            مكتملة
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await updateEmrFollowupStatus(fu, 'missed', actor);
                              await loadBundle(false);
                              if (typeof window !== 'undefined') {
                                window.dispatchEvent(new CustomEvent('barada-realtime-refresh'));
                              }
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                              fu.status === 'missed' ? 'bg-red-600 text-white' : 'bg-white border border-[#DFEAF0] text-red-700'
                            }`}
                          >
                            لم يحضر
                          </button>
                        </>
                      )}
                      {confirmDeleteFollowupId === fu.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={deletingFollowupId === fu.id}
                            onClick={async () => {
                              setDeletingFollowupId(fu.id);
                              try {
                                await deleteEmrFollowup(fu, actor);
                                toast.success('تم حذف سجل المتابعة بنجاح');
                                setConfirmDeleteFollowupId(null);
                                await loadBundle(false);
                                if (typeof window !== 'undefined') {
                                  window.dispatchEvent(new CustomEvent('barada-realtime-refresh'));
                                }
                              } catch (err: any) {
                                toast.error(err?.message || 'تعذر حذف سجل المتابعة');
                              } finally {
                                setDeletingFollowupId(null);
                              }
                            }}
                            className="px-2.5 py-1 bg-red-600 text-white rounded-lg text-[11px] font-black disabled:opacity-60"
                          >
                            تأكيد الحذف
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteFollowupId(null)}
                            className="px-2 py-1 bg-white border border-[#DFEAF0] rounded-lg text-[11px] font-bold text-[#718394]"
                          >
                            إلغاء
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteFollowupId(fu.id)}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white border border-red-200 text-red-600 inline-flex items-center gap-1 hover:bg-red-50"
                        >
                          <Trash2 size={12} /> حذف
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 8: Private Medical Attachments (Signed URLs Only) */}
      {activeTab === 'attachments' && (
        <div className={cardClass}>
          <h3 className="text-base font-black text-[#172B3A] mb-2">المرفقات والتقارير الطبية الخاصة</h3>
          <p className="text-xs text-[#718394] mb-4">
            جميع الملفات تُحفظ داخل مخزن خاص غير متاح للعامة وتُعرض عبر روابط مؤقتة مصرح بها فقط.
          </p>

          {canManageAttachments && (
            <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] grid grid-cols-1 md:grid-cols-4 gap-3 mb-6">
              <select
                value={attForm.category}
                onChange={(e) => setAttForm({ ...attForm, category: e.target.value as AttachmentCategory })}
                className={inputClass}
              >
                {Object.entries(ATTACHMENT_CATEGORY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <select
                value={attForm.eye}
                onChange={(e) => setAttForm({ ...attForm, eye: e.target.value as any })}
                className={inputClass}
              >
                <option value="OU">كلتا العينين (OU)</option>
                <option value="OD">العين اليمنى (OD)</option>
                <option value="OS">العين اليسرى (OS)</option>
                <option value="N/A">عام / تقرير</option>
              </select>
              <input
                type="text"
                value={attForm.description}
                onChange={(e) => setAttForm({ ...attForm, description: e.target.value })}
                placeholder="وصف المرفق..."
                className={inputClass}
              />
              <label className="fv-btn-primary px-4 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 cursor-pointer">
                <Upload size={15} /> {uploadingFile ? 'جاري الرفع...' : 'رفع ملف (PDF / صورة)'}
                <input
                  type="file"
                  accept=".pdf,image/jpeg,image/png,image/webp,image/gif"
                  disabled={uploadingFile}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setUploadingFile(true);
                    try {
                      await uploadEmrAttachment(
                        {
                          file,
                          medicalRecordId: bundle.record.id,
                          patientId: patient.id,
                          encounterId: currentEncounter?.id,
                          operationId: attForm.operationId || undefined,
                          category: attForm.category,
                          eye: attForm.eye,
                          description: attForm.description,
                        },
                        actor,
                      );
                      toast.success('تم رفع المرفق الطبي إلى المخزن الخاص بنجاح');
                      setAttForm({ ...attForm, description: '' });
                      await loadBundle(false);
                    } catch (err: any) {
                      toast.error(err?.message || 'تعذر رفع المرفق');
                    } finally {
                      setUploadingFile(false);
                    }
                  }}
                  className="hidden"
                />
              </label>
            </div>
          )}

          {bundle.attachments.length > 0 && (
            <div className="p-3 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] grid grid-cols-1 md:grid-cols-3 gap-2 mb-3">
              <div className="relative">
                <Search size={13} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#718394]" />
                <input
                  type="text"
                  value={attRecordQuery}
                  onChange={(e) => setAttRecordQuery(e.target.value)}
                  placeholder="بحث في المرفقات: اسم الملف أو الوصف..."
                  className={`${inputClass} pr-8 text-xs`}
                  aria-label="بحث في المرفقات المسجلة"
                />
              </div>
              <select
                value={attRecordCategoryFilter}
                onChange={(e) => setAttRecordCategoryFilter(e.target.value)}
                className={`${inputClass} text-xs`}
                aria-label="تصفية المرفقات حسب التصنيف"
              >
                <option value="all">كل تصنيفات المرفقات</option>
                {Object.entries(ATTACHMENT_CATEGORY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <select
                value={attRecordEyeFilter}
                onChange={(e) => setAttRecordEyeFilter(e.target.value)}
                className={`${inputClass} text-xs`}
                aria-label="تصفية المرفقات حسب العين"
              >
                <option value="all">كل العيون</option>
                {Object.entries(LATERALITY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2.5">
            {bundle.attachments.length === 0 ? (
              <p className="text-xs text-[#718394] text-center py-6">لا توجد مرفقات طبية مسجلة.</p>
            ) : (() => {
              const aq = attRecordQuery.trim().toLowerCase();
              const filteredAttachments = bundle.attachments.filter((att) => {
                if (attRecordCategoryFilter !== 'all' && att.category !== attRecordCategoryFilter) return false;
                if (attRecordEyeFilter !== 'all' && att.eye !== attRecordEyeFilter) return false;
                if (aq) {
                  const hay = `${att.fileName} ${att.description || ''} ${att.uploadedByName || ''}`.toLowerCase();
                  if (!hay.includes(aq)) return false;
                }
                return true;
              });
              if (filteredAttachments.length === 0) {
                return <p className="text-xs text-[#718394] text-center py-6">لا توجد مرفقات مطابقة لمعايير التصفية.</p>;
              }
              return filteredAttachments.map((att) => (
                <div key={att.id} className="p-3.5 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-black text-sm text-[#172B3A]">{att.fileName}</div>
                    <div className="text-xs text-[#718394]">
                      {ATTACHMENT_CATEGORY_LABELS[att.category] || att.category} • {att.eye} • {(att.fileSize / 1024).toFixed(1)} KB • {att.uploadedByName || '-'}
                      {att.description ? ` • ${att.description}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={openingAttachmentId === att.id}
                      onClick={() => void openAttachmentPreview(att)}
                      className="px-3 py-1.5 bg-white border border-[#DFEAF0] rounded-lg text-xs font-bold text-[#087F8C] flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                    >
                      <Eye size={14} /> {openingAttachmentId === att.id ? 'جاري الفتح...' : 'عرض آمن'}
                    </button>
                    {canManageAttachments && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await archiveEmrAttachment(att, actor);
                            toast.success('تم أرشفة المرفق');
                            await loadBundle(false);
                          } catch (err: any) {
                            toast.error(err?.message || 'تعذر الأرشفة');
                          }
                        }}
                        className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                        title="أرشفة"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              ));
            })()}
          </div>
        </div>
      )}

      {/* Modal: Create New Encounter */}
      {showNewEncounterModal && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-[#0B1F35]/65 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#DFEAF0] shadow-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#DFEAF0]">
              <h3 className="text-base font-black text-[#172B3A]">فتح زيارة طبية جديدة</h3>
              <button type="button" onClick={() => setShowNewEncounterModal(false)} className="text-[#718394]">
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1 block">نوع الزيارة</label>
                <select
                  value={newEncForm.encounterType}
                  onChange={(e) => setNewEncForm({ ...newEncForm, encounterType: e.target.value as EncounterType })}
                  className={inputClass}
                >
                  {Object.entries(ENCOUNTER_TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1 block">تاريخ الزيارة</label>
                <input
                  type="date"
                  value={newEncForm.visitDate}
                  onChange={(e) => setNewEncForm({ ...newEncForm, visitDate: e.target.value })}
                  className={`${inputClass} fv-num`}
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1 block">وقت الزيارة</label>
                <input
                  type="time"
                  value={newEncForm.visitTime}
                  onChange={(e) => setNewEncForm({ ...newEncForm, visitTime: e.target.value })}
                  className={`${inputClass} fv-num`}
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1 block">الطبيب المعالج</label>
                <select
                  value={newEncForm.doctorName}
                  onChange={(e) => setNewEncForm({ ...newEncForm, doctorName: e.target.value })}
                  className={inputClass}
                >
                  <option value="">اختر الطبيب</option>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              {patientBookings.length > 0 && (
                <div className="md:col-span-2">
                  <label className="text-xs font-bold text-[#718394] mb-1 block">ربط بحجز قائم (اختياري)</label>
                  <select
                    value={newEncForm.bookingId}
                    onChange={(e) => setNewEncForm({ ...newEncForm, bookingId: e.target.value })}
                    className={inputClass}
                  >
                    <option value="">بدون ربط بحجز</option>
                    {patientBookings
                      .filter((b) => Boolean(b.databaseId))
                      .map((b) => (
                        <option key={b.id} value={b.databaseId}>
                          {b.date} • {b.service} • د. {b.doctorName}
                        </option>
                      ))}
                  </select>
                </div>
              )}
              <div className="md:col-span-2">
                <label className="text-xs font-bold text-[#718394] mb-1 block">الشكوى الرئيسية المبدئية</label>
                <input
                  type="text"
                  value={newEncForm.chiefComplaint}
                  onChange={(e) => setNewEncForm({ ...newEncForm, chiefComplaint: e.target.value })}
                  className={inputClass}
                  placeholder="اختياري..."
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewEncounterModal(false)}
                className="px-4 py-2 bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl text-xs font-bold text-[#718394]"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const { encounter, reusedExisting } = await createOrFindEncounterForContext(
                      {
                        medicalRecordId: bundle.record.id,
                        patientId: patient.id,
                        bookingId: newEncForm.bookingId || undefined,
                        operationId: newEncForm.operationId || undefined,
                        doctorName: newEncForm.doctorName || undefined,
                        encounterType: newEncForm.encounterType,
                        visitDate: newEncForm.visitDate,
                        visitTime: newEncForm.visitTime || undefined,
                        chiefComplaint: newEncForm.chiefComplaint,
                        allowMultipleForBooking: emrSettings.allowMultipleEncountersPerBooking,
                      },
                      actor,
                    );
                    toast.success(reusedExisting ? 'تم فتح الزيارة المرتبطة مسبقاً بهذا الحجز' : 'تم إنشاء الزيارة الطبية');
                    setShowNewEncounterModal(false);
                    setSelectedEncounterId(encounter.id);
                    await loadBundle(false);
                  } catch (err: any) {
                    toast.error(err?.message || 'تعذر إنشاء الزيارة');
                  }
                }}
                className="fv-btn-primary px-5 py-2 rounded-xl text-xs font-black"
              >
                تأكيد وفتح الزيارة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Documented Amendment for Finalized Notes */}
      {showAmendModal && currentEncounter && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-[#0B1F35]/65 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#DFEAF0] shadow-2xl max-w-xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#DFEAF0]">
              <h3 className="text-base font-black text-[#172B3A]">تعديل موثق لملاحظات زيارة معتمدة</h3>
              <button type="button" onClick={() => setShowAmendModal(false)} className="text-[#718394]">
                <X size={18} />
              </button>
            </div>
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs font-bold text-amber-800">
              لا يتم مسح الملاحظات المعتمدة نهائياً؛ سيتم حفظ النسخة السابقة وإثبات التعديل باسمك وتوقيتك والسبب.
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-black text-red-700 mb-1 block">سبب التعديل الإلزامي *</label>
                <input
                  type="text"
                  value={amendReason}
                  onChange={(e) => setAmendReason(e.target.value)}
                  placeholder="أدخل سبب التعديل بوضوح..."
                  className={inputClass}
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1 block">التقييم الإكلينيكي المحدث</label>
                <textarea
                  value={noteDraft.clinicalAssessment}
                  onChange={(e) => setNoteDraft({ ...noteDraft, clinicalAssessment: e.target.value })}
                  className={inputClass}
                  rows={2}
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1 block">الخطة العلاجية المحدثة</label>
                <textarea
                  value={noteDraft.clinicalPlan}
                  onChange={(e) => setNoteDraft({ ...noteDraft, clinicalPlan: e.target.value })}
                  className={inputClass}
                  rows={2}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAmendModal(false)}
                className="px-4 py-2 bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl text-xs font-bold text-[#718394]"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await amendClinicalNote(currentEncounter.id, noteDraft, amendReason, actor);
                    toast.success('تم تسجيل التعديل الموثق بنجاح');
                    setAmendReason('');
                    setShowAmendModal(false);
                    await loadBundle(false);
                  } catch (err: any) {
                    toast.error(err?.message || 'تعذر حفظ التعديل الموثق');
                  }
                }}
                className="bg-amber-600 text-white px-5 py-2 rounded-xl text-xs font-black hover:bg-amber-700"
              >
                حفظ التعديل الموثق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Signed URL Attachment Viewer */}
      {previewData && (
        <div className="fixed inset-0 z-[115] flex items-center justify-center p-4 bg-[#0B1F35]/75 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#DFEAF0] shadow-2xl max-w-3xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#DFEAF0]">
              <div>
                <h4 className="text-sm font-black text-[#172B3A]">{previewData.attachment.fileName}</h4>
                <p className="text-[11px] text-[#718394]">عرض آمن للمرفق الطبي الخاص</p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewData.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={previewData.attachment.fileName}
                  className="px-3 py-1.5 bg-[#087F8C] text-white rounded-xl text-xs font-bold flex items-center gap-1"
                >
                  <Download size={14} /> تحميل
                </a>
                <button type="button" onClick={closeAttachmentPreview} className="p-2 text-[#718394] cursor-pointer">
                  <X size={18} />
                </button>
              </div>
            </div>
            <div className="max-h-[70vh] overflow-auto bg-[#F5FAFC] rounded-2xl p-4 flex flex-col items-center justify-center gap-3">
              {previewLoadError ? (
                <div className="text-center py-8 space-y-3">
                  <p className="text-xs font-bold text-[#718394]">
                    تعذر عرض المعاينة المباشرة داخل النافذة، يمكنك فتح أو تحميل الملف مباشرة:
                  </p>
                  <a
                    href={previewData.downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    download={previewData.attachment.fileName}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#087F8C] text-white rounded-xl text-xs font-bold"
                  >
                    <Download size={14} /> تحميل / فتح الملف
                  </a>
                </div>
              ) : isImageAttachment({ mimeType: previewData.mimeType, fileName: previewData.attachment.fileName }) ? (
                <img
                  src={previewData.url}
                  alt={previewData.attachment.fileName}
                  onError={() => setPreviewLoadError(true)}
                  className="max-h-[62vh] rounded-xl object-contain"
                />
              ) : isPdfAttachment({ mimeType: previewData.mimeType, fileName: previewData.attachment.fileName }) ? (
                <object
                  data={previewData.url}
                  type="application/pdf"
                  className="w-full h-[62vh] rounded-xl bg-white"
                >
                  <iframe
                    src={previewData.url}
                    title={previewData.attachment.fileName}
                    className="w-full h-[62vh] rounded-xl bg-white"
                  />
                </object>
              ) : (
                <iframe
                  src={previewData.url}
                  title={previewData.attachment.fileName}
                  onError={() => setPreviewLoadError(true)}
                  className="w-full h-[62vh] rounded-xl bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
