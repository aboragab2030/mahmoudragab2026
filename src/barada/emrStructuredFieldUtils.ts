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

