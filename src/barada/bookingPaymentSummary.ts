import { INSTAPAY_STATUS_LABELS, type InstapayStatus } from './instapayRules';

export interface ReconciledBookingPaymentFields {
  paymentMethod?: 'cash' | 'instapay' | 'wallet' | 'paymob';
  paymentStatus?: 'pending' | 'paid';
  instapayStatus?: string;
  instapayBookingRef?: string;
  instapayAmountDue?: number;
  instapayReason?: string;
  paymobStatus?: string;
  paymobReference?: string;
  billingStatus?: string;
  billingTotalDue?: number;
  billingPaidAmount?: number;
  billingRefundedAmount?: number;
  billingRemainingBalance?: number;
  lastPaymentMethod?: string;
}

export interface BookingPaymentSummaryInput extends ReconciledBookingPaymentFields {
  status?: 'confirmed' | 'cancelled' | string;
}

export interface BookingPaymentSummary {
  methodLabel: string;
  statusLabel: string;
  tone: string;
  isPaid: boolean;
}

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'كاش في المركز',
  instapay: 'إنستاباي (InstaPay)',
  wallet: 'محفظة إلكترونية',
  paymob: 'دفع إلكتروني',
  card: 'بطاقة بنكية',
  bank_transfer: 'تحويل بنكي',
  fawry: 'فوري',
  other: 'أخرى',
};

const toNonEmptyString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

const toFiniteNumber = (value: unknown): number | undefined => {
  if (value === null || value === undefined || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};

const resolveMethodFromPaymentRow = (row: Record<string, unknown> | undefined): string | undefined => {
  if (!row) return undefined;
  const pt = String(row.payment_type || '');
  const detail = String(row.payment_type_detail || '').toLowerCase();
  if (pt === 'instapay') return 'instapay';
  if (pt === 'wallet') return 'wallet';
  if (pt === 'fawry') return 'fawry';
  if (detail.includes('paymob')) return 'paymob';
  if (detail.includes('نقد')) return 'cash';
  if (detail.includes('بطاقة')) return 'card';
  if (detail.includes('بنك')) return 'bank_transfer';
  return pt === 'other' ? 'other' : undefined;
};

/**
 * Reconciles booking payment status against the clinic's actual payment tables:
 * patient_billing_records (unified ERP ledger), payments, instapay_submissions, and paymob_payments.
 */
export function reconcileBookingPaymentData(params: {
  booking: Record<string, unknown>;
  instapay?: Record<string, unknown>;
  paymob?: Record<string, unknown>;
  billing?: Record<string, unknown>;
  payments?: Record<string, unknown>[];
}): ReconciledBookingPaymentFields {
  const { booking, instapay, paymob, billing, payments = [] } = params;

  const paidPayments = payments.filter((p) => p.status === 'paid');
  const latestPaidPayment = paidPayments[0];
  const billingStatus = toNonEmptyString(billing?.financial_status);

  const billingTotalDue = toFiniteNumber(billing?.final_amount_due);
  const billingPaidAmount = toFiniteNumber(billing?.paid_amount);
  const billingRefundedAmount = toFiniteNumber(billing?.refunded_amount);
  const billingRemainingBalance = toFiniteNumber(billing?.remaining_balance);

  let actualPaymentStatus: 'pending' | 'paid' = 'pending';
  if (billingStatus) {
    if (billingStatus === 'مدفوع بالكامل') {
      actualPaymentStatus = 'paid';
    } else if (
      billingStatus === 'مسترد بالكامل' ||
      billingStatus === 'مسترد جزئيًا' ||
      billingStatus === 'مدفوع جزئيًا' ||
      billingStatus === 'ملغي'
    ) {
      actualPaymentStatus = 'pending';
    } else if (
      paidPayments.length > 0 &&
      typeof billingPaidAmount === 'number' &&
      typeof billingTotalDue === 'number' &&
      billingPaidAmount >= billingTotalDue
    ) {
      actualPaymentStatus = 'paid';
    } else {
      actualPaymentStatus = 'pending';
    }
  } else {
    const isActuallyPaid =
      booking.payment_status === 'paid' ||
      instapay?.status === 'PAID' ||
      paymob?.status === 'paid' ||
      paidPayments.length > 0;
    actualPaymentStatus = isActuallyPaid ? 'paid' : 'pending';
  }

  const lastPaymentMethod =
    toNonEmptyString(billing?.last_payment_method) ||
    resolveMethodFromPaymentRow(latestPaidPayment) ||
    undefined;

  return {
    paymentMethod: toNonEmptyString(booking.payment_method) as ReconciledBookingPaymentFields['paymentMethod'],
    paymentStatus: actualPaymentStatus,
    instapayStatus: toNonEmptyString(instapay?.status),
    instapayBookingRef: toNonEmptyString(instapay?.booking_ref),
    instapayAmountDue: toFiniteNumber(instapay?.amount_due),
    instapayReason: toNonEmptyString(instapay?.reason),
    paymobStatus: toNonEmptyString(paymob?.status),
    paymobReference: toNonEmptyString(paymob?.reference),
    billingStatus,
    billingTotalDue,
    billingPaidAmount,
    billingRefundedAmount,
    billingRemainingBalance,
    lastPaymentMethod,
  };
}

export function getBookingPaymentSummary(booking: BookingPaymentSummaryInput): BookingPaymentSummary {
  const isRefundedFull = booking.billingStatus === 'مسترد بالكامل';
  const isRefundedPartial = booking.billingStatus === 'مسترد جزئيًا';
  const isPartialPaid = booking.billingStatus === 'مدفوع جزئيًا';
  const isPaid =
    !isRefundedFull &&
    !isRefundedPartial &&
    !isPartialPaid &&
    (booking.billingStatus === 'مدفوع بالكامل' ||
      booking.paymentStatus === 'paid' ||
      booking.paymobStatus === 'paid' ||
      booking.instapayStatus === 'PAID');

  const effectiveMethod =
    isPaid || isPartialPaid || isRefundedFull || isRefundedPartial
      ? booking.lastPaymentMethod || booking.paymentMethod
      : booking.paymentMethod;

  const methodLabel = effectiveMethod
    ? PAYMENT_METHOD_LABELS[effectiveMethod] || effectiveMethod
    : 'الدفع عند الحضور';

  if (isRefundedFull) {
    return {
      methodLabel,
      statusLabel: 'مسترد بالكامل',
      tone: 'bg-purple-50 text-purple-700 border-purple-200',
      isPaid: false,
    };
  }

  if (isRefundedPartial) {
    return {
      methodLabel,
      statusLabel: 'مسترد جزئيًا',
      tone: 'bg-purple-50 text-purple-700 border-purple-200',
      isPaid: false,
    };
  }

  if (isPaid) {
    return {
      methodLabel,
      statusLabel:
        booking.instapayStatus === 'PAID' && (!effectiveMethod || effectiveMethod === 'instapay')
          ? INSTAPAY_STATUS_LABELS.PAID
          : 'تم الدفع',
      tone: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      isPaid: true,
    };
  }

  if (isPartialPaid) {
    return {
      methodLabel,
      statusLabel: 'مدفوع جزئيًا',
      tone: 'bg-amber-50 text-amber-700 border-amber-200',
      isPaid: false,
    };
  }

  if (booking.billingStatus === 'ملغي' || booking.status === 'cancelled') {
    return {
      methodLabel,
      statusLabel: 'ملغي',
      tone: 'bg-red-50 text-red-700 border-red-200',
      isPaid: false,
    };
  }

  if (booking.instapayStatus) {
    const label =
      INSTAPAY_STATUS_LABELS[booking.instapayStatus as InstapayStatus] || booking.instapayStatus;
    const tone =
      booking.instapayStatus === 'REJECTED' || booking.instapayStatus === 'MISMATCH'
        ? 'bg-red-50 text-red-700 border-red-200'
        : 'bg-amber-50 text-amber-700 border-amber-200';
    return { methodLabel, statusLabel: label, tone, isPaid: false };
  }

  if (booking.paymentMethod === 'paymob' && booking.paymobStatus === 'failed') {
    return {
      methodLabel,
      statusLabel: 'فشل الدفع',
      tone: 'bg-red-50 text-red-700 border-red-200',
      isPaid: false,
    };
  }

  if (booking.paymentMethod === 'cash' || !booking.paymentMethod) {
    return {
      methodLabel,
      statusLabel: 'الدفع عند الحضور',
      tone: 'bg-[#EBF8FA] text-[#087F8C] border-[#B8E6EC]',
      isPaid: false,
    };
  }

  return {
    methodLabel,
    statusLabel: 'قيد الانتظار',
    tone: 'bg-amber-50 text-amber-700 border-amber-200',
    isPaid: false,
  };
}

export function isBookingPaid(booking: BookingPaymentSummaryInput): boolean {
  return getBookingPaymentSummary(booking).isPaid;
}

const SHORT_REPORT_METHOD_LABELS: Record<string, string> = {
  cash: 'نقداً',
  instapay: 'InstaPay',
  wallet: 'محفظة إلكترونية',
  paymob: 'Paymob',
  card: 'بطاقة بنكية',
  bank_transfer: 'تحويل بنكي',
  fawry: 'فوري',
  other: 'أخرى',
};

const escReportHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export function formatBookingSourceLabel(bookingSource?: string | null): string {
  if (bookingSource === 'staff') return 'حجز موظف';
  if (bookingSource === 'admin') return 'حجز إدارة';
  return 'من الموقع';
}

export interface BookingsScheduleReportRowInput extends BookingPaymentSummaryInput {
  databaseId?: string;
  patientName: string;
  phone: string;
  phone2?: string;
  address?: string;
  age?: number | null;
  doctorName: string;
  service: string;
  contractingCompanyId?: number | null;
  locationName?: string;
  date: string;
  time: string;
  bookingSource?: string;
}

export function formatBookingReportPaymentStatus(
  booking: BookingsScheduleReportRowInput,
  paymentsForBooking: Record<string, unknown>[] = [],
): string {
  let effective: BookingPaymentSummaryInput = booking;

  if (!booking.billingStatus && booking.paymentStatus !== 'paid' && paymentsForBooking.length > 0) {
    const reconciled = reconcileBookingPaymentData({
      booking: {
        payment_method: booking.paymentMethod,
        payment_status: booking.paymentStatus,
      },
      payments: paymentsForBooking,
    });
    if (reconciled.paymentStatus === 'paid') {
      effective = {
        ...booking,
        paymentStatus: reconciled.paymentStatus,
        lastPaymentMethod: reconciled.lastPaymentMethod || booking.lastPaymentMethod,
      };
    }
  }

  const summary = getBookingPaymentSummary(effective);
  const rawMethod =
    summary.isPaid ||
    effective.billingStatus === 'مدفوع جزئيًا' ||
    effective.billingStatus === 'مسترد بالكامل' ||
    effective.billingStatus === 'مسترد جزئيًا'
      ? effective.lastPaymentMethod || effective.paymentMethod
      : effective.paymentMethod;
  const shortMethod = rawMethod ? SHORT_REPORT_METHOD_LABELS[rawMethod] || rawMethod : '';

  if (summary.isPaid) {
    return shortMethod ? `تم الدفع (${shortMethod})` : 'تم الدفع';
  }
  if (effective.billingStatus === 'مدفوع جزئيًا') {
    return shortMethod ? `مدفوع جزئيًا (${shortMethod})` : 'مدفوع جزئيًا';
  }
  if (
    effective.billingStatus === 'مسترد بالكامل' ||
    effective.billingStatus === 'مسترد جزئيًا'
  ) {
    return summary.statusLabel;
  }
  if (effective.status === 'cancelled' || effective.billingStatus === 'ملغي') {
    return 'ملغي';
  }
  if (
    effective.paymentMethod &&
    effective.paymentMethod !== 'cash' &&
    !effective.instapayStatus &&
    summary.statusLabel === 'قيد الانتظار'
  ) {
    return shortMethod ? `في انتظار الدفع (${shortMethod})` : 'في انتظار الدفع';
  }
  if (summary.statusLabel === 'الدفع عند الحضور') {
    return shortMethod === 'نقداً' ? 'الدفع عند الحضور (نقداً)' : 'الدفع عند الحضور';
  }
  return shortMethod ? `${summary.statusLabel} (${shortMethod})` : summary.statusLabel;
}

export function buildBookingsScheduleReportHtml(
  bookings: BookingsScheduleReportRowInput[],
  contractingList: Array<{ id: number; name: string }>,
  rawPayments: Record<string, unknown>[] = [],
): string {
  const paymentsByBooking = new globalThis.Map<string, Record<string, unknown>[]>();
  for (const p of rawPayments) {
    if (!p?.booking_id) continue;
    const key = String(p.booking_id);
    const list = paymentsByBooking.get(key) || [];
    list.push(p);
    paymentsByBooking.set(key, list);
  }

  const rowsHtml = bookings
    .map((b) => {
      const companyName = b.contractingCompanyId
        ? contractingList.find((c) => c.id === b.contractingCompanyId)?.name || 'تعاقد غير معروف'
        : 'حساب خاص';
      const sourceLabel = formatBookingSourceLabel(b.bookingSource);
      const paymentsForBooking = b.databaseId ? paymentsByBooking.get(b.databaseId) || [] : [];
      const paymentStatusLabel = formatBookingReportPaymentStatus(b, paymentsForBooking);
      const phonesText = `${b.phone || ''}${b.phone2 ? ` / ${b.phone2}` : ''}`;
      const ageText = b.age !== undefined && b.age !== null ? `${b.age} سنة` : '-';

      return `<tr><td>${escReportHtml(b.patientName)}</td><td>${escReportHtml(phonesText)}</td><td>${escReportHtml(b.address || '-')}</td><td>${escReportHtml(ageText)}</td><td>${escReportHtml(b.doctorName)}</td><td>${escReportHtml(b.service)}</td><td>${escReportHtml(companyName)}</td><td>${escReportHtml(b.locationName || '-')}</td><td>${escReportHtml(sourceLabel)}</td><td>${escReportHtml(paymentStatusLabel)}</td><td>${escReportHtml(b.date)}</td><td>${escReportHtml(b.time)}</td></tr>`;
    })
    .join('');

  return `<table><thead><tr><th>المريض</th><th>الهواتف</th><th>العنوان</th><th>السن</th><th>الطبيب</th><th>اسم الإجراء</th><th>جهة التعاقد</th><th>مكان الخدمة</th><th>مصدر الحجز</th><th>حالة الدفع</th><th>التاريخ</th><th>الوقت</th></tr></thead><tbody>${rowsHtml}</tbody></table>`;
}

