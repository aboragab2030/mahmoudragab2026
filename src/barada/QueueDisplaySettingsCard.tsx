import React, { useEffect, useState } from 'react';
import { ExternalLink, Save, Tv } from 'lucide-react';
import { toast } from 'sonner';
import {
  loadQueueDisplaySettings,
  saveQueueDisplaySettings,
} from './clinicalStageService';
import type { QueueDisplaySettingsRecord } from './patientQueueTypes';
import type { StaffActor } from './patientsService';
import { hasQueuePermission, type PermissionUser } from './permissions';

interface QueueDisplaySettingsCardProps {
  currentUser: PermissionUser;
  actor: StaffActor;
  selectedBranchId?: string;
  cardClass: string;
  inputClass: string;
}

export const QueueDisplaySettingsCard: React.FC<QueueDisplaySettingsCardProps> = ({
  currentUser,
  actor,
  selectedBranchId = 'all',
  cardClass,
  inputClass,
}) => {
  const canManageDisplay = hasQueuePermission(currentUser, 'queue_manage_public_display');
  const [draft, setDraft] = useState<QueueDisplaySettingsRecord>({
    branchId: selectedBranchId !== 'all' ? selectedBranchId : null,
    displayTitle: 'شاشة انتظار المرضى',
    showMaskedName: false,
    showDoctorName: true,
    showRoomLabel: true,
    showStageLabel: true,
    refreshSeconds: 10,
    announcementText: '',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void loadQueueDisplaySettings(selectedBranchId)
      .then((loaded) => setDraft(loaded))
      .catch(() => undefined);
  }, [selectedBranchId]);

  if (!canManageDisplay) return null;

  const displayUrl =
    selectedBranchId && selectedBranchId !== 'all'
      ? `/queue-display?branch=${encodeURIComponent(selectedBranchId)}`
      : '/queue-display';

  return (
    <div className={`${cardClass} mt-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h3 className="text-lg font-black text-[#172B3A] flex items-center gap-2">
          <Tv size={20} className="text-[#087F8C]" /> إعدادات شاشة عرض الانتظار العامة (TV)
        </h3>
        <a
          href={displayUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="px-3.5 py-2 rounded-xl bg-[#087F8C]/10 text-[#087F8C] text-xs font-black flex items-center gap-1.5 hover:bg-[#087F8C]/20"
        >
          <ExternalLink size={14} /> فتح شاشة الانتظار
        </a>
      </div>

      <p className="text-xs text-[#718394] font-semibold mb-4">
        حفاظاً على خصوصية المرضى، لا تعرض الشاشة العامة أي تشخيصات أو قياسات أو أرقام هواتف أو عناوين مطلقاً.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div>
          <label className="font-bold text-[#718394] mb-1 block">عنوان الشاشة</label>
          <input
            type="text"
            value={draft.displayTitle}
            onChange={(e) => setDraft({ ...draft, displayTitle: e.target.value })}
            className={inputClass}
          />
        </div>
        <div>
          <label className="font-bold text-[#718394] mb-1 block">معدل التحديث التلقائي (بالثواني)</label>
          <input
            type="number"
            min={5}
            max={120}
            value={draft.refreshSeconds}
            onChange={(e) =>
              setDraft({ ...draft, refreshSeconds: Math.min(120, Math.max(5, Number(e.target.value) || 10)) })
            }
            className={`${inputClass} fv-num`}
          />
        </div>
        <div className="md:col-span-2">
          <label className="font-bold text-[#718394] mb-1 block">رسالة ترحيب أو تنبيه أسفل الشاشة</label>
          <input
            type="text"
            value={draft.announcementText || ''}
            onChange={(e) => setDraft({ ...draft, announcementText: e.target.value })}
            placeholder="نرحب بكم في مركز برادة للعيون..."
            className={inputClass}
          />
        </div>
        <label className="flex items-center gap-2.5 p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] cursor-pointer">
          <input
            type="checkbox"
            checked={draft.showMaskedName}
            onChange={(e) => setDraft({ ...draft, showMaskedName: e.target.checked })}
          />
          <span className="font-bold text-[#172B3A]">إظهار الاسم المختصر (الأول + حرف) بدلاً من رقم الدور فقط</span>
        </label>
        <label className="flex items-center gap-2.5 p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] cursor-pointer">
          <input
            type="checkbox"
            checked={draft.showDoctorName}
            onChange={(e) => setDraft({ ...draft, showDoctorName: e.target.checked })}
          />
          <span className="font-bold text-[#172B3A]">إظهار اسم الطبيب</span>
        </label>
        <label className="flex items-center gap-2.5 p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] cursor-pointer">
          <input
            type="checkbox"
            checked={draft.showRoomLabel}
            onChange={(e) => setDraft({ ...draft, showRoomLabel: e.target.checked })}
          />
          <span className="font-bold text-[#172B3A]">إظهار رقم الغرفة / العيادة</span>
        </label>
        <label className="flex items-center gap-2.5 p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] cursor-pointer">
          <input
            type="checkbox"
            checked={draft.showStageLabel}
            onChange={(e) => setDraft({ ...draft, showStageLabel: e.target.checked })}
          />
          <span className="font-bold text-[#172B3A]">إظهار المرحلة العامة (انتظار / قياسات / كشف)</span>
        </label>
      </div>

      <div className="mt-4 flex justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            try {
              const saved = await saveQueueDisplaySettings(
                currentUser,
                { ...draft, branchId: selectedBranchId !== 'all' ? selectedBranchId : null },
                actor,
              );
              setDraft(saved);
              toast.success('تم حفظ إعدادات شاشة الانتظار العامة');
            } catch (err: any) {
              toast.error(err?.message || 'تعذر حفظ إعدادات شاشة العرض');
            } finally {
              setSaving(false);
            }
          }}
          className="px-5 py-2.5 bg-[#087F8C] hover:bg-[#066974] text-white rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer"
        >
          <Save size={15} /> {saving ? 'جاري الحفظ...' : 'حفظ إعدادات الشاشة'}
        </button>
      </div>
    </div>
  );
};
