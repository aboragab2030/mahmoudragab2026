import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Boxes, CheckCircle2, Info, RefreshCw, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { cairoTodayStr } from './dateUtils';
import { hasAccountingPermission, type PermissionUser } from './permissions';
import type { StaffActor } from './patientsService';
import type { AccountingExpense, AccountingRevenue } from './accountingTypes';
import { approveAccountingExpense } from './accountingService';
import type { PatientOperation } from './patientOpsTypes';

interface AccountingInventoryOpsTabProps {
  currentUser: PermissionUser & { name: string };
  actor: StaffActor;
  expenses: AccountingExpense[];
  revenues: AccountingRevenue[];
  selectedBranchId?: string;
  cardClass: string;
  inputClass: string;
  onChanged: () => Promise<void> | void;
}

const fmtMoney = (v: number): string =>
  `${(Math.round(v * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م`;

export const AccountingInventoryOpsTab: React.FC<AccountingInventoryOpsTabProps> = ({
  currentUser,
  actor,
  expenses,
  revenues,
  selectedBranchId = 'all',
  cardClass,
  inputClass,
  onChanged,
}) => {
  const canViewOpCosts = hasAccountingPermission(currentUser, 'accounting_view_operation_costs');
  const canViewInvFinancials = hasAccountingPermission(currentUser, 'accounting_view_inventory_financials');
  const canApprovePurchases = hasAccountingPermission(currentUser, 'accounting_approve_purchase_expenses');

  const [inventoryValuation, setInventoryValuation] = useState(0);
  const [operations, setOperations] = useState<PatientOperation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [doctorFilter, setDoctorFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [dateStart, setDateStart] = useState(() => `${cairoTodayStr().slice(0, 7)}-01`);
  const [dateEnd, setDateEnd] = useState(() => cairoTodayStr());

  const loadLinkedData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const scopeBranch = selectedBranchId && selectedBranchId !== 'all' ? selectedBranchId : null;

      let balQ = supabase.from('inventory_balances' as any).select('on_hand_qty,unit_cost');
      let opQ = supabase.from('patient_operations' as any).select('*').order('operation_date', { ascending: false }).limit(500);
      if (scopeBranch) {
        balQ = balQ.eq('branch_id', scopeBranch);
        opQ = opQ.eq('branch_id', scopeBranch);
      }

      const [balRes, opRes] = await Promise.all([balQ, opQ]);
      if (balRes.error && opRes.error) {
        setLoadError('تأكد من تطبيق تحديث قاعدة البيانات (0054) لتفعيل بيانات المخزن والعمليات.');
      } else {
        const val = ((balRes.data || []) as any[]).reduce(
          (sum, b) => sum + Number(b.on_hand_qty || 0) * Number(b.unit_cost || 0),
          0,
        );
        setInventoryValuation(Math.round(val * 100) / 100);
        setOperations(
          ((opRes.data || []) as any[]).map((r) => ({
            id: String(r.id),
            operationRef: String(r.operation_ref || ''),
            patientId: String(r.patient_id),
            bookingId: r.booking_id ? String(r.booking_id) : undefined,
            doctorId: r.doctor_id ? String(r.doctor_id) : undefined,
            doctorName: String(r.doctor_name || ''),
            branchId: String(r.branch_id),
            operationDate: String(r.operation_date || ''),
            operationType: String(r.operation_type || ''),
            procedureName: String(r.procedure_name || ''),
            status: r.status,
            agreedPrice: Number(r.agreed_price || 0),
            consumablesEstimatedCost: Number(r.consumables_estimated_cost || 0),
            consumablesActualCost: Number(r.consumables_actual_cost || 0),
            stockDeducted: Boolean(r.stock_deducted),
            revenueId: r.revenue_id ? String(r.revenue_id) : undefined,
            createdAt: String(r.created_at || ''),
            updatedAt: String(r.updated_at || ''),
          })),
        );
      }
    } catch (err: any) {
      setLoadError(err?.message || 'تعذر تحميل البيانات المرتبطة بالمخزن والعمليات');
    } finally {
      setLoading(false);
    }
  }, [selectedBranchId]);

  useEffect(() => {
    void loadLinkedData();
  }, [loadLinkedData]);

  // Purchase expenses tagged as inventory_asset (never double-counted with consumption COGS)
  const purchaseExpenses = useMemo(() => {
    return expenses.filter(
      (e) =>
        e.status === 'posted' &&
        (e.expenseNature === 'inventory_asset' || Boolean(e.inventoryPurchaseId)),
    );
  }, [expenses]);

  const totalPurchasesAmount = useMemo(
    () => purchaseExpenses.reduce((s, e) => s + e.totalAmount, 0),
    [purchaseExpenses],
  );
  const totalPurchasesPaid = useMemo(
    () => purchaseExpenses.reduce((s, e) => s + e.paidAmount, 0),
    [purchaseExpenses],
  );
  const totalPurchasesPayable = useMemo(
    () => purchaseExpenses.reduce((s, e) => s + e.remainingAmount, 0),
    [purchaseExpenses],
  );

  // Revenue totals linked to each patient operation
  const revenueByOpId = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of revenues) {
      if (r.status !== 'posted') continue;
      if (r.patientOperationId) {
        m.set(r.patientOperationId, (m.get(r.patientOperationId) || 0) + r.amount);
      }
    }
    return m;
  }, [revenues]);

  const doctorOptions = useMemo(
    () => Array.from(new Set(operations.map((o) => o.doctorName).filter(Boolean))).sort(),
    [operations],
  );
  const typeOptions = useMemo(
    () => Array.from(new Set(operations.map((o) => o.operationType).filter(Boolean))).sort(),
    [operations],
  );

  const filteredOps = useMemo(() => {
    return operations.filter((o) => {
      if (doctorFilter !== 'all' && o.doctorName !== doctorFilter) return false;
      if (typeFilter !== 'all' && o.operationType !== typeFilter) return false;
      if (dateStart && o.operationDate < dateStart) return false;
      if (dateEnd && o.operationDate > dateEnd) return false;
      return true;
    });
  }, [operations, doctorFilter, typeFilter, dateStart, dateEnd]);

  const opSummary = useMemo(() => {
    let collected = 0;
    let cogs = 0;
    for (const op of filteredOps) {
      collected += revenueByOpId.get(op.id) || 0;
      if (op.stockDeducted) cogs += op.consumablesActualCost;
    }
    return { collected, cogs, margin: collected - cogs };
  }, [filteredOps, revenueByOpId]);

  const handleApprovePurchase = async (expense: AccountingExpense, decision: 'approved' | 'rejected') => {
    setBusyId(expense.id);
    try {
      await approveAccountingExpense(expense, decision, actor);
      toast.success(decision === 'approved' ? 'تم اعتماد فاتورة مشتريات المخزن' : 'تم رفض فاتورة مشتريات المخزن');
      await onChanged();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تحديث حالة الاعتماد');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6" dir="rtl">
      <div className="rounded-2xl border border-sky-200 bg-sky-50/80 p-4 text-xs font-bold text-sky-900 flex items-start gap-3">
        <Info size={18} className="shrink-0 mt-0.5 text-[#1769AA]" />
        <div>
          <strong>قاعدة منع الازدواج المحاسبي:</strong> تُسجل فواتير مشتريات المخزن بطبيعة{' '}
          <span className="font-black">أصل مخزون / ذمة موردين (inventory_asset)</span> لمتابعة السداد والمستحقات،
          بينما تُحتسب <span className="font-black">تكلفة استهلاك مستلزمات العمليات</span> فعلياً فقط عند اعتماد إتمام العملية وخصم الكميات المستهلكة من المخزن.
          وبذلك لا يتم احتساب المشتريات والاستهلاك كمصروفين تشغيليين مزدوجين.
        </div>
      </div>

      {loadError && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-bold text-amber-800 flex items-center gap-2">
          <AlertTriangle size={16} /> {loadError}
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void loadLinkedData()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFEAF0] bg-white px-3.5 py-2 text-xs font-black text-[#172B3A]"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> تحديث البيانات
        </button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {canViewInvFinancials && (
          <>
            <div className={cardClass}>
              <p className="text-xs font-bold text-[#718394]">تقييم رصيد المخزون الحالي (أصل)</p>
              <p className="text-xl font-black text-[#087F8C] mt-2 fv-num">{fmtMoney(inventoryValuation)}</p>
            </div>
            <div className={cardClass}>
              <p className="text-xs font-bold text-[#718394]">إجمالي مشتريات المخزن</p>
              <p className="text-xl font-black text-[#172B3A] mt-2 fv-num">{fmtMoney(totalPurchasesAmount)}</p>
              <p className="text-[11px] font-bold text-[#718394] mt-1">مدفوع: {fmtMoney(totalPurchasesPaid)} | مستحق للموردين: {fmtMoney(totalPurchasesPayable)}</p>
            </div>
          </>
        )}
        {canViewOpCosts && (
          <>
            <div className={cardClass}>
              <p className="text-xs font-bold text-[#718394]">تكلفة مستهلكات العمليات الفعلية</p>
              <p className="text-xl font-black text-amber-700 mt-2 fv-num">{fmtMoney(opSummary.cogs)}</p>
            </div>
            <div className={cardClass}>
              <p className="text-xs font-bold text-[#718394]">صافي هامش العمليات (الإيراد − المستهلكات)</p>
              <p className={`text-xl font-black mt-2 fv-num ${opSummary.margin >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                {fmtMoney(opSummary.margin)}
              </p>
              <p className="text-[11px] font-bold text-[#718394] mt-1">إيرادات محصّلة: {fmtMoney(opSummary.collected)}</p>
            </div>
          </>
        )}
      </div>

      {/* Purchase invoices / supplier payables */}
      {(canViewInvFinancials || canApprovePurchases) && (
        <div className={cardClass}>
          <h3 className="text-base font-black text-[#172B3A] mb-3 flex items-center gap-2">
            <Boxes size={18} className="text-[#087F8C]" /> فواتير مشتريات المخزن ومستحقات الموردين
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-[#DFEAF0] text-[#718394]">
                  <th className="py-2.5 px-2 font-black">رقم المستند</th>
                  <th className="py-2.5 px-2 font-black">التاريخ</th>
                  <th className="py-2.5 px-2 font-black">المورد</th>
                  <th className="py-2.5 px-2 font-black">الإجمالي</th>
                  <th className="py-2.5 px-2 font-black">المدفوع</th>
                  <th className="py-2.5 px-2 font-black">المتبقي</th>
                  <th className="py-2.5 px-2 font-black">الاعتماد</th>
                  {canApprovePurchases && <th className="py-2.5 px-2 font-black">إجراء</th>}
                </tr>
              </thead>
              <tbody>
                {purchaseExpenses.length === 0 ? (
                  <tr><td colSpan={8} className="py-6 text-center text-[#718394] font-bold">لا توجد فواتير مشتريات مخزن مسجلة.</td></tr>
                ) : (
                  purchaseExpenses.map((e) => (
                    <tr key={e.id} className="border-b border-[#DFEAF0]/60">
                      <td className="py-2.5 px-2 font-bold fv-num">{e.docNumber}</td>
                      <td className="py-2.5 px-2 font-bold fv-num">{e.expenseDate}</td>
                      <td className="py-2.5 px-2 font-black text-[#172B3A]">{e.beneficiary}</td>
                      <td className="py-2.5 px-2 font-black fv-num">{fmtMoney(e.totalAmount)}</td>
                      <td className="py-2.5 px-2 font-bold text-emerald-700 fv-num">{fmtMoney(e.paidAmount)}</td>
                      <td className="py-2.5 px-2 font-bold text-amber-700 fv-num">{fmtMoney(e.remainingAmount)}</td>
                      <td className="py-2.5 px-2 font-bold">
                        {e.approvalStatus === 'approved' ? 'معتمدة' : e.approvalStatus === 'rejected' ? 'مرفوضة' : 'قيد الانتظار'}
                      </td>
                      {canApprovePurchases && (
                        <td className="py-2.5 px-2">
                          {e.approvalStatus === 'pending' && (
                            <button
                              type="button"
                              disabled={busyId === e.id}
                              onClick={() => void handleApprovePurchase(e, 'approved')}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 text-white px-2.5 py-1 text-[11px] font-black"
                            >
                              <CheckCircle2 size={12} /> اعتماد
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Operation-level Financial Results */}
      {canViewOpCosts && (
        <div className={cardClass}>
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-4">
            <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
              <TrendingUp size={18} className="text-[#1769AA]" /> النتائج المالية على مستوى كل عملية
            </h3>
            <div className="flex flex-wrap gap-2">
              <select value={doctorFilter} onChange={(e) => setDoctorFilter(e.target.value)} className={inputClass}>
                <option value="all">كل الأطباء</option>
                {doctorOptions.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={inputClass}>
                <option value="all">كل الأنواع</option>
                {typeOptions.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <input type="date" value={dateStart} onChange={(e) => setDateStart(e.target.value)} className={inputClass} />
              <input type="date" value={dateEnd} onChange={(e) => setDateEnd(e.target.value)} className={inputClass} />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-[#DFEAF0] text-[#718394]">
                  <th className="py-2.5 px-2 font-black">مرجع العملية</th>
                  <th className="py-2.5 px-2 font-black">التاريخ</th>
                  <th className="py-2.5 px-2 font-black">الطبيب</th>
                  <th className="py-2.5 px-2 font-black">العملية</th>
                  <th className="py-2.5 px-2 font-black">الإيراد المحصّل</th>
                  <th className="py-2.5 px-2 font-black">تكلفة المستهلكات الفعلية</th>
                  <th className="py-2.5 px-2 font-black">الصافي</th>
                </tr>
              </thead>
              <tbody>
                {filteredOps.length === 0 ? (
                  <tr><td colSpan={7} className="py-6 text-center text-[#718394] font-bold">لا توجد عمليات ضمن الفلاتر المختارة.</td></tr>
                ) : (
                  filteredOps.map((op) => {
                    const rev = revenueByOpId.get(op.id) || 0;
                    const cogs = op.stockDeducted ? op.consumablesActualCost : 0;
                    const net = rev - cogs;
                    return (
                      <tr key={op.id} className="border-b border-[#DFEAF0]/60">
                        <td className="py-2.5 px-2 font-black text-[#1769AA] fv-num">{op.operationRef}</td>
                        <td className="py-2.5 px-2 font-bold fv-num">{op.operationDate}</td>
                        <td className="py-2.5 px-2 font-bold">{op.doctorName}</td>
                        <td className="py-2.5 px-2 font-bold">{op.procedureName}</td>
                        <td className="py-2.5 px-2 font-bold text-emerald-700 fv-num">{fmtMoney(rev)}</td>
                        <td className="py-2.5 px-2 font-bold text-amber-700 fv-num">{fmtMoney(cogs)}</td>
                        <td className={`py-2.5 px-2 font-black fv-num ${net >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                          {fmtMoney(net)}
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
    </div>
  );
};
