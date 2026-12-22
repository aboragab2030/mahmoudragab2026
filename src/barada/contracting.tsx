import React, { useState, useEffect } from 'react';
import DOMPurify from 'dompurify';
import { ShieldCheck, CheckCircle, Building2, Plus, Trash2, Edit2, Save, X, FileText, Upload, Settings, Paperclip, Printer, Phone, User, List, AlertTriangle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { mapContractingRow, contractingToRow } from './publicData';

// Older versions kept the list only on the admin's device under this key; it is copied
// into the database once (see ContractingManager.importDeviceListOnce).
export const CONTRACTING_STORAGE_KEY = 'barada_contracting_v1';
const CONTRACTING_IMPORTED_KEY = 'barada_contracting_imported_v1';
/** Fired after the dashboard adds, edits or deletes a company so open screens reload the list. */
export const CONTRACTING_CHANGED_EVENT = 'barada:contracting-changed';

export interface ContractingCompany {
  id: number;
  name: string;
  documents: string[];
  managerName?: string;
  managerPhone?: string;
  branchId?: string;
}

const DEFAULT_COMPANIES: ContractingCompany[] = [
  { id: 1, name: 'مصر للتأمين (Misr Insurance)', documents: ['كارنيه الشركة الساري', 'صورة بطاقة الرقم القومي', 'نموذج تحويل معتمد'], managerName: 'أ. أحمد حسن', managerPhone: '01012345678' },
  { id: 2, name: 'أكسا للتأمين (AXA)', documents: ['كارنيه أكسا', 'بطاقة الرقم القومي'], managerName: 'د. سارة محمود', managerPhone: '01234567890' },
  { id: 3, name: 'ميدنت (MedNet)', documents: ['بطاقة ميدنت الممغنطة', 'استمارة الكشف الطبي'], managerName: 'أ. محمد علي', managerPhone: '01122334455' },
  { id: 4, name: 'نقابة المهندسين', documents: ['كارنيه النقابة الساري', 'خطاب تحويل من النقابة'], managerName: 'م. خالد ابراهيم', managerPhone: '01555555555' },
];

const notifyChanged = () => window.dispatchEvent(new Event(CONTRACTING_CHANGED_EVENT));

// The database is the only source of the contracting companies list.
export const ContractingManager = {
  /** Names + required documents, readable by every visitor (booking window). */
  getPublic: async (): Promise<ContractingCompany[]> => {
    const { data, error } = await supabase.from('contracting_companies_public').select('*').order('id', { ascending: true });
    if (error) { console.error('Error loading contracting companies:', error); return []; }
    return (data || []).map(mapContractingRow);
  },
  /** Full list including manager contact details (staff only). */
  getAll: async (): Promise<ContractingCompany[]> => {
    const { data, error } = await supabase.from('contracting_companies').select('*').order('id', { ascending: true });
    if (error) { console.error('Error loading contracting companies:', error); return []; }
    return (data || []).map(mapContractingRow);
  },
  add: async (c: Omit<ContractingCompany, 'id'>) => {
    const { error } = await supabase.from('contracting_companies').insert(contractingToRow(c));
    if (!error) notifyChanged();
    return error;
  },
  update: async (id: number, c: Omit<ContractingCompany, 'id'>) => {
    const { error } = await supabase.from('contracting_companies').update({ ...contractingToRow(c), updated_at: new Date().toISOString() }).eq('id', id);
    if (!error) notifyChanged();
    return error;
  },
  remove: async (id: number) => {
    const { error } = await supabase.from('contracting_companies').delete().eq('id', id);
    if (!error) notifyChanged();
    return error;
  },
  /**
   * One-time copy of the list this staff device used before (or the original built-in list
   * when the device never saved one) into the database, only while the database list is empty.
   */
  importDeviceListOnce: async () => {
    try {
      if (localStorage.getItem(CONTRACTING_IMPORTED_KEY)) return;
      const { count, error } = await supabase.from('contracting_companies').select('id', { count: 'exact', head: true });
      if (error) return;
      if ((count || 0) > 0) { localStorage.setItem(CONTRACTING_IMPORTED_KEY, '1'); return; }
      const stored = localStorage.getItem(CONTRACTING_STORAGE_KEY);
      const list: ContractingCompany[] = stored ? JSON.parse(stored) : DEFAULT_COMPANIES;
      if (list.length > 0) {
        const { error: insertError } = await supabase.from('contracting_companies').insert(list.map(contractingToRow));
        if (insertError) return;
        notifyChanged();
      }
      localStorage.setItem(CONTRACTING_IMPORTED_KEY, '1');
    } catch { /* keep the database list as it is */ }
  },
};

export const ContractingSelector = ({ companies, value, onChange }: { companies: ContractingCompany[], value: number | undefined, onChange: (val: number | undefined) => void }) => {
    const selectedCompany = companies.find(c => c.id === value);

    return (
        <div className="space-y-3">
            <label className="text-[11px] font-black text-[#718394] uppercase tracking-wider mr-1 block">جهة التعاقد / التأمين</label>
            <select 
                value={value || ''} 
                onChange={e => onChange(e.target.value ? Number(e.target.value) : undefined)} 
                className="w-full bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl p-3.5 text-[#172B3A] focus:ring-2 focus:ring-[#087F8C]/20 focus:border-[#087F8C] outline-hidden transition-all font-bold"
            >
                <option value="">حساب خاص (بدون تعاقد)</option>
                {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            
            {selectedCompany && (
                <div className="bg-[#F5FAFC] p-4 rounded-xl border border-[#DFEAF0] animate-in fade-in slide-in-from-top-2">
                    <div className="flex items-center gap-2 mb-2 text-[#087F8C] font-bold">
                        <FileText size={16} />
                        <span className="text-xs">المستندات المطلوبة:</span>
                    </div>
                    <ul className="space-y-1.5">
                        {selectedCompany.documents.map((doc, idx) => (
                            <li key={idx} className="flex items-start gap-2 text-xs text-[#172B3A]">
                                <CheckCircle size={13} className="mt-0.5 text-[#087F8C] shrink-0" />
                                <span>{doc}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
};

export const ContractingManagement = () => {
  const [companies, setCompanies] = useState<ContractingCompany[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState<{name: string, documents: string[], newDoc: string, managerName: string, managerPhone: string}>({ name: '', documents: [], newDoc: '', managerName: '', managerPhone: '' });
  const [isAdding, setIsAdding] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const reload = () => ContractingManager.getAll().then(setCompanies);

  useEffect(() => {
    reload();
    window.addEventListener(CONTRACTING_CHANGED_EVENT, reload);
    return () => window.removeEventListener(CONTRACTING_CHANGED_EVENT, reload);
  }, []);

  const handleSave = async () => {
    if (!formData.name.trim()) return;
    const newCompanyData = {
        name: formData.name,
        documents: formData.documents,
        managerName: formData.managerName,
        managerPhone: formData.managerPhone
    };

    if (isAdding) {
      const error = await ContractingManager.add(newCompanyData);
      if (error) { alert('تعذر حفظ جهة التعاقد. حاول مرة أخرى.'); return; }
      setIsAdding(false);
    } else if (editingId) {
      const error = await ContractingManager.update(editingId, newCompanyData);
      if (error) { alert('تعذر حفظ جهة التعاقد. حاول مرة أخرى.'); return; }
      setEditingId(null);
    }
    setFormData({ name: '', documents: [], newDoc: '', managerName: '', managerPhone: '' });
  };

  const handleEdit = (comp: ContractingCompany) => {
      setEditingId(comp.id);
      setFormData({
          name: comp.name,
          documents: comp.documents,
          newDoc: '',
          managerName: comp.managerName || '',
          managerPhone: comp.managerPhone || ''
      });
      setIsAdding(false);
  };

  const handleDelete = (id: number) => {
      setDeletingId(id);
  };

  const confirmDelete = async () => {
      if (deletingId) {
          const error = await ContractingManager.remove(deletingId);
          if (error) { alert('تعذر حذف جهة التعاقد. حاول مرة أخرى.'); return; }
          setDeletingId(null);
      }
  };

  const addDocument = () => {
    if (formData.newDoc.trim()) {
      setFormData(prev => ({ ...prev, documents: [...prev.documents, prev.newDoc.trim()], newDoc: '' }));
    }
  };

  const removeDocument = (index: number) => {
      setFormData(prev => ({ ...prev, documents: prev.documents.filter((_, i) => i !== index) }));
  };

  const handlePrint = (comp: ContractingCompany) => {
      const printWindow = window.open('', '_blank');
      if (!printWindow) return;
      
      // Sanitize all user-provided data to prevent XSS attacks
      const sanitizedName = DOMPurify.sanitize(comp.name);
      const sanitizedManagerName = DOMPurify.sanitize(comp.managerName || 'غير محدد');
      const sanitizedManagerPhone = DOMPurify.sanitize(comp.managerPhone || 'غير محدد');
      const sanitizedDocs = comp.documents.map(doc => DOMPurify.sanitize(doc));
      
      const content = `
        <div style="direction: rtl; font-family: 'Cairo', sans-serif; padding: 20px;">
            <div style="text-align: center; border-bottom: 2px solid #087F8C; padding-bottom: 20px; margin-bottom: 20px;">
                <h1 style="color: #0B1F35; margin: 0;">مركز براده للعيون</h1>
                <h2 style="color: #718394; margin: 10px 0;">تفاصيل جهة التعاقد</h2>
            </div>
            
            <div style="background: #F5FAFC; padding: 20px; border-radius: 10px; border: 1px solid #DFEAF0; margin-bottom: 20px;">
                <h3 style="margin-top: 0; color: #087F8C;">${sanitizedName}</h3>
                
                <div style="display: flex; gap: 20px; margin-top: 15px;">
                    <div style="flex: 1;">
                        <strong style="display: block; color: #718394; font-size: 12px;">مسؤول التعاقد</strong>
                        <div style="font-weight: bold; font-size: 16px; color: #172B3A;">${sanitizedManagerName}</div>
                    </div>
                    <div style="flex: 1;">
                        <strong style="display: block; color: #718394; font-size: 12px;">رقم الهاتف</strong>
                        <div style="font-weight: bold; font-size: 16px; color: #172B3A;">${sanitizedManagerPhone}</div>
                    </div>
                </div>
            </div>

            <h4 style="border-bottom: 1px solid #DFEAF0; padding-bottom: 10px; color: #172B3A;">المستندات المطلوبة</h4>
            <ul style="list-style: none; padding: 0;">
                ${sanitizedDocs.map(doc => `
                    <li style="padding: 10px; border-bottom: 1px solid #DFEAF0; display: flex; align-items: center; gap: 10px; color: #172B3A;">
                        <span style="color: #087F8C;">✔</span> ${doc}
                    </li>
                `).join('')}
            </ul>

            <div style="margin-top: 40px; text-align: center; color: #718394; font-size: 12px;">
                تاريخ الطباعة: ${new Date().toLocaleDateString('ar-EG')}
            </div>
        </div>
      `;

      printWindow.document.write(`<html><head><title>طباعة تعاقد - ${sanitizedName}</title><meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com;"><link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;700&display=swap" rel="stylesheet"><style>body { font-family: 'Cairo', sans-serif; }</style></head><body>${content}</body></html>`);
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => {
          printWindow.print();
          printWindow.close();
      }, 500);
  };

  return (
    <div className="bg-white p-7 md:p-8 rounded-3xl border border-[#DFEAF0] shadow-[0_14px_34px_-22px_rgba(11,31,53,0.18)]">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-8">
            <h3 className="text-xl font-black text-[#172B3A] flex items-center gap-2.5">
                <Building2 className="text-[#087F8C]"/> 
                شركاء النجاح
            </h3>
            <button onClick={() => { setIsAdding(true); setEditingId(null); setFormData({ name: '', documents: [], newDoc: '', managerName: '', managerPhone: '' }); }} className="fv-btn-primary text-white px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 cursor-pointer">
                <Plus size={18} /> إضافة شركة
            </button>
        </div>

        {(isAdding || editingId) && (
            <div className="mb-8 bg-[#F5FAFC] p-6 rounded-2xl border border-[#DFEAF0] animate-in fade-in slide-in-from-top-4">
                <div className="flex justify-between items-center mb-4">
                    <h4 className="font-black text-[#172B3A]">{isAdding ? 'إضافة جهة تعاقد جديدة' : 'تعديل بيانات التعاقد'}</h4>
                    <button onClick={() => { setIsAdding(false); setEditingId(null); }} className="text-[#718394] hover:text-red-500 cursor-pointer"><X size={20}/></button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                    <div>
                        <label className="text-xs font-bold text-[#718394] mb-1.5 block">اسم الشركة / الجهة</label>
                        <input type="text" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} className="w-full bg-white border border-[#DFEAF0] rounded-xl p-3 text-[#172B3A] outline-hidden focus:ring-2 focus:ring-[#087F8C]/20 focus:border-[#087F8C]" placeholder="مثال: نقابة المهندسين" />
                    </div>
                    <div>
                        <label className="text-xs font-bold text-[#718394] mb-1.5 block">مسؤول التعاقد (اختياري)</label>
                        <input type="text" value={formData.managerName} onChange={e => setFormData({...formData, managerName: e.target.value})} className="w-full bg-white border border-[#DFEAF0] rounded-xl p-3 text-[#172B3A] outline-hidden focus:ring-2 focus:ring-[#087F8C]/20 focus:border-[#087F8C]" />
                    </div>
                    <div>
                        <label className="text-xs font-bold text-[#718394] mb-1.5 block">رقم هاتف المسؤول (اختياري)</label>
                        <input type="text" value={formData.managerPhone} onChange={e => setFormData({...formData, managerPhone: e.target.value})} className="w-full bg-white border border-[#DFEAF0] rounded-xl p-3 text-[#172B3A] fv-num outline-hidden focus:ring-2 focus:ring-[#087F8C]/20 focus:border-[#087F8C]" />
                    </div>
                </div>
                
                <div className="mb-4">
                    <label className="text-xs font-bold text-[#718394] mb-1.5 block">المستندات المطلوبة من المريض</label>
                    <div className="flex gap-2 mb-2">
                        <input type="text" value={formData.newDoc} onChange={e => setFormData({...formData, newDoc: e.target.value})} onKeyDown={e => e.key === 'Enter' && addDocument()} className="flex-1 bg-white border border-[#DFEAF0] rounded-xl p-3 text-[#172B3A] outline-hidden focus:ring-2 focus:ring-[#087F8C]/20 focus:border-[#087F8C]" placeholder="مثال: صورة الكارنيه" />
                        <button onClick={addDocument} className="bg-white border border-[#DFEAF0] text-[#172B3A] px-4 rounded-xl font-bold hover:border-[#087F8C] hover:text-[#087F8C] cursor-pointer transition-colors">إضافة</button>
                    </div>
                    <div className="space-y-2">
                        {formData.documents.map((doc, idx) => (
                            <div key={idx} className="flex items-center justify-between bg-white p-2.5 px-3.5 rounded-xl border border-[#DFEAF0]">
                                <span className="text-sm font-medium text-[#172B3A]">{doc}</span>
                                <button onClick={() => removeDocument(idx)} className="text-red-400 hover:text-red-600 cursor-pointer"><X size={16}/></button>
                            </div>
                        ))}
                    </div>
                </div>

                <div className="flex justify-end gap-2">
                     <button onClick={handleSave} className="fv-btn-primary text-white px-6 py-2.5 rounded-xl font-bold flex items-center gap-2 cursor-pointer">
                        <Save size={18} /> حفظ البيانات
                     </button>
                </div>
            </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {companies.map(company => (
                <div key={company.id} className="border border-[#DFEAF0] rounded-2xl p-5 hover:border-[#25B8C7]/50 transition-all bg-[#F5FAFC] group relative">
                    <div className="flex justify-between items-start mb-3">
                        <h4 className="font-black text-lg text-[#172B3A]">{company.name}</h4>
                        <div className="flex gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                            <button onClick={() => handlePrint(company)} className="p-2 bg-white border border-[#DFEAF0] text-[#087F8C] rounded-lg hover:bg-[#087F8C]/10 cursor-pointer" title="طباعة التفاصيل"><Printer size={16}/></button>
                            <button onClick={() => handleEdit(company)} className="p-2 bg-white border border-[#DFEAF0] text-emerald-600 rounded-lg hover:bg-emerald-50 cursor-pointer" title="تعديل"><Edit2 size={16}/></button>
                            <button onClick={() => handleDelete(company.id)} className="p-2 bg-white border border-[#DFEAF0] text-red-600 rounded-lg hover:bg-red-50 cursor-pointer" title="حذف"><Trash2 size={16}/></button>
                        </div>
                    </div>
                    
                    {(company.managerName || company.managerPhone) && (
                        <div className="flex flex-wrap gap-4 text-xs text-[#718394] mb-4 bg-white p-3 rounded-xl border border-[#DFEAF0]">
                            {company.managerName && <div className="flex items-center gap-1.5 text-[#172B3A] font-medium"><User size={12} className="text-[#087F8C]"/> {company.managerName}</div>}
                            {company.managerPhone && <div className="flex items-center gap-1.5 fv-mono"><Phone size={12} className="text-[#087F8C]"/> {company.managerPhone}</div>}
                        </div>
                    )}

                    <div>
                        <p className="text-xs font-bold text-[#718394] mb-2 flex items-center gap-1.5"><List size={12} className="text-[#087F8C]"/> المستندات المطلوبة:</p>
                        <ul className="space-y-1.5">
                            {company.documents.length > 0 ? company.documents.map((doc, i) => (
                                <li key={i} className="text-xs text-[#172B3A] flex items-center gap-2">
                                    <div className="w-1.5 h-1.5 rounded-full bg-[#087F8C]"></div> {doc}
                                </li>
                            )) : <li className="text-xs text-[#718394] italic">لا توجد مستندات مسجلة</li>}
                        </ul>
                    </div>
                </div>
            ))}
        </div>

        {deletingId && (
            <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-[#0B1F35]/65 backdrop-blur-xs">
                <div className="bg-white rounded-3xl border border-[#DFEAF0] p-6 max-w-sm w-full text-center shadow-2xl">
                    <div className="w-12 h-12 bg-red-50 border border-red-200 text-red-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
                        <Trash2 size={24} />
                    </div>
                    <h3 className="font-black text-[#172B3A] text-lg mb-2">حذف جهة التعاقد؟</h3>
                    <p className="text-sm text-[#718394] mb-6">سيتم حذف هذه الشركة وجميع المتطلبات المسجلة لها. لا يمكن التراجع عن هذا الإجراء.</p>
                    <div className="flex gap-3">
                        <button onClick={confirmDelete} className="flex-1 bg-red-600 text-white py-2.5 rounded-xl font-bold hover:bg-red-700 cursor-pointer">تأكيد الحذف</button>
                        <button onClick={() => setDeletingId(null)} className="flex-1 bg-[#F5FAFC] border border-[#DFEAF0] text-[#718394] py-2.5 rounded-xl font-bold hover:text-[#172B3A] cursor-pointer">إلغاء</button>
                    </div>
                </div>
            </div>
        )}
    </div>
  );
};
