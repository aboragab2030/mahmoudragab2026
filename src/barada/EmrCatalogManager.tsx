import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit2,
  FileText,
  Pill,
  Plus,
  Search,
  Settings,
  Stethoscope,
  TestTube2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  DIAGNOSIS_CATEGORIES,
  INVESTIGATION_CATEGORY_LABELS,
  MEDICATION_CATEGORIES,
  PROCEDURE_CATEGORIES,
  ROUTE_LABELS,
} from './emrCatalogSeeds';
import {
  saveDiagnosisCatalogEntry,
  saveEmrNoteTemplate,
  saveEmrSettings,
  saveInvestigationCatalogEntry,
  saveMedicationCatalogEntry,
  saveProcedureCatalogEntry,
  toggleCatalogActiveState,
} from './emrService';
import type {
  EmrDiagnosisCatalogItem,
  EmrInvestigationCatalogItem,
  EmrMedicationCatalogItem,
  EmrNoteTemplate,
  EmrProcedureCatalogItem,
  EmrSettings,
  InvestigationCategory,
  IopMethod,
} from './emrTypes';
import type { StaffActor } from './patientsService';
import { hasEmrPermission, type PermissionUser } from './permissions';

interface EmrCatalogManagerProps {
  currentUser: PermissionUser;
  actor: StaffActor;
  cardClass: string;
  inputClass: string;
  diagnoses: EmrDiagnosisCatalogItem[];
  investigations: EmrInvestigationCatalogItem[];
  medications: EmrMedicationCatalogItem[];
  procedures: EmrProcedureCatalogItem[];
  templates: EmrNoteTemplate[];
  settings: EmrSettings;
  mode: 'catalogs' | 'settings';
  onReload: () => Promise<void>;
}

type CatalogTab = 'diagnoses' | 'investigations' | 'medications' | 'procedures' | 'templates';

export function EmrCatalogManager({
  currentUser,
  actor,
  cardClass,
  inputClass,
  diagnoses,
  investigations,
  medications,
  procedures,
  templates,
  settings,
  mode,
  onReload,
}: EmrCatalogManagerProps) {
  const canManageCatalogs = hasEmrPermission(currentUser, 'emr_manage_catalogs');
  const canManageMeds = hasEmrPermission(currentUser, 'emr_manage_medications_catalog') || canManageCatalogs;
  const canManageProcs = hasEmrPermission(currentUser, 'emr_manage_procedures_catalog') || canManageCatalogs;
  const canManageSettings = hasEmrPermission(currentUser, 'emr_manage_settings');

  const [tab, setTab] = useState<CatalogTab>('diagnoses');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  // Diagnosis form
  const [diagForm, setDiagForm] = useState<{
    id?: string;
    code: string;
    icd10Code: string;
    category: string;
    nameAr: string;
    nameEn: string;
  }>({ code: '', icd10Code: '', category: 'A_refractive', nameAr: '', nameEn: '' });

  // Investigation form
  const [invForm, setInvForm] = useState<{
    id?: string;
    code: string;
    category: InvestigationCategory;
    nameAr: string;
    nameEn: string;
    defaultUnit: string;
    defaultReferenceRange: string;
  }>({
    code: '',
    category: 'ophthalmic_imaging',
    nameAr: '',
    nameEn: '',
    defaultUnit: '',
    defaultReferenceRange: '',
  });

  // Medication form (No prices or fabricated brand defaults)
  const [medForm, setMedForm] = useState<{
    id?: string;
    code: string;
    category: string;
    genericName: string;
    nameAr: string;
    nameEn: string;
    dosageForm: string;
    defaultRoute: EmrMedicationCatalogItem['defaultRoute'];
    allergyKeywordsStr: string;
  }>({
    code: '',
    category: 'lubricants',
    genericName: '',
    nameAr: '',
    nameEn: '',
    dosageForm: 'قطرة عين',
    defaultRoute: 'OU',
    allergyKeywordsStr: '',
  });

  // Procedure form
  const [procForm, setProcForm] = useState<{
    id?: string;
    code: string;
    category: string;
    nameAr: string;
    nameEn: string;
  }>({ code: '', category: 'cataract', nameAr: '', nameEn: '' });

  // Template form
  const [tplForm, setTplForm] = useState<{
    id?: string;
    title: string;
    category: string;
    chiefComplaintTemplate: string;
    assessmentTemplate: string;
    planTemplate: string;
  }>({ title: '', category: 'عام', chiefComplaintTemplate: '', assessmentTemplate: '', planTemplate: '' });

  // Settings local draft
  const [settingsDraft, setSettingsDraft] = useState<EmrSettings>(settings);
  const [newCustomFieldLabel, setNewCustomFieldLabel] = useState('');
  const [newCustomFieldEye, setNewCustomFieldEye] = useState<'OD' | 'OS' | 'OU' | 'general'>('OU');

  const q = search.trim().toLowerCase();

  const filteredDiagnoses = useMemo(
    () =>
      diagnoses.filter(
        (d) =>
          !q ||
          d.nameAr.toLowerCase().includes(q) ||
          d.nameEn.toLowerCase().includes(q) ||
          (d.icd10Code || '').toLowerCase().includes(q) ||
          (d.code || '').toLowerCase().includes(q),
      ),
    [diagnoses, q],
  );

  const filteredInvestigations = useMemo(
    () =>
      investigations.filter(
        (i) =>
          !q ||
          i.nameAr.toLowerCase().includes(q) ||
          i.nameEn.toLowerCase().includes(q) ||
          (i.code || '').toLowerCase().includes(q),
      ),
    [investigations, q],
  );

  const filteredMedications = useMemo(
    () =>
      medications.filter(
        (m) =>
          !q ||
          m.nameAr.toLowerCase().includes(q) ||
          m.nameEn.toLowerCase().includes(q) ||
          m.genericName.toLowerCase().includes(q),
      ),
    [medications, q],
  );

  const filteredProcedures = useMemo(
    () =>
      procedures.filter(
        (p) =>
          !q ||
          p.nameAr.toLowerCase().includes(q) ||
          p.nameEn.toLowerCase().includes(q) ||
          (p.code || '').toLowerCase().includes(q),
      ),
    [procedures, q],
  );

  const handleToggleActive = async (
    table:
      | 'emr_diagnoses_catalog'
      | 'emr_investigations_catalog'
      | 'emr_medications_catalog'
      | 'emr_procedures_catalog'
      | 'emr_note_templates',
    id: string,
    nextActive: boolean,
  ) => {
    try {
      await toggleCatalogActiveState(table, id, nextActive);
      toast.success(nextActive ? 'تم التفعيل بنجاح' : 'تم التعطيل مع الحفاظ على السجلات التاريخية');
      await onReload();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تحديث الحالة');
    }
  };

  if (mode === 'settings') {
    return (
      <div className={cardClass}>
        <div className="flex items-center gap-3 pb-4 mb-6 border-b border-[#DFEAF0]">
          <div className="p-2.5 bg-[#087F8C]/10 rounded-xl text-[#087F8C]">
            <Settings size={20} />
          </div>
          <div>
            <h3 className="text-lg font-black text-[#172B3A]">إعدادات الملف الطبي الإلكتروني</h3>
            <p className="text-xs text-[#718394]">ضبط قواعد الزيارات، التحقق من الحساسية، وحقول الفحص الإضافية</p>
          </div>
        </div>

        {!canManageSettings ? (
          <div className="p-6 bg-amber-50 border border-amber-200 rounded-2xl text-sm font-bold text-amber-800">
            لا تملك صلاحية تعديل إعدادات الملف الطبي الإلكتروني (`emr_manage_settings`).
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="flex items-start gap-3 p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsDraft.allowMultipleEncountersPerBooking}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, allowMultipleEncountersPerBooking: e.target.checked })
                  }
                  className="mt-1 w-4 h-4 text-[#087F8C] rounded-sm border-[#DFEAF0]"
                />
                <div>
                  <div className="text-sm font-black text-[#172B3A]">السماح بأكثر من زيارة للحجز الواحد</div>
                  <div className="text-xs text-[#718394]">
                    الوضع الافتراضي يمنع إنشاء زيارات مكررة لنفس الحجز إلا إذا تم التفعيل هنا.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsDraft.requireAllergyCheckOnPrescription}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, requireAllergyCheckOnPrescription: e.target.checked })
                  }
                  className="mt-1 w-4 h-4 text-[#087F8C] rounded-sm border-[#DFEAF0]"
                />
                <div>
                  <div className="text-sm font-black text-[#172B3A]">تنبيه الحساسية الإلزامي بالروشتة</div>
                  <div className="text-xs text-[#718394]">فحص أدوية الروشتة تلقائياً مقابل حساسية المريض المسجلة.</div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsDraft.requireDiagnosisBeforeFinalize}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, requireDiagnosisBeforeFinalize: e.target.checked })
                  }
                  className="mt-1 w-4 h-4 text-[#087F8C] rounded-sm border-[#DFEAF0]"
                />
                <div>
                  <div className="text-sm font-black text-[#172B3A]">اشتراط تسجيل تشخيص قبل الاعتماد النهائي</div>
                  <div className="text-xs text-[#718394]">يمنع اعتماد ملاحظات الطبيب نهائياً دون وجود تشخيص واحد على الأقل.</div>
                </div>
              </label>

              <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0]">
                <label className="text-xs font-bold text-[#718394] mb-1.5 block">الطريقة الافتراضية لقياس ضغط العين</label>
                <select
                  value={settingsDraft.defaultIopMethod}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, defaultIopMethod: e.target.value as IopMethod })
                  }
                  className={inputClass}
                >
                  <option value="goldmann">جولدمان (Goldmann Applanation)</option>
                  <option value="nct">جهاز الهواء (NCT)</option>
                  <option value="rebound">الارتداد (Rebound)</option>
                  <option value="other">طريقة أخرى</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-[#718394] mb-1.5 block">تذييل التقارير الطبية المطبوعة</label>
              <input
                type="text"
                value={settingsDraft.printFooterNote || ''}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, printFooterNote: e.target.value })}
                className={inputClass}
                placeholder="مثال: هذه الوثيقة سرية ومخصصة لمتابعة الحالة الطبية للمريض فقط"
              />
            </div>

            <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] space-y-3">
              <div className="text-sm font-black text-[#172B3A]">الحقول المخصصة للفحص الإكلينيكي للعين</div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={newCustomFieldLabel}
                  onChange={(e) => setNewCustomFieldLabel(e.target.value)}
                  className={`${inputClass} flex-1 min-w-[200px]`}
                  placeholder="اسم الحقل الإضافي (مثال: قياس سماكة القرنية أو الزاوية)"
                />
                <select
                  value={newCustomFieldEye}
                  onChange={(e) => setNewCustomFieldEye(e.target.value as 'OD' | 'OS' | 'OU' | 'general')}
                  className="bg-white border border-[#DFEAF0] rounded-xl px-3 py-2 text-xs font-bold text-[#172B3A]"
                >
                  <option value="OU">كلتا العينين</option>
                  <option value="OD">العين اليمنى OD</option>
                  <option value="OS">العين اليسرى OS</option>
                  <option value="general">عام</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const label = newCustomFieldLabel.trim();
                    if (!label) return;
                    setSettingsDraft({
                      ...settingsDraft,
                      customExamSchema: [
                        ...(settingsDraft.customExamSchema || []),
                        { key: `custom_${Date.now()}`, label, defaultEye: newCustomFieldEye },
                      ],
                    });
                    setNewCustomFieldLabel('');
                  }}
                  className="fv-btn-primary px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5"
                >
                  <Plus size={14} /> إضافة حقل
                </button>
              </div>
              {settingsDraft.customExamSchema.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {settingsDraft.customExamSchema.map((f) => (
                    <span
                      key={f.key}
                      className="inline-flex items-center gap-2 bg-white border border-[#DFEAF0] px-3 py-1.5 rounded-xl text-xs font-bold text-[#172B3A]"
                    >
                      {f.label} ({f.defaultEye})
                      <button
                        type="button"
                        onClick={() =>
                          setSettingsDraft({
                            ...settingsDraft,
                            customExamSchema: settingsDraft.customExamSchema.filter((x) => x.key !== f.key),
                          })
                        }
                        className="text-red-500 hover:text-red-700"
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
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await saveEmrSettings(settingsDraft, actor);
                  toast.success('تم حفظ إعدادات الملف الطبي الإلكتروني');
                  await onReload();
                } catch (err: any) {
                  toast.error(err?.message || 'تعذر حفظ الإعدادات');
                } finally {
                  setSaving(false);
                }
              }}
              className="fv-btn-primary px-6 py-3 rounded-xl text-sm font-black disabled:opacity-50"
            >
              {saving ? 'جاري الحفظ...' : 'حفظ الإعدادات'}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h3 className="text-lg font-black text-[#172B3A]">إدارة القواميس الطبية القابلة للتوسع</h3>
            <p className="text-xs text-[#718394]">
              تشمل التشخيصات العينية، الفحوصات والأشعة، الأدوية (الاسم العلمي والشكل الصيدلي بدون أسعار وهمية)، الإجراءات، وقوالب الملاحظات.
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search size={16} className="absolute right-3 top-3 text-[#718394]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث داخل القاموس..."
              className={`${inputClass} pr-9 py-2`}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pb-4 border-b border-[#DFEAF0]">
          {[
            { id: 'diagnoses', label: `التشخيصات (${diagnoses.length})`, icon: Stethoscope },
            { id: 'investigations', label: `الفحوصات والتحاليل (${investigations.length})`, icon: TestTube2 },
            { id: 'medications', label: `الأدوية والعلاجات (${medications.length})`, icon: Pill },
            { id: 'procedures', label: `الإجراءات الطبية (${procedures.length})`, icon: CheckCircle2 },
            { id: 'templates', label: `قوالب الملاحظات (${templates.length})`, icon: FileText },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as CatalogTab)}
                className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer ${
                  tab === item.id
                    ? 'bg-[#087F8C] text-white'
                    : 'bg-[#F5FAFC] text-[#718394] border border-[#DFEAF0] hover:text-[#172B3A]'
                }`}
              >
                <Icon size={14} /> {item.label}
              </button>
            );
          })}
        </div>

        {tab === 'diagnoses' && (
          <div className="pt-5 space-y-5">
            {canManageCatalogs && (
              <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] grid grid-cols-1 md:grid-cols-6 gap-3">
                <input
                  type="text"
                  value={diagForm.nameAr}
                  onChange={(e) => setDiagForm({ ...diagForm, nameAr: e.target.value })}
                  placeholder="الاسم بالعربية *"
                  className={`${inputClass} md:col-span-2`}
                />
                <input
                  type="text"
                  value={diagForm.nameEn}
                  onChange={(e) => setDiagForm({ ...diagForm, nameEn: e.target.value })}
                  placeholder="الاسم بالإنجليزية *"
                  dir="ltr"
                  className={`${inputClass} md:col-span-2`}
                />
                <select
                  value={diagForm.category}
                  onChange={(e) => setDiagForm({ ...diagForm, category: e.target.value })}
                  className={inputClass}
                >
                  {Object.entries(DIAGNOSIS_CATEGORIES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={diagForm.icd10Code}
                  onChange={(e) => setDiagForm({ ...diagForm, icd10Code: e.target.value })}
                  placeholder="ICD-10 (اختياري)"
                  dir="ltr"
                  className={inputClass}
                />
                <div className="md:col-span-6 flex gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      if (!diagForm.nameAr.trim() || !diagForm.nameEn.trim()) {
                        toast.error('يرجى إدخال اسم التشخيص بالعربية والإنجليزية');
                        return;
                      }
                      setSaving(true);
                      try {
                        await saveDiagnosisCatalogEntry(diagForm);
                        toast.success('تم حفظ التشخيص في القاموس');
                        setDiagForm({ code: '', icd10Code: '', category: 'A_refractive', nameAr: '', nameEn: '' });
                        await onReload();
                      } catch (err: any) {
                        toast.error(err?.message || 'تعذر الحفظ');
                      } finally {
                        setSaving(false);
                      }
                    }}
                    className="fv-btn-primary px-5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5"
                  >
                    <Plus size={14} /> {diagForm.id ? 'تحديث التشخيص' : 'إضافة تشخيص جديد'}
                  </button>
                  {diagForm.id && (
                    <button
                      type="button"
                      onClick={() => setDiagForm({ code: '', icd10Code: '', category: 'A_refractive', nameAr: '', nameEn: '' })}
                      className="px-4 py-2 bg-white border border-[#DFEAF0] rounded-xl text-xs font-bold text-[#718394]"
                    >
                      إلغاء
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="overflow-x-auto border border-[#DFEAF0] rounded-2xl max-h-[460px]">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0] sticky top-0">
                  <tr>
                    <th className="p-3">التصنيف</th>
                    <th className="p-3">الاسم بالعربية</th>
                    <th className="p-3">English</th>
                    <th className="p-3">ICD-10</th>
                    <th className="p-3">الحالة</th>
                    {canManageCatalogs && <th className="p-3 text-center">إدارة</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFEAF0]">
                  {filteredDiagnoses.map((d) => (
                    <tr key={d.id} className="hover:bg-[#F5FAFC]">
                      <td className="p-3 font-bold text-[#087F8C]">{DIAGNOSIS_CATEGORIES[d.category] || d.category}</td>
                      <td className="p-3 font-bold text-[#172B3A]">{d.nameAr}</td>
                      <td className="p-3 font-medium text-[#718394]" dir="ltr">{d.nameEn}</td>
                      <td className="p-3 fv-mono text-[#1769AA]">{d.icd10Code || '-'}</td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-full font-bold ${d.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                          {d.isActive ? 'مفعل' : 'معطل'}
                        </span>
                      </td>
                      {canManageCatalogs && (
                        <td className="p-3 text-center">
                          <div className="flex justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setDiagForm({
                                  id: d.id,
                                  code: d.code || '',
                                  icd10Code: d.icd10Code || '',
                                  category: d.category,
                                  nameAr: d.nameAr,
                                  nameEn: d.nameEn,
                                })
                              }
                              className="p-1.5 bg-[#087F8C]/10 text-[#087F8C] rounded-lg"
                              title="تعديل"
                            >
                              <Edit2 size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleActive('emr_diagnoses_catalog', d.id, !d.isActive)}
                              className={`p-1.5 rounded-lg ${d.isActive ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}
                              title={d.isActive ? 'تعطيل (دون حذف السجلات السابقة)' : 'تفعيل'}
                            >
                              {d.isActive ? <XCircle size={13} /> : <CheckCircle2 size={13} />}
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
        )}

        {tab === 'investigations' && (
          <div className="pt-5 space-y-5">
            {canManageCatalogs && (
              <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] grid grid-cols-1 md:grid-cols-5 gap-3">
                <input
                  type="text"
                  value={invForm.nameAr}
                  onChange={(e) => setInvForm({ ...invForm, nameAr: e.target.value })}
                  placeholder="اسم الفحص/التحليل بالعربية *"
                  className={inputClass}
                />
                <input
                  type="text"
                  value={invForm.nameEn}
                  onChange={(e) => setInvForm({ ...invForm, nameEn: e.target.value })}
                  placeholder="English Name *"
                  dir="ltr"
                  className={inputClass}
                />
                <select
                  value={invForm.category}
                  onChange={(e) => setInvForm({ ...invForm, category: e.target.value as InvestigationCategory })}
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
                  value={invForm.defaultUnit}
                  onChange={(e) => setInvForm({ ...invForm, defaultUnit: e.target.value })}
                  placeholder="الوحدة (اختياري)"
                  className={inputClass}
                />
                <input
                  type="text"
                  value={invForm.defaultReferenceRange}
                  onChange={(e) => setInvForm({ ...invForm, defaultReferenceRange: e.target.value })}
                  placeholder="المعدل الطبيعي (اختياري)"
                  className={inputClass}
                />
                <div className="md:col-span-5 flex gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      if (!invForm.nameAr.trim() || !invForm.nameEn.trim()) {
                        toast.error('يرجى إدخال اسم الفحص بالعربية والإنجليزية');
                        return;
                      }
                      setSaving(true);
                      try {
                        await saveInvestigationCatalogEntry(invForm);
                        toast.success('تم حفظ الفحص في القاموس');
                        setInvForm({ code: '', category: 'ophthalmic_imaging', nameAr: '', nameEn: '', defaultUnit: '', defaultReferenceRange: '' });
                        await onReload();
                      } catch (err: any) {
                        toast.error(err?.message || 'تعذر الحفظ');
                      } finally {
                        setSaving(false);
                      }
                    }}
                    className="fv-btn-primary px-5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5"
                  >
                    <Plus size={14} /> {invForm.id ? 'تحديث الفحص' : 'إضافة فحص جديد'}
                  </button>
                </div>
              </div>
            )}

            <div className="overflow-x-auto border border-[#DFEAF0] rounded-2xl max-h-[460px]">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0] sticky top-0">
                  <tr>
                    <th className="p-3">الفئة</th>
                    <th className="p-3">اسم الفحص</th>
                    <th className="p-3">English</th>
                    <th className="p-3">الوحدة / المرجع</th>
                    <th className="p-3">الحالة</th>
                    {canManageCatalogs && <th className="p-3 text-center">إدارة</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFEAF0]">
                  {filteredInvestigations.map((i) => (
                    <tr key={i.id} className="hover:bg-[#F5FAFC]">
                      <td className="p-3 font-bold text-[#087F8C]">{INVESTIGATION_CATEGORY_LABELS[i.category] || i.category}</td>
                      <td className="p-3 font-bold text-[#172B3A]">{i.nameAr}</td>
                      <td className="p-3 text-[#718394]" dir="ltr">{i.nameEn}</td>
                      <td className="p-3 fv-num text-[#718394]">{[i.defaultUnit, i.defaultReferenceRange].filter(Boolean).join(' • ') || '-'}</td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-full font-bold ${i.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                          {i.isActive ? 'مفعل' : 'معطل'}
                        </span>
                      </td>
                      {canManageCatalogs && (
                        <td className="p-3 text-center">
                          <button
                            type="button"
                            onClick={() => void handleToggleActive('emr_investigations_catalog', i.id, !i.isActive)}
                            className={`p-1.5 rounded-lg ${i.isActive ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}
                          >
                            {i.isActive ? <XCircle size={13} /> : <CheckCircle2 size={13} />}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'medications' && (
          <div className="pt-5 space-y-5">
            {canManageMeds && (
              <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] grid grid-cols-1 md:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={medForm.genericName}
                  onChange={(e) => setMedForm({ ...medForm, genericName: e.target.value })}
                  placeholder="الاسم العلمي (Generic Name) *"
                  dir="ltr"
                  className={inputClass}
                />
                <input
                  type="text"
                  value={medForm.nameAr}
                  onChange={(e) => setMedForm({ ...medForm, nameAr: e.target.value })}
                  placeholder="الاسم بالعربية *"
                  className={inputClass}
                />
                <input
                  type="text"
                  value={medForm.nameEn}
                  onChange={(e) => setMedForm({ ...medForm, nameEn: e.target.value })}
                  placeholder="الاسم بالإنجليزية *"
                  dir="ltr"
                  className={inputClass}
                />
                <select
                  value={medForm.category}
                  onChange={(e) => setMedForm({ ...medForm, category: e.target.value })}
                  className={inputClass}
                >
                  {Object.entries(MEDICATION_CATEGORIES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={medForm.dosageForm}
                  onChange={(e) => setMedForm({ ...medForm, dosageForm: e.target.value })}
                  placeholder="الشكل الصيدلي (قطرة، مرهم، أقراص)"
                  className={inputClass}
                />
                <select
                  value={medForm.defaultRoute}
                  onChange={(e) =>
                    setMedForm({ ...medForm, defaultRoute: e.target.value as EmrMedicationCatalogItem['defaultRoute'] })
                  }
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
                  value={medForm.allergyKeywordsStr}
                  onChange={(e) => setMedForm({ ...medForm, allergyKeywordsStr: e.target.value })}
                  placeholder="كلمات تنبيه الحساسية (افصل بفاصلة)"
                  className={`${inputClass} md:col-span-2`}
                />
                <div className="md:col-span-4 flex gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      if (!medForm.genericName.trim() || !medForm.nameAr.trim() || !medForm.nameEn.trim()) {
                        toast.error('يرجى استكمال الاسم العلمي والعربي والإنجليزي للدواء');
                        return;
                      }
                      setSaving(true);
                      try {
                        await saveMedicationCatalogEntry({
                          ...medForm,
                          allergyKeywords: medForm.allergyKeywordsStr
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        });
                        toast.success('تم حفظ الدواء في قاموس العلاجات');
                        setMedForm({
                          code: '',
                          category: 'lubricants',
                          genericName: '',
                          nameAr: '',
                          nameEn: '',
                          dosageForm: 'قطرة عين',
                          defaultRoute: 'OU',
                          allergyKeywordsStr: '',
                        });
                        await onReload();
                      } catch (err: any) {
                        toast.error(err?.message || 'تعذر الحفظ');
                      } finally {
                        setSaving(false);
                      }
                    }}
                    className="fv-btn-primary px-5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5"
                  >
                    <Plus size={14} /> إضافة دواء للقاموس
                  </button>
                </div>
              </div>
            )}

            <div className="overflow-x-auto border border-[#DFEAF0] rounded-2xl max-h-[460px]">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0] sticky top-0">
                  <tr>
                    <th className="p-3">الفئة</th>
                    <th className="p-3">الاسم العلمي</th>
                    <th className="p-3">الوصف الطبي</th>
                    <th className="p-3">الشكل / المسار</th>
                    <th className="p-3">الحالة</th>
                    {canManageMeds && <th className="p-3 text-center">تفعيل/تعطيل</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFEAF0]">
                  {filteredMedications.map((m) => (
                    <tr key={m.id} className="hover:bg-[#F5FAFC]">
                      <td className="p-3 font-bold text-[#087F8C]">{MEDICATION_CATEGORIES[m.category] || m.category}</td>
                      <td className="p-3 font-bold text-[#172B3A]" dir="ltr">{m.genericName}</td>
                      <td className="p-3 font-semibold text-[#172B3A]">{m.nameAr}</td>
                      <td className="p-3 text-[#718394]">{m.dosageForm} • {m.defaultRoute}</td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-full font-bold ${m.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                          {m.isActive ? 'مفعل' : 'معطل'}
                        </span>
                      </td>
                      {canManageMeds && (
                        <td className="p-3 text-center">
                          <button
                            type="button"
                            onClick={() => void handleToggleActive('emr_medications_catalog', m.id, !m.isActive)}
                            className={`p-1.5 rounded-lg ${m.isActive ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}
                          >
                            {m.isActive ? <XCircle size={13} /> : <CheckCircle2 size={13} />}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'procedures' && (
          <div className="pt-5 space-y-5">
            {canManageProcs && (
              <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] grid grid-cols-1 md:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={procForm.nameAr}
                  onChange={(e) => setProcForm({ ...procForm, nameAr: e.target.value })}
                  placeholder="اسم الإجراء الطبي بالعربية *"
                  className={inputClass}
                />
                <input
                  type="text"
                  value={procForm.nameEn}
                  onChange={(e) => setProcForm({ ...procForm, nameEn: e.target.value })}
                  placeholder="Procedure Name *"
                  dir="ltr"
                  className={inputClass}
                />
                <select
                  value={procForm.category}
                  onChange={(e) => setProcForm({ ...procForm, category: e.target.value })}
                  className={inputClass}
                >
                  {Object.entries(PROCEDURE_CATEGORIES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    if (!procForm.nameAr.trim() || !procForm.nameEn.trim()) {
                      toast.error('يرجى إدخال اسم الإجراء بالعربية والإنجليزية');
                      return;
                    }
                    setSaving(true);
                    try {
                      await saveProcedureCatalogEntry(procForm);
                      toast.success('تم إضافة الإجراء الطبي');
                      setProcForm({ code: '', category: 'cataract', nameAr: '', nameEn: '' });
                      await onReload();
                    } catch (err: any) {
                      toast.error(err?.message || 'تعذر الحفظ');
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="fv-btn-primary px-5 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5"
                >
                  <Plus size={14} /> إضافة إجراء
                </button>
              </div>
            )}

            <div className="overflow-x-auto border border-[#DFEAF0] rounded-2xl max-h-[460px]">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0] sticky top-0">
                  <tr>
                    <th className="p-3">التخصص</th>
                    <th className="p-3">الإجراء</th>
                    <th className="p-3">English</th>
                    <th className="p-3">الحالة</th>
                    {canManageProcs && <th className="p-3 text-center">تفعيل/تعطيل</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFEAF0]">
                  {filteredProcedures.map((p) => (
                    <tr key={p.id} className="hover:bg-[#F5FAFC]">
                      <td className="p-3 font-bold text-[#087F8C]">{PROCEDURE_CATEGORIES[p.category] || p.category}</td>
                      <td className="p-3 font-bold text-[#172B3A]">{p.nameAr}</td>
                      <td className="p-3 text-[#718394]" dir="ltr">{p.nameEn}</td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-full font-bold ${p.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                          {p.isActive ? 'مفعل' : 'معطل'}
                        </span>
                      </td>
                      {canManageProcs && (
                        <td className="p-3 text-center">
                          <button
                            type="button"
                            onClick={() => void handleToggleActive('emr_procedures_catalog', p.id, !p.isActive)}
                            className={`p-1.5 rounded-lg ${p.isActive ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}
                          >
                            {p.isActive ? <XCircle size={13} /> : <CheckCircle2 size={13} />}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'templates' && (
          <div className="pt-5 space-y-5">
            {canManageCatalogs && (
              <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={tplForm.title}
                    onChange={(e) => setTplForm({ ...tplForm, title: e.target.value })}
                    placeholder="عنوان القالب *"
                    className={inputClass}
                  />
                  <input
                    type="text"
                    value={tplForm.category}
                    onChange={(e) => setTplForm({ ...tplForm, category: e.target.value })}
                    placeholder="التصنيف (عام، جراحة، شبكية، قرنية...)"
                    className={inputClass}
                  />
                </div>
                <textarea
                  value={tplForm.chiefComplaintTemplate}
                  onChange={(e) => setTplForm({ ...tplForm, chiefComplaintTemplate: e.target.value })}
                  placeholder="نص الشكوى الرئيسية الافتراضي..."
                  className={inputClass}
                  rows={2}
                />
                <textarea
                  value={tplForm.assessmentTemplate}
                  onChange={(e) => setTplForm({ ...tplForm, assessmentTemplate: e.target.value })}
                  placeholder="نص التقييم الإكلينيكي الافتراضي..."
                  className={inputClass}
                  rows={2}
                />
                <textarea
                  value={tplForm.planTemplate}
                  onChange={(e) => setTplForm({ ...tplForm, planTemplate: e.target.value })}
                  placeholder="نص الخطة العلاجية الافتراضي..."
                  className={inputClass}
                  rows={2}
                />
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    if (!tplForm.title.trim()) {
                      toast.error('يرجى إدخال عنوان القالب');
                      return;
                    }
                    setSaving(true);
                    try {
                      await saveEmrNoteTemplate(tplForm);
                      toast.success('تم حفظ قالب الملاحظات');
                      setTplForm({ title: '', category: 'عام', chiefComplaintTemplate: '', assessmentTemplate: '', planTemplate: '' });
                      await onReload();
                    } catch (err: any) {
                      toast.error(err?.message || 'تعذر الحفظ');
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="fv-btn-primary px-5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5"
                >
                  <Plus size={14} /> حفظ القالب
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {templates.map((t) => (
                <div key={t.id} className="p-4 bg-[#F5FAFC] border border-[#DFEAF0] rounded-2xl space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-sm text-[#172B3A]">{t.title}</span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-white border border-[#DFEAF0] text-[#087F8C]">
                      {t.category}
                    </span>
                  </div>
                  {t.chiefComplaintTemplate && (
                    <p className="text-xs text-[#718394]">
                      <strong>الشكوى:</strong> {t.chiefComplaintTemplate}
                    </p>
                  )}
                  {t.assessmentTemplate && (
                    <p className="text-xs text-[#718394]">
                      <strong>التقييم:</strong> {t.assessmentTemplate}
                    </p>
                  )}
                  {t.planTemplate && (
                    <p className="text-xs text-[#718394]">
                      <strong>الخطة:</strong> {t.planTemplate}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
