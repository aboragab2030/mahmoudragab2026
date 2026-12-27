import React from 'react';
import { FolderOpen, History, UserCheck } from 'lucide-react';
import {
  CLINICAL_STAGE_KEYS,
  CLINICAL_STAGE_LABELS,
  CLINICAL_STAGE_SHORT_LABELS,
  CLINICAL_STAGE_STATUS_BADGES,
  type QueueEntryRecord,
  type QueueJourneyEventRecord,
} from './patientQueueTypes';
import {
  formatCountdownMMSS,
  getActiveClinicalStageKey,
  getDilationRemainingSeconds,
  getStageDurationSeconds,
  resolveEntryStageStates,
} from './clinicalStageService';
import { computeEntryWaitingMinutes, formatMinutesArabic } from './patientQueueService';

interface QueueClinicalTableProps {
  entries: QueueEntryRecord[];
  journeyEvents: QueueJourneyEventRecord[];
  branchNameById: Map<string, string>;
  nowTick: number;
  canMarkArrived: boolean;
  canOpenEmr: boolean;
  busyId: string | null;
  onMarkArrived: (entry: QueueEntryRecord) => void;
  onOpenEmr: (entry: QueueEntryRecord) => void;
  onViewHistory: (entry: QueueEntryRecord) => void;
}

export const QueueClinicalTable: React.FC<QueueClinicalTableProps> = ({
  entries,
  journeyEvents,
  branchNameById,
  nowTick,
  canMarkArrived,
  canOpenEmr,
  busyId,
  onMarkArrived,
  onOpenEmr,
  onViewHistory,
}) => {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-right text-[11px] min-w-[1280px]">
        <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0]">
          <tr>
            <th className="p-2.5 font-black">الدور</th>
            <th className="p-2.5 font-black">اسم المريض</th>
            <th className="p-2.5 font-black">كود الملف</th>
            <th className="p-2.5 font-black">الطبيب</th>
            <th className="p-2.5 font-black">الفرع</th>
            <th className="p-2.5 font-black">وقت الموعد</th>
            <th className="p-2.5 font-black">وقت الوصول</th>
            <th className="p-2.5 font-black">1. {CLINICAL_STAGE_SHORT_LABELS.measurements}</th>
            <th className="p-2.5 font-black">2. {CLINICAL_STAGE_SHORT_LABELS.preparation}</th>
            <th className="p-2.5 font-black">3. {CLINICAL_STAGE_SHORT_LABELS.dilation}</th>
            <th className="p-2.5 font-black">4. {CLINICAL_STAGE_SHORT_LABELS.consultant}</th>
            <th className="p-2.5 font-black">المرحلة الحالية</th>
            <th className="p-2.5 font-black">إجمالي الانتظار</th>
            <th className="p-2.5 font-black">مدة المرحلة</th>
            <th className="p-2.5 font-black">الموظف المسؤول</th>
            <th className="p-2.5 font-black text-center">إجراءات</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#DFEAF0]">
          {entries.map((entry) => {
            const stages = resolveEntryStageStates(entry);
            const activeKey = getActiveClinicalStageKey(entry);
            const waitMins = computeEntryWaitingMinutes(entry, journeyEvents, nowTick);
            const stageSecs = activeKey ? getStageDurationSeconds(stages[activeKey], nowTick) : null;
            const dilationRem = getDilationRemainingSeconds(entry, nowTick);
            const branchLabel = (entry.branchId && branchNameById.get(entry.branchId)) || '—';
            const activeActor =
              (activeKey && stages[activeKey].actorName) || entry.lastUpdatedByName || '—';

            return (
              <tr key={entry.id} className="hover:bg-[#F5FAFC]/80">
                <td className="p-2.5 font-black text-[#087F8C] fv-num">#{entry.queueNumber}</td>
                <td className="p-2.5 font-black text-[#172B3A]">{entry.patientName}</td>
                <td className="p-2.5 font-bold text-[#718394] fv-num">{entry.patientCode || '—'}</td>
                <td className="p-2.5 font-bold text-[#172B3A]">{entry.doctorName}</td>
                <td className="p-2.5 font-bold text-[#718394]">{branchLabel}</td>
                <td className="p-2.5 fv-num">{entry.appointmentTime || '—'}</td>
                <td className="p-2.5 fv-num">
                  {entry.arrivedAt
                    ? new Date(entry.arrivedAt).toLocaleTimeString('ar-EG', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : '—'}
                </td>
                {CLINICAL_STAGE_KEYS.map((key) => {
                  const st = stages[key];
                  return (
                    <td key={key} className="p-2">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded-full border font-bold text-[10px] whitespace-nowrap ${
                          CLINICAL_STAGE_STATUS_BADGES[st.status]
                        }`}
                      >
                        {st.status}
                        {key === 'dilation' && st.status === 'جارية' && dilationRem > 0
                          ? ` (${formatCountdownMMSS(dilationRem)})`
                          : ''}
                      </span>
                    </td>
                  );
                })}
                <td className="p-2.5 font-black text-[#087F8C]">
                  {entry.clinicalStage || (activeKey ? CLINICAL_STAGE_LABELS[activeKey] : entry.currentStage)}
                </td>
                <td className="p-2.5 fv-num font-bold">
                  {waitMins !== null ? formatMinutesArabic(waitMins) : '—'}
                </td>
                <td className="p-2.5 fv-num font-bold">
                  {stageSecs !== null ? `${Math.floor(stageSecs / 60)} د` : '—'}
                </td>
                <td className="p-2.5 font-bold text-[#718394]">{activeActor}</td>
                <td className="p-2.5">
                  <div className="flex items-center justify-center gap-1">
                    {canMarkArrived && entry.primaryStatus === 'تم الحجز' && (
                      <button
                        type="button"
                        disabled={busyId === entry.id}
                        onClick={() => onMarkArrived(entry)}
                        title="وصل المريض وفتح الملف الطبي"
                        className="px-2 py-1 rounded-lg bg-sky-600 text-white font-black text-[10px] flex items-center gap-1 cursor-pointer"
                      >
                        <UserCheck size={12} /> وصول
                      </button>
                    )}
                    {canOpenEmr && (
                      <button
                        type="button"
                        onClick={() => onOpenEmr(entry)}
                        title="فتح الملف الطبي"
                        className="px-2 py-1 rounded-lg bg-[#087F8C]/10 text-[#087F8C] font-black text-[10px] flex items-center gap-1 cursor-pointer"
                      >
                        <FolderOpen size={12} /> EMR
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onViewHistory(entry)}
                      title="سجل المراحل"
                      className="p-1 rounded-lg bg-[#F5FAFC] border border-[#DFEAF0] text-[#172B3A] cursor-pointer"
                    >
                      <History size={12} />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
