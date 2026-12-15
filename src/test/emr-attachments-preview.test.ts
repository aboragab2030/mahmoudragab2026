import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getEmrAttachmentPreview,
  getEmrAttachmentSignedUrl,
  isImageAttachment,
  isPdfAttachment,
  loadPatientEmrBundle,
  normalizeAttachmentStoragePath,
  resolveAttachmentMimeType,
  uploadEmrAttachment,
} from '@/barada/emrService';
import type { EmrAttachment } from '@/barada/emrTypes';
import { savePatientRecord, type StaffActor } from '@/barada/patientsService';
import { supabase } from '@/integrations/supabase/client';
import { createMockSupabaseClient } from '@/integrations/supabase/mockClient';

vi.mock('@/lib/backend', () => ({
  invokeBackend: vi.fn(async () => ({ data: { ok: true }, error: null })),
}));

const doctorActor: StaffActor = {
  userId: '22222222-2222-4222-8222-222222222291',
  name: 'د. محمود رجب',
};

describe('EMR Private Attachments & Medical Reports Preview', () => {
  const createdUrls: string[] = [];
  let originalCreateObjectURL: typeof URL.createObjectURL | undefined;
  let originalRevokeObjectURL: typeof URL.revokeObjectURL | undefined;

  beforeEach(() => {
    originalCreateObjectURL = URL.createObjectURL;
    originalRevokeObjectURL = URL.revokeObjectURL;
    if (typeof URL.createObjectURL !== 'function') {
      Object.defineProperty(URL, 'createObjectURL', {
        configurable: true,
        writable: true,
        value: vi.fn((blob: Blob) => {
          const url = `blob:http://localhost:3000/${crypto.randomUUID()}#${blob.type}`;
          createdUrls.push(url);
          return url;
        }),
      });
    }
    if (typeof URL.revokeObjectURL !== 'function') {
      Object.defineProperty(URL, 'revokeObjectURL', {
        configurable: true,
        writable: true,
        value: vi.fn(),
      });
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalCreateObjectURL) {
      Object.defineProperty(URL, 'createObjectURL', {
        configurable: true,
        writable: true,
        value: originalCreateObjectURL,
      });
    }
    if (originalRevokeObjectURL) {
      Object.defineProperty(URL, 'revokeObjectURL', {
        configurable: true,
        writable: true,
        value: originalRevokeObjectURL,
      });
    }
  });

  it('normalizes MIME types and storage paths for images and PDFs cleanly', () => {
    expect(resolveAttachmentMimeType('', 'oct_report.pdf')).toBe('application/pdf');
    expect(resolveAttachmentMimeType('application/x-pdf', 'scan.dat')).toBe('application/pdf');
    expect(resolveAttachmentMimeType('image/jpg; charset=utf-8', 'fundus.JPG')).toBe('image/jpeg');
    expect(resolveAttachmentMimeType('', 'pentacam.png')).toBe('image/png');

    expect(isPdfAttachment({ mimeType: '', fileName: 'report.PDF' })).toBe(true);
    expect(isImageAttachment({ mimeType: 'image/jpg', fileName: 'photo' })).toBe(true);
    expect(isImageAttachment({ mimeType: 'application/pdf', fileName: 'report.pdf' })).toBe(false);

    expect(normalizeAttachmentStoragePath('/emr-attachments/p1/file.pdf', 'emr-attachments')).toBe(
      'p1/file.pdf',
    );
    expect(normalizeAttachmentStoragePath('p1/file.png', 'emr-attachments')).toBe('p1/file.png');
  });

  it('uploads PDF & image with missing browser file.type, loads bundle, and resolves renderable typed preview URLs', async () => {
    const patient = await savePatientRecord(
      {
        fullName: 'مريض مرفقات طبية',
        phone: `0109${String(Date.now()).slice(-7)}`,
      },
      doctorActor,
    );

    const initialBundle = await loadPatientEmrBundle(patient.id, doctorActor);
    const pdfFile = new File(['%PDF-1.4\n%test medical report'], 'retina_report.pdf', {
      type: '',
    });
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const imgFile = new File([pngBytes], 'fundus_photo.png', { type: '' });

    const uploadedPdf = await uploadEmrAttachment(
      {
        file: pdfFile,
        medicalRecordId: initialBundle.record.id,
        patientId: patient.id,
        category: 'external_report',
        eye: 'OD',
        description: 'تقرير أشعة مقطعية للشبكية',
      },
      doctorActor,
    );
    const uploadedImg = await uploadEmrAttachment(
      {
        file: imgFile,
        medicalRecordId: initialBundle.record.id,
        patientId: patient.id,
        category: 'fundus_photo',
        eye: 'OS',
        description: 'صورة قاع عين',
      },
      doctorActor,
    );

    expect(uploadedPdf.mimeType).toBe('application/pdf');
    expect(uploadedImg.mimeType).toBe('image/png');

    // Bundle loads non-archived attachments for the patient
    const reloadedBundle = await loadPatientEmrBundle(patient.id, doctorActor);
    expect(reloadedBundle.attachments.map((a) => a.id)).toContain(uploadedPdf.id);
    expect(reloadedBundle.attachments.map((a) => a.id)).toContain(uploadedImg.id);

    // Private bucket publicUrl remains empty (never publicly exposed)
    const pub = supabase.storage.from('emr-attachments').getPublicUrl(uploadedPdf.storagePath);
    expect(pub.data.publicUrl).toBe('');

    // Legacy signed URL helper remains compatible
    const rawSigned = await getEmrAttachmentSignedUrl(uploadedPdf, 120);
    expect(rawSigned).toContain('signed');

    // getEmrAttachmentPreview produces a renderable blob: URL (never raw signed://)
    const pdfPreview = await getEmrAttachmentPreview(uploadedPdf);
    expect(pdfPreview.isObjectUrl).toBe(true);
    expect(pdfPreview.mimeType).toBe('application/pdf');
    expect(pdfPreview.url).toMatch(/^blob:/);

    const imgPreview = await getEmrAttachmentPreview(uploadedImg);
    expect(imgPreview.isObjectUrl).toBe(true);
    expect(imgPreview.mimeType).toBe('image/png');
    expect(imgPreview.url).toMatch(/^blob:/);
  });

  it('persists mock private storage across page reloads and enforces EMR permissions on download', async () => {
    localStorage.clear();
    const ts = Date.now();
    const client1 = createMockSupabaseClient();

    const { data: docRes } = await (client1.auth as any).admin.createUser({
      email: `doc-att-${ts}@barada.test`,
      password: 'Password123!',
      user_metadata: { role: 'staff', name: 'د. فاحص' },
    });
    const { data: viewerRes } = await (client1.auth as any).admin.createUser({
      email: `viewer-att-${ts}@barada.test`,
      password: 'Password123!',
      user_metadata: { role: 'staff', name: 'مساعد عيادة' },
    });
    const { data: recepRes } = await (client1.auth as any).admin.createUser({
      email: `recep-att-${ts}@barada.test`,
      password: 'Password123!',
      user_metadata: { role: 'staff', name: 'موظف استقبال' },
    });

    await client1
      .from('profiles')
      .update({
        permissions: ['emr_view', 'emr_manage_attachments'],
        is_active: true,
      } as any)
      .eq('user_id', docRes.user.id);
    await client1
      .from('profiles')
      .update({
        permissions: ['emr_view_patient_history'],
        is_active: true,
      } as any)
      .eq('user_id', viewerRes.user.id);
    await client1
      .from('profiles')
      .update({
        permissions: ['manage_bookings', 'patients_view'],
        is_active: true,
      } as any)
      .eq('user_id', recepRes.user.id);

    // Upload as authorized EMR staff
    await client1.auth.signInWithPassword({
      email: `doc-att-${ts}@barada.test`,
      password: 'Password123!',
    });
    const storagePath = `patient-reload-1/scan-${ts}.pdf`;
    const uploadRes = await client1.storage
      .from('emr-attachments')
      .upload(storagePath, new Blob(['%PDF-1.4 persisted'], { type: 'application/pdf' }), {
        contentType: 'application/pdf',
      });
    expect(uploadRes.error).toBeNull();
    expect(localStorage.getItem('barada_mock_storage_v1')).toContain(storagePath);

    // Simulate full page reload by creating a fresh mock client instance
    const client2 = createMockSupabaseClient();

    // Staff with only bookings/patients permission cannot download private EMR attachment
    await client2.auth.signInWithPassword({
      email: `recep-att-${ts}@barada.test`,
      password: 'Password123!',
    });
    const denied = await client2.storage.from('emr-attachments').download(storagePath);
    expect(denied.data).toBeNull();
    expect(denied.error?.message).toBe('Permission denied');

    // Clinical staff with emr_view_patient_history CAN download persisted attachment after reload
    await client2.auth.signInWithPassword({
      email: `viewer-att-${ts}@barada.test`,
      password: 'Password123!',
    });
    const allowed = await client2.storage.from('emr-attachments').download(storagePath);
    expect(allowed.error).toBeNull();
    expect(allowed.data).toBeInstanceOf(Blob);
    expect((allowed.data as Blob).type).toBe('application/pdf');
    expect((allowed.data as Blob).size).toBeGreaterThan(0);
  });

  it('falls back cleanly to HTTPS signed URL (and CORS direct link) when storage.download fails', async () => {
    const sampleAtt: EmrAttachment = {
      id: 'att-fallback-1',
      medicalRecordId: 'mr-1',
      patientId: 'pt-1',
      storageBucket: 'emr-attachments',
      storagePath: 'pt-1/report.pdf',
      fileName: 'report.pdf',
      mimeType: 'application/pdf',
      fileSize: 1024,
      category: 'external_report',
      eye: 'OU',
      isArchived: false,
      createdAt: new Date().toISOString(),
    };

    const httpsSignedUrl = 'https://storage.example.supabase.co/object/sign/emr-attachments/pt-1/report.pdf?token=abc';
    vi.spyOn(supabase.storage, 'from').mockReturnValue({
      download: vi.fn().mockResolvedValue({ data: null, error: { message: 'Temporary error' } }),
      createSignedUrl: vi.fn().mockResolvedValue({
        data: { signedUrl: httpsSignedUrl },
        error: null,
      }),
    } as any);

    // Simulate CORS failure on fetch -> still returns direct https signedUrl cleanly
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('CORS blocked'));
    const fallbackDirect = await getEmrAttachmentPreview(sampleAtt);
    expect(fetchSpy).toHaveBeenCalledWith(httpsSignedUrl);
    expect(fallbackDirect.isObjectUrl).toBe(false);
    expect(fallbackDirect.url).toBe(httpsSignedUrl);
    expect(fallbackDirect.downloadUrl).toBe(httpsSignedUrl);
    expect(fallbackDirect.mimeType).toBe('application/pdf');
  });
});
