import { supabase } from '@/integrations/supabase/client';
import { normalizePhone } from './bookingValidation';
import type { PatientRecord } from './patientsService';

/**
 * Strictly minimal demographic fields exposed when linking or rendering
 * a patient inside the Operations Log. Excludes clinical EMR data, medical notes,
 * and national ID numbers.
 */
export interface PatientDemographicSummary {
  id: string;
  fileNumber: string;
  mrn?: string;
  fullName: string;
  phone: string;
  phone2?: string;
  email?: string;
  age?: number;
  dateOfBirth?: string;
  governorate?: string;
  center?: string;
  address?: string;
  fullAddress: string;
  resolvedAge?: number;
}

const DEMOGRAPHIC_SELECT_COLUMNS =
  'id, file_number, full_name, phone, phone2, email, age, date_of_birth, governorate, center, address';

const ARABIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

const toAsciiDigits = (value: string): string =>
  value.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGIT_MAP[ch] ?? ch);

export function normalizePatientCodeInput(code: string): string {
  return toAsciiDigits(String(code || ''))
    .trim()
    .replace(/\s+/g, '')
    .slice(0, 64)
    .toUpperCase();
}

/**
 * Calculates age accurately in full completed years from an ISO date-of-birth string
 * (YYYY-MM-DD) when valid, falling back to the stored integer age otherwise.
 */
export function calculatePatientAge(
  dateOfBirth?: string | null,
  fallbackAge?: number | null,
  referenceDate: Date = new Date(),
): number | undefined {
  if (dateOfBirth && typeof dateOfBirth === 'string') {
    const match = dateOfBirth.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        const refYear = referenceDate.getFullYear();
        const refMonth = referenceDate.getMonth() + 1;
        const refDay = referenceDate.getDate();
        let years = refYear - year;
        if (refMonth < month || (refMonth === month && refDay < day)) {
          years -= 1;
        }
        if (years >= 0 && years <= 130) {
          return years;
        }
      }
    }
  }
  if (fallbackAge !== null && fallbackAge !== undefined && Number.isFinite(Number(fallbackAge))) {
    const rounded = Math.round(Number(fallbackAge));
    if (rounded >= 0 && rounded <= 130) {
      return rounded;
    }
  }
  return undefined;
}

export function formatPatientFullAddress(patient: {
  address?: string | null;
  governorate?: string | null;
  center?: string | null;
}): string {
  const explicit = String(patient.address || '').trim();
  const region = [patient.governorate, patient.center]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join(' - ');
  if (explicit && region && !explicit.includes(region)) {
    return `${region} - ${explicit}`;
  }
  return explicit || region;
}

export function mapDemographicRow(r: Record<string, unknown>): PatientDemographicSummary {
  const dateOfBirth = r.date_of_birth ? String(r.date_of_birth) : undefined;
  const age =
    typeof r.age === 'number'
      ? r.age
      : r.age !== null && r.age !== undefined && r.age !== '' && Number.isFinite(Number(r.age))
        ? Number(r.age)
        : undefined;
  const governorate = r.governorate ? String(r.governorate) : undefined;
  const center = r.center ? String(r.center) : undefined;
  const address = r.address ? String(r.address) : undefined;
  const fileNumber = String(r.file_number || '');
  const mrn = r.mrn ? String(r.mrn) : undefined;

  return {
    id: String(r.id || ''),
    fileNumber: fileNumber || mrn || '',
    mrn,
    fullName: String(r.full_name || ''),
    phone: String(r.phone || ''),
    phone2: r.phone2 ? String(r.phone2) : undefined,
    email: r.email ? String(r.email) : undefined,
    age,
    dateOfBirth,
    governorate,
    center,
    address,
    fullAddress: formatPatientFullAddress({ address, governorate, center }),
    resolvedAge: calculatePatientAge(dateOfBirth, age),
  };
}

export function patientRecordToDemographic(p: PatientRecord): PatientDemographicSummary {
  return {
    id: p.id,
    fileNumber: p.fileNumber,
    fullName: p.fullName,
    phone: p.phone,
    phone2: p.phone2,
    email: p.email,
    age: p.age,
    dateOfBirth: p.dateOfBirth,
    governorate: p.governorate,
    center: p.center,
    address: p.address,
    fullAddress: formatPatientFullAddress(p),
    resolvedAge: calculatePatientAge(p.dateOfBirth, p.age),
  };
}

const isMissingRpcError = (error: { code?: string; message?: string } | null | undefined): boolean => {
  if (!error) return false;
  return (
    error.code === '42883' ||
    error.code === 'PGRST202' ||
    /could not find the function/i.test(error.message || '')
  );
};

const isPermissionDeniedError = (error: { code?: string; message?: string } | null | undefined): boolean => {
  if (!error) return false;
  return error.code === '42501' || /permission denied|row-level security|صلاحية/i.test(error.message || '');
};

/**
 * Looks up a single patient's minimal demographics by exact Patient Code
 * (patients.file_number or emr_medical_records.mrn). Never creates a patient row.
 */
export async function lookupPatientDemographicsByCode(
  rawCode: string,
): Promise<{ patient: PatientDemographicSummary | null; unauthorized?: boolean }> {
  const normalized = normalizePatientCodeInput(rawCode);
  if (!normalized) {
    return { patient: null };
  }

  const { data, error } = await supabase.rpc('lookup_patient_demographics_by_code' as any, {
    _code: normalized,
  });

  if (!error) {
    const rows = Array.isArray(data)
      ? (data as unknown as Record<string, unknown>[])
      : data
        ? [data as unknown as Record<string, unknown>]
        : [];
    return { patient: rows.length > 0 ? mapDemographicRow(rows[0]) : null };
  }

  if (isPermissionDeniedError(error)) {
    return { patient: null, unauthorized: true };
  }

  if (!isMissingRpcError(error)) {
    throw new Error('تعذر التحقق من كود المريض حالياً، يرجى المحاولة مرة أخرى.');
  }

  // Backward-compatible RLS-enforced fallback if migration 0034 has not been applied yet
  const { data: pRows, error: pErr } = await supabase
    .from('patients' as any)
    .select(DEMOGRAPHIC_SELECT_COLUMNS)
    .ilike('file_number', normalized)
    .limit(1);

  if (pErr) {
    if (isPermissionDeniedError(pErr)) return { patient: null, unauthorized: true };
    throw new Error('تعذر التحقق من كود المريض حالياً.');
  }

  const matchedPatient = Array.isArray(pRows) && pRows.length > 0 ? (pRows[0] as unknown as Record<string, unknown>) : null;
  if (matchedPatient && normalizePatientCodeInput(String(matchedPatient.file_number || '')) === normalized) {
    return { patient: mapDemographicRow(matchedPatient) };
  }

  const { data: emrRows, error: emrErr } = await supabase
    .from('emr_medical_records' as any)
    .select('patient_id, mrn')
    .ilike('mrn', normalized)
    .limit(1);

  if (!emrErr && Array.isArray(emrRows) && emrRows.length > 0) {
    const emr = emrRows[0] as unknown as Record<string, unknown>;
    if (normalizePatientCodeInput(String(emr.mrn || '')) === normalized && emr.patient_id) {
      const { data: byIdRows, error: byIdErr } = await supabase
        .from('patients' as any)
        .select(DEMOGRAPHIC_SELECT_COLUMNS)
        .eq('id', String(emr.patient_id))
        .limit(1);
      if (byIdErr && isPermissionDeniedError(byIdErr)) return { patient: null, unauthorized: true };
      if (Array.isArray(byIdRows) && byIdRows.length > 0) {
        return {
          patient: mapDemographicRow({
            ...(byIdRows[0] as unknown as Record<string, unknown>),
            mrn: emr.mrn,
          }),
        };
      }
    }
  }

  return { patient: null };
}

/**
 * Searches existing patients for the Operations Log selector dropdown, returning
 * only minimal demographic details (max 20 records).
 */
export async function searchPatientsDemographicsForOperations(
  rawQuery: string,
  limit = 12,
): Promise<PatientDemographicSummary[]> {
  const safeLimit = Math.min(Math.max(Math.round(limit), 1), 20);
  const cleanQuery = toAsciiDigits(String(rawQuery || '')).trim().slice(0, 80);

  const { data, error } = await supabase.rpc('search_patients_demographics_for_operations' as any, {
    _query: cleanQuery,
    _limit: safeLimit,
  });

  if (!error) {
    const rows = Array.isArray(data) ? (data as unknown as Record<string, unknown>[]) : [];
    return rows.map((r) => mapDemographicRow(r));
  }

  if (isPermissionDeniedError(error) || !isMissingRpcError(error)) {
    return [];
  }

  const { data: pRows, error: pErr } = await supabase
    .from('patients' as any)
    .select(DEMOGRAPHIC_SELECT_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(200);

  if (pErr || !Array.isArray(pRows)) return [];

  const qLower = cleanQuery.toLowerCase();
  const qDigits = normalizePhone(cleanQuery);
  return (pRows as unknown as Record<string, unknown>[])
    .map((r) => mapDemographicRow(r))
    .filter((p) => {
      if (!qLower) return true;
      if (p.fileNumber.toLowerCase().includes(qLower)) return true;
      if (p.mrn && p.mrn.toLowerCase().includes(qLower)) return true;
      if (p.fullName.toLowerCase().includes(qLower)) return true;
      if (qDigits) {
        if (normalizePhone(p.phone).includes(qDigits)) return true;
        if (p.phone2 && normalizePhone(p.phone2).includes(qDigits)) return true;
      }
      return false;
    })
    .slice(0, safeLimit);
}

/**
 * Fetches live minimal demographic records keyed by patient UUID so updates to a
 * patient's profile immediately appear in linked Operations Log entries.
 */
export async function getPatientsDemographicsByIds(
  ids: string[],
): Promise<Record<string, PatientDemographicSummary>> {
  const uniqueIds = Array.from(new Set(ids.map((id) => String(id || '').trim()).filter(Boolean))).slice(0, 200);
  if (uniqueIds.length === 0) return {};

  const { data, error } = await supabase.rpc('get_patients_demographics_by_ids' as any, {
    _ids: uniqueIds,
  });

  let rows: Record<string, unknown>[] = [];
  if (!error) {
    rows = Array.isArray(data) ? (data as unknown as Record<string, unknown>[]) : [];
  } else if (isMissingRpcError(error)) {
    const { data: pRows, error: pErr } = await supabase
      .from('patients' as any)
      .select(DEMOGRAPHIC_SELECT_COLUMNS)
      .in('id', uniqueIds);
    if (!pErr && Array.isArray(pRows)) {
      rows = pRows as unknown as Record<string, unknown>[];
    }
  }

  const byId: Record<string, PatientDemographicSummary> = {};
  for (const row of rows) {
    const mapped = mapDemographicRow(row);
    if (mapped.id) byId[mapped.id] = mapped;
  }
  return byId;
}

/**
 * Canonical relational matching between an operation and a patient record.
 * - Linked operations (with patientId) match strictly by patientId so name/phone updates never break or misattribute history.
 * - Legacy unlinked operations (without patientId) fall back to normalized phone matching.
 */
export function operationBelongsToPatient(
  op: { patientId?: string | null; patientPhone?: string | null },
  patient: { id: string; phone?: string | null; phone2?: string | null },
): boolean {
  if (op.patientId) {
    return op.patientId === patient.id;
  }
  const opPhone = normalizePhone(op.patientPhone || '');
  if (!opPhone) return false;
  const pPhone = normalizePhone(patient.phone || '');
  const pPhone2 = normalizePhone(patient.phone2 || '');
  return Boolean((pPhone && opPhone === pPhone) || (pPhone2 && opPhone === pPhone2));
}

export function resolveOperationDisplayDemographics<
  T extends {
    patientId?: string;
    patientName: string;
    patientPhone: string;
    patientPhone2?: string;
    patientAge?: number;
  },
>(op: T, linkedPatientsById: Record<string, PatientDemographicSummary>) {
  const linked = op.patientId ? linkedPatientsById[op.patientId] : undefined;
  if (!linked) {
    return {
      isLinked: Boolean(op.patientId),
      patientCode: undefined as string | undefined,
      patientName: op.patientName,
      patientPhone: op.patientPhone,
      patientPhone2: op.patientPhone2,
      patientAge: op.patientAge,
      patientAddress: undefined as string | undefined,
      linkedPatient: undefined as PatientDemographicSummary | undefined,
    };
  }
  return {
    isLinked: true,
    patientCode: linked.fileNumber || linked.mrn,
    patientName: linked.fullName || op.patientName,
    patientPhone: linked.phone || op.patientPhone,
    patientPhone2: linked.phone2 || op.patientPhone2,
    patientAge: linked.resolvedAge ?? op.patientAge,
    patientAddress: linked.fullAddress || undefined,
    linkedPatient: linked,
  };
}
