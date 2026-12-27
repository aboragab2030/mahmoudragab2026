import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Droplets,
  Eye,
  History,
  Play,
  ShieldCheck,
  SkipForward,
  Stethoscope,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  CLINICAL_STAGE_KEYS,
  CLINICAL_STAGE_LABELS,
  CLINICAL_STAGE_STATUS_BADGES,
  type ClinicalStageKey,
  type ClinicalStageStatus,
  type QueueEntryRecord,
} from './patientQueueTypes';
import {
  canCompleteDilationStage,
  checkPermissionForClinicalAction,
  findQueueEntryByBookingOrId,
  formatCountdownMMSS,
  getDilationRemainingSeconds,
  linkEncounterToQueueEntry,
  resolveEntryStageStates,
  transitionQueueClinicalStage,
} from './clinicalStageService';
import {
  approveDeviceImportIntoEmr,
  listDeviceMeasurementImports,
  rejectDeviceImport,
} from './deviceIntegrationService';
import {
  DEVICE_MATCH_STATUS_LABELS,
  type DeviceMeasurementImportRecord,
} from './deviceIntegrationTypes';
import type { StaffActor } from './patientsService';
import { hasDevicePermission, type PermissionUser } from './permissions';

interface EmrClinicalStageBarProps {
  currentUser: PermissionUser;
  actor: StaffActor;
  patientId: string;
  medicalRecordId: string;
  encounterId?: string;
  bookingId?: string;
  queueEntryId?: string;
  vaCount: number;
  refractionCount: number;
  iopCount: number;
  onMeasurementsChanged?: () => void;
  onOpenJourneyHistory?: (entryId: string) => void;
}

export const EmrClinicalStageBar: React.FC<EmrClinicalStageBarProps> = ({
  currentUser,
  actor,
  patientId,
  medicalRecordId,
  encounterId,
  bookingId,
  queueEntryId,
  vaCount,
  refractionCount,
  iopCount,
  onMeasurementsChanged,
  onOpenJourneyHistory,
}) => {
  const [queueEntry, setQueueEntry] = useState<QueueEntryRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [pendingImports, setPendingImports] = useState<DeviceMeasurementImportRecord[]>([]);

  // Modal states
  const [activeDialog, setActiveDialog] = useState<
    null | 'prep' | 'dilation_admin' | 'skip_dilation' | 'correct'
  >(null);
  const [prepNotes, setPrepNotes] = useState('');
  const [prepRequiresDilation, setPrepRequiresDilation] = useState<boolean>(true);
  const [dropName, setDropName] = useState('Tropicamide 1%');
  const [dropDosage, setDropDosage] = useState('قطرة واحدة');
  const [dropEye, setDropEye] = useState<'OD' | 'OS' | 'OU'>('OU');
  const [dropWaitMinutes, setDropWaitMinutes] = useState(20);
  const [dropInstructions, setDropInstructions] = useState('');
  const [skipReason, setSkipReason] = useState('');
  const [correctStage, setCorrectStage] = useState<ClinicalStageKey>('measurements');
  const [correctStatus, setCorrectStatus] = useState<ClinicalStageStatus>('مكتملة');
  const [correctReason, setCorrectReason] = useState('');

  const loadEntryAndImports = useCallback(async () => {
    setLoading(true);
    try {
      const entry = await findQueueEntryByBookingOrId({ queueEntryId, bookingId });
      setQueueEntry(entry);
      if (entry && encounterId && entry.activeEncounterId !== encounterId) {
        void linkEncounterToQueueEntry(entry.id, encounterId, actor, false);
      }
      if (
        hasDevicePermission(currentUser, 'devices_approve_pending_imports') ||
        hasDevicePermission(currentUser, 'emr_stage_measurements_manage')
      ) {
        const imports = await listDeviceMeasurementImports({
          patientId,
          status: 'pending_review',
        });
        setPendingImports(imports);
      }
    } catch {
      // Quietly ignore if migration 0057 isn't applied yet
    } finally {
      setLoading(false);
    }
  }, [queueEntryId, bookingId, encounterId, actor, patientId, currentUser]);

  useEffect(() => {
    void loadEntryAndImports();
  }, [loadEntryAndImports]);

  // Tick every second only when dilation waiting timer is active
  const dilationRemaining = queueEntry
    ? getDilationRemainingSeconds(queueEntry, nowTick)
    : 0;

  useEffect(() => {
    if (!queueEntry?.dilationRequired || dilationRemaining <= 0) return;
    const t = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [queueEntry?.dilationRequired, dilationRemaining]);

  if (!queueEntry && pendingImports.length === 0) {
    if (loading) return null;
    return null;
  }

  const stageStates = queueEntry ? resolveEntryStageStates(queueEntry) : null;

  const runStageTransition = async (params: Parameters<typeof transitionQueueClinicalStage>[0]) => {
    setBusy(true);
    try {
      const updated = await transitionQueueClinicalStage(params);
      setQueueEntry(updated);
      toast.success('تم تحديث المرحلة الطبية وحفظ سجل الرحلة');
      setActiveDialog(null);
      setPrepNotes('');
      setSkipReason('');
      setCorrectReason('');
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تحديث المرحلة الطبية');
    } finally {
      setBusy(false);
    }
  };

  const canApproveDevice = hasDevicePermission(currentUser, 'devices_approve_pending_imports');

  return (
    <div className="space-y-3">
      {queueEntry && stageStates && (
        <div className="bg-white border border-[#DFEAF0] rounded-2xl p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-xs font-black text-[#087F8C] bg-[#087F8C]/10 px-2.5 py-1 rounded-full">
                <Stethoscope size={13} />
                مسار الزيارة الإكلينيكي (دور #{queueEntry.queueNumber})
              </span>
              {queueEntry.displayToken && (
                <span className="text-[11px] font-bold text-[#718394] fv-num">
                  رمز الشاشة: {queueEntry.displayToken}
                </span>
              )}
              <span className="text-[11px] font-bold text-[#718394]">
                VA: {vaCount} • انكسار: {refractionCount} • ضغط: {iopCount}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {checkPermissionForClinicalAction(currentUser, 'measurements', 'correct') && (
                <button
                  type="button"
                  onClick={() => setActiveDialog('correct')}
                  className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold hover:bg-amber-100 cursor-pointer"
                >
                  تصحيح / تخطي موثق
                </button>
              )}
              {onOpenJourneyHistory && (
                <button
                  type="button"
                  onClick={() => onOpenJourneyHistory(queueEntry.id)}
                  className="px-2.5 py-1 rounded-lg bg-[#F5FAFC] text-[#172B3A] border border-[#DFEAF0] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <History size={12} /> سجل المراحل
                </button>
              )}
            </div>
          </div>

          {/* 4 Compact Stage Pills */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {CLINICAL_STAGE_KEYS.map((key, idx) => {
              const st = stageStates[key];
              const badge = CLINICAL_STAGE_STATUS_BADGES[st.status];
              return (
                <div
                  key={key}
                  className={`rounded-xl border px-3 py-2 text-xs ${badge}`}
                >
                  <div className="flex items-center justify-between gap-1 font-black">
                    <span>
                      {idx + 1}. {CLINICAL_STAGE_LABELS[key]}
                    </span>
                    {st.status === 'مكتملة' && <CheckCircle2 size={14} />}
                    {key === 'dilation' && st.status === 'جارية' && dilationRemaining > 0 && (
                      <span className="fv-num inline-flex items-center gap-0.5 text-[10px] bg-white/80 px-1.5 py-0.5 rounded-full">
                        <Clock size={10} /> {formatCountdownMMSS(dilationRemaining)}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] font-bold mt-0.5 opacity-90">
                    الحالة: {st.status}
                    {st.actorName ? ` • ${st.actorName}` : ''}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Primary Next-Step Actions */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {stageStates.measurements.status !== 'مكتملة' &&
              checkPermissionForClinicalAction(currentUser, 'measurements', 'complete') && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runStageTransition({
                      user: currentUser,
                      entry: queueEntry,
                      stageKey: 'measurements',
                      status: 'مكتملة',
                      autoAdvanceNext: 'preparation',
                      activeEncounterId: encounterId,
                      actor,
                      notes: `تم إنهاء القياسات (VA: ${vaCount}, Refraction: ${refractionCount}, IOP: ${iopCount})`,
                    })
                  }
                  className="px-3.5 py-1.5 rounded-xl bg-[#087F8C] text-white text-xs font-black hover:bg-[#066570] disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 size={14} /> إنهاء القياسات والانتقال للتحضير
                </button>
              )}

            {stageStates.measurements.status === 'مكتملة' &&
              stageStates.preparation.status !== 'مكتملة' &&
              checkPermissionForClinicalAction(currentUser, 'preparation', 'manage') && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setActiveDialog('prep')}
                  className="px-3.5 py-1.5 rounded-xl bg-sky-600 text-white text-xs font-black hover:bg-sky-700 disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
                >
                  <Play size={14} /> إكمال التحضير وقرار التوسيع
                </button>
              )}

            {stageStates.preparation.status === 'مكتملة' &&
              queueEntry.dilationRequired !== false &&
              stageStates.dilation.status !== 'مكتملة' &&
              stageStates.dilation.status !== 'غير مطلوبة' && (
                <>
                  {!queueEntry.dilationAdministeredAt &&
                    checkPermissionForClinicalAction(currentUser, 'dilation', 'manage') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setActiveDialog('dilation_admin')}
                        className="px-3.5 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-black hover:bg-indigo-700 disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
                      >
                        <Droplets size={14} /> تسجيل إعطاء قطرة التوسيع
                      </button>
                    )}
                  {queueEntry.dilationAdministeredAt &&
                    checkPermissionForClinicalAction(currentUser, 'dilation', 'complete') && (
                      <button
                        type="button"
                        disabled={busy || !canCompleteDilationStage(queueEntry, nowTick).allowed}
                        onClick={() =>
                          void runStageTransition({
                            user: currentUser,
                            entry: queueEntry,
                            stageKey: 'dilation',
                            status: 'مكتملة',
                            autoAdvanceNext: 'consultant',
                            activeEncounterId: encounterId,
                            actor,
                            notes: 'اكتملت فترة انتظار قطرة التوسيع وتم التحويل لكشف الاستشاري',
                          })
                        }
                        className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-black hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 size={14} />
                        {dilationRemaining > 0
                          ? `بانتظار اكتمال التوسيع (${formatCountdownMMSS(dilationRemaining)})`
                          : 'إنهاء التوسيع والانتقال للاستشاري'}
                      </button>
                    )}
                  {checkPermissionForClinicalAction(currentUser, 'dilation', 'complete') && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setActiveDialog('skip_dilation')}
                      className="px-3 py-1.5 rounded-xl bg-zinc-100 text-zinc-700 border border-zinc-300 text-xs font-bold hover:bg-zinc-200 flex items-center gap-1 cursor-pointer"
                    >
                      <SkipForward size={13} /> قطرة التوسيع غير مطلوبة
                    </button>
                  )}
                </>
              )}

            {(stageStates.dilation.status === 'مكتملة' ||
              stageStates.dilation.status === 'غير مطلوبة') &&
              queueEntry.primaryStatus !== 'تم إنهاء الزيارة' &&
              checkPermissionForClinicalAction(currentUser, 'consultant', 'complete') && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runStageTransition({
                      user: currentUser,
                      entry: queueEntry,
                      stageKey: 'consultant',
                      status: 'مكتملة',
                      primaryStatus: 'تم إنهاء الزيارة',
                      activeEncounterId: encounterId,
                      actor,
                      notes: 'تم اعتماد كشف الاستشاري وإنهاء الزيارة من الملف الطبي',
                    })
                  }
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-black hover:bg-emerald-700 disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
                >
                  <ShieldCheck size={14} /> اعتماد كشف الاستشاري وإنهاء الزيارة
                </button>
              )}
          </div>
        </div>
      )}

      {/* Pending Device Measurement Imports waiting for staff confirmation */}
      {pendingImports.length > 0 && encounterId && (
        <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-3.5 space-y-2">
          <div className="flex items-center gap-2 text-xs font-black text-amber-900">
            <AlertTriangle size={15} />
            قراءات أجهزة طبية بانتظار المراجعة والاعتماد ({pendingImports.length})
          </div>
          <div className="space-y-2">
            {pendingImports.map((imp) => {
              const p = imp.normalizedPayload;
              return (
                <div
                  key={imp.id}
                  className="bg-white border border-amber-200 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-black text-[#172B3A]">
                      {imp.measurementType} • العين: {p.eye || imp.eye || 'OU'}
                      {p.sph !== null && p.sph !== undefined ? ` • SPH: ${p.sph}` : ''}
                      {p.cyl !== null && p.cyl !== undefined ? ` • CYL: ${p.cyl}` : ''}
                      {p.axis !== null && p.axis !== undefined ? ` • AXIS: ${p.axis}` : ''}
                      {p.iopMmhg !== null && p.iopMmhg !== undefined ? ` • IOP: ${p.iopMmhg} mmHg` : ''}
                      {p.vaValue ? ` • VA: ${p.vaValue}` : ''}
                    </div>
                    <div className="text-[11px] text-amber-800 font-bold">
                      {DEVICE_MATCH_STATUS_LABELS[imp.matchStatus]} — {imp.matchReason || 'تحقق قبل الحفظ'}
                    </div>
                  </div>
                  {canApproveDevice && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await approveDeviceImportIntoEmr({
                              user: currentUser,
                              item: imp,
                              medicalRecordId,
                              encounterId,
                              patientId,
                              actor,
                            });
                            toast.success('تم اعتماد القراءة وحفظها في الملف الطبي');
                            await loadEntryAndImports();
                            onMeasurementsChanged?.();
                          } catch (err: any) {
                            toast.error(err?.message || 'تعذر اعتماد القراءة');
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-black text-[11px] hover:bg-emerald-700 cursor-pointer"
                      >
                        اعتماد وحفظ
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await rejectDeviceImport({
                              user: currentUser,
                              importId: imp.id,
                              actor,
                              reviewNotes: 'تم رفض القراءة من داخل الملف الطبي للمريض',
                            });
                            toast.success('تم رفض القراءة بنجاح');
                            await loadEntryAndImports();
                          } catch (err: any) {
                            toast.error(err?.message || 'تعذر رفض القراءة');
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-black text-[11px] hover:bg-rose-100 cursor-pointer"
                      >
                        رفض
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Stage Dialogs */}
      {activeDialog && queueEntry && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#DFEAF0] shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-black text-[#172B3A] flex items-center gap-2">
                <Eye size={16} className="text-[#087F8C]" />
                {activeDialog === 'prep' && 'إكمال مرحلة التحضير وقرار قطرة التوسيع'}
                {activeDialog === 'dilation_admin' && 'تسجيل إعطاء قطرة التوسيع'}
                {activeDialog === 'skip_dilation' && 'تأكيد عدم الحاجة لقطرة التوسيع'}
                {activeDialog === 'correct' && 'تصحيح أو تخطي مرحلة طبية (موثق)'}
              </h4>
              <button
                type="button"
                onClick={() => setActiveDialog(null)}
                className="p-1 text-[#718394] hover:text-[#172B3A] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {activeDialog === 'prep' && (
              <div className="space-y-3 text-xs">
                <label className="block font-bold text-[#172B3A]">ملاحظات التحضير (الهوية، الحساسية، الشكوى):</label>
                <textarea
                  value={prepNotes}
                  onChange={(e) => setPrepNotes(e.target.value)}
                  rows={3}
                  className="w-full rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] p-2.5 text-xs font-bold text-[#172B3A]"
                  placeholder="تم التحقق من هوية المريض ومراجعة الحساسية والقياسات الأولية..."
                />
                <div className="flex items-center gap-3 pt-1">
                  <label className="flex items-center gap-1.5 font-bold cursor-pointer">
                    <input
                      type="radio"
                      checked={prepRequiresDilation}
                      onChange={() => setPrepRequiresDilation(true)}
                    />
                    يحتاج قطرة توسيع
                  </label>
                  <label className="flex items-center gap-1.5 font-bold cursor-pointer">
                    <input
                      type="radio"
                      checked={!prepRequiresDilation}
                      onChange={() => setPrepRequiresDilation(false)}
                    />
                    لا يحتاج قطرة توسيع (انتقال مباشر للاستشاري)
                  </label>
                </div>
                {!prepRequiresDilation && (
                  <input
                    type="text"
                    value={skipReason}
                    onChange={(e) => setSkipReason(e.target.value)}
                    placeholder="سبب عدم الحاجة لقطرة التوسيع (إلزامي)"
                    className="w-full rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] p-2.5 text-xs font-bold text-[#172B3A]"
                  />
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (!prepRequiresDilation && !skipReason.trim()) {
                      toast.error('يرجى كتابة سبب عدم الحاجة لقطرة التوسيع');
                      return;
                    }
                    void runStageTransition({
                      user: currentUser,
                      entry: queueEntry,
                      stageKey: 'preparation',
                      status: 'مكتملة',
                      autoAdvanceNext: prepRequiresDilation ? 'dilation' : 'consultant',
                      activeEncounterId: encounterId,
                      actor,
                      notes: prepNotes || 'اكتمل التحضير',
                      dilationPatch: {
                        dilationRequired: prepRequiresDilation,
                        dilationDecidedByName: actor.name || 'طبيب',
                        dilationSkipReason: prepRequiresDilation ? undefined : skipReason.trim(),
                      },
                    });
                  }}
                  className="w-full py-2.5 rounded-xl bg-[#087F8C] text-white font-black text-xs cursor-pointer"
                >
                  حفظ التحضير والمتابعة
                </button>
              </div>
            )}

            {activeDialog === 'dilation_admin' && (
              <div className="space-y-2.5 text-xs">
                <input
                  type="text"
                  value={dropName}
                  onChange={(e) => setDropName(e.target.value)}
                  placeholder="اسم قطرة التوسيع"
                  className="w-full rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] p-2.5 font-bold"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={dropDosage}
                    onChange={(e) => setDropDosage(e.target.value)}
                    placeholder="الجرعة"
                    className="w-full rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] p-2.5 font-bold"
                  />
                  <select
                    value={dropEye}
                    onChange={(e) => setDropEye(e.target.value as 'OD' | 'OS' | 'OU')}
                    className="w-full rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] p-2.5 font-bold"
                  >
                    <option value="OU">العينان معاً (OU)</option>
                    <option value="OD">العين اليمنى (OD)</option>
                    <option value="OS">العين اليسرى (OS)</option>
                  </select>
                </div>
                <label className="block font-bold">
                  مدة الانتظار بالدقائق قبل الاستشاري:
                  <input
                    type="number"
                    min={5}
                    max={90}
                    value={dropWaitMinutes}
                    onChange={(e) => setDropWaitMinutes(Number(e.target.value) || 20)}
                    className="mt-1 w-full rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] p-2.5 font-bold fv-num"
                  />
                </label>
                <input
                  type="text"
                  value={dropInstructions}
                  onChange={(e) => setDropInstructions(e.target.value)}
                  placeholder="تعليمات للمريض (اختياري)"
                  className="w-full rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] p-2.5 font-bold"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const now = new Date();
                    const ready = new Date(now.getTime() + Math.max(5, dropWaitMinutes) * 60000);
                    void runStageTransition({
                      user: currentUser,
                      entry: queueEntry,
                      stageKey: 'dilation',
                      status: 'جارية',
                      activeEncounterId: encounterId,
                      actor,
                      notes: `تم إعطاء ${dropName} (${dropEye}) — انتظار ${dropWaitMinutes} دقيقة`,
                      dilationPatch: {
                        dilationRequired: true,
                        dilationDropName: dropName,
                        dilationDosage: dropDosage,
                        dilationEye: dropEye,
                        dilationAdministeredAt: now.toISOString(),
                        dilationAdministeredByName: actor.name || 'موظف',
                        dilationWaitMinutes: Math.max(5, dropWaitMinutes),
                        dilationReadyAt: ready.toISOString(),
                        dilationInstructions: dropInstructions,
                      },
                    });
                  }}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 text-white font-black text-xs cursor-pointer"
                >
                  تأكيد إعطاء القطرة وبدء المؤقت
                </button>
              </div>
            )}

            {activeDialog === 'skip_dilation' && (
              <div className="space-y-3 text-xs">
                <textarea
                  value={skipReason}
                  onChange={(e) => setSkipReason(e.target.value)}
                  rows={3}
                  placeholder="سبب تأكيد عدم الحاجة لقطرة التوسيع (إلزامي)..."
                  className="w-full rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] p-2.5 font-bold"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (!skipReason.trim()) {
                      toast.error('يرجى إدخال سبب عدم الحاجة لقطرة التوسيع');
                      return;
                    }
                    void runStageTransition({
                      user: currentUser,
                      entry: queueEntry,
                      stageKey: 'dilation',
                      status: 'غير مطلوبة',
                      autoAdvanceNext: 'consultant',
                      activeEncounterId: encounterId,
                      actor,
                      reason: skipReason.trim(),
                      dilationPatch: {
                        dilationRequired: false,
                        dilationSkipReason: skipReason.trim(),
                        dilationDecidedByName: actor.name || 'طبيب',
                      },
                    });
                  }}
                  className="w-full py-2.5 rounded-xl bg-[#087F8C] text-white font-black text-xs cursor-pointer"
                >
                  تأكيد التخطي والانتقال للاستشاري
                </button>
              </div>
            )}

            {activeDialog === 'correct' && (
              <div className="space-y-3 text-xs">
                <select
                  value={correctStage}
                  onChange={(e) => setCorrectStage(e.target.value as ClinicalStageKey)}
                  className="w-full rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] p-2.5 font-bold"
                >
                  {CLINICAL_STAGE_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {CLINICAL_STAGE_LABELS[k]}
                    </option>
                  ))}
                </select>
                <select
                  value={correctStatus}
                  onChange={(e) => setCorrectStatus(e.target.value as ClinicalStageStatus)}
                  className="w-full rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] p-2.5 font-bold"
                >
                  <option value="لم تبدأ">لم تبدأ</option>
                  <option value="جارية">جارية</option>
                  <option value="مكتملة">مكتملة</option>
                  <option value="غير مطلوبة">غير مطلوبة</option>
                  <option value="متوقفة / تحتاج مراجعة">متوقفة / تحتاج مراجعة</option>
                </select>
                <textarea
                  value={correctReason}
                  onChange={(e) => setCorrectReason(e.target.value)}
                  rows={3}
                  placeholder="مبرر التصحيح أو التخطي (إلزامي ويُحفظ في سجل الرحلة)..."
                  className="w-full rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] p-2.5 font-bold"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (!correctReason.trim()) {
                      toast.error('يجب كتابة مبرر التصحيح');
                      return;
                    }
                    void runStageTransition({
                      user: currentUser,
                      entry: queueEntry,
                      stageKey: correctStage,
                      status: correctStatus,
                      activeEncounterId: encounterId,
                      actor,
                      isCorrection: true,
                      reason: correctReason.trim(),
                    });
                  }}
                  className="w-full py-2.5 rounded-xl bg-amber-600 text-white font-black text-xs cursor-pointer"
                >
                  حفظ التصحيح الموثق
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
