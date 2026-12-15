const FIELD_SPLIT_REGEX = /\s*[•\n]+\s*/;

export const EMR_FIELD_DELIMITER = ' • ';

export function normalizeFieldTokenKey(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[أإآ]/g, 'ا')
    .toLowerCase();
}

export function parseFieldValues(raw?: string | null): string[] {
  if (!raw) return [];
  const parts = String(raw)
    .split(FIELD_SPLIT_REGEX)
    .map((item) => item.trim().replace(/\s+/g, ' '))
    .filter(Boolean);

  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    const key = normalizeFieldTokenKey(part);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(part);
  }
  return result;
}

export function formatFieldValues(values: string[]): string {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const rawItem of values) {
    const item = String(rawItem || '')
      .trim()
      .replace(/\s+/g, ' ');
    if (!item) continue;
    const key = normalizeFieldTokenKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(item);
  }
  return clean.join(EMR_FIELD_DELIMITER);
}

export function isFieldOptionSelected(raw: string | undefined | null, option: string): boolean {
  const targetKey = normalizeFieldTokenKey(option);
  if (!targetKey) return false;
  return parseFieldValues(raw).some((item) => normalizeFieldTokenKey(item) === targetKey);
}

export function toggleFieldValue(raw: string | undefined | null, option: string): string {
  const cleanOption = option.trim().replace(/\s+/g, ' ');
  const targetKey = normalizeFieldTokenKey(cleanOption);
  const current = parseFieldValues(raw);
  if (!targetKey) return formatFieldValues(current);

  const exists = current.some((item) => normalizeFieldTokenKey(item) === targetKey);
  if (exists) {
    return formatFieldValues(current.filter((item) => normalizeFieldTokenKey(item) !== targetKey));
  }
  return formatFieldValues([...current, cleanOption]);
}

export function addCustomFieldValue(
  raw: string | undefined | null,
  customInput: string,
): { nextValue: string; added: string[]; duplicates: string[] } {
  const current = parseFieldValues(raw);
  const seen = new Set(current.map(normalizeFieldTokenKey));
  const candidates = parseFieldValues(customInput);

  const added: string[] = [];
  const duplicates: string[] = [];
  const next = [...current];

  for (const candidate of candidates) {
    const key = normalizeFieldTokenKey(candidate);
    if (!key) continue;
    if (seen.has(key)) {
      duplicates.push(candidate);
      continue;
    }
    seen.add(key);
    next.push(candidate);
    added.push(candidate);
  }

  return {
    nextValue: formatFieldValues(next),
    added,
    duplicates,
  };
}

export function removeFieldValue(raw: string | undefined | null, target: string): string {
  const targetKey = normalizeFieldTokenKey(target);
  const current = parseFieldValues(raw);
  return formatFieldValues(current.filter((item) => normalizeFieldTokenKey(item) !== targetKey));
}

export function filterFieldOptions(options: readonly string[], query: string): string[] {
  const normalizedQuery = normalizeFieldTokenKey(query);
  if (!normalizedQuery) return [...options];
  return options.filter((opt) => normalizeFieldTokenKey(opt).includes(normalizedQuery));
}

export const EMR_HISTORY_EYE_OPTIONS = [
  { value: '', label: 'غير محدد', shortLabel: 'الكل' },
  { value: 'العين اليمنى (OD)', label: 'العين اليمنى (OD)', shortLabel: 'يمنى OD' },
  { value: 'العين اليسرى (OS)', label: 'العين اليسرى (OS)', shortLabel: 'يسرى OS' },
  { value: 'العينين (OU)', label: 'كلتا العينين (OU)', shortLabel: 'العينين OU' },
] as const;

const KNOWN_EYE_TAG_SET = new Map<string, string>([
  ['العين اليمنى (od)', 'العين اليمنى (OD)'],
  ['العين اليسرى (os)', 'العين اليسرى (OS)'],
  ['العينين (ou)', 'العينين (OU)'],
  ['كلتا العينين (ou)', 'العينين (OU)'],
  ['od', 'العين اليمنى (OD)'],
  ['os', 'العين اليسرى (OS)'],
  ['ou', 'العينين (OU)'],
]);

export function stripEyeTagFromFieldValue(rawItem: string): { baseText: string; eyeTag: string } {
  const cleaned = String(rawItem || '').trim().replace(/\s+/g, ' ');
  const sepIdx = cleaned.lastIndexOf(' — ');
  if (sepIdx > 0) {
    const base = cleaned.slice(0, sepIdx).trim();
    const suffix = cleaned.slice(sepIdx + 3).trim();
    const mapped = KNOWN_EYE_TAG_SET.get(normalizeFieldTokenKey(suffix));
    if (mapped) {
      return { baseText: base, eyeTag: mapped };
    }
  }
  return { baseText: cleaned, eyeTag: '' };
}

export function applyEyeTagToFieldValue(rawItem: string, eyeTag: string): string {
  const { baseText } = stripEyeTagFromFieldValue(rawItem);
  if (!baseText) return '';
  if (!eyeTag || normalizeFieldTokenKey(baseText) === normalizeFieldTokenKey('لا يوجد')) {
    return baseText;
  }
  return `${baseText} — ${eyeTag}`;
}

export function toggleFieldValueWithEye(
  raw: string | undefined | null,
  option: string,
  eyeTag: string,
): string {
  const formattedTarget = applyEyeTagToFieldValue(option, eyeTag);
  return toggleFieldValue(raw, formattedTarget);
}

export function setEyeTagOnFieldItem(
  raw: string | undefined | null,
  targetItem: string,
  nextEyeTag: string,
): string {
  const current = parseFieldValues(raw);
  const targetKey = normalizeFieldTokenKey(targetItem);
  const updated = current.map((item) => {
    if (normalizeFieldTokenKey(item) !== targetKey) return item;
    const { eyeTag } = stripEyeTagFromFieldValue(item);
    const resolvedTag = normalizeFieldTokenKey(eyeTag) === normalizeFieldTokenKey(nextEyeTag) ? '' : nextEyeTag;
    return applyEyeTagToFieldValue(item, resolvedTag);
  });
  return formatFieldValues(updated);
}

