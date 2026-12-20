import React, { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { supabase } from '@/integrations/supabase/client';
import { addDaysStr, cairoTodayStr } from '@/barada/dateUtils';
import { savePatientRecord } from '@/barada/patientsService';
import { loadQueueEntries, syncBookingsToQueue } from '@/barada/patientQueueService';
import { PatientQueueHub } from '@/barada/PatientQueueHub';
import { StaffBookingModal } from '@/barada/StaffBookingModal';
import { usePublicSiteData } from '@/hooks/usePublicSiteData';

const ADMIN_ACTOR = { userId: 'admin-user-1', name: 'د. أحمد برادة' };
const ADMIN_USER = { role: 'admin' as const, permissions: [] as string[] };
const RECEPTION_USER = {
  role: 'staff' as const,
  permissions: ['queue_view', 'queue_mark_arrived', 'staff_bookings_edit', 'patients_edit'],
};

describe('Same-day queue sync on updates & immediate doctor working-days sync', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await supabase.auth.signInWithPassword({
      email: 'admin@barada-clinic.local',
      password: 'admin',
    });
  });

  it('auto-adds a same-day queue entry when a future booking is updated to today and updates patient fields', async () => {
    const today = cairoTodayStr();
    const futureDate = addDaysStr(today, 3);
    const patient = await savePatientRecord(
      {
        fullName: 'طارق منصور علي',
        phone: '01055551234',
        age: 34,
        governorate: 'القاهرة',
        center: 'مدينة نصر',
        address: 'شارع عباس العقاد',
      },
      ADMIN_ACTOR,
    );

    const bookingId = crypto.randomUUID();
    const { error: insertErr } = await supabase.from('bookings').insert({
      id: bookingId,
      patient_id: patient.id,
      patient_name: patient.fullName,
      phone: patient.phone,
      address: patient.address,
      age: patient.age,
      doctor_name: 'د. أحمد برادة',
      service: 'كشف عيون',
      date: futureDate,
      time: '04:00 م',
      status: 'confirmed',
    } as any);
    expect(insertErr).toBeNull();

    // Initially nothing for today
    let todayEntries = await loadQueueEntries({ queueDate: today });
    expect(todayEntries.some((e) => e.bookingId === bookingId)).toBe(false);

    // Update the existing booking to today with updated exam service & time
    const { error: updateErr } = await supabase
      .from('bookings')
      .update({
        date: today,
        service: 'فحص قاع عين عاجل',
        time: '05:30 م',
        patient_name: 'طارق منصور علي المعدل',
      } as any)
      .eq('id', bookingId);
    expect(updateErr).toBeNull();

    todayEntries = await loadQueueEntries({ queueDate: today });
    const synced = todayEntries.find((e) => e.bookingId === bookingId);
    expect(synced).toBeTruthy();
    expect(synced?.patientName).toBe('طارق منصور علي المعدل');
    expect(synced?.serviceName).toBe('فحص قاع عين عاجل');
    expect(synced?.appointmentTime).toBe('05:30 م');
    expect(synced?.primaryStatus).toBe('تم الحجز');

    // Update patient profile record -> active queue entry updates immediately
    await savePatientRecord(
      {
        id: patient.id,
        fullName: 'طارق منصور المحدث',
        phone: '01055559999',
        age: 35,
        governorate: 'القاهرة',
        center: 'مصر الجديدة',
        address: 'شارع الميرغني',
      },
      ADMIN_ACTOR,
    );

    todayEntries = await loadQueueEntries({ queueDate: today });
    const afterPatientUpdate = todayEntries.find((e) => e.bookingId === bookingId);
    expect(afterPatientUpdate?.patientName).toBe('طارق منصور المحدث');
    expect(afterPatientUpdate?.patientPhone).toBe('01055559999');
    expect(afterPatientUpdate?.patientAge).toBe(35);
  });

  it('links unlinked same-day bookings/queue entries on patient edit and renders updated patient in PatientQueueHub', async () => {
    const today = cairoTodayStr();
    const patient = await savePatientRecord(
      {
        fullName: 'سعيد حسن محمود',
        phone: '01099887766',
        age: 41,
        governorate: 'الجيزة',
        center: 'الدقي',
        address: 'شارع التحرير',
      },
      ADMIN_ACTOR,
    );

    // Temporarily disable auto_sync_today_bookings during insert to simulate a legacy/missed same-day booking without a queue entry
    await supabase
      .from('patient_queue_settings' as any)
      .update({ auto_sync_today_bookings: false } as any)
      .eq('id', 1);

    // Simulate a website/BookingModal booking for today where patient_id is NULL and queue entry was missing
    const bookingId = crypto.randomUUID();
    await supabase.from('bookings').insert({
      id: bookingId,
      patient_id: null,
      patient_name: 'سعيد حسن محمود',
      phone: '01099887766',
      address: 'الجيزة - الدقي',
      age: 41,
      doctor_name: 'د. أحمد برادة',
      service: 'كشف عيون',
      date: today,
      time: '03:00 م',
      status: 'confirmed',
    } as any);

    await supabase
      .from('patient_queue_settings' as any)
      .update({ auto_sync_today_bookings: true } as any)
      .eq('id', 1);

    const initialQueue = await loadQueueEntries({ queueDate: today });
    expect(initialQueue.some((e) => e.bookingId === bookingId)).toBe(false);

    // Edit patient data in patients registry (including phone change) -> must still match old phone & create/update today's queue entry
    const updatedPatient = await savePatientRecord(
      {
        id: patient.id,
        fullName: 'سعيد حسن محمود المعدل',
        phone: '01099887700',
        age: 42,
        governorate: 'الجيزة',
        center: 'المهندسين',
        address: 'شارع جامعة الدول',
      },
      ADMIN_ACTOR,
    );

    const todayEntries = await loadQueueEntries({ queueDate: today });
    const linkedEntry = todayEntries.find((e) => e.bookingId === bookingId);
    expect(linkedEntry).toBeTruthy();
    expect(linkedEntry?.patientId).toBe(updatedPatient.id);
    expect(linkedEntry?.patientName).toBe('سعيد حسن محمود المعدل');
    expect(linkedEntry?.patientPhone).toBe('01099887700');

    // Also render PatientQueueHub and verify patient appears with updated name even when syncBookingsToQueue runs
    render(
      <PatientQueueHub
        currentUser={ADMIN_USER}
        currentUserUuid={ADMIN_ACTOR.userId}
        currentUserName={ADMIN_ACTOR.name}
        doctors={[{ id: 1, name: 'د. أحمد برادة' }]}
        allBookings={[
          {
            id: 501,
            databaseId: bookingId,
            patientName: 'سعيد حسن محمود المعدل',
            phone: '01099887700',
            doctorName: 'د. أحمد برادة',
            service: 'كشف عيون',
            date: today,
            time: '03:00 م',
            status: 'confirmed',
          },
        ]}
        cardClass="card"
        inputClass="input"
        onPrintReport={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('سعيد حسن محمود المعدل')).toBeTruthy();
    });
  });

  it('moves and resets a booking with an older terminal queue row (لم يحضر / تم إلغاء الزيارة) into today queue when edited for today exam', async () => {
    const today = cairoTodayStr();
    const pastDate = addDaysStr(today, -2);
    const bookingId = crypto.randomUUID();

    await supabase.from('bookings').insert({
      id: bookingId,
      patient_name: 'منى عادل إبراهيم',
      phone: '01233445566',
      doctor_name: 'د. سارة محمد',
      service: 'كشف عام',
      date: pastDate,
      time: '01:00 م',
      status: 'confirmed',
    } as any);

    // Insert an older-date queue entry marked as 'لم يحضر' while booking stayed 'confirmed'
    await supabase.from('patient_queue_entries' as any).insert({
      id: crypto.randomUUID(),
      queue_date: pastDate,
      queue_number: 1,
      call_order: 1,
      booking_id: bookingId,
      patient_name: 'منى عادل إبراهيم',
      patient_phone: '01233445566',
      doctor_name: 'د. سارة محمد',
      service_name: 'كشف عام',
      appointment_date: pastDate,
      appointment_time: '01:00 م',
      booking_status_snapshot: 'confirmed',
      primary_status: 'لم يحضر',
      current_stage: 'لم يحضر',
      no_show_at: new Date().toISOString(),
    } as any);

    // Edit booking for a same-day exam today
    const { error: updErr } = await supabase
      .from('bookings')
      .update({
        date: today,
        time: '06:00 م',
        service: 'كشف متابعة عاجل',
      } as any)
      .eq('id', bookingId);
    expect(updErr).toBeNull();

    const todayEntries = await loadQueueEntries({ queueDate: today });
    const moved = todayEntries.find((e) => e.bookingId === bookingId);
    expect(moved).toBeTruthy();
    expect(moved?.queueDate).toBe(today);
    expect(moved?.primaryStatus).toBe('تم الحجز');
    expect(moved?.currentStage).toBe('تم الحجز');
    expect(moved?.noShowAt).toBeUndefined();
    expect(moved?.appointmentTime).toBe('06:00 م');
  });

  it('creates missing same-day queue entry even when only notes/secondary fields are updated on booking', async () => {
    const today = cairoTodayStr();
    const bookingId = crypto.randomUUID();
    await supabase
      .from('patient_queue_settings' as any)
      .update({ auto_sync_today_bookings: false } as any)
      .eq('id', 1);

    await supabase.from('bookings').insert({
      id: bookingId,
      patient_name: 'وليد فوزي سالم',
      phone: '01144556677',
      doctor_name: 'د. أحمد برادة',
      service: 'كشف عيون',
      date: today,
      time: '04:30 م',
      status: 'confirmed',
    } as any);

    await supabase
      .from('patient_queue_settings' as any)
      .update({ auto_sync_today_bookings: true } as any)
      .eq('id', 1);

    const pre = await loadQueueEntries({ queueDate: today });
    expect(pre.some((e) => e.bookingId === bookingId)).toBe(false);

    await supabase.from('bookings').update({ notes: 'كشف اليوم' } as any).eq('id', bookingId);

    const todayEntries = await loadQueueEntries({ queueDate: today });
    expect(todayEntries.some((e) => e.bookingId === bookingId)).toBe(true);
  });

  it('allows receptionist without queue_correct_status to sync moved/reactivated same-day booking into today queue', async () => {
    const today = cairoTodayStr();
    const pastDate = addDaysStr(today, -1);
    const bookingId = crypto.randomUUID();

    // Sign in as receptionist without queue_correct_status
    const staffId = crypto.randomUUID();
    await supabase.from('profiles' as any).insert({
      user_id: staffId,
      name: 'موظفة الاستقبال',
      username: 'reception1',
      permissions: RECEPTION_USER.permissions,
      is_active: true,
    } as any);
    await supabase.from('user_roles' as any).insert({ user_id: staffId, role: 'staff' } as any);

    await supabase.from('bookings').insert({
      id: bookingId,
      patient_name: 'هدى كمال توفيق',
      phone: '01555667788',
      doctor_name: 'د. سارة محمد',
      service: 'كشف عام',
      date: today,
      time: '02:30 م',
      status: 'confirmed',
    } as any);

    // Force an older-date cancelled queue entry for this booking
    const existing = await loadQueueEntries({ queueDate: today });
    const existingRow = existing.find((e) => e.bookingId === bookingId);
    if (existingRow) {
      await supabase
        .from('patient_queue_entries' as any)
        .update({
          queue_date: pastDate,
          primary_status: 'تم إلغاء الزيارة',
          current_stage: 'تم إلغاء الزيارة',
          booking_status_snapshot: 'cancelled',
        } as any)
        .eq('id', existingRow.id);
    }

    // Switch to receptionist session without queue_correct_status
    await supabase.auth.signOut();
    const { data: signed } = await supabase.auth.signUp({
      email: 'reception1@barada-clinic.local',
      password: 'pass',
    } as any);
    if (signed?.user?.id) {
      await supabase
        .from('profiles' as any)
        .update({
          name: 'موظفة الاستقبال',
          username: 'reception_sync',
          permissions: RECEPTION_USER.permissions,
          is_active: true,
        } as any)
        .eq('user_id', signed.user.id);
    }

    const synced = await syncBookingsToQueue(
      RECEPTION_USER,
      [
        {
          id: 777,
          databaseId: bookingId,
          patientName: 'هدى كمال توفيق',
          phone: '01555667788',
          doctorName: 'د. سارة محمد',
          service: 'كشف عام',
          date: today,
          time: '02:30 م',
          status: 'confirmed',
        },
      ],
      today,
      { userId: signed?.user?.id || staffId, name: 'موظفة الاستقبال' },
    );

    const row = synced.find((e) => e.bookingId === bookingId);
    expect(row).toBeTruthy();
    expect(row?.queueDate).toBe(today);
    expect(row?.primaryStatus).toBe('تم الحجز');
  });

  it('reactivates a cancelled same-day queue entry when booking is confirmed and keeps syncBookingsToQueue up to date', async () => {
    const today = cairoTodayStr();
    const bookingId = crypto.randomUUID();
    await supabase.from('bookings').insert({
      id: bookingId,
      patient_name: 'سلمى حسام',
      phone: '01122334455',
      doctor_name: 'د. سارة محمد',
      service: 'كشف عام',
      date: today,
      time: '02:00 م',
      status: 'confirmed',
    } as any);

    await supabase.from('bookings').update({ status: 'cancelled' } as any).eq('id', bookingId);
    let entries = await loadQueueEntries({ queueDate: today });
    expect(entries.find((e) => e.bookingId === bookingId)?.primaryStatus).toBe('تم إلغاء الزيارة');

    // Reconfirm booking -> queue entry returns to active 'تم الحجز'
    await supabase.from('bookings').update({ status: 'confirmed' } as any).eq('id', bookingId);
    entries = await loadQueueEntries({ queueDate: today });
    expect(entries.find((e) => e.bookingId === bookingId)?.primaryStatus).toBe('تم الحجز');

    // Calling syncBookingsToQueue with updated booking fields updates the existing same-day row without duplicating
    const synced = await syncBookingsToQueue(
      ADMIN_USER,
      [
        {
          id: 999,
          databaseId: bookingId,
          patientName: 'سلمى حسام بعد التحديث',
          phone: '01122334455',
          doctorName: 'د. سارة محمد',
          service: 'كشف شبكية',
          date: today,
          time: '03:00 م',
          status: 'confirmed',
        },
      ],
      today,
      ADMIN_ACTOR,
    );
    const matching = synced.filter((e) => e.bookingId === bookingId);
    expect(matching).toHaveLength(1);
    expect(matching[0].patientName).toBe('سلمى حسام بعد التحديث');
    expect(matching[0].serviceName).toBe('كشف شبكية');
    expect(matching[0].appointmentTime).toBe('03:00 م');
  });

  it('refreshes public doctors immediately on barada-doctors-changed and reflects new working days in StaffBookingModal without wiping inputs', async () => {
    const today = cairoTodayStr();
    const dayOne = addDaysStr(today, 2);
    const dayTwo = addDaysStr(today, 5);
    const docId = crypto.randomUUID();

    await supabase.from('doctors').insert({
      id: docId,
      name: 'د. خالد نبيل',
      specialty: 'استشاري قرنية',
      max_patients: 15,
      current_bookings: 0,
      fee: 300,
      rating: 5,
      top_specialties: ['قرنية'],
      available_dates: [dayOne],
      patients_per_hour: 4,
      experience: 12,
    } as any);

    const Harness: React.FC = () => {
      const { data } = usePublicSiteData();
      const [doctors, setDoctors] = useState([
        {
          id: parseInt(docId.slice(-8), 16),
          name: 'د. خالد نبيل',
          specialty: 'استشاري قرنية',
          image: '',
          maxPatients: 15,
          currentBookings: 0,
          fee: 300,
          rating: 5,
          topSpecialties: ['قرنية'],
          availableDates: [dayOne],
          patientsPerHour: 4,
          experience: 12,
          education: '',
        },
      ]);

      return (
        <div>
          <div data-testid="public-doc-dates">
            {(data.doctors?.find((d: any) => d.id === docId)?.available_dates || []).join(',')}
          </div>
          <button
            type="button"
            onClick={() =>
              setDoctors((prev) =>
                prev.map((d) => ({ ...d, availableDates: [dayOne, dayTwo] })),
              )
            }
          >
            add-working-day
          </button>
          <StaffBookingModal
            isOpen
            onClose={vi.fn()}
            doctors={doctors}
            services={[{ title: 'كشف عيون', price: 100 }]}
            bookings={[]}
            contractingList={[]}
            staffMembers={[]}
            locations={[]}
            workingHours={{ weekdays: '09:00 ص - 09:00 م', friday: '02:00 م - 08:00 م' }}
            currentUser={{ role: 'admin', permissions: [] }}
            actor={ADMIN_ACTOR}
            inputClass="input"
            onSubmitBooking={vi.fn()}
          />
        </div>
      );
    };

    render(<Harness />);

    await waitFor(() => {
      expect(screen.getByTestId('public-doc-dates').textContent).toBe(dayOne);
    });

    // Type a patient name in StaffBookingModal
    const nameInput = screen.getByPlaceholderText('الاسم الأول الثاني الثالث الرابع');
    fireEvent.change(nameInput, { target: { value: 'يوسف كريم' } });
    expect((nameInput as HTMLInputElement).value).toBe('يوسف كريم');

    // Update doctors table & dispatch barada-doctors-changed + update StaffBookingModal prop
    await supabase
      .from('doctors')
      .update({ available_dates: [dayOne, dayTwo] } as any)
      .eq('id', docId);
    window.dispatchEvent(new CustomEvent('barada-doctors-changed'));
    fireEvent.click(screen.getByText('add-working-day'));

    await waitFor(() => {
      expect(screen.getByTestId('public-doc-dates').textContent).toBe(`${dayOne},${dayTwo}`);
    });

    // StaffBookingModal keeps typed patient name AND offers the newly added working day
    expect((screen.getByPlaceholderText('الاسم الأول الثاني الثالث الرابع') as HTMLInputElement).value).toBe('يوسف كريم');
    const dateOption = screen.getByRole('option', { name: new RegExp(dayTwo) });
    expect(dateOption).toBeTruthy();
  });
});
