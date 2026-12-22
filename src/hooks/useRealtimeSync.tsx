import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { isMissingOffersTableError, readFallbackOffers } from '@/barada/offers';
import {
  isMissingMedicalVideosTableError,
  readFallbackCategories,
  readFallbackVideos,
} from '@/barada/medicalVideos';
import { DATA_RESTORED_EVENT } from '@/barada/backupClient';
import type { RealtimeChannel, RealtimePostgresChangesPayload } from '@supabase/supabase-js';

// Types for realtime data
export interface StaffMember {
  user_id: string;
  name: string;
  username: string | null;
  login_username: string | null;
  role: 'admin' | 'staff';
  permissions: string[];
  is_active: boolean;
  branch_scope?: 'all' | 'assigned';
  default_branch_id?: string | null;
  assigned_branch_ids?: string[];
}

export interface RealtimeData {
  bookings: any[];
  operations: any[];
  payments: any[];
  paymentNotifications: any[];
  appNotifications: any[];
  instapaySubmissions: any[];
  complaints: any[];
  patientEvaluations: any[];
  doctors: any[];
  services: any[];
  offers: any[];
  medicalVideos: any[];
  medicalVideoCategories: any[];
  contractingCompanies: any[];
  locations: any[];
  staffBranchAssignments: any[];
  doctorBranchAssignments: any[];
  serviceBranchAssignments: any[];
  emrFollowups: any[];
  patients: any[];
  staffMembers: StaffMember[];
}

interface UseRealtimeSyncOptions {
  enabled?: boolean;
  onBookingsChange?: (bookings: any[]) => void;
  onOperationsChange?: (operations: any[]) => void;
  onPaymentsChange?: (payments: any[]) => void;
  onNotificationsChange?: (notifications: any[]) => void;
  onComplaintsChange?: (complaints: any[]) => void;
  onDoctorsChange?: (doctors: any[]) => void;
  onServicesChange?: (services: any[]) => void;
  onOffersChange?: (offers: any[]) => void;
  onMedicalVideosChange?: (videos: any[]) => void;
  onMedicalVideoCategoriesChange?: (categories: any[]) => void;
  onContractingCompaniesChange?: (companies: any[]) => void;
  onStaffMembersChange?: (staffMembers: StaffMember[]) => void;
}

// Helper function to combine profiles and roles into staff members
const combineStaffData = (profiles: any[], roles: any[]): StaffMember[] => {
  return (profiles || []).map(profile => {
    const roleData = roles?.find(r => r.user_id === profile.user_id);
    return {
      user_id: profile.user_id,
      name: profile.name,
      username: profile.username,
      login_username: profile.login_username || null,
      role: (roleData?.role as 'admin' | 'staff') || 'staff',
      permissions: profile.permissions || [],
      is_active: profile.is_active !== false,
    };
  });
};

export function useRealtimeSync(options: UseRealtimeSyncOptions = {}) {
  const { enabled = true } = options;
  
  // Store options in ref to avoid re-render loops
  const optionsRef = useRef(options);
  optionsRef.current = options;
  
  // Store profiles and roles separately for combining
  const profilesRef = useRef<any[]>([]);
  const rolesRef = useRef<any[]>([]);
  
  const [data, setData] = useState<RealtimeData>({
    bookings: [],
    operations: [],
    payments: [],
    paymentNotifications: [],
    appNotifications: [],
    instapaySubmissions: [],
    complaints: [],
    patientEvaluations: [],
    doctors: [],
    services: [],
    offers: [],
    medicalVideos: [],
    medicalVideoCategories: [],
    contractingCompanies: [],
    locations: [],
    staffBranchAssignments: [],
    doctorBranchAssignments: [],
    serviceBranchAssignments: [],
    emrFollowups: [],
    patients: [],
    staffMembers: [],
  });
  
  const [isConnected, setIsConnected] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Update staff members from refs
  const updateStaffMembers = useCallback(() => {
    const staffMembers = combineStaffData(profilesRef.current, rolesRef.current);
    setData(prev => {
      const newData = { ...prev, staffMembers };
      optionsRef.current.onStaffMembersChange?.(staffMembers);
      return newData;
    });
  }, []);

  // Fetch initial data (supports silent background refresh without loading flash)
  const fetchInitialData = useCallback(async (silent = false) => {
    if (!silent) {
      setIsLoading(true);
    }
    setError(null);
    
    try {
      const [
        bookingsRes,
        operationsRes,
        paymentsRes,
        paymentNotificationsRes,
        appNotificationsRes,
        instapaySubmissionsRes,
        complaintsRes,
        patientEvaluationsRes,
        doctorsRes,
        servicesRes,
        offersRes,
        medicalVideosRes,
        medicalCategoriesRes,
        contractingCompaniesRes,
        locationsRes,
        staffBranchRes,
        doctorBranchRes,
        serviceBranchRes,
        emrFollowupsRes,
        patientsRes,
        profilesRes,
        rolesRes,
      ] = await Promise.all([
        supabase.from('bookings').select('*').order('created_at', { ascending: false }),
        supabase.from('operations').select('*').order('created_at', { ascending: false }),
        supabase.from('payments').select('*').order('created_at', { ascending: false }),
        supabase.from('payment_notifications').select('*').order('created_at', { ascending: false }),
        supabase.from('app_notifications').select('*').order('created_at', { ascending: false }),
        supabase.from('instapay_submissions' as any).select('id, status, booking_id, created_at').order('created_at', { ascending: false }).limit(200),
        supabase.from('complaints').select('*').order('created_at', { ascending: false }),
        supabase.from('patient_experience_evaluations' as any).select('id, review_status, created_at').order('created_at', { ascending: false }).limit(200),
        supabase.from('doctors').select('*').order('name', { ascending: true }),
        supabase.from('services').select('*').order('title', { ascending: true }),
        supabase.from('offers').select('*').order('display_order', { ascending: true }).order('created_at', { ascending: false }),
        supabase.from('medical_videos').select('*').order('display_order', { ascending: true }).order('created_at', { ascending: false }),
        supabase.from('medical_video_categories').select('*').order('display_order', { ascending: true }).order('created_at', { ascending: true }),
        supabase.from('contracting_companies').select('*').order('name', { ascending: true }),
        supabase.from('clinic_locations').select('*').order('display_order', { ascending: true }).order('created_at', { ascending: true }),
        supabase.from('staff_branch_assignments' as any).select('*'),
        supabase.from('doctor_branch_assignments' as any).select('*'),
        supabase.from('service_branch_assignments' as any).select('*'),
        supabase.from('emr_followups' as any).select('*').order('scheduled_date', { ascending: true }),
        supabase.from('patients' as any).select('id, full_name, phone, phone2'),
        supabase.from('profiles').select('user_id, name, username, login_username, permissions, is_active'),
        supabase.from('user_roles').select('user_id, role'),
      ]);

      // Store in refs for real-time updates
      profilesRef.current = profilesRes.data || [];
      rolesRef.current = rolesRes.data || [];
      
      const staffMembers = combineStaffData(profilesRef.current, rolesRef.current);

      const offersData =
        offersRes.error && isMissingOffersTableError(offersRes.error)
          ? readFallbackOffers()
          : offersRes.data || [];

      const medicalVideosData =
        medicalVideosRes.error && isMissingMedicalVideosTableError(medicalVideosRes.error)
          ? readFallbackVideos()
          : medicalVideosRes.data || [];

      const medicalCategoriesData =
        medicalCategoriesRes.error && isMissingMedicalVideosTableError(medicalCategoriesRes.error)
          ? readFallbackCategories()
          : medicalCategoriesRes.data || [];

      const newData: RealtimeData = {
        bookings: bookingsRes.data || [],
        operations: operationsRes.data || [],
        payments: paymentsRes.data || [],
        paymentNotifications: paymentNotificationsRes.data || [],
        appNotifications: appNotificationsRes.data || [],
        instapaySubmissions: instapaySubmissionsRes.error ? [] : (instapaySubmissionsRes.data || []),
        complaints: complaintsRes.data || [],
        patientEvaluations: patientEvaluationsRes.error ? [] : (patientEvaluationsRes.data || []),
        doctors: doctorsRes.data || [],
        services: servicesRes.data || [],
        offers: offersData,
        medicalVideos: medicalVideosData,
        medicalVideoCategories: medicalCategoriesData,
        contractingCompanies: contractingCompaniesRes.data || [],
        locations: locationsRes.error ? [] : (locationsRes.data || []),
        staffBranchAssignments: staffBranchRes.error ? [] : (staffBranchRes.data || []),
        doctorBranchAssignments: doctorBranchRes.error ? [] : (doctorBranchRes.data || []),
        serviceBranchAssignments: serviceBranchRes.error ? [] : (serviceBranchRes.data || []),
        emrFollowups: emrFollowupsRes.error ? [] : (emrFollowupsRes.data || []),
        patients: patientsRes.error ? [] : (patientsRes.data || []),
        staffMembers,
      };

      setData(newData);
      
      // Call individual callbacks
      optionsRef.current.onBookingsChange?.(newData.bookings);
      optionsRef.current.onOperationsChange?.(newData.operations);
      optionsRef.current.onPaymentsChange?.(newData.payments);
      optionsRef.current.onNotificationsChange?.(newData.appNotifications);
      optionsRef.current.onComplaintsChange?.(newData.complaints);
      optionsRef.current.onDoctorsChange?.(newData.doctors);
      optionsRef.current.onServicesChange?.(newData.services);
      optionsRef.current.onOffersChange?.(newData.offers);
      optionsRef.current.onMedicalVideosChange?.(newData.medicalVideos);
      optionsRef.current.onMedicalVideoCategoriesChange?.(newData.medicalVideoCategories);
      optionsRef.current.onContractingCompaniesChange?.(newData.contractingCompanies);
      optionsRef.current.onStaffMembersChange?.(newData.staffMembers);
      
    } catch (err) {
      console.error('Error fetching initial data:', err);
      if (!silent) {
        setError('حدث خطأ في تحميل البيانات');
      }
    } finally {
      if (!silent) {
        setIsLoading(false);
      }
    }
  }, []);

  // Handle profiles realtime changes
  const handleProfilesChange = useCallback((
    payload: RealtimePostgresChangesPayload<any>
  ) => {
    if (payload.eventType === 'INSERT') {
      profilesRef.current = [payload.new, ...profilesRef.current];
    } else if (payload.eventType === 'UPDATE') {
      const index = profilesRef.current.findIndex((p: any) => p.user_id === payload.new.user_id);
      if (index !== -1) {
        profilesRef.current[index] = payload.new;
      }
    } else if (payload.eventType === 'DELETE') {
      profilesRef.current = profilesRef.current.filter((p: any) => p.user_id !== payload.old.user_id);
    }
    updateStaffMembers();
  }, [updateStaffMembers]);

  // Handle roles realtime changes
  const handleRolesChange = useCallback((
    payload: RealtimePostgresChangesPayload<any>
  ) => {
    if (payload.eventType === 'INSERT') {
      rolesRef.current = [payload.new, ...rolesRef.current];
    } else if (payload.eventType === 'UPDATE') {
      const index = rolesRef.current.findIndex((r: any) => r.user_id === payload.new.user_id);
      if (index !== -1) {
        rolesRef.current[index] = payload.new;
      }
    } else if (payload.eventType === 'DELETE') {
      rolesRef.current = rolesRef.current.filter((r: any) => r.user_id !== payload.old.user_id);
    }
    updateStaffMembers();
  }, [updateStaffMembers]);

  // Handle realtime changes for other tables
  const handleRealtimeChange = useCallback((
    table: keyof Omit<RealtimeData, 'staffMembers'>,
    payload: RealtimePostgresChangesPayload<any>
  ) => {
    setData(prev => {
      let newTableData = [...prev[table]];
      
      if (payload.eventType === 'INSERT') {
        const incomingId = payload.new?.id;
        const existingIndex = incomingId !== undefined
          ? newTableData.findIndex((item: any) => item.id === incomingId)
          : -1;
        if (existingIndex !== -1) {
          newTableData[existingIndex] = payload.new;
        } else {
          newTableData = [payload.new, ...newTableData];
        }
      } else if (payload.eventType === 'UPDATE') {
        const index = newTableData.findIndex((item: any) => item.id === payload.new.id);
        if (index !== -1) {
          newTableData[index] = payload.new;
        }
      } else if (payload.eventType === 'DELETE') {
        newTableData = newTableData.filter((item: any) => item.id !== payload.old.id);
      }
      
      const newData = { ...prev, [table]: newTableData };
      
      // Call appropriate callback
      switch (table) {
        case 'bookings':
          optionsRef.current.onBookingsChange?.(newData.bookings);
          break;
        case 'operations':
          optionsRef.current.onOperationsChange?.(newData.operations);
          break;
        case 'payments':
          optionsRef.current.onPaymentsChange?.(newData.payments);
          break;
        case 'appNotifications':
          optionsRef.current.onNotificationsChange?.(newData.appNotifications);
          break;
        case 'complaints':
          optionsRef.current.onComplaintsChange?.(newData.complaints);
          break;
        case 'doctors':
          optionsRef.current.onDoctorsChange?.(newData.doctors);
          break;
        case 'services':
          optionsRef.current.onServicesChange?.(newData.services);
          break;
        case 'offers':
          optionsRef.current.onOffersChange?.(newData.offers);
          break;
        case 'medicalVideos':
          optionsRef.current.onMedicalVideosChange?.(newData.medicalVideos);
          break;
        case 'medicalVideoCategories':
          optionsRef.current.onMedicalVideoCategoriesChange?.(newData.medicalVideoCategories);
          break;
        case 'contractingCompanies':
          optionsRef.current.onContractingCompaniesChange?.(newData.contractingCompanies);
          break;
      }
      
      return newData;
    });
  }, []);

  // Set up realtime subscriptions
  useEffect(() => {
    if (!enabled) return;

    let channel: RealtimeChannel | null = null;
    let cancelled = false;

    const setupRealtimeSubscription = async () => {
      // Fetch initial data first
      await fetchInitialData();
      // The screen may have closed (or re-run this effect) while loading; subscribing then would
      // leave a stray channel behind and the next subscription would fail.
      if (cancelled) return;

      // Set up realtime channel (unique name: a reused name returns the already-subscribed channel)
      channel = supabase
        .channel(`barada-realtime-sync-${Math.random().toString(36).slice(2)}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'bookings' },
          (payload) => handleRealtimeChange('bookings', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'operations' },
          (payload) => handleRealtimeChange('operations', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'payments' },
          (payload) => handleRealtimeChange('payments', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'payment_notifications' },
          (payload) => handleRealtimeChange('paymentNotifications', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'app_notifications' },
          (payload) => handleRealtimeChange('appNotifications', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'instapay_submissions' },
          (payload) => handleRealtimeChange('instapaySubmissions', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'complaints' },
          (payload) => handleRealtimeChange('complaints', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'patient_experience_evaluations' },
          (payload) => handleRealtimeChange('patientEvaluations', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'doctors' },
          (payload) => handleRealtimeChange('doctors', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'services' },
          (payload) => handleRealtimeChange('services', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'offers' },
          (payload) => handleRealtimeChange('offers', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'medical_videos' },
          (payload) => handleRealtimeChange('medicalVideos', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'medical_video_categories' },
          (payload) => handleRealtimeChange('medicalVideoCategories', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'contracting_companies' },
          (payload) => handleRealtimeChange('contractingCompanies', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'clinic_locations' },
          (payload) => handleRealtimeChange('locations', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'staff_branch_assignments' },
          (payload) => handleRealtimeChange('staffBranchAssignments', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'doctor_branch_assignments' },
          (payload) => handleRealtimeChange('doctorBranchAssignments', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'service_branch_assignments' },
          (payload) => handleRealtimeChange('serviceBranchAssignments', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'emr_followups' },
          (payload) => handleRealtimeChange('emrFollowups', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'patients' },
          (payload) => handleRealtimeChange('patients', payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'profiles' },
          (payload) => handleProfilesChange(payload)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'user_roles' },
          (payload) => handleRolesChange(payload)
        )
        .subscribe((status) => {
          setIsConnected(status === 'SUBSCRIBED');
          if (status === 'CHANNEL_ERROR') {
            setError('خطأ في الاتصال بالمزامنة الفورية');
          }
        });
    };

    const onDataRestored = () => {
      void fetchInitialData(true);
    };
    const onWindowFocus = () => {
      void fetchInitialData(true);
    };
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void fetchInitialData(true);
      }
    };
    const onStorageSync = (e: StorageEvent) => {
      if (e.key === 'barada_mock_db_v1') {
        void fetchInitialData(true);
      }
    };

    window.addEventListener(DATA_RESTORED_EVENT, onDataRestored);
    window.addEventListener('barada-realtime-refresh', onDataRestored);
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('storage', onStorageSync);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    const pollInterval = window.setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void fetchInitialData(true);
      }
    }, 20000);

    setupRealtimeSubscription();

    return () => {
      cancelled = true;
      window.removeEventListener(DATA_RESTORED_EVENT, onDataRestored);
      window.removeEventListener('barada-realtime-refresh', onDataRestored);
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('storage', onStorageSync);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      window.clearInterval(pollInterval);
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, [enabled, fetchInitialData, handleRealtimeChange, handleProfilesChange, handleRolesChange]);

  // Refresh data manually
  const refresh = useCallback(async () => {
    await fetchInitialData();
  }, [fetchInitialData]);

  return {
    data,
    isConnected,
    isLoading,
    error,
    refresh,
  };
}
