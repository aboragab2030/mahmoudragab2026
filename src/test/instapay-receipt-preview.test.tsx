import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { supabase } from '@/integrations/supabase/client';
import { submitInstapay, InstapayReviewPanel } from '@/barada/InstapayFeature';

describe('InstapayReviewPanel receipt image in مراجعة الحجز', () => {
  beforeEach(async () => {
    await supabase.auth.signOut();
  });

  it('displays the uploaded transfer receipt image inside مراجعة الحجز modal', async () => {
    const bookingId = crypto.randomUUID();
    const phone = '01099887766';

    const { error: bookingErr } = await supabase.from('bookings').insert({
      id: bookingId,
      patient_name: 'مريض إيصال تجريبي',
      phone,
      address: 'الأقصر',
      doctor_id: '11111111-1111-4111-8111-111111111101',
      doctor_name: 'د. أحمد برادة',
      service: 'كشف عيون شامل',
      date: '2026-12-01',
      time: '10:00 ص',
      status: 'confirmed',
      payment_method: 'instapay',
      payment_status: 'pending',
    });
    expect(bookingErr).toBeNull();

    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
    const receiptFile = new File([pngBytes], 'receipt.png', { type: 'image/png' });

    const submitRes = await submitInstapay(bookingId, phone, {
      transactionRef: 'TXN-PREVIEW-9988',
      declaredAmount: 750,
      file: receiptFile,
    });
    expect(submitRes.error).toBeUndefined();
    expect(submitRes.bookingRef).toBeTruthy();

    // Sign in as admin to review the booking
    const { data: createdAdmin } = await supabase.auth.admin.createUser({
      email: `admin-receipt-${Date.now()}@barada.local`,
      password: 'Password123!',
      user_metadata: { role: 'admin', name: 'مدير النظام' },
    });
    expect(createdAdmin.user?.id).toBeTruthy();
    await supabase.auth.signInWithPassword({
      email: createdAdmin.user!.email!,
      password: 'Password123!',
    });

    render(<InstapayReviewPanel cardClass="card" inputClass="input" isAdmin={true} />);

    const reviewBtn = await screen.findByRole('button', { name: 'مراجعة' });
    fireEvent.click(reviewBtn);

    await waitFor(() => {
      expect(screen.getByText(/مراجعة الحجز/)).toBeInTheDocument();
    });

    const receiptImg = (await screen.findByAltText('صورة إيصال التحويل')) as HTMLImageElement;
    expect(receiptImg).toBeInTheDocument();
    expect(receiptImg.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
  });
});
