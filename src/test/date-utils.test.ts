import { describe, it, expect } from 'vitest';
import { cairoTodayStr, cairoCurrentHourStartMinutes, addDaysStr, weekdayOf, arabicWeekday, upcomingDates, resolveBookingDate } from '@/barada/dateUtils';
import { filterSameDaySlotsFromCurrentHour, generateSlotsForShifts } from '@/barada/clinicLocations';

describe('Egypt date handling', () => {
  it('uses Cairo date after local midnight even when UTC is still the previous day', () => {
    // 2026-10-13 22:30 UTC = 2026-10-14 01:30 Cairo
    expect(cairoTodayStr(new Date('2026-10-13T22:30:00Z'))).toBe('2026-10-14');
  });
  it('crosses month and year boundaries', () => {
    expect(addDaysStr('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDaysStr('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('maps dates to the correct Arabic weekday', () => {
    expect(weekdayOf('2026-10-16')).toBe(5);
    expect(arabicWeekday('2026-10-16')).toBe('الجمعة');
    expect(arabicWeekday('2027-01-01')).toBe('الجمعة');
  });
  it('never offers today or past dates for booking unless includeToday is enabled for staff', () => {
    expect(upcomingDates(['2026-10-12', '2026-10-13', '2026-10-20', '2026-10-14'], '2026-10-13'))
      .toEqual(['2026-10-14', '2026-10-20']);
    expect(upcomingDates(['2026-10-12', '2026-10-13', '2026-10-20', '2026-10-14'], '2026-10-13', true))
      .toEqual(['2026-10-13', '2026-10-14', '2026-10-20']);
  });
  it('replaces tomorrow with the first working day when a doctor is selected', () => {
    expect(resolveBookingDate('2026-11-07', ['2026-11-10', '2026-11-12'])).toBe('2026-11-10');
  });
  it('keeps the chosen day when it is available for the new doctor', () => {
    expect(resolveBookingDate('2026-11-12', ['2026-11-10', '2026-11-12'])).toBe('2026-11-12');
  });
  it('clears the day when there are no available working dates', () => {
    expect(resolveBookingDate('2026-11-12', [])).toBe('');
  });
});

import { isDayFull } from '@/barada/dateUtils';
describe('doctor daily maximum', () => {
  const b = (id: number, status = 'confirmed') => ({ id, doctorId: 1, date: '2026-10-20', status });
  it('blocks the day once confirmed bookings reach the daily maximum', () => {
    expect(isDayFull([b(1), b(2)], 1, '2026-10-20', 2)).toBe(true);
    expect(isDayFull([b(1)], 1, '2026-10-20', 2)).toBe(false);
  });
  it('ignores cancelled bookings and the booking being edited', () => {
    expect(isDayFull([b(1), b(2, 'cancelled')], 1, '2026-10-20', 2)).toBe(false);
    expect(isDayFull([b(1), b(2)], 1, '2026-10-20', 2, 2)).toBe(false);
  });
});

describe('same-day current-hour slot filtering', () => {
  it('computes current hour start minutes in Cairo timezone', () => {
    // 2026-12-13 14:27 UTC = 16:27 Cairo (UTC+2) => 16 * 60 = 960
    expect(cairoCurrentHourStartMinutes(new Date('2026-12-13T14:27:00Z'))).toBe(960);
  });

  it('filters same-day slots starting from current hour until end of shift and preserves existing slot when editing', () => {
    const slots = generateSlotsForShifts([{ start: '10:00', end: '18:00' }], 30);
    const sameDayFiltered = filterSameDaySlotsFromCurrentHour(slots, '2026-12-13', {
      todayStr: '2026-12-13',
      currentHourStartMinutes: 16 * 60, // 04:00 م
    });
    expect(sameDayFiltered).toEqual(['04:00 م', '04:30 م', '05:00 م', '05:30 م']);

    // When editing a booking whose saved slot was earlier today, keep that saved slot selectable too
    const editPreserved = filterSameDaySlotsFromCurrentHour(slots, '2026-12-13', {
      todayStr: '2026-12-13',
      currentHourStartMinutes: 16 * 60,
      preserveSlot: '11:00 ص',
    });
    expect(editPreserved).toEqual(['11:00 ص', '04:00 م', '04:30 م', '05:00 م', '05:30 م']);

    // Future dates are untouched
    expect(
      filterSameDaySlotsFromCurrentHour(slots, '2026-12-14', {
        todayStr: '2026-12-13',
        currentHourStartMinutes: 16 * 60,
      }),
    ).toEqual(slots);
  });
});
