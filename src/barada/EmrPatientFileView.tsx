import React, { useEffect, useMemo, useState } from 'react';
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
  INVESTIGATION_CATEGORY_LABELS,
  IOP_METHOD_LABELS,
  LATERALITY_LABELS,
  MEDICATION_CATEGORIES,
  REFRACTION_TYPE_LABELS,
  ROUTE_LABELS,
  VA_MEASUREMENT_LABELS,
  VA_SNELLEN_OPTIONS,
} from './emrCatalogSeeds';
import {
  buildCompleteEmrReportHtml,
  buildEncounterReportHtml,
  buildInvestigationRequestHtml,
  buildMedicalSummaryHtml,
  buildPrescriptionReportHtml,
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
  createOrFindEncounterForContext,
  finalizeClinicalNote,
  getEmrAttachmentSignedUrl,
  issuePrescription,
  loadPatientEmrBundle,
  recordEmrAudit,
  removeEncounterDiagnosis,
  saveIopMeasurement,
  saveMedicalHistory,
  saveOphthalmicExamination,
  saveRefraction,
  saveVisualAcuity,
  updateDraftClinicalNotes,
  updateEmrFollowupStatus,
  updateInvestigationResult,
  uploadEmrAttachment,
} from './emrService';
import type {
  AttachmentCategory,
  EmrAllergyItem,
  EmrAttachment,
  EmrDiagnosisCatalogItem,
  EmrEncounter,
  EmrEncounterDiagnosis,
  EmrFollowup,
  EmrInvestigation,
  EmrInvestigationCatalogItem,
  EmrMedicalHistory,
  EmrMedicationCatalogItem,
  EmrNoteTemplate,
  EmrOphthalmicExamination,
  EmrPatientBundle,
  EmrPrescriptionItem,
  EmrProcedureCatalogItem,
  EmrSettings,
  EncounterType,
  EyeLaterality,
  EyeSideCode,
  InvestigationCategory,
  InvestigationStatus,
  IopMethod,
  RefractionType,
  VaMeasurementType,
} from './emrTypes';
import type { PatientRecord, StaffActor } from './patientsService';
import { hasEmrPermission, type PermissionUser } from './permissions';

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
  emrSettings: EmrSettings;
  cardClass: string;
  inputClass: string;
  initialContext?: {
    bookingId?: string;
    operationId?: string;
    doctorName?: string;
    visitDate?: string;
    encounterType?: EncounterType;
  } | null;
  onBack: () => void;
  onPrintReport: (title: string, html: string) => void;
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
  emrSettings,
  cardClass,
  inputClass,
  initialContext,
  onBack,
  onPrintReport,
}: EmrPatientFileViewProps) {
  const canView = hasEmrPermission(currentUser, 'emr_view');
  const canCreate = hasEmrPermission(currentUser, 'emr_create');
  const canEdit = hasEmrPermission(currentUser, 'emr_edit');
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
  const canPrint = hasEmrPermission(currentUser, 'emr_print');

  const [bundle, setBundle] = useState<EmrPatientBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<InnerTab>('timeline');
  const [selectedEncounterId, setSelectedEncounterId] = useState<string>('');
  const [contextBanner, setContextBanner] = useState<string | null>(null);

  // New encounter form modal
  const [showNewEncounterModal, setShowNewEncounterModal] = useState(false);
  const [newEncForm, setNewEncForm] = useState<{
    encounterType: EncounterType;
    visitDate: string;
    doctorName: string;
    bookingId: string;
    operationId: string;
    chiefComplaint: string;
  }>({
    encounterType: 'consultation',
    visitDate: new Date().toISOString().slice(0, 10),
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
  const [vaForm, setVaForm] = useState<{
    eye: EyeSideCode;
    measurementType: VaMeasurementType;
    value: string;
    customValue: string;
    notes: string;
  }>({ eye: 'OD', measurementType: 'ucva', value: '6/6', customValue: '', notes: '' });

  // Refraction form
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
    laterality: EyeLaterality;
    isPrimary: boolean;
    status: EmrEncounterDiagnosis['status'];
    notes: string;
  }>({ catalogId: '', customName: '', laterality: 'OU', isPrimary: true, status: 'confirmed', notes: '' });

  // Investigation form
  const [invSearch, setInvSearch] = useState('');
  const [invReqForm, setInvReqForm] = useState<{
    catalogId: string;
    customName: string;
    category: InvestigationCategory;
    eye: EmrInvestigation['eye'];
    operationId: string;
    diagnosisId: string;
    notes: string;
  }>({ catalogId: '', customName: '', category: 'ophthalmic_imaging', eye: 'OU', operationId: '', diagnosisId: '', notes: '' });
  const [editingInvestigation, setEditingInvestigation] = useState<EmrInvestigation | null>(null);
  const [invResultForm, setInvResultForm] = useState<{
    status: InvestigationStatus;
    resultText: string;
    resultUnit: string;
    referenceRange: string;
    isAbnormal: boolean;
    interpretationNotes: string;
  }>({ status: 'completed', resultText: '', resultUnit: '', referenceRange: '', isAbnormal: false, interpretationNotes: '' });

  // Prescription builder
  const [medSearch, setMedSearch] = useState('');
  const [rxDraftItems, setRxDraftItems] = useState<EmrPrescriptionItem[]>([]);
  const [rxItemInput, setRxItemInput] = useState<{
    catalogId: string;
    customName: string;
    genericName: string;
    dosageForm: string;
    eyeRoute: EmrPrescriptionItem['eyeRoute'];
    dosage: string;
    frequency: string;
    duration: string;
    startDate: string;
    endDate: string;
    instructions: string;
  }>({
    catalogId: '',
    customName: '',
    genericName: '',
    dosageForm: 'قطرة عين',
    eyeRoute: 'OU',
    dosage: 'نقطة واحدة',
    frequency: '3 مرات يومياً',
    duration: 'أسبوع',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: '',
    instructions: '',
  });
  const [rxNotes, setRxNotes] = useState('');
  const [rxDoctorReviewed, setRxDoctorReviewed] = useState(false);

  // Procedure builder
  const [procForm, setProcForm] = useState<{
    catalogId: string;
    customName: string;
    laterality: 'OD' | 'OS' | 'OU' | 'N/A';
    status: 'planned' | 'performed' | 'cancelled';
    operationId: string;
    notes: string;
  }>({ catalogId: '', customName: '', laterality: 'OU', status: 'performed', operationId: '', notes: '' });

  // Clinical notes draft & amendment modal
  const [noteDraft, setNoteDraft] = useState<{
    chiefComplaint: string;
    presentIllness: string;
    clinicalAssessment: string;
    clinicalPlan: string;
    doctorPrivateNotes: string;
  }>({
    chiefComplaint: '',
    presentIllness: '',
    clinicalAssessment: '',
    clinicalPlan: '',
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

  // Attachment upload & signed preview modal
  const [attForm, setAttForm] = useState<{
    category: AttachmentCategory;
    eye: EmrAttachment['eye'];
    description: string;
    operationId: string;
  }>({ category: 'oct', eye: 'OU', description: '', operationId: '' });
  const [uploadingFile, setUploadingFile] = useState(false);
  const [previewData, setPreviewData] = useState<{ attachment: EmrAttachment; signedUrl: string } | null>(null);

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

  const activeRxItemAllergyConflicts = useMemo(() => {
    const allWarnings: string[] = [];
    for (const it of rxDraftItems) {
      if (it.allergyMatchText) allWarnings.push(it.allergyMatchText);
    }
    return Array.from(new Set(allWarnings));
  }, [rxDraftItems]);

  const computedSePreview = useMemo(() => {
    const sph = refForm.sph !== '' ? Number(refForm.sph) : null;
    const cyl = refForm.cyl !== '' ? Number(refForm.cyl) : null;
    return calculateSphericalEquivalent(sph, cyl);
  }, [refForm.sph, refForm.cyl]);

  const handlePrint = async (type: 'complete' | 'encounter' | 'summary' | 'investigations' | 'prescription', rxIndex = 0) => {
    if (!canPrint || !bundle) return;
    let doc: { title: string; html: string };
    if (type === 'complete') {
      doc = buildCompleteEmrReportHtml(patient, bundle, emrSettings.printFooterNote);
    } else if (type === 'encounter' && currentEncounter) {
      doc = buildEncounterReportHtml(patient, currentEncounter, bundle);
    } else if (type === 'investigations') {
      doc = buildInvestigationRequestHtml(patient, bundle.record.mrn, currentEncounter || undefined, bundle);
    } else if (type === 'prescription') {
      const rx = bundle.prescriptions[rxIndex];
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
      i.category === invReqForm.category &&
      (!invSearch.trim() ||
        i.nameAr.toLowerCase().includes(invSearch.toLowerCase()) ||
        i.nameEn.toLowerCase().includes(invSearch.toLowerCase())),
  );

  const filteredMedCatalog = medicationsCatalog.filter(
    (m) =>
      m.isActive &&
      (!medSearch.trim() ||
        m.nameAr.toLowerCase().includes(medSearch.toLowerCase()) ||
        m.nameEn.toLowerCase().includes(medSearch.toLowerCase()) ||
        m.genericName.toLowerCase().includes(medSearch.toLowerCase())),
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
                    {enc.visitDate} — {ENCOUNTER_TYPE_LABELS[enc.encounterType] || enc.encounterType}
                    {enc.doctorName ? ` (${enc.doctorName})` : ''}
                    {enc.clinicalNotesStatus === 'finalized' ? ' ✓ معتمدة' : ' (مسودة)'}
                  </option>
                ))}
              </select>
            )}
          </div>
          {currentEncounter?.clinicalNotesStatus === 'finalized' && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-black">
              <Lock size={12} /> ملاحظات الزيارة معتمدة نهائياً ({currentEncounter.finalizedByStaffName})
            </span>
          )}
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
      {activeTab === 'timeline' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className={cardClass}>
            <h3 className="text-base font-black text-[#172B3A] mb-4 flex items-center gap-2">
              <History size={18} className="text-[#087F8C]" /> الخط الزمني للزيارات الطبية ({bundle.encounters.length})
            </h3>
            {bundle.encounters.length === 0 ? (
              <p className="text-xs text-[#718394] py-8 text-center">لم يتم تسجيل زيارات في الملف الطبي بعد.</p>
            ) : (
              <div className="space-y-3">
                {bundle.encounters.map((enc) => {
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
                        <div className="font-black text-sm text-[#172B3A]">
                          {enc.visitDate} • {ENCOUNTER_TYPE_LABELS[enc.encounterType]}
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                            enc.clinicalNotesStatus === 'finalized'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {enc.clinicalNotesStatus === 'finalized' ? 'معتمد' : 'مسودة'}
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
                <h3 className="text-base font-black text-[#172B3A] mb-4 flex items-center gap-2">
                  <Scissors size={18} className="text-[#087F8C]" /> سجل العمليات الجراحية المرتبط ({patientOperations.length})
                </h3>
                {patientOperations.length === 0 ? (
                  <p className="text-xs text-[#718394] py-4">لا توجد عمليات مسجلة لهذا المريض في سجل العمليات.</p>
                ) : (
                  <div className="space-y-2.5">
                    {patientOperations.map((op) => (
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
                <CalendarDays size={18} className="text-[#1769AA]" /> الحجوزات المرتبطة ({patientBookings.length})
              </h3>
              {patientBookings.length === 0 ? (
                <p className="text-xs text-[#718394]">لا توجد حجوزات مسجلة.</p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {patientBookings.map((b) => (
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
      )}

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
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1 block">عمليات عيون سابقة</label>
                <textarea
                  disabled={!canManageHistory}
                  value={historyDraft.previousOcularSurgeries || ''}
                  onChange={(e) => setHistoryDraft({ ...historyDraft, previousOcularSurgeries: e.target.value })}
                  className={inputClass}
                  rows={2}
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1 block">إصابات عيون سابقة</label>
                <textarea
                  disabled={!canManageHistory}
                  value={historyDraft.previousOcularTrauma || ''}
                  onChange={(e) => setHistoryDraft({ ...historyDraft, previousOcularTrauma: e.target.value })}
                  className={inputClass}
                  rows={2}
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1 block">أمراض عيون مزمنة (جلوكوما، قرنية مخروطية...)</label>
                <textarea
                  disabled={!canManageHistory}
                  value={historyDraft.chronicEyeConditions || ''}
                  onChange={(e) => setHistoryDraft({ ...historyDraft, chronicEyeConditions: e.target.value })}
                  className={inputClass}
                  rows={2}
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1 block">الأدوية الحالية (جهازية أو عينية)</label>
                <textarea
                  disabled={!canManageHistory}
                  value={historyDraft.currentSystemicMedications || ''}
                  onChange={(e) => setHistoryDraft({ ...historyDraft, currentSystemicMedications: e.target.value })}
                  className={inputClass}
                  rows={2}
                />
              </div>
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
                    <button
                      type="button"
                      onClick={async () => {
                        try {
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
                          setVaForm({ ...vaForm, customValue: '', notes: '' });
                          await loadBundle(false);
                        } catch (err: any) {
                          toast.error(err?.message || 'تعذر الحفظ');
                        }
                      }}
                      className="fv-btn-primary px-4 py-2 rounded-xl text-xs font-black"
                    >
                      + إضافة قياس VA
                    </button>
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
                              <div key={v.id} className="flex justify-between items-center bg-white px-3 py-1.5 rounded-lg border border-[#DFEAF0] text-xs">
                                <span className="font-bold text-[#172B3A]">{VA_MEASUREMENT_LABELS[v.measurementType]}</span>
                                <span className="font-black text-[#087F8C] fv-mono">{v.customValue || v.value}</span>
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
                      <button
                        type="button"
                        onClick={async () => {
                          try {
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
                            setRefForm({ ...refForm, sph: '', cyl: '', axis: '', addPower: '', prism: '', distanceVa: '', notes: '' });
                            await loadBundle(false);
                          } catch (err: any) {
                            toast.error(err?.message || 'تعذر الحفظ');
                          }
                        }}
                        className="fv-btn-primary px-4 py-2 rounded-xl text-xs font-black"
                      >
                        + حفظ الانكسار
                      </button>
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
                    <button
                      type="button"
                      onClick={async () => {
                        try {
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
                          setIopForm({ ...iopForm, valueMmhg: '', notes: '' });
                          await loadBundle(false);
                        } catch (err: any) {
                          toast.error(err?.message || 'تعذر حفظ قياس ضغط العين');
                        }
                      }}
                      className="fv-btn-primary px-4 py-2 rounded-xl text-xs font-black"
                    >
                      + تسجيل IOP
                    </button>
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
                              <div key={i.id} className="flex justify-between items-center bg-white px-3 py-2 rounded-lg border border-[#DFEAF0] text-xs">
                                <div>
                                  <span className="font-black text-[#172B3A] fv-mono">{i.valueMmhg} mmHg</span>
                                  <span className="text-[#718394] mr-2">({IOP_METHOD_LABELS[i.method]})</span>
                                </div>
                                <span className="text-[11px] text-[#718394] fv-num">{String(i.measuredAt).slice(11, 16)}</span>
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
                    const slit = eye === 'OD' ? examDraft.slitLampOd : examDraft.slitLampOs;
                    const fundus = eye === 'OD' ? examDraft.fundusOd : examDraft.fundusOs;
                    const setSlit = (field: keyof typeof EMPTY_SLIT_LAMP, val: string) =>
                      setExamDraft((prev) => ({
                        ...prev,
                        [eye === 'OD' ? 'slitLampOd' : 'slitLampOs']: { ...slit, [field]: val },
                      }));
                    const setFundus = (field: keyof typeof EMPTY_FUNDUS, val: string) =>
                      setExamDraft((prev) => ({
                        ...prev,
                        [eye === 'OD' ? 'fundusOd' : 'fundusOs']: { ...fundus, [field]: val },
                      }));

                    return (
                      <div key={eye} className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] space-y-3">
                        <div className="text-sm font-black text-[#087F8C]">
                          {eye === 'OD' ? 'العين اليمنى (OD)' : 'العين اليسرى (OS)'}
                        </div>
                        <div className="grid grid-cols-2 gap-2.5">
                          <input
                            disabled={!canManageExam}
                            value={slit.lidsAndLashes || ''}
                            onChange={(e) => setSlit('lidsAndLashes', e.target.value)}
                            placeholder="الجفون والرموش"
                            className={inputClass}
                          />
                          <input
                            disabled={!canManageExam}
                            value={slit.conjunctiva || ''}
                            onChange={(e) => setSlit('conjunctiva', e.target.value)}
                            placeholder="الملتحمة"
                            className={inputClass}
                          />
                          <input
                            disabled={!canManageExam}
                            value={slit.cornea || ''}
                            onChange={(e) => setSlit('cornea', e.target.value)}
                            placeholder="القرنية"
                            className={inputClass}
                          />
                          <input
                            disabled={!canManageExam}
                            value={slit.anteriorChamber || ''}
                            onChange={(e) => setSlit('anteriorChamber', e.target.value)}
                            placeholder="الغرفة الأمامية (AC)"
                            className={inputClass}
                          />
                          <input
                            disabled={!canManageExam}
                            value={slit.iris || ''}
                            onChange={(e) => setSlit('iris', e.target.value)}
                            placeholder="القزحية"
                            className={inputClass}
                          />
                          <input
                            disabled={!canManageExam}
                            value={slit.pupil || ''}
                            onChange={(e) => setSlit('pupil', e.target.value)}
                            placeholder="الحدقة"
                            className={inputClass}
                          />
                          <input
                            disabled={!canManageExam}
                            value={slit.lens || ''}
                            onChange={(e) => setSlit('lens', e.target.value)}
                            placeholder="العدسة (Lens)"
                            className={`${inputClass} col-span-2`}
                          />
                        </div>

                        <div className="pt-2 border-t border-[#DFEAF0] text-xs font-black text-[#1769AA]">فحص قاع العين (Fundus)</div>
                        <div className="grid grid-cols-2 gap-2.5">
                          <input
                            disabled={!canManageExam}
                            value={fundus.opticDisc || ''}
                            onChange={(e) => setFundus('opticDisc', e.target.value)}
                            placeholder="العصب البصري"
                            className={inputClass}
                          />
                          <input
                            disabled={!canManageExam}
                            value={fundus.cupDiscRatio || ''}
                            onChange={(e) => setFundus('cupDiscRatio', e.target.value)}
                            placeholder="نسبة C/D Ratio"
                            className={inputClass}
                          />
                          <input
                            disabled={!canManageExam}
                            value={fundus.macula || ''}
                            onChange={(e) => setFundus('macula', e.target.value)}
                            placeholder="مركز الإبصار (Macula)"
                            className={inputClass}
                          />
                          <input
                            disabled={!canManageExam}
                            value={fundus.vessels || ''}
                            onChange={(e) => setFundus('vessels', e.target.value)}
                            placeholder="الأوعية الدموية"
                            className={inputClass}
                          />
                          <input
                            disabled={!canManageExam}
                            value={fundus.periphery || ''}
                            onChange={(e) => setFundus('periphery', e.target.value)}
                            placeholder="أطراف الشبكية"
                            className={inputClass}
                          />
                          <input
                            disabled={!canManageExam}
                            value={fundus.vitreous || ''}
                            onChange={(e) => setFundus('vitreous', e.target.value)}
                            placeholder="الجسم الزجاجي"
                            className={inputClass}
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
                    <input
                      disabled={!canManageExam}
                      value={examDraft.additionalExam.extraocularMovements || ''}
                      onChange={(e) =>
                        setExamDraft({
                          ...examDraft,
                          additionalExam: { ...examDraft.additionalExam, extraocularMovements: e.target.value },
                        })
                      }
                      placeholder="حركة العين (EOM)"
                      className={inputClass}
                    />
                    <input
                      disabled={!canManageExam}
                      value={examDraft.additionalExam.coverTest || ''}
                      onChange={(e) =>
                        setExamDraft({
                          ...examDraft,
                          additionalExam: { ...examDraft.additionalExam, coverTest: e.target.value },
                        })
                      }
                      placeholder="اختبار الغطاء والحول (Cover Test)"
                      className={inputClass}
                    />
                    <input
                      disabled={!canManageExam}
                      value={examDraft.additionalExam.tearFilm || ''}
                      onChange={(e) =>
                        setExamDraft({
                          ...examDraft,
                          additionalExam: { ...examDraft.additionalExam, tearFilm: e.target.value },
                        })
                      }
                      placeholder="طبقة الدمع (Tear Film / TBUT)"
                      className={inputClass}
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
                    await addEncounterDiagnosis(
                      {
                        medicalRecordId: bundle.record.id,
                        encounterId: currentEncounter.id,
                        patientId: patient.id,
                        diagnosisCatalogId: chosen?.id,
                        diagnosisName: name,
                        diagnosisNameEn: chosen?.nameEn,
                        icd10Code: chosen?.icd10Code,
                        category: chosen?.category,
                        laterality: diagForm.laterality,
                        isPrimary: diagForm.isPrimary,
                        status: diagForm.status,
                        notes: diagForm.notes,
                      },
                      actor,
                    );
                    toast.success('تم إضافة التشخيص للزيارة');
                    setDiagForm({ ...diagForm, catalogId: '', customName: '', notes: '' });
                    await loadBundle(false);
                  } catch (err: any) {
                    toast.error(err?.message || 'تعذر الحفظ');
                  }
                }}
                className="fv-btn-primary px-5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5"
              >
                <Plus size={14} /> إضافة التشخيص للزيارة الحالية
              </button>
            </div>
          )}

          <div className="space-y-2.5">
            {bundle.diagnoses.length === 0 ? (
              <p className="text-xs text-[#718394] text-center py-6">لا توجد تشخيصات مسجلة حتى الآن.</p>
            ) : (
              bundle.diagnoses.map((d) => (
                <div key={d.id} className="p-3.5 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] flex items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-black text-sm text-[#172B3A]">{d.diagnosisName}</span>
                      {d.diagnosisNameEn && <span className="text-xs text-[#718394]" dir="ltr">({d.diagnosisNameEn})</span>}
                      {d.icd10Code && <span className="px-2 py-0.5 rounded-md bg-white border border-[#DFEAF0] text-[10px] font-bold fv-mono">{d.icd10Code}</span>}
                      <span className="px-2 py-0.5 rounded-md bg-[#087F8C]/10 text-[#087F8C] text-[10px] font-black">
                        {LATERALITY_LABELS[d.laterality]}
                      </span>
                      {d.isPrimary && <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 text-[10px] font-black">أساسي</span>}
                    </div>
                    <div className="text-[11px] text-[#718394] mt-1">
                      سجله: {d.diagnosedByName || '-'} • {String(d.createdAt).slice(0, 10)}
                    </div>
                  </div>
                  {canManageDiagnoses && (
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
              ))
            )}
          </div>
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
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <select
                  value={invReqForm.category}
                  onChange={(e) => setInvReqForm({ ...invReqForm, category: e.target.value as InvestigationCategory, catalogId: '' })}
                  className={inputClass}
                >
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
                  placeholder="بحث عن فحص أو تحليل..."
                  className={inputClass}
                />
                <select
                  value={invReqForm.catalogId}
                  onChange={(e) => setInvReqForm({ ...invReqForm, catalogId: e.target.value })}
                  className={`${inputClass} md:col-span-2`}
                >
                  <option value="">اختر من قاموس الفحوصات والتحاليل...</option>
                  {filteredInvCatalog.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.nameAr} — {i.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={invReqForm.customName}
                  onChange={(e) => setInvReqForm({ ...invReqForm, customName: e.target.value })}
                  placeholder="أو اكتب اسم فحص مخصص..."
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
                  <option value="N/A">عام / تحليل دم</option>
                </select>
                <input
                  type="text"
                  value={invReqForm.notes}
                  onChange={(e) => setInvReqForm({ ...invReqForm, notes: e.target.value })}
                  placeholder="ملاحظات للطلب..."
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={async () => {
                    const chosen = investigationsCatalog.find((i) => i.id === invReqForm.catalogId);
                    const testName = invReqForm.customName.trim() || chosen?.nameAr || '';
                    if (!testName) {
                      toast.error('يرجى اختيار الفحص أو كتابته');
                      return;
                    }
                    try {
                      await createInvestigationRequest(
                        {
                          medicalRecordId: bundle.record.id,
                          encounterId: currentEncounter.id,
                          patientId: patient.id,
                          catalogId: chosen?.id,
                          testName,
                          testNameEn: chosen?.nameEn,
                          category: invReqForm.category,
                          eye: invReqForm.eye,
                          resultUnit: chosen?.defaultUnit,
                          referenceRange: chosen?.defaultReferenceRange,
                          interpretationNotes: invReqForm.notes,
                        },
                        actor,
                      );
                      toast.success('تم تسجيل طلب الفحص');
                      setInvReqForm({ ...invReqForm, catalogId: '', customName: '', notes: '' });
                      await loadBundle(false);
                    } catch (err: any) {
                      toast.error(err?.message || 'تعذر الحفظ');
                    }
                  }}
                  className="fv-btn-primary px-4 py-2 rounded-xl text-xs font-black"
                >
                  + طلب فحص / تحليل
                </button>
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
                  <option value="completed">مكتمل</option>
                  <option value="cancelled">ملغي</option>
                </select>
                <input
                  type="text"
                  value={invResultForm.resultText}
                  onChange={(e) => setInvResultForm({ ...invResultForm, resultText: e.target.value })}
                  placeholder="النتيجة *"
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
                  placeholder="ملاحظات الطبيب على النتيجة..."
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

          <div className="space-y-3">
            {bundle.investigations.map((inv) => (
              <div key={inv.id} className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] flex flex-wrap justify-between items-start gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-black text-sm text-[#172B3A]">{inv.testName}</span>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-[#DFEAF0] text-[10px] font-bold">
                      {LATERALITY_LABELS[inv.eye] || inv.eye}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                        inv.status === 'completed'
                          ? 'bg-emerald-50 text-emerald-700'
                          : inv.status === 'cancelled'
                            ? 'bg-red-50 text-red-700'
                            : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {inv.status === 'completed' ? 'مكتمل' : inv.status === 'scheduled' ? 'مجدول' : inv.status === 'cancelled' ? 'ملغي' : 'مطلوب'}
                    </span>
                    {inv.isAbnormal && (
                      <span className="px-2 py-0.5 rounded-md bg-red-50 text-red-700 border border-red-200 text-[10px] font-black">
                        غير طبيعي
                      </span>
                    )}
                  </div>
                  {inv.resultText && (
                    <div className="text-xs font-bold text-[#1769AA] mt-1.5">
                      النتيجة: {inv.resultText} {inv.resultUnit || ''} {inv.referenceRange ? `(الطبيعي: ${inv.referenceRange})` : ''}
                    </div>
                  )}
                  {inv.previousResults.length > 0 && (
                    <div className="text-[11px] text-[#718394] mt-1">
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
                        resultText: inv.resultText || '',
                        resultUnit: inv.resultUnit || '',
                        referenceRange: inv.referenceRange || '',
                        isAbnormal: Boolean(inv.isAbnormal),
                        interpretationNotes: inv.interpretationNotes || '',
                      });
                    }}
                    className="px-3 py-1.5 bg-white border border-[#DFEAF0] rounded-lg text-xs font-bold text-[#087F8C]"
                  >
                    إدخال / تحديث النتيجة
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 6: Prescriptions & Procedures */}
      {activeTab === 'prescriptions' && (
        <div className="space-y-6">
          <div className={cardClass}>
            <h3 className="text-base font-black text-[#172B3A] mb-4 flex items-center gap-2">
              <Pill size={18} className="text-[#087F8C]" /> إصدار روشتة طبية (بمراجعة واعتماد الطبيب)
            </h3>

            {canManageRx && currentEncounter && (
              <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] space-y-4 mb-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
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
                      setRxItemInput({
                        ...rxItemInput,
                        catalogId: e.target.value,
                        genericName: med?.genericName || '',
                        dosageForm: med?.dosageForm || 'قطرة عين',
                        eyeRoute: med?.defaultRoute || 'OU',
                      });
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

                <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
                  <input
                    type="text"
                    value={rxItemInput.customName}
                    onChange={(e) => setRxItemInput({ ...rxItemInput, customName: e.target.value })}
                    placeholder="أو اسم دواء مخصص..."
                    className={`${inputClass} md:col-span-2`}
                  />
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
                  <input
                    type="text"
                    value={rxItemInput.dosage}
                    onChange={(e) => setRxItemInput({ ...rxItemInput, dosage: e.target.value })}
                    placeholder="الجرعة"
                    className={inputClass}
                  />
                  <input
                    type="text"
                    value={rxItemInput.frequency}
                    onChange={(e) => setRxItemInput({ ...rxItemInput, frequency: e.target.value })}
                    placeholder="التكرار"
                    className={inputClass}
                  />
                  <input
                    type="text"
                    value={rxItemInput.duration}
                    onChange={(e) => setRxItemInput({ ...rxItemInput, duration: e.target.value })}
                    placeholder="المدة"
                    className={inputClass}
                  />
                </div>

                <div className="flex flex-wrap gap-3 items-center">
                  <input
                    type="text"
                    value={rxItemInput.instructions}
                    onChange={(e) => setRxItemInput({ ...rxItemInput, instructions: e.target.value })}
                    placeholder="تعليمات إضافية للمريض..."
                    className={`${inputClass} flex-1`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const med = medicationsCatalog.find((m) => m.id === rxItemInput.catalogId);
                      const medName = rxItemInput.customName.trim() || med?.nameAr || '';
                      if (!medName) {
                        toast.error('يرجى اختيار الدواء أو إدخال اسمه');
                        return;
                      }
                      const conflicts = checkMedicationAllergyConflicts(
                        {
                          medicationName: medName,
                          genericName: rxItemInput.genericName || med?.genericName,
                          allergyKeywords: med?.allergyKeywords,
                        },
                        bundle.history,
                      );
                      setRxDraftItems([
                        ...rxDraftItems,
                        {
                          medicationCatalogId: med?.id,
                          medicationName: medName,
                          genericName: rxItemInput.genericName || med?.genericName,
                          dosageForm: rxItemInput.dosageForm || med?.dosageForm,
                          eyeRoute: rxItemInput.eyeRoute,
                          dosage: rxItemInput.dosage || 'حسب الإرشاد',
                          frequency: rxItemInput.frequency || 'يومياً',
                          duration: rxItemInput.duration || 'حسب المتابعة',
                          startDate: rxItemInput.startDate || undefined,
                          endDate: rxItemInput.endDate || undefined,
                          instructions: rxItemInput.instructions,
                          allergyAlert: conflicts.length > 0,
                          allergyMatchText: conflicts.join(' | '),
                        },
                      ]);
                      setRxItemInput({ ...rxItemInput, catalogId: '', customName: '', instructions: '' });
                    }}
                    className="px-4 py-2.5 bg-white border border-[#087F8C] text-[#087F8C] rounded-xl text-xs font-black hover:bg-[#087F8C]/10"
                  >
                    + إدراج في مسودة الروشتة
                  </button>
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

                {rxDraftItems.length > 0 && (
                  <div className="space-y-2 bg-white p-3.5 rounded-xl border border-[#DFEAF0]">
                    {rxDraftItems.map((it, idx) => (
                      <div key={idx} className="flex items-center justify-between text-xs border-b border-[#DFEAF0] pb-2 last:border-0 last:pb-0">
                        <div>
                          <span className="font-black text-[#172B3A]">{it.medicationName}</span>
                          <span className="text-[#718394]"> • {ROUTE_LABELS[it.eyeRoute]} • {it.dosage} • {it.frequency} • {it.duration}</span>
                          {it.allergyAlert && <span className="mr-2 px-2 py-0.5 rounded-md bg-red-100 text-red-700 font-black">تحذير حساسية</span>}
                        </div>
                        <button
                          type="button"
                          onClick={() => setRxDraftItems(rxDraftItems.filter((_, i) => i !== idx))}
                          className="text-red-500 font-bold"
                        >
                          حذف
                        </button>
                      </div>
                    ))}
                    <textarea
                      value={rxNotes}
                      onChange={(e) => setRxNotes(e.target.value)}
                      placeholder="ملاحظات عامة للروشتة..."
                      className={inputClass}
                      rows={2}
                    />
                    <label className="flex items-center gap-2 text-xs font-black text-[#172B3A] pt-1">
                      <input
                        type="checkbox"
                        checked={rxDoctorReviewed}
                        onChange={(e) => setRxDoctorReviewed(e.target.checked)}
                      />
                      أقر بمراجعة الطبيب لخطة العلاج وتنبيهات الحساسية قبل إصدار الروشتة النهائية
                    </label>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await issuePrescription(
                            {
                              medicalRecordId: bundle.record.id,
                              encounterId: currentEncounter.id,
                              patientId: patient.id,
                              doctorName: currentEncounter.doctorName || actor.name,
                              doctorReviewed: rxDoctorReviewed,
                              allergyWarningsAcknowledged: activeRxItemAllergyConflicts,
                              notes: rxNotes,
                              items: rxDraftItems,
                            },
                            actor,
                          );
                          toast.success('تم إصدار وحفظ الروشتة الطبية');
                          setRxDraftItems([]);
                          setRxNotes('');
                          setRxDoctorReviewed(false);
                          await loadBundle(false);
                        } catch (err: any) {
                          toast.error(err?.message || 'تعذر إصدار الروشتة');
                        }
                      }}
                      className="fv-btn-primary px-5 py-2.5 rounded-xl text-xs font-black"
                    >
                      اعتماد وإصدار الروشتة
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-3">
              {bundle.prescriptions.map((rx, idx) => (
                <div key={rx.id} className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-black text-sm text-[#172B3A] fv-mono">
                      {rx.prescriptionNumber} • {rx.doctorName || '-'} ({String(rx.issuedAt).slice(0, 10)})
                    </div>
                    {canPrint && (
                      <button
                        type="button"
                        onClick={() => void handlePrint('prescription', idx)}
                        className="px-3 py-1.5 bg-white border border-[#DFEAF0] rounded-lg text-xs font-bold text-[#087F8C] flex items-center gap-1"
                      >
                        <Printer size={13} /> طباعة الروشتة
                      </button>
                    )}
                  </div>
                  <div className="space-y-1">
                    {rx.items.map((it, i) => (
                      <div key={i} className="text-xs bg-white px-3 py-2 rounded-lg border border-[#DFEAF0]">
                        <span className="font-black text-[#172B3A]">{it.medicationName}</span>
                        <span className="text-[#718394]"> — {ROUTE_LABELS[it.eyeRoute]} — {it.dosage} — {it.frequency} — {it.duration}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Procedures */}
          <div className={cardClass}>
            <h3 className="text-base font-black text-[#172B3A] mb-4">الإجراءات الطبية المسجلة</h3>
            {(canEdit || canCreate) && currentEncounter && (
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3 mb-4 p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0]">
                <select
                  value={procForm.catalogId}
                  onChange={(e) => setProcForm({ ...procForm, catalogId: e.target.value })}
                  className={`${inputClass} md:col-span-2`}
                >
                  <option value="">اختر إجراء من القاموس...</option>
                  {proceduresCatalog
                    .filter((p) => p.isActive)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nameAr} ({p.nameEn})
                      </option>
                    ))}
                </select>
                <input
                  type="text"
                  value={procForm.customName}
                  onChange={(e) => setProcForm({ ...procForm, customName: e.target.value })}
                  placeholder="أو إجراء مخصص..."
                  className={inputClass}
                />
                <select
                  value={procForm.laterality}
                  onChange={(e) => setProcForm({ ...procForm, laterality: e.target.value as any })}
                  className={inputClass}
                >
                  <option value="OU">كلتا العينين (OU)</option>
                  <option value="OD">العين اليمنى (OD)</option>
                  <option value="OS">العين اليسرى (OS)</option>
                  <option value="N/A">غير محدد</option>
                </select>
                <button
                  type="button"
                  onClick={async () => {
                    const chosen = proceduresCatalog.find((p) => p.id === procForm.catalogId);
                    const name = procForm.customName.trim() || chosen?.nameAr || '';
                    if (!name) return;
                    try {
                      await addEncounterProcedure(
                        {
                          medicalRecordId: bundle.record.id,
                          encounterId: currentEncounter.id,
                          patientId: patient.id,
                          procedureCatalogId: chosen?.id,
                          procedureName: name,
                          laterality: procForm.laterality,
                          operationId: procForm.operationId || undefined,
                          status: procForm.status,
                          notes: procForm.notes,
                        },
                        actor,
                      );
                      toast.success('تم تسجيل الإجراء الطبي');
                      setProcForm({ ...procForm, catalogId: '', customName: '', notes: '' });
                      await loadBundle(false);
                    } catch (err: any) {
                      toast.error(err?.message || 'تعذر الحفظ');
                    }
                  }}
                  className="fv-btn-primary px-4 py-2 rounded-xl text-xs font-black"
                >
                  + إضافة إجراء
                </button>
              </div>
            )}
            <div className="space-y-2">
              {bundle.procedures.map((p) => (
                <div key={p.id} className="p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] text-xs flex justify-between">
                  <span className="font-black text-[#172B3A]">
                    {p.procedureName} ({LATERALITY_LABELS[p.laterality] || p.laterality})
                  </span>
                  <span className="text-[#718394]">{p.status} • {String(p.createdAt).slice(0, 10)}</span>
                </div>
              ))}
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
                <div key={fu.id} className="p-3.5 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] flex items-center justify-between gap-3">
                  <div className="text-xs">
                    <span className="font-black text-[#172B3A] fv-num">{fu.scheduledDate}</span>
                    <span className="text-[#087F8C] font-bold mr-2">({fu.followupType})</span>
                    {fu.reason && <span className="text-[#718394]"> • {fu.reason}</span>}
                  </div>
                  {(canEdit || canCreate) && (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await updateEmrFollowupStatus(fu, 'completed', actor);
                          await loadBundle(false);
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
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                          fu.status === 'missed' ? 'bg-red-600 text-white' : 'bg-white border border-[#DFEAF0] text-red-700'
                        }`}
                      >
                        لم يحضر
                      </button>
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

          <div className="space-y-2.5">
            {bundle.attachments.length === 0 ? (
              <p className="text-xs text-[#718394] text-center py-6">لا توجد مرفقات طبية مسجلة.</p>
            ) : (
              bundle.attachments.map((att) => (
                <div key={att.id} className="p-3.5 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-black text-sm text-[#172B3A]">{att.fileName}</div>
                    <div className="text-xs text-[#718394]">
                      {ATTACHMENT_CATEGORY_LABELS[att.category] || att.category} • {att.eye} • {(att.fileSize / 1024).toFixed(1)} KB • {att.uploadedByName || '-'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const signedUrl = await getEmrAttachmentSignedUrl(att);
                          setPreviewData({ attachment: att, signedUrl });
                        } catch (err: any) {
                          toast.error(err?.message || 'تعذر فتح المرفق');
                        }
                      }}
                      className="px-3 py-1.5 bg-white border border-[#DFEAF0] rounded-lg text-xs font-bold text-[#087F8C] flex items-center gap-1"
                    >
                      <Eye size={14} /> عرض آمن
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
              ))
            )}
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
              <div className="md:col-span-2">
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
                <p className="text-[11px] text-[#718394]">رابط مؤقت آمن (صلاحية 5 دقائق)</p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewData.signedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={previewData.attachment.fileName}
                  className="px-3 py-1.5 bg-[#087F8C] text-white rounded-xl text-xs font-bold flex items-center gap-1"
                >
                  <Download size={14} /> تحميل
                </a>
                <button type="button" onClick={() => setPreviewData(null)} className="p-2 text-[#718394]">
                  <X size={18} />
                </button>
              </div>
            </div>
            <div className="max-h-[70vh] overflow-auto bg-[#F5FAFC] rounded-2xl p-4 flex items-center justify-center">
              {previewData.attachment.mimeType.startsWith('image/') ? (
                <img src={previewData.signedUrl} alt={previewData.attachment.fileName} className="max-h-[62vh] rounded-xl object-contain" />
              ) : (
                <iframe src={previewData.signedUrl} title={previewData.attachment.fileName} className="w-full h-[62vh] rounded-xl bg-white" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
