import React, { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { supabase } from '@/integrations/supabase/client';
import { addDaysStr, cairoTodayStr } from '@/barada/dateUtils';
import { savePatientRecord } from '@/barada/patientsService';
import { loadQueueEntries, syncBookingsToQueue } from '@/barada/patientQueueService';
import { StaffBookingModal } from '@/barada/StaffBookingModal';
import { usePublicSiteData } from '@/hooks/usePublicSiteData';

const ADMIN_ACTOR = { userId: 'admin-user-1', name: 'د. أحمد برادة' };
const ADMIN_USER = { role: 'admin' as const, permissions: [] as string[] };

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
