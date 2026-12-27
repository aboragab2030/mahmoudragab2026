import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CalendarDays,
  Download,
  FileText,
  FolderOpen,
  History,
  RefreshCw,
  Scissors,
  Search,
  Settings,
  Stethoscope,
  TestTube2,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { withMinSpin } from '@/lib/refreshSpin';
import { normalizePhone } from './bookingValidation';
import { EmrCatalogManager } from './EmrCatalogManager';
import { DeviceSettingsPanel } from './DeviceSettingsPanel';
import {
  ENCOUNTER_TYPE_LABELS,
  INVESTIGATION_STATUS_LABELS,
  RELEASE_STATUS_LABELS,
} from './emrCatalogSeeds';
import {
  EmrPatientFileView,
  type EmrBookingSummary,
  type EmrOperationSummary,
} from './EmrPatientFileView';
import {
  deletePatientMedicalFile,
  loadAllEmrCatalogs,
  loadEmrOverviewSummary,
  recordEmrAudit,
} from './emrService';
import type {
  EmrAnesthesiaOption,
  EmrDiagnosisCatalogItem,
  EmrEncounter,
  EmrFollowup,
  EmrInvestigation,
  EmrInvestigationCatalogItem,
  EmrMedicationCatalogItem,
  EmrNoteTemplate,
  EmrPrescriptionTemplate,
  EmrProcedureCatalogItem,
  EmrSettings,
  EmrSurgicalPreset,
  EncounterType,
} from './emrTypes';
import {
  ensurePatientForStaffBooking,
  listPatients,
  searchPatientsInMemory,
  type PatientRecord,
  type StaffActor,
} from './patientsService';
import { hasEmrPermission, type PermissionUser } from './permissions';
import { operationBelongsToPatient } from './operationsPatientLink';

export interface EmrDeepLinkContext {
  patientId?: string;
  patientPhone?: string;
  patientName?: string;
  bookingId?: string;
  operationId?: string;
  doctorName?: string;
  visitDate?: string;
  encounterType?: EncounterType;
  branchId?: string;
  queueEntryId?: string;
  clinicalStage?: string;
  autoCreateEncounter?: boolean;
}

interface EmrHubProps {
  currentUser: PermissionUser;
  currentUserUuid: string;
  currentUserName: string;
  doctors: Array<{ id: number; name: string }>;
  allBookings: EmrBookingSummary[];
  operations: EmrOperationSummary[];
  selectedBranchId?: string;
  initialContext?: EmrDeepLinkContext | null;
  onClearInitialContext?: () => void;
  cardClass: string;
  inputClass: string;
  onPrintReport: (title: string, html: string) => void;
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

type HubTab = 'overview' | 'patients' | 'worklist' | 'catalogs' | 'settings';

export function EmrHub({
  currentUser,
  currentUserUuid,
  currentUserName,
  doctors,
  allBookings,
  operations,
  selectedBranchId = 'all',
  initialContext,
  onClearInitialContext,
  cardClass,
  inputClass,
  onPrintReport,
  onCreateLinkedOperation,
}: EmrHubProps) {
  const actor: StaffActor = useMemo(
    () => ({ userId: currentUserUuid || undefined, name: currentUserName || 'طبيب / موظف' }),
    [currentUserUuid, currentUserName],
  );

  const canView = hasEmrPermission(currentUser, 'emr_view');
  const canDelete = hasEmrPermission(currentUser, 'emr_delete');
  const canExport = hasEmrPermission(currentUser, 'emr_export');
  const canManageCatalogs =
    hasEmrPermission(currentUser, 'emr_manage_catalogs') ||
    hasEmrPermission(currentUser, 'emr_manage_medications_catalog') ||
    hasEmrPermission(currentUser, 'emr_manage_procedures_catalog');
  const canManageSettings = hasEmrPermission(currentUser, 'emr_manage_settings');

  const [activeSubTab, setActiveSubTab] = useState<HubTab>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [rawPatients, setPatients] = useState<PatientRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPatient, setSelectedPatient] = useState<PatientRecord | null>(null);
  const [activeContext, setActiveContext] = useState<EmrDeepLinkContext | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ patient: PatientRecord; mrn?: string } | null>(null);
  const [deletePatientProfile, setDeletePatientProfile] = useState(true);
  const [deletingFile, setDeletingFile] = useState(false);

  // Overview & worklist data
  const [rawTotalRecords, setTotalRecords] = useState(0);
  const [rawTotalEncounters, setTotalEncounters] = useState(0);
  const [rawPendingInvestigations, setPendingInvestigations] = useState(0);
  const [rawUpcomingFollowups, setUpcomingFollowups] = useState(0);
  const [rawRecentEncounters, setRecentEncounters] = useState<EmrEncounter[]>([]);
  const [rawRecentFollowups, setRecentFollowups] = useState<EmrFollowup[]>([]);
  const [rawRecentInvestigations, setRecentInvestigations] = useState<EmrInvestigation[]>([]);

  const isSpecificBranch = Boolean(selectedBranchId && selectedBranchId !== 'all');
  const branchBookingIdSet = useMemo(
    () => new Set(allBookings.map((b) => String(b.databaseId || b.id || '')).filter(Boolean)),
    [allBookings],
  );
  const branchOpIdSet = useMemo(
    () => new Set(operations.map((o) => String(o.dbId || o.id || '')).filter(Boolean)),
    [operations],
  );
  const branchPatientIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const b of allBookings) if (b.patientId) set.add(String(b.patientId));
    for (const o of operations) if (o.patientId) set.add(String(o.patientId));
    for (const e of rawRecentEncounters) {
      if (e.branchId === selectedBranchId && e.patientId) set.add(String(e.patientId));
    }
    return set;
  }, [allBookings, operations, rawRecentEncounters, selectedBranchId]);
  const recentEncounters = useMemo(
    () =>
      isSpecificBranch
        ? rawRecentEncounters.filter(
            (e) =>
              e.branchId === selectedBranchId ||
              (!e.branchId &&
                ((e.bookingId && branchBookingIdSet.has(String(e.bookingId))) ||
                  (e.operationId && branchOpIdSet.has(String(e.operationId))) ||
                  branchPatientIdSet.has(String(e.patientId)))),
          )
        : rawRecentEncounters,
    [isSpecificBranch, rawRecentEncounters, selectedBranchId, branchBookingIdSet, branchOpIdSet, branchPatientIdSet],
  );
  const recentFollowups = useMemo(
    () =>
      isSpecificBranch
        ? rawRecentFollowups.filter((f) => branchPatientIdSet.has(String(f.patientId)))
        : rawRecentFollowups,
    [isSpecificBranch, rawRecentFollowups, branchPatientIdSet],
  );
  const recentInvestigations = useMemo(
    () =>
      isSpecificBranch
        ? rawRecentInvestigations.filter((i) => branchPatientIdSet.has(String(i.patientId)))
        : rawRecentInvestigations,
    [isSpecificBranch, rawRecentInvestigations, branchPatientIdSet],
  );
  const patients = useMemo(
    () =>
      isSpecificBranch
        ? rawPatients.filter((p) => branchPatientIdSet.has(String(p.id)))
        : rawPatients,
    [isSpecificBranch, rawPatients, branchPatientIdSet],
  );
  const totalRecords = isSpecificBranch ? patients.length : rawTotalRecords;
  const totalEncounters = isSpecificBranch ? recentEncounters.length : rawTotalEncounters;
  const pendingInvestigations = useMemo(
    () =>
      isSpecificBranch
        ? recentInvestigations.filter((i) => i.status === 'requested' || i.status === 'scheduled').length
        : rawPendingInvestigations,
    [isSpecificBranch, recentInvestigations, rawPendingInvestigations],
  );
  const upcomingFollowups = useMemo(
    () =>
      isSpecificBranch
        ? recentFollowups.filter((f) => f.status === 'scheduled').length
        : rawUpcomingFollowups,
    [isSpecificBranch, recentFollowups, rawUpcomingFollowups],
  );

  // Patients directory filters
  const [patientGovFilter, setPatientGovFilter] = useState('');
  const [patientActivityFilter, setPatientActivityFilter] = useState<
    'all' | 'has_bookings' | 'has_operations' | 'has_national_id'
  >('all');
  const [patientSortBy, setPatientSortBy] = useState<'recent' | 'name_asc' | 'file_number'>('recent');

  // Worklist filters
  const [worklistSearch, setWorklistSearch] = useState('');
  const [worklistDoctor, setWorklistDoctor] = useState('');
  const [worklistDate, setWorklistDate] = useState('');
  const [worklistTypeFilter, setWorklistTypeFilter] = useState<'' | EncounterType>('');
  const [worklistStatusFilter, setWorklistStatusFilter] = useState<'' | 'draft' | 'finalized' | 'released'>('');
  const [worklistInvSearch, setWorklistInvSearch] = useState('');
  const [worklistInvStatusFilter, setWorklistInvStatusFilter] = useState('');

  // Catalogs & settings
  const [diagnoses, setDiagnoses] = useState<EmrDiagnosisCatalogItem[]>([]);
  const [investigationsCatalog, setInvestigationsCatalog] = useState<EmrInvestigationCatalogItem[]>([]);
  const [medications, setMedications] = useState<EmrMedicationCatalogItem[]>([]);
  const [procedures, setProcedures] = useState<EmrProcedureCatalogItem[]>([]);
  const [templates, setTemplates] = useState<EmrNoteTemplate[]>([]);
  const [prescriptionTemplates, setPrescriptionTemplates] = useState<EmrPrescriptionTemplate[]>([]);
  const [anesthesiaOptions, setAnesthesiaOptions] = useState<EmrAnesthesiaOption[]>([]);
  const [surgicalPresets, setSurgicalPresets] = useState<EmrSurgicalPreset[]>([]);
  const [emrSettings, setEmrSettings] = useState<EmrSettings>({
    id: 1,
    allowMultipleEncountersPerBooking: false,
    requireDiagnosisBeforeFinalize: false,
    requireAllergyCheckOnPrescription: true,
    defaultIopMethod: 'goldmann',
    showClinicLogoOnPrint: true,
    medicalCodePrefix: 'PAT',
    medicalCodeNextNumber: 1001,
    customExamSchema: [],
    updatedAt: '',
  });

  const loadData = useCallback(async (manualSpin = false) => {
    if (manualSpin) setRefreshing(true);
    setLoading(true);
    try {
      const work = async () => {
        const [patientList, catalogs, summary] = await Promise.all([
          listPatients(),
          loadAllEmrCatalogs(),
          loadEmrOverviewSummary(),
        ]);
        setPatients(patientList);
        setDiagnoses(catalogs.diagnoses);
        setInvestigationsCatalog(catalogs.investigations);
        setMedications(catalogs.medications);
        setProcedures(catalogs.procedures);
        setTemplates(catalogs.templates);
        setPrescriptionTemplates(catalogs.prescriptionTemplates);
        setAnesthesiaOptions(catalogs.anesthesiaOptions);
        setSurgicalPresets(catalogs.surgicalPresets);
        setEmrSettings(catalogs.settings);

        setTotalRecords(summary.totalRecords);
        setTotalEncounters(summary.totalEncounters);
        setPendingInvestigations(summary.pendingInvestigations);
        setUpcomingFollowups(summary.upcomingFollowups);
        setRecentEncounters(summary.recentEncounters);
        setRecentFollowups(summary.recentFollowups);
        setRecentInvestigations(summary.recentInvestigations);
      };

      if (manualSpin) {
        await withMinSpin(work);
      } else {
        await work();
      }
    } catch (err) {
      console.error('Error loading EMR Hub:', err);
      toast.error('تعذر تحميل بيانات الملف الطبي الإلكتروني');
    } finally {
      setLoading(false);
      if (manualSpin) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleRefresh = () => {
      void loadData(false);
    };
    window.addEventListener('barada-realtime-refresh', handleRefresh);
    return () => {
      window.removeEventListener('barada-realtime-refresh', handleRefresh);
    };
  }, [loadData]);

  // Resolve incoming deep link from Bookings / Operations / Patient Modal
  useEffect(() => {
    if (!initialContext) return;
    let cancelled = false;
    const resolveContext = async () => {
      try {
        const list = patients.length > 0 ? patients : await listPatients();
        if (cancelled) return;
        const normCtxPhone = initialContext.patientPhone ? normalizePhone(initialContext.patientPhone) : '';
        let matched =
          (initialContext.patientId ? list.find((p) => p.id === initialContext.patientId) : undefined) ||
          (normCtxPhone
            ? list.find(
                (p) =>
                  normalizePhone(p.phone) === normCtxPhone ||
                  (p.phone2 && normalizePhone(p.phone2) === normCtxPhone),
              )
            : undefined);

        if (!matched && initialContext.patientName && initialContext.patientPhone) {
          const createdOrFound = await ensurePatientForStaffBooking(
            {
              fullName: initialContext.patientName,
              phone: initialContext.patientPhone,
            },
            actor,
          );
          if (createdOrFound) {
            matched = createdOrFound;
            setPatients((prev) =>
              prev.some((p) => p.id === createdOrFound.id) ? prev : [createdOrFound, ...prev],
            );
          }
        }

        if (cancelled) return;
        if (matched) {
          setSelectedPatient(matched);
          setActiveContext(initialContext);
        } else {
          toast.error('تعذر تحديد ملف المريض المطلوب لفتح الملف الطبي');
          onClearInitialContext?.();
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Failed to resolve EMR deep link:', err);
          toast.error('حدث خطأ أثناء فتح الملف الطبي للمريض');
        }
      }
    };
    void resolveContext();
    return () => {
      cancelled = true;
    };
  }, [initialContext, patients, actor, onClearInitialContext]);

  const patientMap = useMemo(() => {
    const map = new Map<string, PatientRecord>();
    for (const p of patients) map.set(p.id, p);
    return map;
  }, [patients]);

  const patientGovernorateOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of patients) {
      if (p.governorate?.trim()) set.add(p.governorate.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [patients]);

  const filteredPatients = useMemo(() => {
    let list = searchPatientsInMemory(patients, searchQuery);
    if (patientGovFilter) {
      list = list.filter((p) => (p.governorate || '').trim() === patientGovFilter);
    }
    if (patientActivityFilter !== 'all') {
      list = list.filter((p) => {
        if (patientActivityFilter === 'has_national_id') {
          return Boolean(p.nationalId?.trim());
        }
        if (patientActivityFilter === 'has_bookings') {
          const normP = normalizePhone(p.phone);
          return allBookings.some(
            (b) => b.patientId === p.id || (normP && normalizePhone(b.phone) === normP),
          );
        }
        if (patientActivityFilter === 'has_operations') {
          return operations.some((o) => operationBelongsToPatient(o, p));
        }
        return true;
      });
    }
    if (patientSortBy === 'name_asc') {
      list = [...list].sort((a, b) => a.fullName.localeCompare(b.fullName, 'ar'));
    } else if (patientSortBy === 'file_number') {
      list = [...list].sort((a, b) => (a.fileNumber || '').localeCompare(b.fileNumber || '', 'en'));
    }
    return list;
  }, [patients, searchQuery, patientGovFilter, patientActivityFilter, patientSortBy, allBookings, operations]);

  const filteredWorklistEncounters = useMemo(() => {
    const q = worklistSearch.trim().toLowerCase();
    return recentEncounters.filter((enc) => {
      if (worklistDoctor && enc.doctorName !== worklistDoctor) return false;
      if (worklistDate && enc.visitDate !== worklistDate) return false;
      if (worklistTypeFilter && enc.encounterType !== worklistTypeFilter) return false;
      if (worklistStatusFilter === 'released' && enc.releaseStatus !== 'released') return false;
      if (
        worklistStatusFilter === 'finalized' &&
        (enc.clinicalNotesStatus !== 'finalized' || enc.releaseStatus === 'released')
      ) {
        return false;
      }
      if (worklistStatusFilter === 'draft' && enc.clinicalNotesStatus === 'finalized') return false;
      if (q) {
        const pat = patientMap.get(enc.patientId);
        const haystack = [
          pat?.fullName || '',
          pat?.fileNumber || '',
          pat?.phone || '',
          enc.doctorName || '',
          enc.chiefComplaint || '',
          enc.clinicalAssessment || '',
          ENCOUNTER_TYPE_LABELS[enc.encounterType] || enc.encounterType,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    recentEncounters,
    worklistSearch,
    worklistDoctor,
    worklistDate,
    worklistTypeFilter,
    worklistStatusFilter,
    patientMap,
  ]);

  const filteredWorklistInvestigations = useMemo(() => {
    const q = worklistInvSearch.trim().toLowerCase();
    return recentInvestigations.filter((inv) => {
      if (worklistInvStatusFilter && inv.status !== worklistInvStatusFilter) return false;
      if (q) {
        const pat = patientMap.get(inv.patientId);
        const haystack = [
          pat?.fullName || '',
          pat?.fileNumber || '',
          inv.testName || '',
          inv.resultText || '',
          inv.interpretationNotes || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [recentInvestigations, worklistInvSearch, worklistInvStatusFilter, patientMap]);

  const openPatientEmr = (patient: PatientRecord, ctx: EmrDeepLinkContext | null = null) => {
    setSelectedPatient(patient);
    setActiveContext(ctx);
  };

  const openDeleteModal = (patient: PatientRecord, mrn?: string) => {
    if (!canDelete) return;
    setDeletePatientProfile(true);
    setDeleteTarget({ patient, mrn });
  };

  const handleConfirmDeleteMedicalFile = async () => {
    if (!deleteTarget || deletingFile || !canDelete) return;
    setDeletingFile(true);
    try {
      const targetId = deleteTarget.patient.id;
      const result = await deletePatientMedicalFile(targetId, actor, { deletePatientProfile });
      toast.success(
        result.deletedPatientProfile
          ? 'تم حذف الملف الطبي وبطاقة المريض بنجاح'
          : 'تم حذف السجل الطبي للمريض بنجاح مع الإبقاء على بطاقة المريض',
      );
      setDeleteTarget(null);
      if (selectedPatient?.id === targetId) {
        setSelectedPatient(null);
        setActiveContext(null);
        onClearInitialContext?.();
      }
      await loadData(false);
    } catch (err: any) {
      toast.error(err?.message || 'تعذر حذف الملف الطبي');
    } finally {
      setDeletingFile(false);
    }
  };

  const deleteConfirmationModal = deleteTarget ? (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#0B1F35]/65 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 md:p-8 text-center border border-[#DFEAF0]">
        <div className="w-16 h-16 bg-red-50 text-red-600 rounded-2xl border border-red-200 flex items-center justify-center mx-auto mb-5">
          <AlertTriangle size={32} />
        </div>
        <h3 className="text-xl font-black text-[#172B3A] mb-2">تأكيد حذف الملف الطبي</h3>
        <div className="bg-[#F5FAFC] p-4 rounded-2xl mb-4 border border-[#DFEAF0] text-right space-y-1">
          <p className="text-xs text-[#718394] font-bold">هل أنت متأكد من حذف الملف الطبي للمريض:</p>
          <p className="text-base font-black text-red-600">{deleteTarget.patient.fullName}</p>
          <div className="text-xs font-bold text-[#172B3A] fv-mono" dir="ltr">
            {deleteTarget.mrn || deleteTarget.patient.fileNumber}
          </div>
          {deleteTarget.patient.phone && (
            <div className="text-xs text-[#718394] fv-num" dir="ltr">
              {deleteTarget.patient.phone}
            </div>
          )}
        </div>
        <p className="text-xs text-[#718394] font-semibold mb-4 leading-relaxed text-right">
          سيتم حذف كافة الزيارات السريرية والتشخيصات والقياسات والفحوصات والروشتات والمرفقات الطبية نهائياً، بينما تبقى سجلات الحجوزات والمدفوعات والعمليات محفوظة دون تأثر.
        </p>
        <label className="flex items-center gap-2 text-right text-xs font-bold text-[#172B3A] mb-6 cursor-pointer select-none bg-[#F5FAFC] px-3.5 py-2.5 rounded-xl border border-[#DFEAF0]">
          <input
            type="checkbox"
            checked={deletePatientProfile}
            onChange={(e) => setDeletePatientProfile(e.target.checked)}
            disabled={deletingFile}
            className="w-4 h-4 accent-red-600 rounded"
          />
          <span>حذف بطاقة المريض من قائمة الملفات أيضاً</span>
        </label>
        <div className="flex gap-3">
          <button
            type="button"
            disabled={deletingFile}
            onClick={() => void handleConfirmDeleteMedicalFile()}
            className="flex-1 bg-red-600 text-white font-black py-3 rounded-xl hover:bg-red-700 disabled:opacity-60 transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <Trash2 size={16} /> {deletingFile ? 'جاري الحذف...' : 'تأكيد الحذف'}
          </button>
          <button
            type="button"
            disabled={deletingFile}
            onClick={() => setDeleteTarget(null)}
            className="flex-1 bg-[#F5FAFC] text-[#718394] border border-[#DFEAF0] font-black py-3 rounded-xl hover:bg-white disabled:opacity-60 transition-all cursor-pointer"
          >
            تراجع
          </button>
        </div>
      </div>
    </div>
  ) : null;

  const handleExportSummary = async () => {
    if (!canExport) return;
    try {
      const payload = {
        exportedAt: new Date().toISOString(),
        exportedBy: actor.name,
        summary: {
          totalRecords,
          totalEncounters,
          pendingInvestigations,
          upcomingFollowups,
        },
        recentEncounters,
        recentFollowups,
        recentInvestigations,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `barada_emr_summary_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      await recordEmrAudit({
        actor,
        actionType: 'EMR_SUMMARY_EXPORTED',
        entityType: 'emr_overview',
        newValues: { encountersCount: recentEncounters.length },
      });
      toast.success('تم تصدير ملخص الملف الطبي الإلكتروني بنجاح');
    } catch {
      toast.error('تعذر تصدير الملخص');
    }
  };

  if (!canView) {
    return (
      <div className={cardClass}>
        <p className="text-sm font-bold text-red-600 text-center py-8">
          ليست لديك صلاحية الوصول إلى الملف الطبي الإلكتروني.
        </p>
      </div>
    );
  }

  // If a patient file is open, render the unified longitudinal EMR workspace
  if (selectedPatient) {
    const normPatientPhone = normalizePhone(selectedPatient.phone);
    const normPatientPhone2 = selectedPatient.phone2 ? normalizePhone(selectedPatient.phone2) : '';

    const patientBookings = allBookings.filter((b) => {
      if (b.patientId && b.patientId === selectedPatient.id) return true;
      const bPhone = normalizePhone(b.phone);
      return Boolean(bPhone && (bPhone === normPatientPhone || (normPatientPhone2 && bPhone === normPatientPhone2)));
    });

    const patientOperations = operations.filter((op) =>
      operationBelongsToPatient(op, selectedPatient),
    );

    return (
      <>
        <EmrPatientFileView
          patient={selectedPatient}
          currentUser={currentUser}
          actor={actor}
          doctors={doctors}
          patientBookings={patientBookings}
          patientOperations={patientOperations}
          diagnosesCatalog={diagnoses}
          investigationsCatalog={investigationsCatalog}
          medicationsCatalog={medications}
          proceduresCatalog={procedures}
          noteTemplates={templates}
          prescriptionTemplates={prescriptionTemplates}
          anesthesiaOptions={anesthesiaOptions}
          surgicalPresets={surgicalPresets}
          emrSettings={emrSettings}
          cardClass={cardClass}
          inputClass={inputClass}
          initialContext={
            activeContext
              ? {
                  bookingId: activeContext.bookingId,
                  operationId: activeContext.operationId,
                  doctorName: activeContext.doctorName,
                  visitDate: activeContext.visitDate,
                  encounterType: activeContext.encounterType,
                  branchId: activeContext.branchId,
                  queueEntryId: activeContext.queueEntryId,
                  clinicalStage: activeContext.clinicalStage,
                  autoCreateEncounter: activeContext.autoCreateEncounter,
                }
              : null
          }
          onBack={() => {
            setSelectedPatient(null);
            setActiveContext(null);
            onClearInitialContext?.();
            void loadData(false);
          }}
          onRequestDelete={canDelete ? (mrn) => openDeleteModal(selectedPatient, mrn) : undefined}
          onPrintReport={onPrintReport}
          onCatalogUpdated={() => void loadData(false)}
          onCreateLinkedOperation={onCreateLinkedOperation}
        />
        {deleteConfirmationModal}
      </>
    );
  }

  const subTabClass = (tab: HubTab) =>
    `px-4 py-2.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
      activeSubTab === tab
        ? 'bg-[#087F8C] text-white shadow-xs'
        : 'bg-[#F5FAFC] text-[#718394] border border-[#DFEAF0] hover:bg-white hover:text-[#172B3A]'
    }`;

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header Bar */}
      <div className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-gradient-to-br from-[#087F8C] to-[#1769AA] rounded-2xl text-white shadow-sm">
              <Stethoscope size={24} />
            </div>
            <div>
              <h2 className="text-xl font-black text-[#172B3A]">الملف الطبي الإلكتروني</h2>
              <p className="text-xs text-[#718394] font-bold mt-0.5">
                السجل الطبي التخصصي لطب وجراحة العيون — ملف طولي موحد لكل مريض ومرتبط بالحجوزات والعمليات
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <button
                type="button"
                onClick={handleExportSummary}
                className="bg-[#F5FAFC] text-[#087F8C] border border-[#DFEAF0] px-4 py-2.5 rounded-xl text-xs font-black flex items-center gap-1.5 hover:bg-white cursor-pointer"
              >
                <Download size={15} /> تصدير ملخص JSON
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={refreshing}
              className="bg-[#F5FAFC] text-[#1769AA] border border-[#DFEAF0] px-4 py-2.5 rounded-xl text-xs font-black flex items-center gap-1.5 hover:bg-white disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} /> تحديث
            </button>
          </div>
        </div>

        {/* Sub-navigation */}
        <div className="flex flex-wrap gap-2 mt-5 pt-4 border-t border-[#DFEAF0]">
          <button type="button" onClick={() => setActiveSubTab('overview')} className={subTabClass('overview')}>
            <Activity size={15} /> نظرة عامة
          </button>
          <button type="button" onClick={() => setActiveSubTab('patients')} className={subTabClass('patients')}>
            <Users size={15} /> ملفات المرضى الطبية ({patients.length})
          </button>
          <button type="button" onClick={() => setActiveSubTab('worklist')} className={subTabClass('worklist')}>
            <TestTube2 size={15} /> سجل الزيارات والفحوصات والمتابعات
          </button>
          {canManageCatalogs && (
            <button type="button" onClick={() => setActiveSubTab('catalogs')} className={subTabClass('catalogs')}>
              <BookOpen size={15} /> إدارة القواميس الطبية
            </button>
          )}
          {canManageSettings && (
            <button type="button" onClick={() => setActiveSubTab('settings')} className={subTabClass('settings')}>
              <Settings size={15} /> الإعدادات
            </button>
          )}
        </div>
      </div>

      {/* Overview Tab */}
      {activeSubTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-[#DFEAF0] shadow-[0_10px_28px_-16px_rgba(11,31,53,0.1)]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#718394]">الملفات الطبية المفعلة</span>
                <FolderOpen size={18} className="text-[#087F8C]" />
              </div>
              <div className="text-2xl font-black text-[#172B3A] mt-2 fv-num">{totalRecords}</div>
              <p className="text-[11px] text-[#718394] mt-1">من أصل {patients.length} مريض مسجل</p>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-[#DFEAF0] shadow-[0_10px_28px_-16px_rgba(11,31,53,0.1)]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#718394]">إجمالي الزيارات السريرية</span>
                <Stethoscope size={18} className="text-[#1769AA]" />
              </div>
              <div className="text-2xl font-black text-[#172B3A] mt-2 fv-num">{totalEncounters}</div>
              <p className="text-[11px] text-[#718394] mt-1">كشوفات ومتابعات وما بعد العمليات</p>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-[#DFEAF0] shadow-[0_10px_28px_-16px_rgba(11,31,53,0.1)]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#718394]">فحوصات بانتظار النتيجة</span>
                <TestTube2 size={18} className="text-amber-600" />
              </div>
              <div className="text-2xl font-black text-amber-700 mt-2 fv-num">{pendingInvestigations}</div>
              <p className="text-[11px] text-[#718394] mt-1">تصوير عيون / تحاليل مطلوبة</p>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-[#DFEAF0] shadow-[0_10px_28px_-16px_rgba(11,31,53,0.1)]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#718394]">متابعات مجدولة قادمة</span>
                <CalendarDays size={18} className="text-emerald-600" />
              </div>
              <div className="text-2xl font-black text-emerald-700 mt-2 fv-num">{upcomingFollowups}</div>
              <p className="text-[11px] text-[#718394] mt-1">مواعيد متابعة طبية مفتوحة</p>
            </div>
          </div>

          {/* Quick Patient Finder */}
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
                <Search size={18} className="text-[#087F8C]" /> فتح ملف مريض سريعاً
              </h3>
              <button
                type="button"
                onClick={() => setActiveSubTab('patients')}
                className="text-xs font-bold text-[#087F8C] hover:underline cursor-pointer"
              >
                عرض جميع المرضى ({patients.length})
              </button>
            </div>
            <div className="relative mb-4">
              <Search className="absolute right-3.5 top-3 text-[#718394]" size={18} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث باسم المريض، رقم الهاتف، رقم الملف الطبي، أو الرقم القومي..."
                className={`${inputClass} pr-10`}
              />
            </div>

            {loading ? (
              <p className="text-xs text-[#718394] font-bold py-6 text-center">جاري تحميل بيانات المرضى...</p>
            ) : filteredPatients.length === 0 ? (
              <p className="text-xs text-[#718394] font-bold py-6 text-center">لا توجد نتائج مطابقة للبحث.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredPatients.slice(0, 9).map((p) => {
                  const normP = normalizePhone(p.phone);
                  const bCount = allBookings.filter(
                    (b) => b.patientId === p.id || (normP && normalizePhone(b.phone) === normP),
                  ).length;
                  const opCount = operations.filter((o) =>
                    operationBelongsToPatient(o, p),
                  ).length;
                  return (
                    <div
                      key={p.id}
                      className="p-4 rounded-2xl bg-[#F5FAFC] border border-[#DFEAF0] hover:bg-white hover:border-[#087F8C]/50 transition-all flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="px-2 py-0.5 rounded-md bg-[#087F8C]/10 text-[#087F8C] text-[10px] font-black fv-mono">
                            {p.fileNumber}
                          </span>
                          <div className="flex gap-1.5 text-[10px] font-bold text-[#718394] fv-num">
                            <span>{bCount} حجز</span>
                            {opCount > 0 && <span>• {opCount} عملية</span>}
                          </div>
                        </div>
                        <h4 className="text-sm font-black text-[#172B3A]">{p.fullName}</h4>
                        <p className="text-xs text-[#718394] fv-num mt-0.5" dir="ltr">
                          {p.phone}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openPatientEmr(p)}
                        className="w-full fv-btn-primary py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Stethoscope size={14} /> فتح الملف الطبي الإلكتروني
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recent Activity Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className={cardClass}>
              <h3 className="text-base font-black text-[#172B3A] mb-4 flex items-center gap-2">
                <History size={18} className="text-[#087F8C]" /> أحدث الزيارات السريرية
              </h3>
              {recentEncounters.length === 0 ? (
                <p className="text-xs text-[#718394] py-6 text-center">لا توجد زيارات طبية مسجلة بعد.</p>
              ) : (
                <div className="space-y-2.5">
                  {recentEncounters.slice(0, 6).map((enc) => {
                    const pat = patientMap.get(enc.patientId);
                    return (
                      <div
                        key={enc.id}
                        className="p-3.5 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-xs font-black text-[#172B3A]">
                            {pat?.fullName || 'مريض'}
                            <span className="mr-2 px-2 py-0.5 rounded-md bg-white border border-[#DFEAF0] text-[10px] text-[#087F8C]">
                              {ENCOUNTER_TYPE_LABELS[enc.encounterType]}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#718394] mt-1 fv-num">
                            {enc.visitDate} • {enc.doctorName || '—'}
                            {enc.chiefComplaint ? ` • ${enc.chiefComplaint.slice(0, 40)}` : ''}
                          </div>
                        </div>
                        {pat && (
                          <button
                            type="button"
                            onClick={() => openPatientEmr(pat)}
                            className="px-3 py-1.5 bg-white border border-[#DFEAF0] text-[#087F8C] rounded-lg text-[11px] font-black hover:border-[#087F8C] shrink-0 cursor-pointer"
                          >
                            عرض الملف
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className={cardClass}>
              <h3 className="text-base font-black text-[#172B3A] mb-4 flex items-center gap-2">
                <CalendarDays size={18} className="text-[#1769AA]" /> المتابعات المجدولة والفحوصات
              </h3>
              {recentFollowups.length === 0 && recentInvestigations.length === 0 ? (
                <p className="text-xs text-[#718394] py-6 text-center">لا توجد متابعات أو فحوصات حالية.</p>
              ) : (
                <div className="space-y-2.5">
                  {recentFollowups.slice(0, 4).map((fu) => {
                    const pat = patientMap.get(fu.patientId);
                    return (
                      <div
                        key={fu.id}
                        className="p-3.5 rounded-xl bg-emerald-50/50 border border-emerald-200 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-xs font-black text-[#172B3A]">
                            متابعة: {pat?.fullName || 'مريض'}
                          </div>
                          <div className="text-[11px] text-emerald-800 mt-0.5 fv-num">
                            موعد {fu.scheduledDate} • {fu.reason || 'متابعة دورية'}
                          </div>
                        </div>
                        {pat && (
                          <button
                            type="button"
                            onClick={() => openPatientEmr(pat)}
                            className="px-3 py-1.5 bg-white border border-emerald-200 text-emerald-700 rounded-lg text-[11px] font-black shrink-0 cursor-pointer"
                          >
                            فتح
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {recentInvestigations
                    .filter((inv) => inv.status === 'requested' || inv.status === 'scheduled')
                    .slice(0, 4)
                    .map((inv) => {
                      const pat = patientMap.get(inv.patientId);
                      return (
                        <div
                          key={inv.id}
                          className="p-3.5 rounded-xl bg-amber-50/50 border border-amber-200 flex items-center justify-between gap-3"
                        >
                          <div>
                            <div className="text-xs font-black text-[#172B3A]">
                              فحص: {inv.testName} ({pat?.fullName || 'مريض'})
                            </div>
                            <div className="text-[11px] text-amber-800 mt-0.5">
                              الحالة: {INVESTIGATION_STATUS_LABELS[inv.status] || inv.status}
                            </div>
                          </div>
                          {pat && (
                            <button
                              type="button"
                              onClick={() => openPatientEmr(pat)}
                              className="px-3 py-1.5 bg-white border border-amber-200 text-amber-800 rounded-lg text-[11px] font-black shrink-0 cursor-pointer"
                            >
                              إدخال النتيجة
                            </button>
                          )}
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Patients Directory Tab */}
      {activeSubTab === 'patients' && (
        <div className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
            <div>
              <h3 className="text-lg font-black text-[#172B3A]">
                سجل ملفات المرضى الطبية الموحد ({filteredPatients.length})
              </h3>
              <p className="text-xs text-[#718394] font-semibold">
                يتم ربط كل مريض بملف طبي إلكتروني واحد (1:1) يجمع كافة الكشوفات والفحوصات والعمليات.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
              <div className="relative w-full md:w-72">
                <Search className="absolute right-3.5 top-3 text-[#718394]" size={18} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث بالاسم، الهاتف، رقم الملف، الرقم القومي..."
                  className={`${inputClass} pr-10`}
                />
              </div>
              {patientGovernorateOptions.length > 0 && (
                <select
                  aria-label="تصفية بالمحافظة"
                  value={patientGovFilter}
                  onChange={(e) => setPatientGovFilter(e.target.value)}
                  className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl px-3 py-2.5 text-xs font-bold text-[#172B3A]"
                >
                  <option value="">كل المحافظات</option>
                  {patientGovernorateOptions.map((gov) => (
                    <option key={gov} value={gov}>
                      {gov}
                    </option>
                  ))}
                </select>
              )}
              <select
                aria-label="تصفية بسجل المريض"
                value={patientActivityFilter}
                onChange={(e) => setPatientActivityFilter(e.target.value as any)}
                className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl px-3 py-2.5 text-xs font-bold text-[#172B3A]"
              >
                <option value="all">جميع المرضى</option>
                <option value="has_bookings">لديهم حجوزات</option>
                <option value="has_operations">لديهم عمليات</option>
                <option value="has_national_id">لديهم رقم قومي</option>
              </select>
              <select
                aria-label="ترتيب المرضى"
                value={patientSortBy}
                onChange={(e) => setPatientSortBy(e.target.value as any)}
                className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl px-3 py-2.5 text-xs font-bold text-[#172B3A]"
              >
                <option value="recent">الترتيب الافتراضي (الأحدث)</option>
                <option value="name_asc">الاسم (أ ← ي)</option>
                <option value="file_number">رقم الملف الطبي</option>
              </select>
              {(searchQuery || patientGovFilter || patientActivityFilter !== 'all' || patientSortBy !== 'recent') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setPatientGovFilter('');
                    setPatientActivityFilter('all');
                    setPatientSortBy('recent');
                  }}
                  className="text-xs font-bold text-red-600 px-2 hover:underline cursor-pointer"
                >
                  مسح الفلاتر
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-[#DFEAF0]">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0]">
                <tr>
                  <th className="p-3.5 font-bold">رقم الملف</th>
                  <th className="p-3.5 font-bold">اسم المريض</th>
                  <th className="p-3.5 font-bold">الهاتف</th>
                  <th className="p-3.5 font-bold">السن / العنوان</th>
                  <th className="p-3.5 font-bold">الحجوزات والعمليات</th>
                  <th className="p-3.5 font-bold text-center">الملف الطبي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFEAF0]">
                {filteredPatients.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-[#718394] font-bold">
                      لا توجد ملفات مرضى مطابقة للبحث.
                    </td>
                  </tr>
                ) : (
                  filteredPatients.map((p) => {
                    const normP = normalizePhone(p.phone);
                    const bCount = allBookings.filter(
                      (b) => b.patientId === p.id || (normP && normalizePhone(b.phone) === normP),
                    ).length;
                    const opCount = operations.filter((o) =>
                      operationBelongsToPatient(o, p),
                    ).length;
                    return (
                      <tr key={p.id} className="hover:bg-[#F5FAFC] transition-colors">
                        <td className="p-3.5 fv-mono font-bold text-[#087F8C]">{p.fileNumber}</td>
                        <td className="p-3.5 font-black text-[#172B3A]">
                          <div>{p.fullName}</div>
                          {p.nationalId && (
                            <div className="text-[10px] text-[#718394] fv-mono">قومي: {p.nationalId}</div>
                          )}
                        </td>
                        <td className="p-3.5 fv-num" dir="ltr">
                          {p.phone}
                          {p.phone2 ? ` / ${p.phone2}` : ''}
                        </td>
                        <td className="p-3.5 text-[#718394]">
                          {p.age ? `${p.age} سنة` : '—'}
                          {p.address ? ` • ${p.address}` : ''}
                        </td>
                        <td className="p-3.5 fv-num">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold ml-1">
                            <UserCheck size={12} /> {bCount} حجز
                          </span>
                          {opCount > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#1769AA]/10 text-[#1769AA] font-bold">
                              <Scissors size={12} /> {opCount} عملية
                            </span>
                          )}
                        </td>
                        <td className="p-3.5 text-center">
                          <div className="inline-flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openPatientEmr(p)}
                              className="fv-btn-primary px-4 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <FileText size={14} /> فتح الملف الطبي
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => openDeleteModal(p)}
                                title="حذف الملف الطبي"
                                className="px-3 py-2 bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 rounded-xl text-xs font-black inline-flex items-center gap-1 cursor-pointer transition-colors"
                              >
                                <Trash2 size={14} /> حذف
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Worklist Tab */}
      {activeSubTab === 'worklist' && (
        <div className="space-y-6">
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
              <h3 className="text-lg font-black text-[#172B3A]">
                سجل الزيارات السريرية والفحوصات ({filteredWorklistEncounters.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px]">
                  <Search className="absolute right-3 top-2.5 text-[#718394]" size={15} />
                  <input
                    type="text"
                    value={worklistSearch}
                    onChange={(e) => setWorklistSearch(e.target.value)}
                    placeholder="بحث بالمريض، الطبيب، الشكوى..."
                    className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl pr-8 pl-3 py-2 text-xs font-bold text-[#172B3A] w-full"
                  />
                </div>
                <select
                  aria-label="تصفية بالطبيب"
                  value={worklistDoctor}
                  onChange={(e) => setWorklistDoctor(e.target.value)}
                  className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl px-3 py-2 text-xs font-bold text-[#172B3A]"
                >
                  <option value="">كل الأطباء</option>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="تصفية بنوع الزيارة"
                  value={worklistTypeFilter}
                  onChange={(e) => setWorklistTypeFilter(e.target.value as '' | EncounterType)}
                  className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl px-3 py-2 text-xs font-bold text-[#172B3A]"
                >
                  <option value="">كل أنواع الزيارات</option>
                  {Object.entries(ENCOUNTER_TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="تصفية بحالة التوثيق"
                  value={worklistStatusFilter}
                  onChange={(e) => setWorklistStatusFilter(e.target.value as any)}
                  className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl px-3 py-2 text-xs font-bold text-[#172B3A]"
                >
                  <option value="">كل حالات التوثيق</option>
                  <option value="draft">مسودة</option>
                  <option value="finalized">معتمد ومغلق</option>
                  <option value="released">مُفرَج</option>
                </select>
                <input
                  type="date"
                  aria-label="تصفية بتاريخ الزيارة"
                  value={worklistDate}
                  onChange={(e) => setWorklistDate(e.target.value)}
                  className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl px-3 py-2 text-xs font-bold text-[#172B3A] fv-num"
                />
                {(worklistSearch || worklistDoctor || worklistDate || worklistTypeFilter || worklistStatusFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setWorklistSearch('');
                      setWorklistDoctor('');
                      setWorklistDate('');
                      setWorklistTypeFilter('');
                      setWorklistStatusFilter('');
                    }}
                    className="text-xs font-bold text-red-600 px-2 hover:underline cursor-pointer"
                  >
                    مسح الفلاتر
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-[#DFEAF0]">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0]">
                  <tr>
                    <th className="p-3 font-bold">التاريخ</th>
                    <th className="p-3 font-bold">المريض</th>
                    <th className="p-3 font-bold">النوع</th>
                    <th className="p-3 font-bold">الطبيب</th>
                    <th className="p-3 font-bold">الشكوى / التقييم</th>
                    <th className="p-3 font-bold">حالة التوثيق</th>
                    <th className="p-3 font-bold text-center">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFEAF0]">
                  {filteredWorklistEncounters.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-[#718394] font-bold">
                        لا توجد زيارات مطابقة.
                      </td>
                    </tr>
                  ) : (
                    filteredWorklistEncounters.map((enc) => {
                      const pat = patientMap.get(enc.patientId);
                      return (
                        <tr key={enc.id} className="hover:bg-[#F5FAFC]">
                          <td className="p-3 fv-num font-bold text-[#172B3A]">{enc.visitDate}</td>
                          <td className="p-3 font-bold text-[#172B3A]">{pat?.fullName || 'مريض'}</td>
                          <td className="p-3">{ENCOUNTER_TYPE_LABELS[enc.encounterType]}</td>
                          <td className="p-3 font-bold text-[#087F8C]">{enc.doctorName || '—'}</td>
                          <td className="p-3 max-w-xs truncate">{enc.chiefComplaint || enc.clinicalAssessment || '—'}</td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                                enc.releaseStatus === 'released'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : enc.clinicalNotesStatus === 'finalized'
                                    ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                              }`}
                            >
                              {RELEASE_STATUS_LABELS[enc.releaseStatus] ||
                                (enc.clinicalNotesStatus === 'finalized' ? 'معتمد ومغلق' : 'مسودة')}
                            </span>
                          </td>
                          <td className="p-3 text-center">
                            {pat && (
                              <button
                                type="button"
                                onClick={() => openPatientEmr(pat)}
                                className="px-3 py-1.5 rounded-lg bg-[#087F8C]/10 text-[#087F8C] font-black hover:bg-[#087F8C]/20 cursor-pointer"
                              >
                                فتح الملف
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="text-base font-black text-[#172B3A]">
                طلبات الفحوصات والتصوير الأخيرة ({filteredWorklistInvestigations.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px]">
                  <Search className="absolute right-3 top-2.5 text-[#718394]" size={15} />
                  <input
                    type="text"
                    value={worklistInvSearch}
                    onChange={(e) => setWorklistInvSearch(e.target.value)}
                    placeholder="بحث باسم المريض أو الفحص أو النتيجة..."
                    className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl pr-8 pl-3 py-2 text-xs font-bold text-[#172B3A] w-full"
                  />
                </div>
                <select
                  aria-label="تصفية بحالة الفحص"
                  value={worklistInvStatusFilter}
                  onChange={(e) => setWorklistInvStatusFilter(e.target.value)}
                  className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl px-3 py-2 text-xs font-bold text-[#172B3A]"
                >
                  <option value="">كل حالات الفحص</option>
                  {Object.entries(INVESTIGATION_STATUS_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                {(worklistInvSearch || worklistInvStatusFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setWorklistInvSearch('');
                      setWorklistInvStatusFilter('');
                    }}
                    className="text-xs font-bold text-red-600 px-2 hover:underline cursor-pointer"
                  >
                    مسح
                  </button>
                )}
              </div>
            </div>
            <div className="overflow-x-auto rounded-2xl border border-[#DFEAF0]">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0]">
                  <tr>
                    <th className="p-3 font-bold">المريض</th>
                    <th className="p-3 font-bold">اسم الفحص</th>
                    <th className="p-3 font-bold">الحالة</th>
                    <th className="p-3 font-bold">النتيجة</th>
                    <th className="p-3 font-bold text-center">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFEAF0]">
                  {filteredWorklistInvestigations.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-[#718394] font-bold">
                        لا توجد فحوصات مطابقة.
                      </td>
                    </tr>
                  ) : (
                    filteredWorklistInvestigations.map((inv) => {
                      const pat = patientMap.get(inv.patientId);
                      return (
                        <tr key={inv.id} className="hover:bg-[#F5FAFC]">
                          <td className="p-3 font-bold">{pat?.fullName || 'مريض'}</td>
                          <td className="p-3 font-bold text-[#087F8C]">{inv.testName}</td>
                          <td className="p-3">{INVESTIGATION_STATUS_LABELS[inv.status] || inv.status}</td>
                          <td className="p-3">{inv.resultText || inv.interpretationNotes || '—'}</td>
                          <td className="p-3 text-center">
                            {pat && (
                              <button
                                type="button"
                                onClick={() => openPatientEmr(pat)}
                                className="px-3 py-1.5 rounded-lg bg-[#087F8C]/10 text-[#087F8C] font-black cursor-pointer"
                              >
                                عرض
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Catalogs Tab */}
      {activeSubTab === 'catalogs' && canManageCatalogs && (
        <EmrCatalogManager
          currentUser={currentUser}
          actor={actor}
          cardClass={cardClass}
          inputClass={inputClass}
          diagnoses={diagnoses}
          investigations={investigationsCatalog}
          medications={medications}
          procedures={procedures}
          templates={templates}
          prescriptionTemplates={prescriptionTemplates}
          anesthesiaOptions={anesthesiaOptions}
          surgicalPresets={surgicalPresets}
          settings={emrSettings}
          mode="catalogs"
          onReload={() => loadData(false)}
        />
      )}

      {/* Settings Tab */}
      {activeSubTab === 'settings' && canManageSettings && (
        <div className="space-y-6">
          <EmrCatalogManager
            currentUser={currentUser}
            actor={actor}
            cardClass={cardClass}
            inputClass={inputClass}
            diagnoses={diagnoses}
            investigations={investigationsCatalog}
            medications={medications}
            procedures={procedures}
            templates={templates}
            prescriptionTemplates={prescriptionTemplates}
            anesthesiaOptions={anesthesiaOptions}
            surgicalPresets={surgicalPresets}
            settings={emrSettings}
            mode="settings"
            onReload={() => loadData(false)}
          />
          <DeviceSettingsPanel
            currentUser={currentUser}
            actor={actor}
            selectedBranchId={selectedBranchId}
            cardClass={cardClass}
            inputClass={inputClass}
          />
        </div>
      )}
      {deleteConfirmationModal}
    </div>
  );
}
