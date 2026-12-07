import React, { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  addCustomFieldValue,
  filterFieldOptions,
  parseFieldValues,
  removeFieldValue,
  toggleFieldValue,
} from '@/barada/emrStructuredFieldUtils';
import {
  ADDITIONAL_EXAM_STRUCTURED_OPTIONS,
  FUNDUS_STRUCTURED_OPTIONS,
  HISTORY_STRUCTURED_OPTIONS,
  INVESTIGATION_STRUCTURED_OPTIONS,
  PRESCRIPTION_STRUCTURED_OPTIONS,
  PROCEDURE_STRUCTURED_OPTIONS,
  SLIT_LAMP_STRUCTURED_OPTIONS,
} from '@/barada/emrStructuredFieldOptions';
import { StructuredExamField } from '@/barada/StructuredExamField';
import { loadAllEmrCatalogs } from '@/barada/emrService';

describe('EMR Structured Choice Utilities (History, Exam, Investigations, Rx & Procedures)', () => {
  it('parses legacy free-text values cleanly and deduplicates repeated entries', () => {
    expect(parseFieldValues('عتامة نووية درجة ثانية (NS +2)')).toEqual([
      'عتامة نووية درجة ثانية (NS +2)',
    ]);
    expect(parseFieldValues('شفافة • ندبة قرنية • شفافة')).toEqual([
      'شفافة',
      'ندبة قرنية',
    ]);
    expect(parseFieldValues('')).toEqual([]);
  });

  it('toggles preset options cleanly without duplicating', () => {
    let val = toggleFieldValue('', 'المياه الزرقاء (Glaucoma)');
    expect(val).toBe('المياه الزرقاء (Glaucoma)');

    val = toggleFieldValue(val, 'القرنية المخروطية (Keratoconus)');
    expect(val).toBe('المياه الزرقاء (Glaucoma) • القرنية المخروطية (Keratoconus)');

    val = toggleFieldValue(val, 'المياه الزرقاء (Glaucoma)');
    expect(val).toBe('القرنية المخروطية (Keratoconus)');
  });

  it('adds inline custom values in the exact same field without duplicates across whitespace or alef variants', () => {
    const first = addCustomFieldValue('شفافة وسليمة (Clear)', 'خدش قرنية طفيف');
    expect(first.added).toEqual(['خدش قرنية طفيف']);
    expect(first.nextValue).toBe('شفافة وسليمة (Clear) • خدش قرنية طفيف');

    // Attempt to re-add duplicate with extra spacing
    const dup1 = addCustomFieldValue(first.nextValue, '  خدش   قرنية طفيف  ');
    expect(dup1.added).toEqual([]);
    expect(dup1.duplicates).toEqual(['خدش قرنية طفيف']);
    expect(dup1.nextValue).toBe(first.nextValue);

    // Attempt to add Arabic alef variant of existing surgery item
    const surgery1 = addCustomFieldValue('', 'إزالة مياه بيضاء بالفاكو');
    const surgeryDup = addCustomFieldValue(surgery1.nextValue, 'ازالة مياه بيضاء بالفاكو');
    expect(surgeryDup.added).toEqual([]);
    expect(surgeryDup.nextValue).toBe('إزالة مياه بيضاء بالفاكو');

    const removed = removeFieldValue(first.nextValue, 'خدش قرنية طفيف');
    expect(removed).toBe('شفافة وسليمة (Clear)');
  });

  it('filters options with Arabic Alef and English case-insensitive search', () => {
    const surgeries = HISTORY_STRUCTURED_OPTIONS.previousOcularSurgeries;
    expect(filterFieldOptions(surgeries, 'ازالة مياه بيضاء')).toContain(
      'إزالة مياه بيضاء بالفاكو وزراعة عدسة (Phaco + IOL)',
    );
    expect(filterFieldOptions(surgeries, 'vitrectomy')).toEqual([
      'عملية جسم زجاجي وشبكية (Vitrectomy)',
    ]);
    expect(filterFieldOptions(surgeries, '')).toHaveLength(surgeries.length);
  });

  it('exposes complete structured options for history, exam, investigations, prescriptions, and procedures', () => {
    expect(HISTORY_STRUCTURED_OPTIONS.previousOcularSurgeries.length).toBeGreaterThan(3);
    expect(HISTORY_STRUCTURED_OPTIONS.previousOcularTrauma.length).toBeGreaterThan(3);
    expect(HISTORY_STRUCTURED_OPTIONS.chronicEyeConditions.length).toBeGreaterThan(3);
    expect(HISTORY_STRUCTURED_OPTIONS.currentSystemicMedications.length).toBeGreaterThan(3);

    expect(Object.keys(SLIT_LAMP_STRUCTURED_OPTIONS)).toEqual([
      'lidsAndLashes',
      'conjunctiva',
      'cornea',
      'anteriorChamber',
      'iris',
      'pupil',
      'lens',
    ]);
    expect(Object.keys(FUNDUS_STRUCTURED_OPTIONS)).toEqual([
      'opticDisc',
      'cupDiscRatio',
      'macula',
      'vessels',
      'periphery',
      'vitreous',
    ]);
    expect(Object.keys(ADDITIONAL_EXAM_STRUCTURED_OPTIONS)).toEqual([
      'extraocularMovements',
      'coverTest',
      'tearFilm',
    ]);

    expect(INVESTIGATION_STRUCTURED_OPTIONS.clinicalIndications.length).toBeGreaterThan(3);
    expect(INVESTIGATION_STRUCTURED_OPTIONS.notes.length).toBeGreaterThan(2);

    expect(Object.keys(PRESCRIPTION_STRUCTURED_OPTIONS)).toEqual([
      'medicationNames',
      'concentrations',
      'dosageForms',
      'quantities',
      'dosages',
      'frequencies',
      'durations',
      'taperingSchedules',
      'instructions',
      'physicianNotes',
      'rxNotes',
    ]);

    expect(Object.keys(PROCEDURE_STRUCTURED_OPTIONS)).toEqual([
      'procedureNames',
      'plannedDurations',
      'procedureComments',
      'postoperativeInstructions',
      'followupSchedules',
      'notes',
      'prerequisiteTitles',
      'prerequisiteRemarks',
    ]);
  });
});

describe('StructuredExamField component (search, inline additions, single & multiple modes, zero duplicates/catalog mutations)', () => {
  it('supports searching choices, adding custom text inline in the same field, prevents duplicates, and never alters catalogs', async () => {
    const catalogsBefore = await loadAllEmrCatalogs();

    function Harness() {
      const [val, setVal] = useState('بيانات قديمة محفوظة');
      return (
        <div>
          <StructuredExamField
            label="القرنية"
            value={val}
            options={SLIT_LAMP_STRUCTURED_OPTIONS.cornea}
            onChange={setVal}
          />
          <div data-testid="field-value">{val}</div>
        </div>
      );
    }

    render(<Harness />);

    // Legacy value preserved as removable chip inside the same field
    expect(screen.getByRole('button', { name: 'حذف بيانات قديمة محفوظة' })).toBeInTheDocument();

    // Search filters options inside the same field
    const searchInput = screen.getByLabelText('بحث في القرنية') as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'مخروطية' } });
    expect(screen.getByRole('button', { name: /علامات قرنية مخروطية/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /شفافة وسليمة/ })).not.toBeInTheDocument();

    // Non-matching search shows fallback guidance
    fireEvent.change(searchInput, { target: { value: 'قيمة غير موجودة' } });
    expect(screen.getByText(/لا توجد اختيارات مطابقة للبحث/)).toBeInTheDocument();

    // Clear search restores all choices
    fireEvent.click(screen.getByRole('button', { name: 'مسح بحث القرنية' }));
    const clearBtn = screen.getByRole('button', { name: /شفافة وسليمة/ });
    expect(clearBtn).toBeInTheDocument();

    // Select a preset choice
    fireEvent.click(clearBtn);
    expect(clearBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('field-value').textContent).toBe(
      'بيانات قديمة محفوظة • شفافة وسليمة (Clear)',
    );

    // Add custom text inline in the same field
    const input = screen.getByLabelText('إضافة في القرنية') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'جسم غريب سطحي عند الساعة 3' } });
    fireEvent.click(screen.getByRole('button', { name: 'إضافة إلى القرنية' }));

    expect(screen.getByTestId('field-value').textContent).toBe(
      'بيانات قديمة محفوظة • شفافة وسليمة (Clear) • جسم غريب سطحي عند الساعة 3',
    );
    expect(input.value).toBe('');

    // Re-adding exact same custom text via Enter does NOT duplicate
    fireEvent.change(input, { target: { value: 'جسم غريب سطحي عند الساعة 3' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    expect(screen.getByTestId('field-value').textContent).toBe(
      'بيانات قديمة محفوظة • شفافة وسليمة (Clear) • جسم غريب سطحي عند الساعة 3',
    );

    // Removing the custom chip removes only that chip
    fireEvent.click(screen.getByRole('button', { name: 'حذف جسم غريب سطحي عند الساعة 3' }));
    expect(screen.getByTestId('field-value').textContent).toBe(
      'بيانات قديمة محفوظة • شفافة وسليمة (Clear)',
    );

    // Catalogs must remain completely untouched
    const catalogsAfter = await loadAllEmrCatalogs();
    expect(catalogsAfter.diagnoses.length).toBe(catalogsBefore.diagnoses.length);
    expect(catalogsAfter.investigations.length).toBe(catalogsBefore.investigations.length);
    expect(catalogsAfter.medications.length).toBe(catalogsBefore.medications.length);
    expect(catalogsAfter.procedures.length).toBe(catalogsBefore.procedures.length);
  });

  it('supports single-selection mode for Prescription & Procedure fields with search and custom inline additions', () => {
    function SingleHarness() {
      const [dosage, setDosage] = useState('');
      return (
        <div>
          <StructuredExamField
            label="الجرعة"
            selectionMode="single"
            value={dosage}
            options={PRESCRIPTION_STRUCTURED_OPTIONS.dosages}
            onChange={setDosage}
          />
          <div data-testid="single-value">{dosage}</div>
        </div>
      );
    }

    render(<SingleHarness />);

    fireEvent.click(screen.getByRole('button', { name: 'نقطة واحدة' }));
    expect(screen.getByTestId('single-value').textContent).toBe('نقطة واحدة');

    // Selecting another option replaces cleanly in single-selection mode
    fireEvent.click(screen.getByRole('button', { name: 'نقطتان' }));
    expect(screen.getByTestId('single-value').textContent).toBe('نقطتان');

    // Custom addition in single-selection mode sets value and renders removable chip
    const addInput = screen.getByLabelText('إضافة في الجرعة') as HTMLInputElement;
    fireEvent.change(addInput, { target: { value: 'ثلاث نقاط' } });
    fireEvent.click(screen.getByRole('button', { name: 'إضافة إلى الجرعة' }));
    expect(screen.getByTestId('single-value').textContent).toBe('ثلاث نقاط');

    fireEvent.click(screen.getByRole('button', { name: 'حذف ثلاث نقاط' }));
    expect(screen.getByTestId('single-value').textContent).toBe('');
  });
});
