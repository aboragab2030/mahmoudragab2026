import React, { useCallback, useEffect, useState } from 'react';
import { Maximize2, Minimize2, RefreshCw, Tv, Volume2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { loadPublicQueueDisplay } from './clinicalStageService';
import type { PublicQueueDisplayPayload } from './patientQueueTypes';

interface PublicQueueDisplayProps {
  initialBranchId?: string | null;
}

/**
 * Standalone, read-only, privacy-safe patient-facing queue display screen.
 * Designed for waiting-room TVs/tablets.
 * Fetches exclusively from the restricted SECURITY DEFINER RPC `get_public_queue_display`
 * which returns NO diagnoses, measurements, phone numbers, addresses, or full medical records.
 */
export const PublicQueueDisplay: React.FC<PublicQueueDisplayProps> = ({ initialBranchId }) => {
  const [branchId] = useState<string | null>(() => {
    if (initialBranchId && initialBranchId !== 'all') return initialBranchId;
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search).get('branch');
      return p && p !== 'all' ? p : null;
    }
    return null;
  });

  const [payload, setPayload] = useState<PublicQueueDisplayPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [clock, setClock] = useState(() => new Date());

  const fetchDisplay = useCallback(async () => {
    try {
      const data = await loadPublicQueueDisplay(branchId);
      setPayload(data);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'تعذر الاتصال بشاشة الانتظار');
    }
  }, [branchId]);

  useEffect(() => {
    void fetchDisplay();
    const intervalMs = Math.max(5, payload?.settings.refreshSeconds || 10) * 1000;
    const poll = window.setInterval(() => void fetchDisplay(), intervalMs);

    // Best-effort realtime trigger; polling above guarantees freshness even if realtime is blocked
    const channel = supabase
      .channel(`public-queue-display-${branchId || 'all'}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'patient_queue_entries' },
        () => void fetchDisplay(),
      )
      .subscribe();

    const clockTimer = window.setInterval(() => setClock(new Date()), 1000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(clockTimer);
      void supabase.removeChannel(channel);
    };
  }, [fetchDisplay, branchId, payload?.settings.refreshSeconds]);

  const toggleFullscreen = () => {
    if (typeof document === 'undefined') return;
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().then(() => setIsFullscreen(true));
    } else {
      void document.exitFullscreen?.().then(() => setIsFullscreen(false));
    }
  };

  const entries = payload?.entries || [];
  const currentlyCalled = entries.filter((e) => e.isCalled && e.primaryStatus === 'وصل المريض');
  const waitingList = entries.filter(
    (e) =>
      !(e.isCalled && e.primaryStatus === 'وصل المريض') &&
      (e.primaryStatus === 'وصل المريض' || e.primaryStatus === 'تم الحجز'),
  );
  const completedCount = entries.filter((e) => e.primaryStatus === 'تم إنهاء الزيارة').length;

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#0D2130] text-white flex flex-col justify-between p-4 sm:p-8 select-none"
    >
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/15 pb-5">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#087F8C] flex items-center justify-center shadow-lg">
            <Tv size={26} />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              {payload?.settings.displayTitle || 'شاشة انتظار المرضى'}
            </h1>
            <p className="text-sm font-bold text-teal-200/90">
              {payload?.branchName ? `فرع: ${payload.branchName}` : 'مركز برادة للعيون'}
              {payload?.queueDate ? ` • ${payload.queueDate}` : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-left bg-white/10 border border-white/15 rounded-2xl px-4 py-2">
            <div className="text-xl sm:text-2xl font-black fv-num">
              {clock.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </div>
            <div className="text-[11px] font-bold text-white/70">
              تمت خدمة {completedCount} حالة اليوم
            </div>
          </div>
          <button
            type="button"
            onClick={() => void fetchDisplay()}
            title="تحديث الآن"
            className="p-3 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 cursor-pointer"
          >
            <RefreshCw size={20} />
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
            className="p-3 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 cursor-pointer"
          >
            {isFullscreen ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Now Calling Section */}
        <section className="lg:col-span-5 space-y-4">
          <div className="flex items-center gap-2 text-lg font-black text-amber-300">
            <Volume2 size={22} /> يتم النداء الآن
          </div>
          {error && (
            <div className="rounded-2xl bg-rose-900/50 border border-rose-400/40 p-4 text-sm font-bold text-rose-100">
              {error}
            </div>
          )}
          {currentlyCalled.length === 0 ? (
            <div className="rounded-3xl bg-white/5 border border-white/15 p-10 text-center text-white/70 font-bold text-lg">
              لا يوجد نداء حالي — يرجى متابعة رقم الدور
            </div>
          ) : (
            currentlyCalled.map((entry) => (
              <div
                key={entry.id}
                className="rounded-3xl bg-gradient-to-l from-[#087F8C] to-[#0B5A68] border-2 border-teal-300/60 p-6 shadow-2xl space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-5xl sm:text-6xl font-black fv-num tracking-tight">
                    {entry.displayToken}
                  </span>
                  <span className="px-3 py-1 rounded-full bg-amber-400 text-[#0D2130] text-xs font-black">
                    دور #{entry.queueNumber}
                  </span>
                </div>
                {payload?.settings.showMaskedName && entry.displayName && (
                  <div className="text-xl font-black text-white/95">{entry.displayName}</div>
                )}
                <div className="flex flex-wrap items-center gap-3 text-sm font-bold text-teal-100 pt-1">
                  {payload?.settings.showDoctorName && entry.doctorName && (
                    <span>الطبيب: {entry.doctorName}</span>
                  )}
                  {payload?.settings.showRoomLabel && entry.clinicRoom && (
                    <span className="px-2.5 py-0.5 rounded-lg bg-white/15">
                      غرفة: {entry.clinicRoom}
                    </span>
                  )}
                  {payload?.settings.showStageLabel && entry.currentStage && (
                    <span className="px-2.5 py-0.5 rounded-lg bg-black/20">
                      {entry.currentStage}
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </section>

        {/* Upcoming Queue Table */}
        <section className="lg:col-span-7 bg-white/5 border border-white/15 rounded-3xl overflow-hidden">
          <div className="px-6 py-4 bg-white/5 border-b border-white/10 flex items-center justify-between">
            <h2 className="text-lg font-black">قائمة الأدوار التالية</h2>
            <span className="text-xs font-bold text-teal-200 fv-num">
              {waitingList.length} في الانتظار
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm sm:text-base">
              <thead className="text-xs text-white/60 border-b border-white/10 bg-black/20">
                <tr>
                  <th className="py-3 px-4 font-bold">رقم الدور</th>
                  {payload?.settings.showMaskedName && <th className="py-3 px-4 font-bold">المريض</th>}
                  {payload?.settings.showDoctorName && <th className="py-3 px-4 font-bold">الطبيب</th>}
                  {payload?.settings.showRoomLabel && <th className="py-3 px-4 font-bold">الغرفة</th>}
                  {payload?.settings.showStageLabel && <th className="py-3 px-4 font-bold">المرحلة</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {waitingList.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-10 text-center text-white/60 font-bold"
                    >
                      لا توجد أدوار منتظرة حالياً
                    </td>
                  </tr>
                ) : (
                  waitingList.slice(0, 14).map((row) => (
                    <tr
                      key={row.id}
                      className={row.primaryStatus === 'وصل المريض' ? 'bg-white/5' : 'opacity-70'}
                    >
                      <td className="py-3 px-4 font-black text-teal-300 fv-num">
                        {row.displayToken}
                      </td>
                      {payload?.settings.showMaskedName && (
                        <td className="py-3 px-4 font-bold">{row.displayName || '—'}</td>
                      )}
                      {payload?.settings.showDoctorName && (
                        <td className="py-3 px-4 font-bold">{row.doctorName || '—'}</td>
                      )}
                      {payload?.settings.showRoomLabel && (
                        <td className="py-3 px-4 font-bold">{row.clinicRoom || '—'}</td>
                      )}
                      {payload?.settings.showStageLabel && (
                        <td className="py-3 px-4 text-xs sm:text-sm font-bold text-amber-200">
                          {row.currentStage || row.primaryStatus}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* Footer / Clinic Announcement */}
      <footer className="border-t border-white/15 pt-4 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-bold text-white/75">
        <span>
          {payload?.settings.announcementText ||
            'نرحب بكم في مركز برادة للعيون — حفاظاً على خصوصيتكم لا تُعرض أي بيانات طبية شخصية على هذه الشاشة.'}
        </span>
        <span className="text-white/50 fv-num">
          تحديث تلقائي كل {payload?.settings.refreshSeconds || 10} ثوانٍ
        </span>
      </footer>
    </div>
  );
};
