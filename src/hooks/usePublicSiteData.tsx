import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { isMissingOffersTableError, OFFERS_CHANGED_EVENT, readFallbackOffers } from '@/barada/offers';
import {
  isMissingMedicalVideosTableError,
  MEDICAL_VIDEOS_CHANGED_EVENT,
  readFallbackCategories,
  readFallbackVideos,
} from '@/barada/medicalVideos';
import { DATA_RESTORED_EVENT } from '@/barada/backupClient';

// Public clinic content every visitor sees, signed in or not. The database is the only
// source; `null` means "still loading".
export interface PublicSiteData {
  doctors: any[] | null;
  services: any[] | null;
  offers: any[] | null;
  medicalVideos: any[] | null;
  medicalVideoCategories: any[] | null;
  heroImages: any[] | null;
  partners: any[] | null;
  locations: any[] | null;
  doctorBranchAssignments: any[] | null;
  settings: any | null;
}

type PublicTable =
  | 'doctors'
  | 'services'
  | 'offers'
  | 'medicalVideos'
  | 'medicalVideoCategories'
  | 'heroImages'
  | 'partners'
  | 'locations'
  | 'doctorBranchAssignments'
  | 'settings';

const fetchers: Record<PublicTable, () => Promise<any>> = {
  doctors: async () => (await supabase.from('doctors').select('*').order('name', { ascending: true })).data ?? [],
  services: async () => (await supabase.from('services').select('*').order('title', { ascending: true })).data ?? [],
  offers: async () => {
    const { data, error } = await supabase
      .from('offers')
      .select('*')
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: false });
    if (error) {
      if (isMissingOffersTableError(error)) return readFallbackOffers();
      return [];
    }
    return data ?? [];
  },
  medicalVideos: async () => {
    const { data, error } = await supabase
      .from('medical_videos')
      .select('*')
      .order('display_order', { ascending: true })
      .order('published_at', { ascending: false });
    if (error) {
      if (isMissingMedicalVideosTableError(error)) return readFallbackVideos();
      return [];
    }
    return data ?? [];
  },
  medicalVideoCategories: async () => {
    const { data, error } = await supabase
      .from('medical_video_categories')
      .select('*')
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) {
      if (isMissingMedicalVideosTableError(error)) return readFallbackCategories();
      return [];
    }
    return data ?? [];
  },
  heroImages: async () => (await supabase.from('hero_images').select('*').order('created_at', { ascending: true })).data ?? [],
  partners: async () => (await supabase.from('partners').select('*').order('created_at', { ascending: true })).data ?? [],
  locations: async () => {
    const { data, error } = await supabase
      .from('clinic_locations')
      .select('*')
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) return [];
    return data ?? [];
  },
  doctorBranchAssignments: async () => {
    const { data, error } = await supabase
      .from('doctor_branch_assignments' as any)
      .select('*');
    if (error) return [];
    return Array.isArray(data) ? data : [];
  },
  settings: async () =>
    (await supabase.from('app_settings_public').select('*').order('updated_at', { ascending: false }).limit(1).maybeSingle()).data ?? {},
};

export function usePublicSiteData() {
  const [data, setData] = useState<PublicSiteData>({
    doctors: null,
    services: null,
    offers: null,
    medicalVideos: null,
    medicalVideoCategories: null,
    heroImages: null,
    partners: null,
    locations: null,
    doctorBranchAssignments: null,
    settings: null,
  });

  const refresh = useCallback(async (table: PublicTable) => {
    try {
      const rows = await fetchers[table]();
      setData(prev => ({ ...prev, [table]: rows }));
    } catch (err) {
      console.error(`Error loading ${table}:`, err);
      setData(prev => ({ ...prev, [table]: prev[table] ?? (table === 'settings' ? {} : []) }));
    }
  }, []);

  useEffect(() => {
    (Object.keys(fetchers) as PublicTable[]).forEach(refresh);

    // Doctor, service, offer, and medical video changes reach open pages right away.
    const channel = supabase
      .channel('barada-public-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'doctors' }, () => refresh('doctors'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, () => refresh('services'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'offers' }, () => refresh('offers'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'medical_videos' }, () => refresh('medicalVideos'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'medical_video_categories' }, () => refresh('medicalVideoCategories'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clinic_locations' }, () => refresh('locations'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'doctor_branch_assignments' }, () => refresh('doctorBranchAssignments'))
      .subscribe();

    const onFallbackChanged = () => {
      void refresh('offers');
    };
    const onVideosFallbackChanged = () => {
      void refresh('medicalVideos');
      void refresh('medicalVideoCategories');
    };
    const onDoctorsChanged = () => {
      void refresh('doctors');
      void refresh('doctorBranchAssignments');
    };
    const onDoctorBranchesChanged = () => {
      void refresh('doctorBranchAssignments');
    };
    const onDataRestored = () => {
      (Object.keys(fetchers) as PublicTable[]).forEach((tbl) => {
        void refresh(tbl);
      });
    };
    const onStorageSync = (e: StorageEvent) => {
      if (e.key === 'barada_mock_db_v1') {
        void refresh('doctors');
        void refresh('doctorBranchAssignments');
      }
    };
    window.addEventListener(OFFERS_CHANGED_EVENT, onFallbackChanged);
    window.addEventListener(MEDICAL_VIDEOS_CHANGED_EVENT, onVideosFallbackChanged);
    window.addEventListener('barada-doctors-changed', onDoctorsChanged);
    window.addEventListener('barada-doctor-branches-changed', onDoctorBranchesChanged);
    window.addEventListener('barada-realtime-refresh', onDataRestored);
    window.addEventListener(DATA_RESTORED_EVENT, onDataRestored);
    window.addEventListener('storage', onStorageSync);

    return () => {
      window.removeEventListener(OFFERS_CHANGED_EVENT, onFallbackChanged);
      window.removeEventListener(MEDICAL_VIDEOS_CHANGED_EVENT, onVideosFallbackChanged);
      window.removeEventListener('barada-doctors-changed', onDoctorsChanged);
      window.removeEventListener('barada-doctor-branches-changed', onDoctorBranchesChanged);
      window.removeEventListener('barada-realtime-refresh', onDataRestored);
      window.removeEventListener(DATA_RESTORED_EVENT, onDataRestored);
      window.removeEventListener('storage', onStorageSync);
      supabase.removeChannel(channel);
    };
  }, [refresh]);

  return { data, refresh };
}
