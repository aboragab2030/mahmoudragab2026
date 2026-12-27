import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  listDeviceIntegrationLogs,
  listDeviceMeasurementImports,
  listMedicalDevices,
  saveMedicalDevice,
} from './deviceIntegrationService';
import {
  DEVICE_CATEGORY_LABELS,
  DEVICE_CONNECTION_LABELS,
  DEVICE_MATCH_STATUS_LABELS,
  DEVICE_STATUS_LABELS,
  type DeviceIntegrationLogRecord,
  type DeviceMeasurementImportRecord,
  type MedicalDeviceCategory,
  type MedicalDeviceConnectionType,
  type MedicalDeviceEmrTarget,
  type MedicalDeviceRecord,
} from './deviceIntegrationTypes';
import type { StaffActor } from './patientsService';
import { hasDevicePermission, type PermissionUser } from './permissions';

interface DeviceSettingsPanelProps {
  currentUser: PermissionUser;
  actor: StaffActor;
  selectedBranchId?: string;
  cardClass: string;
  inputClass: string;
}

export const DeviceSettingsPanel: React.FC<DeviceSettingsPanelProps> = ({
  currentUser,
  actor,
  selectedBranchId = 'all',
  cardClass,
  inputClass,
}) => {
  const canManage = hasDevicePermission(currentUser, 'devices_manage_settings');
  const canViewLogs = canManage || hasDevicePermission(currentUser, 'devices_view_logs');
  const canReview = canManage || hasDevicePermission(currentUser, 'devices_approve_pending_imports');

  const [devices, setDevices] = useState<MedicalDeviceRecord[]>([]);
  const [logs, setLogs] = useState<DeviceIntegrationLogRecord[]>([]);
  const [pendingImports, setPendingImports] = useState<DeviceMeasurementImportRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [subTab, setSubTab] = useState<'devices' | 'pending' | 'logs'>('devices');
  const [showAdd, setShowAdd] = useState(false);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<MedicalDeviceCategory>('auto_refractometer');
  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [connectionType, setConnectionType] = useState<MedicalDeviceConnectionType>('file_watcher');
  const [bridgeId, setBridgeId] = useState('');
  const [emrTargetType, setEmrTargetType] = useState<MedicalDeviceEmrTarget>('refraction');
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [devList, logList, impList] = await Promise.all([
        canManage ? listMedicalDevices(currentUser, selectedBranchId) : Promise.resolve([]),
        canViewLogs ? listDeviceIntegrationLogs(currentUser, selectedBranchId) : Promise.resolve([]),
        canReview
          ? listDeviceMeasurementImports({ branchId: selectedBranchId, status: 'pending_review' })
          : Promise.resolve([]),
      ]);
      setDevices(devList);
      setLogs(logList);
      setPendingImports(impList);
    } catch {
      // Quietly handle if migration 0057 isn't applied yet
    } finally {
      setLoading(false);
    }
  }, [canManage, canViewLogs, canReview, currentUser, selectedBranchId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (!canManage && !canViewLogs && !canReview) {
    return null;
  }

  const handleAddDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { generatedToken } = await saveMedicalDevice(
        currentUser,
        {
          branchId: selectedBranchId !== 'all' ? selectedBranchId : null,
          name,
          category,
          manufacturer,
          model,
          connectionType,
          bridgeId,
          emrTargetType,
          isActive: true,
        },
        actor,
      );
      toast.success('تم تسجيل الجهاز الطبي بنجاح');
      if (generatedToken) setRevealedToken(generatedToken);
      setName('');
      setManufacturer('');
      setModel('');
      setBridgeId('');
      setShowAdd(false);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر حفظ إعدادات الجهاز');
    } finally {
      setSaving(false);
    }
  };

  const handleRotateToken = async (device: MedicalDeviceRecord) => {
    try {
      const { generatedToken } = await saveMedicalDevice(
        currentUser,
        {
          id: device.id,
          branchId: device.branchId,
          name: device.name,
          category: device.category,
          manufacturer: device.manufacturer,
          model: device.model,
          connectionType: device.connectionType,
          bridgeId: device.bridgeId,
          emrTargetType: device.emrTargetType,
          isActive: device.isActive,
          rotateToken: true,
        },
        actor,
      );
      if (generatedToken) {
        setRevealedToken(generatedToken);
        toast.success('تم إصدار رمز ربط جديد — احفظه الآن لأنه لن يظهر مجدداً');
      }
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تدوير رمز الربط');
    }
  };

  return (
    <div className={cardClass}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
            <Server size={18} className="text-[#087F8C]" />
            ربط الأجهزة الطبية والجسر المحلي (Device Bridge)
          </h3>
          <p className="text-xs font-semibold text-[#718394]">
            إدارة أجهزة AutoRef و Air Puff (NCT) و Lensmeter وقائمة مراجعة القراءات المعلقة وسجلات الاتصال.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void loadAll()}
            className="px-3 py-1.5 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] text-xs font-bold text-[#172B3A] flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> تحديث
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="px-3 py-1.5 rounded-xl bg-[#087F8C] text-white text-xs font-black flex items-center gap-1 cursor-pointer"
            >
              <Plus size={14} /> إضافة جهاز
            </button>
          )}
        </div>
      </div>

      {/* Honest Hardware Validation Notice */}
      <div className="mb-4 rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 font-bold flex items-start gap-2">
        <ShieldAlert size={16} className="shrink-0 mt-0.5 text-amber-700" />
        <span>
          إطار الربط جاهز لاستقبال البيانات من الجسر المحلي عبر المسار الآمن{' '}
          <code className="px-1.5 py-0.5 rounded-sm bg-white border border-amber-200 font-mono text-[11px]">
            /api/public/device-ingest
          </code>
          . يتطلب تفعيل النقل الفعلي لكل جهاز التحقق من طراز الجهاز وبروتوكول الإخراج (RS-232 / USB / HL7 / DICOM / ملف) داخل المركز وربطه ببرنامج الجسر المحلي.
        </span>
      </div>

      {/* One-time Token Reveal Modal/Banner */}
      {revealedToken && (
        <div className="mb-4 rounded-xl bg-emerald-50 border border-emerald-300 p-3.5 text-xs space-y-2">
          <div className="flex items-center justify-between font-black text-emerald-900">
            <span className="flex items-center gap-1.5">
              <KeyRound size={14} /> رمز الربط السري الجديد (يظهر مرة واحدة فقط)
            </span>
            <button
              type="button"
              onClick={() => setRevealedToken(null)}
              className="text-emerald-800 cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 bg-white border border-emerald-200 rounded-lg px-3 py-2 font-mono text-[11px] break-all">
              {revealedToken}
            </code>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(revealedToken);
                toast.success('تم نسخ رمز الربط');
              }}
              className="px-3 py-2 rounded-lg bg-emerald-600 text-white font-black flex items-center gap-1 cursor-pointer"
            >
              <Copy size={13} /> نسخ
            </button>
          </div>
          <p className="text-[11px] text-emerald-800 font-semibold">
            ضعه في ملف إعدادات الجسر المحلي كـ <code className="font-mono">x-device-token</code>. النظام يحفظ بصمة مشفرة فقط ولا يستطيع عرض الرمز لاحقاً.
          </p>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2 mb-4">
        {canManage && (
          <button
            type="button"
            onClick={() => setSubTab('devices')}
            className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer ${
              subTab === 'devices'
                ? 'bg-[#087F8C] text-white'
                : 'bg-[#F5FAFC] text-[#718394] border border-[#DFEAF0]'
            }`}
          >
            الأجهزة المسجلة ({devices.length})
          </button>
        )}
        {canReview && (
          <button
            type="button"
            onClick={() => setSubTab('pending')}
            className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer ${
              subTab === 'pending'
                ? 'bg-amber-600 text-white'
                : 'bg-[#F5FAFC] text-[#718394] border border-[#DFEAF0]'
            }`}
          >
            قراءات معلقة للمراجعة ({pendingImports.length})
          </button>
        )}
        {canViewLogs && (
          <button
            type="button"
            onClick={() => setSubTab('logs')}
            className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer ${
              subTab === 'logs'
                ? 'bg-[#172B3A] text-white'
                : 'bg-[#F5FAFC] text-[#718394] border border-[#DFEAF0]'
            }`}
          >
            سجل الاتصال والأخطاء ({logs.length})
          </button>
        )}
      </div>

      {/* Add Device Form */}
      {showAdd && canManage && (
        <form
          onSubmit={handleAddDevice}
          className="mb-4 p-4 rounded-2xl bg-[#F5FAFC] border border-[#DFEAF0] grid grid-cols-1 md:grid-cols-3 gap-3 text-xs"
        >
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="اسم الجهاز (مثال: AutoRef غرفة 1)"
            className={inputClass}
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as MedicalDeviceCategory)}
            className={inputClass}
          >
            {Object.entries(DEVICE_CATEGORY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            value={connectionType}
            onChange={(e) => setConnectionType(e.target.value as MedicalDeviceConnectionType)}
            className={inputClass}
          >
            {Object.entries(DEVICE_CONNECTION_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <input
            value={manufacturer}
            onChange={(e) => setManufacturer(e.target.value)}
            placeholder="الشركة المصنعة (Topcon / Nidek / ...)"
            className={inputClass}
          />
          <input
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="الطراز / الموديل"
            className={inputClass}
          />
          <input
            value={bridgeId}
            onChange={(e) => setBridgeId(e.target.value)}
            placeholder="معرف محطة الجسر (اختياري)"
            className={inputClass}
          />
          <select
            value={emrTargetType}
            onChange={(e) => setEmrTargetType(e.target.value as MedicalDeviceEmrTarget)}
            className={inputClass}
          >
            <option value="refraction">توجيه إلى: قياسات الانكسار والنظارة</option>
            <option value="iop">توجيه إلى: ضغط العين (IOP)</option>
            <option value="visual_acuity">توجيه إلى: حدة الإبصار (VA)</option>
            <option value="investigation">توجيه إلى: الفحوصات والأشعة</option>
            <option value="mixed">متعدد القياسات</option>
          </select>
          <div className="md:col-span-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-4 py-2 rounded-xl bg-white border border-[#DFEAF0] font-bold cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-[#087F8C] text-white font-black cursor-pointer"
            >
              {saving ? 'جاري الحفظ...' : 'تسجيل الجهاز وإصدار رمز الربط'}
            </button>
          </div>
        </form>
      )}

      {/* Devices Table */}
      {subTab === 'devices' && canManage && (
        <div className="overflow-x-auto rounded-2xl border border-[#DFEAF0]">
          <table className="w-full text-right text-xs">
            <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0]">
              <tr>
                <th className="p-3 font-bold">الجهاز</th>
                <th className="p-3 font-bold">الفئة</th>
                <th className="p-3 font-bold">نوع الاتصال</th>
                <th className="p-3 font-bold">الحالة</th>
                <th className="p-3 font-bold">الرمز</th>
                <th className="p-3 font-bold">آخر إرسال</th>
                <th className="p-3 font-bold text-center">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DFEAF0]">
              {devices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-[#718394] font-bold">
                    لا توجد أجهزة طبية مسجلة بعد.
                  </td>
                </tr>
              ) : (
                devices.map((d) => (
                  <tr key={d.id} className="hover:bg-[#F5FAFC]">
                    <td className="p-3 font-black text-[#172B3A]">
                      {d.name}
                      {(d.manufacturer || d.model) && (
                        <div className="text-[10px] text-[#718394] font-bold">
                          {[d.manufacturer, d.model].filter(Boolean).join(' ')}
                        </div>
                      )}
                    </td>
                    <td className="p-3">{DEVICE_CATEGORY_LABELS[d.category]}</td>
                    <td className="p-3">{DEVICE_CONNECTION_LABELS[d.connectionType]}</td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          d.connectionStatus === 'connected'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : d.connectionStatus === 'error'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {DEVICE_STATUS_LABELS[d.connectionStatus]}
                      </span>
                    </td>
                    <td className="p-3 font-mono text-[11px] text-[#718394]">
                      {d.tokenPrefix ? `${d.tokenPrefix}••••` : '—'}
                    </td>
                    <td className="p-3 fv-num text-[11px]">
                      {d.lastTransferAt ? d.lastTransferAt.slice(0, 16).replace('T', ' ') : '—'}
                    </td>
                    <td className="p-3 text-center">
                      <button
                        type="button"
                        onClick={() => void handleRotateToken(d)}
                        className="px-2.5 py-1 rounded-lg bg-[#087F8C]/10 text-[#087F8C] font-black text-[11px] cursor-pointer"
                      >
                        تدوير الرمز
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Pending Imports Tab */}
      {subTab === 'pending' && canReview && (
        <div className="space-y-2 text-xs">
          {pendingImports.length === 0 ? (
            <div className="p-6 text-center text-[#718394] font-bold border border-[#DFEAF0] rounded-2xl">
              لا توجد قراءات معلقة بانتظار المراجعة.
            </div>
          ) : (
            pendingImports.map((imp) => (
              <div
                key={imp.id}
                className="p-3 rounded-xl border border-amber-200 bg-amber-50/50 flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <div className="font-black text-[#172B3A] flex items-center gap-1.5">
                    <AlertTriangle size={14} className="text-amber-600" />
                    {imp.measurementType} • العين {imp.eye || 'OU'} • رقم ملف: {imp.fileNumber || 'غير محدد'}
                  </div>
                  <div className="text-[11px] text-amber-900 font-bold">
                    {DEVICE_MATCH_STATUS_LABELS[imp.matchStatus]} — {imp.matchReason || 'افتح ملف المريض لاعتماد القراءة'}
                  </div>
                </div>
                <span className="text-[11px] text-[#718394] fv-num">
                  {imp.measuredAt.slice(0, 16).replace('T', ' ')}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Logs Tab */}
      {subTab === 'logs' && canViewLogs && (
        <div className="space-y-1.5 max-h-72 overflow-y-auto text-xs">
          {logs.length === 0 ? (
            <div className="p-6 text-center text-[#718394] font-bold border border-[#DFEAF0] rounded-2xl">
              لا توجد سجلات اتصال أو أخطاء حتى الآن.
            </div>
          ) : (
            logs.map((log) => (
              <div
                key={log.id}
                className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                  log.level === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : log.level === 'warning'
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-[#F5FAFC] border-[#DFEAF0] text-[#172B3A]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Activity size={13} className="shrink-0" />
                  <span className="font-bold">[{log.eventType}]</span>
                  <span>{log.message}</span>
                </div>
                <span className="fv-num text-[10px] opacity-75">
                  {log.createdAt.slice(0, 16).replace('T', ' ')}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
