import { describe, it, expect } from 'vitest';
import {
  buildBookingsScheduleReportHtml,
  formatBookingReportPaymentStatus,
  formatBookingSourceLabel,
  getBookingPaymentSummary,
  isBookingPaid,
  reconcileBookingPaymentData,
} from '@/barada/bookingPaymentSummary';
import { createMockSupabaseClient } from '@/integrations/supabase/mockClient';

describe('MyBookings payment status reconciliation & summary', () => {
  it('shows الدفع عند الحضور for confirmed unpaid cash bookings', () => {
    const summary = getBookingPaymentSummary({
      status: 'confirmed',
      paymentMethod: 'cash',
      paymentStatus: 'pending',
      billingStatus: 'غير مدفوع',
    });
    expect(summary.methodLabel).toBe('كاش في المركز');
    expect(summary.statusLabel).toBe('الدفع عند الحضور');
    expect(summary.isPaid).toBe(false);
  });

  it('shows actual paid status & actual collection method when paid via POS card or cash', () => {
    const summary = getBookingPaymentSummary({
      status: 'confirmed',
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      billingStatus: 'مدفوع بالكامل',
      lastPaymentMethod: 'card',
    });
    expect(summary.methodLabel).toBe('بطاقة بنكية');
    expect(summary.statusLabel).toBe('تم الدفع');
    expect(summary.isPaid).toBe(true);
    expect(isBookingPaid({ billingStatus: 'مدفوع بالكامل' })).toBe(true);
  });

  it('shows مدفوع جزئيًا and excludes from paid count until fully paid', () => {
    const summary = getBookingPaymentSummary({
      status: 'confirmed',
      paymentMethod: 'cash',
      paymentStatus: 'pending',
      billingStatus: 'مدفوع جزئيًا',
      billingTotalDue: 400,
      billingPaidAmount: 200,
      billingRemainingBalance: 200,
      lastPaymentMethod: 'cash',
    });
    expect(summary.statusLabel).toBe('مدفوع جزئيًا');
    expect(summary.isPaid).toBe(false);
  });

  it('prioritizes full/partial refunds over stale paid flags', () => {
    const fullRefund = getBookingPaymentSummary({
      status: 'cancelled',
      paymentMethod: 'instapay',
      paymentStatus: 'paid',
      instapayStatus: 'PAID',
      billingStatus: 'مسترد بالكامل',
    });
    expect(fullRefund.statusLabel).toBe('مسترد بالكامل');
    expect(fullRefund.isPaid).toBe(false);

    const partialRefund = getBookingPaymentSummary({
      status: 'confirmed',
      paymentMethod: 'paymob',
      paymobStatus: 'paid',
      billingStatus: 'مسترد جزئيًا',
    });
    expect(partialRefund.statusLabel).toBe('مسترد جزئيًا');
    expect(partialRefund.isPaid).toBe(false);
  });

  it('overrides stale PENDING_REVIEW / REJECTED InstaPay state when payment is later collected in full', () => {
    const summary = getBookingPaymentSummary({
      status: 'confirmed',
      paymentMethod: 'instapay',
      paymentStatus: 'paid',
      instapayStatus: 'PENDING_REVIEW',
      billingStatus: 'مدفوع بالكامل',
      lastPaymentMethod: 'cash',
    });
    expect(summary.methodLabel).toBe('كاش في المركز');
    expect(summary.statusLabel).toBe('تم الدفع');
    expect(summary.isPaid).toBe(true);
  });

  it('shows تم تأكيد الدفع when paid via InstaPay review approval', () => {
    const summary = getBookingPaymentSummary({
      status: 'confirmed',
      paymentMethod: 'instapay',
      paymentStatus: 'paid',
      instapayStatus: 'PAID',
      billingStatus: 'مدفوع بالكامل',
      lastPaymentMethod: 'instapay',
    });
    expect(summary.methodLabel).toBe('إنستاباي (InstaPay)');
    expect(summary.statusLabel).toBe('تم تأكيد الدفع');
    expect(summary.isPaid).toBe(true);
  });

  it('shows ملغي for cancelled unpaid bookings instead of الدفع عند الحضور', () => {
    const summary = getBookingPaymentSummary({
      status: 'cancelled',
      paymentMethod: 'cash',
      paymentStatus: 'pending',
      billingStatus: 'ملغي',
    });
    expect(summary.statusLabel).toBe('ملغي');
    expect(summary.isPaid).toBe(false);
  });

  it('reconciles mockClient booking through partial payment, full payment, and refund', async () => {
    const client = createMockSupabaseClient();
    const adminEmail = `admin-mybookings-sync-${Date.now()}@barada.local`;
    await (client.auth.admin as any).createUser({
      email: adminEmail,
      password: 'Password123!',
      user_metadata: { role: 'admin', name: 'مدير النظام' },
    });
    const { data: adminSignIn } = await client.auth.signInWithPassword({
      email: adminEmail,
      password: 'Password123!',
    });
    expect(adminSignIn.user?.id).toBeTruthy();

    const bookingId = crypto.randomUUID();
    await client.from('bookings').insert({
      id: bookingId,
      patient_name: 'مريض متابعة الدفع',
      phone: '01011223344',
      doctor_id: '11111111-1111-4111-8111-111111111101',
      doctor_name: 'د. أحمد برادة',
      service: 'كشف عيون شامل',
      date: '2026-12-05',
      time: '02:00 PM',
      status: 'confirmed',
      payment_method: 'cash',
      payment_status: 'pending',
    } as any);

    const readReconciled = async () => {
      const [{ data: bk }, { data: bill }, { data: pays }] = await Promise.all([
        client.from('bookings').select('*').eq('id', bookingId).single(),
        client.from('patient_billing_records' as any).select('*').eq('booking_id', bookingId).maybeSingle(),
        client.from('payments').select('*').eq('booking_id', bookingId).order('created_at', { ascending: false }),
      ]);
      return reconcileBookingPaymentData({
        booking: bk as Record<string, any>,
        billing: (bill as Record<string, any>) || undefined,
        payments: (pays as Record<string, any>[]) || [],
      });
    };

    // 1. Initially unpaid
    let rec = await readReconciled();
    expect(getBookingPaymentSummary({ status: 'confirmed', ...rec }).statusLabel).toBe('الدفع عند الحضور');

    // 2. Partial payment (250 of 750)
    const { error: partialErr } = await client.rpc('confirm_patient_booking_payment' as any, {
      _booking_id: bookingId,
      _amount: 250,
      _payment_method: 'cash',
      _confirmed_via: 'payments_section',
    } as any);
    expect(partialErr).toBeNull();
    rec = await readReconciled();
    expect(rec.billingStatus).toBe('مدفوع جزئيًا');
    expect(rec.paymentStatus).toBe('pending');
    expect(getBookingPaymentSummary({ status: 'confirmed', ...rec }).statusLabel).toBe('مدفوع جزئيًا');

    // 3. Remaining payment (500 of 750) via POS card
    const { error: fullErr } = await client.rpc('confirm_patient_booking_payment' as any, {
      _booking_id: bookingId,
      _amount: 500,
      _payment_method: 'card',
      _confirmed_via: 'payments_section',
    } as any);
    expect(fullErr).toBeNull();
    rec = await readReconciled();
    expect(rec.billingStatus).toBe('مدفوع بالكامل');
    expect(rec.paymentStatus).toBe('paid');
    const paidSummary = getBookingPaymentSummary({ status: 'confirmed', ...rec });
    expect(paidSummary.statusLabel).toBe('تم الدفع');
    expect(paidSummary.methodLabel).toBe('بطاقة بنكية');
    expect(paidSummary.isPaid).toBe(true);

    // 4. Full refund
    const { error: refundErr } = await client.rpc('refund_or_reverse_patient_payment' as any, {
      _booking_id: bookingId,
      _mode: 'refund',
      _amount: 750,
      _payment_method: 'cash',
      _reason: 'إلغاء بناءً على طلب المريض',
    } as any);
    expect(refundErr).toBeNull();
    rec = await readReconciled();
    expect(rec.billingStatus).toBe('مسترد بالكامل');
    expect(rec.paymentStatus).toBe('pending');
    const refundedSummary = getBookingPaymentSummary({ status: 'confirmed', ...rec });
    expect(refundedSummary.statusLabel).toBe('مسترد بالكامل');
    expect(refundedSummary.isPaid).toBe(false);
  });
});

describe('Bookings schedule print report source & payment status', () => {
  it('formats booking source labels accurately for website, staff, and admin', () => {
    expect(formatBookingSourceLabel('website')).toBe('من الموقع');
    expect(formatBookingSourceLabel(undefined)).toBe('من الموقع');
    expect(formatBookingSourceLabel(null)).toBe('من الموقع');
    expect(formatBookingSourceLabel('staff')).toBe('حجز موظف');
    expect(formatBookingSourceLabel('admin')).toBe('حجز إدارة');
  });

  it('formats payment status for paid, pending, cash-on-arrival, partial, refunded, and cancelled bookings', () => {
    expect(
      formatBookingReportPaymentStatus({
        patientName: 'مريض 1',
        phone: '0100',
        doctorName: 'د. أحمد',
        service: 'كشف',
        date: '2026-12-10',
        time: '10:00 AM',
        status: 'confirmed',
        paymentMethod: 'cash',
        paymentStatus: 'paid',
      }),
    ).toBe('تم الدفع (نقداً)');

    expect(
      formatBookingReportPaymentStatus({
        patientName: 'مريض 2',
        phone: '0100',
        doctorName: 'د. أحمد',
        service: 'كشف',
        date: '2026-12-10',
        time: '10:00 AM',
        status: 'confirmed',
        paymentMethod: 'instapay',
        paymentStatus: 'pending',
      }),
    ).toBe('في انتظار الدفع (InstaPay)');

    expect(
      formatBookingReportPaymentStatus({
        patientName: 'مريض 3',
        phone: '0100',
        doctorName: 'د. أحمد',
        service: 'كشف',
        date: '2026-12-10',
        time: '10:00 AM',
        status: 'confirmed',
        paymentMethod: 'cash',
        paymentStatus: 'pending',
      }),
    ).toBe('الدفع عند الحضور (نقداً)');

    expect(
      formatBookingReportPaymentStatus({
        patientName: 'مريض 4',
        phone: '0100',
        doctorName: 'د. أحمد',
        service: 'كشف',
        date: '2026-12-10',
        time: '10:00 AM',
        status: 'confirmed',
        billingStatus: 'مدفوع جزئيًا',
        lastPaymentMethod: 'card',
      }),
    ).toBe('مدفوع جزئيًا (بطاقة بنكية)');

    expect(
      formatBookingReportPaymentStatus({
        patientName: 'مريض 5',
        phone: '0100',
        doctorName: 'د. أحمد',
        service: 'كشف',
        date: '2026-12-10',
        time: '10:00 AM',
        status: 'cancelled',
        paymentMethod: 'cash',
        paymentStatus: 'pending',
      }),
    ).toBe('ملغي');

    expect(
      formatBookingReportPaymentStatus({
        patientName: 'مريض 6',
        phone: '0100',
        doctorName: 'د. أحمد',
        service: 'كشف',
        date: '2026-12-10',
        time: '10:00 AM',
        status: 'cancelled',
        billingStatus: 'مسترد بالكامل',
      }),
    ).toBe('مسترد بالكامل');
  });

  it('reconciles pending cash booking as paid when a paid payment row exists in payments', () => {
    const label = formatBookingReportPaymentStatus(
      {
        databaseId: 'bk-paid-1',
        patientName: 'مريض مدفوع في جدول المدفوعات',
        phone: '0100',
        doctorName: 'د. أحمد',
        service: 'كشف',
        date: '2026-12-10',
        time: '10:00 AM',
        status: 'confirmed',
        paymentMethod: 'cash',
        paymentStatus: 'pending',
      },
      [
        {
          booking_id: 'bk-paid-1',
          status: 'paid',
          payment_type: 'other',
          payment_type_detail: 'بطاقة بنكية',
        },
      ],
    );
    expect(label).toBe('تم الدفع (بطاقة بنكية)');
  });

  it('builds complete bookings schedule HTML table with age, source, payment status, and safe HTML escaping', () => {
    const html = buildBookingsScheduleReportHtml(
      [
        {
          databaseId: 'bk-1',
          patientName: 'أحمد <script>alert(1)</script>',
          phone: '01012345678',
          phone2: '01111111111',
          address: 'القاهرة & الجيزة',
          age: 34,
          doctorName: 'محمد برادة',
          service: 'كشف عيون',
          contractingCompanyId: 10,
          locationName: 'فرع المهندسين',
          bookingSource: 'staff',
          status: 'confirmed',
          paymentMethod: 'cash',
          paymentStatus: 'pending',
          date: '2026-12-12',
          time: '04:00 PM',
        },
        {
          databaseId: 'bk-2',
          patientName: 'سارة علي',
          phone: '01222222222',
          doctorName: 'محمد برادة',
          service: 'استشارة',
          bookingSource: 'website',
          status: 'confirmed',
          paymentMethod: 'instapay',
          paymentStatus: 'pending',
          date: '2026-12-12',
          time: '05:00 PM',
        },
      ],
      [{ id: 10, name: 'شركة النور' }],
      [
        {
          booking_id: 'bk-1',
          status: 'paid',
          payment_type: 'instapay',
        },
      ],
    );

    expect(html).toContain('<th>السن</th>');
    expect(html).toContain('<td>34 سنة</td>');
    expect(html).toContain('<td>-</td>');
    expect(html).toContain('<th>مصدر الحجز</th>');
    expect(html).toContain('<th>حالة الدفع</th>');
    expect(html).toContain('<td>حجز موظف</td>');
    expect(html).toContain('<td>تم الدفع (InstaPay)</td>');
    expect(html).toContain('<td>من الموقع</td>');
    expect(html).toContain('<td>في انتظار الدفع (InstaPay)</td>');
    expect(html).toContain('<td>شركة النور</td>');
    expect(html).toContain('<td>حساب خاص</td>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('القاهرة &amp; الجيزة');
  });
});

