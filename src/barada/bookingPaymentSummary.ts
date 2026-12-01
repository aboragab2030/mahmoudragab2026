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
  if (detail.includes('بنك')) return 'bank_transfer';
  if (detail.includes('بطاقة')) return 'card';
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
