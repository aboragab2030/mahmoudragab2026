export type MedicalDeviceCategory =
  | 'auto_refractometer'
  | 'air_puff_tonometer'
  | 'lensmeter'
  | 'oct'
  | 'fundus_camera'
  | 'biometry'
  | 'visual_field'
  | 'other';

export type MedicalDeviceConnectionType =
  | 'usb'
  | 'rs232_serial'
  | 'tcp_ip_lan'
  | 'vendor_sdk'
  | 'hl7'
  | 'dicom'
  | 'virtual_printer'
  | 'file_watcher';

export type MedicalDeviceEmrTarget =
  | 'visual_acuity'
  | 'refraction'
  | 'iop'
  | 'investigation'
  | 'mixed';

export type MedicalDeviceStatus =
  | 'connected'
  | 'disconnected'
  | 'awaiting_hardware_test'
  | 'error';

export type DeviceImportMatchStatus =
  | 'matched'
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'duplicate';

export type DeviceMeasurementType =
  | 'visual_acuity'
  | 'refraction'
  | 'iop'
  | 'lensmeter'
  | 'keratometry'
  | 'other';

export const DEVICE_CATEGORY_LABELS: Record<MedicalDeviceCategory, string> = {
  auto_refractometer: 'Auto Refractometer / قياس انكسار تلقائي',
  air_puff_tonometer: 'Air Puff (NCT) / ضغط العين',
  lensmeter: 'Lensmeter / قياس النظارة السابقة',
  oct: 'OCT / أشعة مقطعية للعين',
  fundus_camera: 'Fundus Camera / تصوير قاع العين',
  biometry: 'Biometry / قياس العدسة',
  visual_field: 'Visual Field / مجال الإبصار',
  other: 'جهاز طبي آخر',
};

export const DEVICE_CONNECTION_LABELS: Record<MedicalDeviceConnectionType, string> = {
  usb: 'USB',
  rs232_serial: 'RS-232 / Serial',
  tcp_ip_lan: 'TCP/IP / LAN',
  vendor_sdk: 'SDK خاص بالشركة',
  hl7: 'HL7',
  dicom: 'DICOM',
  virtual_printer: 'طابعة افتراضية / ملف مخرجات',
  file_watcher: 'مراقبة مجلد محلي (Bridge)',
};

export const DEVICE_STATUS_LABELS: Record<MedicalDeviceStatus, string> = {
  connected: 'متصل',
  disconnected: 'غير متصل',
  awaiting_hardware_test: 'بانتظار اختبار الجهاز الفعلي',
  error: 'خطأ في الاتصال',
};

export const DEVICE_MATCH_STATUS_LABELS: Record<DeviceImportMatchStatus, string> = {
  matched: 'مطابق ومؤكد',
  pending_review: 'بانتظار مراجعة واعتماد الموظف',
  approved: 'تم الاعتماد والحفظ بالملف الطبي',
  rejected: 'مرفوض',
  duplicate: 'مكرر (تم تجاهله)',
};

export interface MedicalDeviceRecord {
  id: string;
  branchId?: string | null;
  name: string;
  category: MedicalDeviceCategory;
  manufacturer?: string;
  model?: string;
  connectionType: MedicalDeviceConnectionType;
  bridgeId?: string;
  emrTargetType: MedicalDeviceEmrTarget;
  tokenPrefix?: string;
  hasToken: boolean;
  isActive: boolean;
  connectionStatus: MedicalDeviceStatus;
  lastTransferAt?: string;
  lastError?: string;
  configJson?: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
}

export interface NormalizedDeviceMeasurement {
  eye: 'OD' | 'OS' | 'OU';
  measurementType: DeviceMeasurementType;
  sph?: number | null;
  cyl?: number | null;
  axis?: number | null;
  addPower?: number | null;
  pd?: number | null;
  iopMmhg?: number | null;
  vaValue?: string | null;
  deviceLabel?: string;
  notes?: string;
}

export interface DeviceMeasurementImportRecord {
  id: string;
  deviceId?: string | null;
  branchId?: string | null;
  idempotencyKey: string;
  patientId?: string | null;
  encounterId?: string | null;
  bookingId?: string | null;
  queueEntryId?: string | null;
  fileNumber?: string;
  externalPatientRef?: string;
  measuredAt: string;
  eye?: 'OD' | 'OS' | 'OU';
  measurementType: DeviceMeasurementType;
  normalizedPayload: NormalizedDeviceMeasurement;
  rawPayload: Record<string, unknown>;
  matchStatus: DeviceImportMatchStatus;
  matchReason?: string;
  savedEmrTable?: string;
  savedEmrId?: string;
  reviewNotes?: string;
  reviewedByStaffName?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface DeviceIntegrationLogRecord {
  id: string;
  deviceId?: string | null;
  branchId?: string | null;
  level: 'info' | 'warning' | 'error';
  eventType: string;
  message: string;
  details?: Record<string, unknown>;
  createdAt: string;
}
