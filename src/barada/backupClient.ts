// Dashboard Backup tab: full export to a JSON file and restore from one.
// Uses admin-only server functions when connected to remote Supabase, and runs
// against the active browser database client when operating in local/mock mode.
import { exportFullBackup, restoreFullBackup, type BackupResult } from '@/lib/backup.functions';
import { supabase } from '@/integrations/supabase/client';

export const DATA_RESTORED_EVENT = 'barada:data-restored';

const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
const FALLBACK_STORAGE_KEYS = [
  'barada_offers_fallback_v1',
  'barada_medical_videos_fallback_v1',
  'barada_medical_video_categories_fallback_v1',
  'barada_partners_fallback_v1',
] as const;

type FallbackRecord = Record<string, unknown>;
type BackupPayload = {
  format?: unknown;
  exported_at?: unknown;
  tables?: unknown;
  client_fallbacks?: unknown;
};

function hasRemoteSupabase(): boolean {
  return Boolean(
    import.meta.env['VITE_SUPABASE_URL'] && import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'],
  );
}

function readNonEmptyClientFallbacks(): Record<string, FallbackRecord[]> {
  if (typeof window === 'undefined') return {};
  const out: Record<string, FallbackRecord[]> = {};
  for (const key of FALLBACK_STORAGE_KEYS) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        out[key] = parsed as FallbackRecord[];
      }
    } catch {
      // ignore corrupted fallback entries
    }
  }
  return out;
}

function restoreClientFallbacks(backup: BackupPayload): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem('barada_bookings');
  } catch {
    // ignore storage errors
  }
  const fallbacks = backup?.client_fallbacks;
  if (!fallbacks || typeof fallbacks !== 'object' || Array.isArray(fallbacks)) return;
  for (const key of FALLBACK_STORAGE_KEYS) {
    const incoming = (fallbacks as Record<string, unknown>)[key];
    if (!Array.isArray(incoming) || incoming.length === 0) continue;
    try {
      const rawExisting = window.localStorage.getItem(key);
      const existing: unknown = rawExisting ? JSON.parse(rawExisting) : [];
      const merged: FallbackRecord[] = Array.isArray(existing)
        ? existing.filter((r): r is FallbackRecord => Boolean(r && typeof r === 'object'))
        : [];
      for (const item of incoming) {
        if (!item || typeof item !== 'object') continue;
        const incomingObj = item as FallbackRecord;
        const idx = merged.findIndex((r) => r?.id !== undefined && r?.id === incomingObj.id);
        if (idx >= 0) merged[idx] = { ...merged[idx], ...incomingObj };
        else merged.push(incomingObj);
      }
      window.localStorage.setItem(key, JSON.stringify(merged));
    } catch {
      // ignore storage quota errors
    }
  }
}

async function requireLocalAdmin(action: 'export' | 'restore'): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData?.session?.user?.id;
  if (!userId) {
    return {
      ok: false,
      error: action === 'export' ? 'النسخ الاحتياطي متاح لمدير النظام فقط' : 'استعادة البيانات متاحة لمدير النظام فقط',
    };
  }
  const { data: isAdmin } = await supabase.rpc('has_role', {
    _user_id: userId,
    _role: 'admin',
  });
  if (isAdmin !== true) {
    return {
      ok: false,
      error: action === 'export' ? 'النسخ الاحتياطي متاح لمدير النظام فقط' : 'استعادة البيانات متاحة لمدير النظام فقط',
    };
  }
  return { ok: true };
}

export async function performFullBackupExport(): Promise<BackupResult> {
  let result: BackupResult;
  if (hasRemoteSupabase()) {
    result = await exportFullBackup().catch((e) => ({ ok: false as const, error: String(e?.message || e) }));
  } else {
    const authCheck = await requireLocalAdmin('export');
    if (!authCheck.ok) return authCheck;
    const { data, error } = await (supabase as unknown as {
      rpc: (fn: string, params?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
    }).rpc('backup_export');
    if (error) {
      return { ok: false, error: 'تعذر إنشاء النسخة الاحتياطية، حاول مرة أخرى' };
    }
    result = { ok: true, data };
  }

  if (!result.ok) return result;

  const fallbacks = readNonEmptyClientFallbacks();
  if (Object.keys(fallbacks).length > 0 && result.data && typeof result.data === 'object') {
    return {
      ok: true,
      data: {
        ...(result.data as Record<string, unknown>),
        client_fallbacks: fallbacks,
      },
    };
  }
  return result;
}

export async function performFullBackupRestore(backup: unknown): Promise<BackupResult> {
  const candidate = backup as BackupPayload | null | undefined;
  if (
    !candidate ||
    typeof candidate !== 'object' ||
    Array.isArray(candidate) ||
    candidate.format !== 'barrada-backup-v1' ||
    !candidate.tables ||
    typeof candidate.tables !== 'object' ||
    Array.isArray(candidate.tables)
  ) {
    return { ok: false, error: 'الملف ده مش نسخة احتياطية صالحة من النظام' };
  }
  if (JSON.stringify(candidate).length > MAX_BACKUP_BYTES) {
    return { ok: false, error: 'حجم الملف أكبر من المسموح' };
  }

  let result: BackupResult;
  if (hasRemoteSupabase()) {
    result = await restoreFullBackup({ data: { backup: candidate } }).catch((e) => ({
      ok: false as const,
      error: String(e?.message || e),
    }));
  } else {
    const authCheck = await requireLocalAdmin('restore');
    if (!authCheck.ok) return authCheck;
    const { data, error } = await (supabase as unknown as {
      rpc: (fn: string, params?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
    }).rpc('backup_restore', { _payload: candidate });
    if (error) {
      return { ok: false, error: 'تعذر استعادة البيانات: ' + error.message };
    }
    result = { ok: true, data };
  }

  if (!result.ok) return result;

  restoreClientFallbacks(candidate);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DATA_RESTORED_EVENT, { detail: result.data }));
  }
  return result;
}

export async function downloadFullBackup(fileName: string): Promise<void> {
  const result = await performFullBackupExport();
  if (!result.ok) { alert(result.error); return; }
  const blob = new Blob([JSON.stringify(result.data)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${(fileName || 'barada_backup').trim()}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export async function restoreFromFile(file: File): Promise<void> {
  let backup: BackupPayload;
  try {
    backup = JSON.parse(await file.text()) as BackupPayload;
  } catch {
    alert('الملف ده مش بصيغة JSON صحيحة.');
    return;
  }
  if (backup?.format !== 'barrada-backup-v1') {
    alert('الملف ده مش نسخة احتياطية من النظام الحالي. استخدم ملف من فولدر النسخ الاحتياطية على Google Drive أو من زرار "تصدير".');
    return;
  }
  const exportedAt = typeof backup.exported_at === 'string' || typeof backup.exported_at === 'number' ? backup.exported_at : null;
  const when = exportedAt ? new Date(exportedAt).toLocaleString('ar-EG') : 'غير معروف';
  if (!confirm(`هيتم استرجاع البيانات من نسخة بتاريخ ${when}.\n\nأي بيانات اتمسحت أو اتعدلت هترجع زي ما كانت في النسخة، والبيانات اللي اتضافت بعد النسخة هتفضل موجودة.\n\nمتأكد؟`)) return;

  const result = await performFullBackupRestore(backup);
  if (!result.ok) { alert(result.error); return; }
  const restored = (result.data as { restored?: Record<string, unknown> } | undefined)?.restored ?? {};
  const total = Object.values(restored).reduce((sum: number, v) => sum + (typeof v === 'number' ? v : 0), 0);
  alert(`تم استرجاع البيانات بنجاح (${total} سجل). هيتم تحديث الصفحة.`);
  window.location.reload();
}


