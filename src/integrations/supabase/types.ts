export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      app_notifications: {
        Row: {
          created_at: string
          id: string
          message: string
          read: boolean | null
          title: string
          type: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          message: string
          read?: boolean | null
          title: string
          type: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          message?: string
          read?: boolean | null
          title?: string
          type?: string
          user_id?: string | null
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          addresses: string[] | null
          app_name: string
          created_at: string
          facebook_url: string | null
          hero_description: string | null
          hero_title: string | null
          id: string
          language: string | null
          logo_url: string | null
          map_location_url: string | null
          patient_mode: boolean | null
          payment_methods: Json | null
          phones: string[] | null
          reminder_settings: Json | null
          stats: Json | null
          terms_ar: string | null
          terms_en: string | null
          updated_at: string
          whatsapp_number: string | null
          working_hours: Json | null
        }
        Insert: {
          addresses?: string[] | null
          app_name?: string
          created_at?: string
          facebook_url?: string | null
          hero_description?: string | null
          hero_title?: string | null
          id?: string
          language?: string | null
          logo_url?: string | null
          map_location_url?: string | null
          patient_mode?: boolean | null
          payment_methods?: Json | null
          phones?: string[] | null
          reminder_settings?: Json | null
          stats?: Json | null
          terms_ar?: string | null
          terms_en?: string | null
          updated_at?: string
          whatsapp_number?: string | null
          working_hours?: Json | null
        }
        Update: {
          addresses?: string[] | null
          app_name?: string
          created_at?: string
          facebook_url?: string | null
          hero_description?: string | null
          hero_title?: string | null
          id?: string
          language?: string | null
          logo_url?: string | null
          map_location_url?: string | null
          patient_mode?: boolean | null
          payment_methods?: Json | null
          phones?: string[] | null
          reminder_settings?: Json | null
          stats?: Json | null
          terms_ar?: string | null
          terms_en?: string | null
          updated_at?: string
          whatsapp_number?: string | null
          working_hours?: Json | null
        }
        Relationships: []
      }
      bookings: {
        Row: {
          address: string | null
          age: number | null
          booking_type: string | null
          cancellation_token: string | null
          center: string | null
          contracting_company_id: number | null
          contracting_docs: Json | null
          created_at: string
          date: string
          doctor_id: string | null
          doctor_name: string
          governorate: string | null
          id: string
          location_address: string | null
          location_city: string | null
          location_governorate: string | null
          location_id: string | null
          location_name: string | null
          notes: string | null
          patient_email: string | null
          patient_name: string
          payment_method: string | null
          payment_status: string | null
          phone: string
          phone2: string | null
          reminder_sent: boolean | null
          reminder_type: string | null
          service: string
          status: string
          time: string
          updated_at: string
        }
        Insert: {
          address?: string | null
          age?: number | null
          booking_type?: string | null
          cancellation_token?: string | null
          center?: string | null
          contracting_company_id?: number | null
          contracting_docs?: Json | null
          created_at?: string
          date: string
          doctor_id?: string | null
          doctor_name: string
          governorate?: string | null
          id?: string
          location_address?: string | null
          location_city?: string | null
          location_governorate?: string | null
          location_id?: string | null
          location_name?: string | null
          notes?: string | null
          patient_email?: string | null
          patient_name: string
          payment_method?: string | null
          payment_status?: string | null
          phone: string
          phone2?: string | null
          reminder_sent?: boolean | null
          reminder_type?: string | null
          service: string
          status?: string
          time: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          age?: number | null
          booking_type?: string | null
          cancellation_token?: string | null
          center?: string | null
          contracting_company_id?: number | null
          contracting_docs?: Json | null
          created_at?: string
          date?: string
          doctor_id?: string | null
          doctor_name?: string
          governorate?: string | null
          id?: string
          location_address?: string | null
          location_city?: string | null
          location_governorate?: string | null
          location_id?: string | null
          location_name?: string | null
          notes?: string | null
          patient_email?: string | null
          patient_name?: string
          payment_method?: string | null
          payment_status?: string | null
          phone?: string
          phone2?: string | null
          reminder_sent?: boolean | null
          reminder_type?: string | null
          service?: string
          status?: string
          time?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bookings_doctor_id_fkey"
            columns: ["doctor_id"]
            isOneToOne: false
            referencedRelation: "doctors"
            referencedColumns: ["id"]
          },
        ]
      }
      clinic_locations: {
        Row: {
          address: string
          city: string
          created_at: string
          created_by: string | null
          display_order: number
          governorate: string
          id: string
          is_active: boolean
          name: string
          notes: string | null
          phone: string | null
          updated_at: string
          updated_by: string | null
          weekly_schedule: Json
        }
        Insert: {
          address: string
          city?: string
          created_at?: string
          created_by?: string | null
          display_order?: number
          governorate?: string
          id?: string
          is_active?: boolean
          name: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
          updated_by?: string | null
          weekly_schedule?: Json
        }
        Update: {
          address?: string
          city?: string
          created_at?: string
          created_by?: string | null
          display_order?: number
          governorate?: string
          id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
          updated_by?: string | null
          weekly_schedule?: Json
        }
        Relationships: []
      }
      complaints: {
        Row: {
          created_at: string
          date: string
          id: string
          message: string
          name: string
          phone: string
          type: string
        }
        Insert: {
          created_at?: string
          date?: string
          id?: string
          message: string
          name: string
          phone: string
          type: string
        }
        Update: {
          created_at?: string
          date?: string
          id?: string
          message?: string
          name?: string
          phone?: string
          type?: string
        }
        Relationships: []
      }
      contact_logs: {
        Row: {
          contact_type: string
          created_at: string
          doctor_name: string | null
          id: string
          item_id: string | null
          item_type: string
          message_preview: string | null
          patient_name: string
          patient_phone: string
          staff_name: string
          staff_user_id: string
        }
        Insert: {
          contact_type: string
          created_at?: string
          doctor_name?: string | null
          id?: string
          item_id?: string | null
          item_type: string
          message_preview?: string | null
          patient_name: string
          patient_phone: string
          staff_name: string
          staff_user_id: string
        }
        Update: {
          contact_type?: string
          created_at?: string
          doctor_name?: string | null
          id?: string
          item_id?: string | null
          item_type?: string
          message_preview?: string | null
          patient_name?: string
          patient_phone?: string
          staff_name?: string
          staff_user_id?: string
        }
        Relationships: []
      }
      contracting_companies: {
        Row: {
          address: string | null
          admin_notes: string | null
          assigned_staff_id: string | null
          assigned_staff_name: string | null
          city: string | null
          contact_email: string | null
          contact_title: string | null
          cooperation_start_date: string | null
          created_at: string
          created_by: string | null
          documents: string[] | null
          email: string | null
          governorate: string | null
          id: number
          is_active: boolean
          manager_name: string | null
          manager_phone: string | null
          name: string
          org_type: string | null
          phone: string | null
          relationship_status: string
          sector: string | null
          updated_at: string
          updated_by: string | null
          website: string | null
        }
        Insert: {
          address?: string | null
          admin_notes?: string | null
          assigned_staff_id?: string | null
          assigned_staff_name?: string | null
          city?: string | null
          contact_email?: string | null
          contact_title?: string | null
          cooperation_start_date?: string | null
          created_at?: string
          created_by?: string | null
          documents?: string[] | null
          email?: string | null
          governorate?: string | null
          id?: number
          is_active?: boolean
          manager_name?: string | null
          manager_phone?: string | null
          name: string
          org_type?: string | null
          phone?: string | null
          relationship_status?: string
          sector?: string | null
          updated_at?: string
          updated_by?: string | null
          website?: string | null
        }
        Update: {
          address?: string | null
          admin_notes?: string | null
          assigned_staff_id?: string | null
          assigned_staff_name?: string | null
          city?: string | null
          contact_email?: string | null
          contact_title?: string | null
          cooperation_start_date?: string | null
          created_at?: string
          created_by?: string | null
          documents?: string[] | null
          email?: string | null
          governorate?: string | null
          id?: number
          is_active?: boolean
          manager_name?: string | null
          manager_phone?: string | null
          name?: string
          org_type?: string | null
          phone?: string | null
          relationship_status?: string
          sector?: string | null
          updated_at?: string
          updated_by?: string | null
          website?: string | null
        }
        Relationships: []
      }
      doctors: {
        Row: {
          available_dates: string[] | null
          created_at: string
          current_bookings: number
          education: string | null
          experience: number | null
          facebook_url: string | null
          fee: number
          follow_up_exam_count: number | null
          follow_up_surgery_count: number | null
          id: string
          image: string | null
          instagram_url: string | null
          max_patients: number
          name: string
          patients_per_hour: number | null
          rating: number | null
          specialty: string
          tiktok_url: string | null
          top_specialties: string[] | null
          updated_at: string
          website_url: string | null
          x_url: string | null
          youtube_url: string | null
        }
        Insert: {
          available_dates?: string[] | null
          created_at?: string
          current_bookings?: number
          education?: string | null
          experience?: number | null
          facebook_url?: string | null
          fee?: number
          follow_up_exam_count?: number | null
          follow_up_surgery_count?: number | null
          id?: string
          image?: string | null
          instagram_url?: string | null
          max_patients?: number
          name: string
          patients_per_hour?: number | null
          rating?: number | null
          specialty: string
          tiktok_url?: string | null
          top_specialties?: string[] | null
          updated_at?: string
          website_url?: string | null
          x_url?: string | null
          youtube_url?: string | null
        }
        Update: {
          available_dates?: string[] | null
          created_at?: string
          current_bookings?: number
          education?: string | null
          experience?: number | null
          facebook_url?: string | null
          fee?: number
          follow_up_exam_count?: number | null
          follow_up_surgery_count?: number | null
          id?: string
          image?: string | null
          instagram_url?: string | null
          max_patients?: number
          name?: string
          patients_per_hour?: number | null
          rating?: number | null
          specialty?: string
          tiktok_url?: string | null
          top_specialties?: string[] | null
          updated_at?: string
          website_url?: string | null
          x_url?: string | null
          youtube_url?: string | null
        }
        Relationships: []
      }
      hero_images: {
        Row: {
          created_at: string
          id: string
          url: string
        }
        Insert: {
          created_at?: string
          id?: string
          url: string
        }
        Update: {
          created_at?: string
          id?: string
          url?: string
        }
        Relationships: []
      }
      instapay_audit_events: {
        Row: {
          actor_id: string | null
          actor_name: string
          booking_ref: string
          created_at: string
          event_type: string
          id: string
          new_status: string | null
          previous_status: string | null
          reason: string | null
          submission_id: string
          verification_method: string
        }
        Insert: {
          actor_id?: string | null
          actor_name?: string
          booking_ref: string
          created_at?: string
          event_type: string
          id?: string
          new_status?: string | null
          previous_status?: string | null
          reason?: string | null
          submission_id: string
          verification_method?: string
        }
        Update: {
          actor_id?: string | null
          actor_name?: string
          booking_ref?: string
          created_at?: string
          event_type?: string
          id?: string
          new_status?: string | null
          previous_status?: string | null
          reason?: string | null
          submission_id?: string
          verification_method?: string
        }
        Relationships: [
          {
            foreignKeyName: "instapay_audit_events_submission_id_fkey"
            columns: ["submission_id"]
            isOneToOne: false
            referencedRelation: "instapay_submissions"
            referencedColumns: ["id"]
          },
        ]
      }
      instapay_submissions: {
        Row: {
          amount_due: number
          booking_id: string
          booking_ref: string
          created_at: string
          declared_amount: number | null
          evidence_path: string | null
          id: string
          payment_id: string | null
          reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          reviewed_by_name: string | null
          status: string
          transaction_ref: string
          updated_at: string
          verified_amount: number | null
        }
        Insert: {
          amount_due: number
          booking_id: string
          booking_ref: string
          created_at?: string
          declared_amount?: number | null
          evidence_path?: string | null
          id?: string
          payment_id?: string | null
          reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviewed_by_name?: string | null
          status?: string
          transaction_ref: string
          updated_at?: string
          verified_amount?: number | null
        }
        Update: {
          amount_due?: number
          booking_id?: string
          booking_ref?: string
          created_at?: string
          declared_amount?: number | null
          evidence_path?: string | null
          id?: string
          payment_id?: string | null
          reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviewed_by_name?: string | null
          status?: string
          transaction_ref?: string
          updated_at?: string
          verified_amount?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "instapay_submissions_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "instapay_submissions_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      medical_video_categories: {
        Row: {
          created_at: string
          display_order: number
          id: string
          is_active: boolean
          name_ar: string
          name_en: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          name_ar: string
          name_en?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          name_ar?: string
          name_en?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      medical_videos: {
        Row: {
          category_id: string | null
          created_at: string
          created_by: string | null
          description_ar: string | null
          description_en: string | null
          display_order: number
          doctor_id: string | null
          id: string
          is_active: boolean
          is_featured: boolean
          is_published: boolean
          published_at: string | null
          specialty: string | null
          storage_path: string | null
          thumbnail_url: string | null
          title_ar: string
          title_en: string | null
          updated_at: string
          updated_by: string | null
          video_source_type: string
          video_url: string | null
        }
        Insert: {
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          description_ar?: string | null
          description_en?: string | null
          display_order?: number
          doctor_id?: string | null
          id?: string
          is_active?: boolean
          is_featured?: boolean
          is_published?: boolean
          published_at?: string | null
          specialty?: string | null
          storage_path?: string | null
          thumbnail_url?: string | null
          title_ar: string
          title_en?: string | null
          updated_at?: string
          updated_by?: string | null
          video_source_type: string
          video_url?: string | null
        }
        Update: {
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          description_ar?: string | null
          description_en?: string | null
          display_order?: number
          doctor_id?: string | null
          id?: string
          is_active?: boolean
          is_featured?: boolean
          is_published?: boolean
          published_at?: string | null
          specialty?: string | null
          storage_path?: string | null
          thumbnail_url?: string | null
          title_ar?: string
          title_en?: string | null
          updated_at?: string
          updated_by?: string | null
          video_source_type?: string
          video_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "medical_videos_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "medical_video_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "medical_videos_doctor_id_fkey"
            columns: ["doctor_id"]
            isOneToOne: false
            referencedRelation: "doctors"
            referencedColumns: ["id"]
          },
        ]
      }
      offers: {
        Row: {
          button_text: string
          created_at: string
          created_by: string | null
          description: string | null
          discount_percentage: number | null
          display_order: number
          doctor_id: string
          end_date: string
          id: string
          image_url: string | null
          is_active: boolean
          offer_price: number
          original_price: number | null
          show_on_homepage: boolean
          start_date: string
          title: string
          updated_at: string
        }
        Insert: {
          button_text?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          discount_percentage?: number | null
          display_order?: number
          doctor_id: string
          end_date: string
          id?: string
          image_url?: string | null
          is_active?: boolean
          offer_price: number
          original_price?: number | null
          show_on_homepage?: boolean
          start_date: string
          title: string
          updated_at?: string
        }
        Update: {
          button_text?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          discount_percentage?: number | null
          display_order?: number
          doctor_id?: string
          end_date?: string
          id?: string
          image_url?: string | null
          is_active?: boolean
          offer_price?: number
          original_price?: number | null
          show_on_homepage?: boolean
          start_date?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "offers_doctor_id_fkey"
            columns: ["doctor_id"]
            isOneToOne: false
            referencedRelation: "doctors"
            referencedColumns: ["id"]
          },
        ]
      }
      operations: {
        Row: {
          contracting_company_id: number | null
          cost: number
          created_at: string
          date: string
          doctor_name: string
          eye_side: string | null
          id: string
          notes: string | null
          patient_age: number | null
          patient_email: string | null
          patient_id: string | null
          patient_name: string
          patient_phone: string
          patient_phone2: string | null
          reminder_sent: boolean | null
          status: string
          surgery_type: string
          updated_at: string
        }
        Insert: {
          contracting_company_id?: number | null
          cost?: number
          created_at?: string
          date: string
          doctor_name: string
          eye_side?: string | null
          id?: string
          notes?: string | null
          patient_age?: number | null
          patient_email?: string | null
          patient_id?: string | null
          patient_name: string
          patient_phone: string
          patient_phone2?: string | null
          reminder_sent?: boolean | null
          status?: string
          surgery_type: string
          updated_at?: string
        }
        Update: {
          contracting_company_id?: number | null
          cost?: number
          created_at?: string
          date?: string
          doctor_name?: string
          eye_side?: string | null
          id?: string
          notes?: string | null
          patient_age?: number | null
          patient_email?: string | null
          patient_id?: string | null
          patient_name?: string
          patient_phone?: string
          patient_phone2?: string | null
          reminder_sent?: boolean | null
          status?: string
          surgery_type?: string
          updated_at?: string
        }
        Relationships: []
      }
      partner_activities: {
        Row: {
          activity_date: string
          activity_time: string | null
          activity_type: string
          agreements: string | null
          attachments: Json
          company_id: number
          contact_id: string | null
          contact_name: string | null
          created_at: string
          created_by: string | null
          followup_status: string
          goal: string
          id: string
          next_followup_date: string | null
          next_steps: string | null
          outcomes: string | null
          staff_name: string
          staff_user_id: string | null
          summary: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          activity_date: string
          activity_time?: string | null
          activity_type: string
          agreements?: string | null
          attachments?: Json
          company_id: number
          contact_id?: string | null
          contact_name?: string | null
          created_at?: string
          created_by?: string | null
          followup_status?: string
          goal: string
          id?: string
          next_followup_date?: string | null
          next_steps?: string | null
          outcomes?: string | null
          staff_name: string
          staff_user_id?: string | null
          summary?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          activity_date?: string
          activity_time?: string | null
          activity_type?: string
          agreements?: string | null
          attachments?: Json
          company_id?: number
          contact_id?: string | null
          contact_name?: string | null
          created_at?: string
          created_by?: string | null
          followup_status?: string
          goal?: string
          id?: string
          next_followup_date?: string | null
          next_steps?: string | null
          outcomes?: string | null
          staff_name?: string
          staff_user_id?: string | null
          summary?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      partner_alert_settings: {
        Row: {
          alert_days: number[]
          auto_mark_expiring_days: number
          id: number
          notify_overdue: boolean
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          alert_days?: number[]
          auto_mark_expiring_days?: number
          id?: number
          notify_overdue?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          alert_days?: number[]
          auto_mark_expiring_days?: number
          id?: number
          notify_overdue?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      partner_audit_logs: {
        Row: {
          action_type: string
          actor_name: string
          actor_user_id: string | null
          company_id: number | null
          created_at: string
          entity_id: string | null
          entity_type: string
          id: string
          metadata: Json
          summary: string
        }
        Insert: {
          action_type: string
          actor_name: string
          actor_user_id?: string | null
          company_id?: number | null
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: string
          metadata?: Json
          summary: string
        }
        Update: {
          action_type?: string
          actor_name?: string
          actor_user_id?: string | null
          company_id?: number | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: string
          metadata?: Json
          summary?: string
        }
        Relationships: []
      }
      partner_contacts: {
        Row: {
          communication_status: string
          company_id: number
          created_at: string
          created_by: string | null
          department: string | null
          email: string | null
          id: string
          importance_level: string
          is_archived: boolean
          is_primary: boolean
          job_title: string | null
          last_contact_at: string | null
          name: string
          notes: string | null
          phone: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          communication_status?: string
          company_id: number
          created_at?: string
          created_by?: string | null
          department?: string | null
          email?: string | null
          id?: string
          importance_level?: string
          is_archived?: boolean
          is_primary?: boolean
          job_title?: string | null
          last_contact_at?: string | null
          name: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          communication_status?: string
          company_id?: number
          created_at?: string
          created_by?: string | null
          department?: string | null
          email?: string | null
          id?: string
          importance_level?: string
          is_archived?: boolean
          is_primary?: boolean
          job_title?: string | null
          last_contact_at?: string | null
          name?: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      partner_contract_renewals: {
        Row: {
          company_id: number
          created_at: string
          id: string
          new_end_date: string
          new_start_date: string
          next_renewal_date: string | null
          previous_contract_id: string
          renewal_date: string
          renewal_notes: string | null
          renewed_by: string | null
          renewed_by_name: string | null
          renewed_contract_id: string
        }
        Insert: {
          company_id: number
          created_at?: string
          id?: string
          new_end_date: string
          new_start_date: string
          next_renewal_date?: string | null
          previous_contract_id: string
          renewal_date: string
          renewal_notes?: string | null
          renewed_by?: string | null
          renewed_by_name?: string | null
          renewed_contract_id: string
        }
        Update: {
          company_id?: number
          created_at?: string
          id?: string
          new_end_date?: string
          new_start_date?: string
          next_renewal_date?: string | null
          previous_contract_id?: string
          renewal_date?: string
          renewal_notes?: string | null
          renewed_by?: string | null
          renewed_by_name?: string | null
          renewed_contract_id?: string
        }
        Relationships: []
      }
      partner_contracts: {
        Row: {
          attachment_name: string | null
          attachment_path: string | null
          company_id: number
          contract_number: string
          contract_type: string
          created_at: string
          created_by: string | null
          discount_terms: string | null
          duration_months: number | null
          end_date: string
          id: string
          is_current_version: boolean
          last_renewal_date: string | null
          next_renewal_date: string | null
          notes: string | null
          parent_contract_id: string | null
          responsible_staff_id: string | null
          responsible_staff_name: string | null
          signed_date: string | null
          start_date: string
          status: string
          terms: string | null
          updated_at: string
          updated_by: string | null
          version_number: number
        }
        Insert: {
          attachment_name?: string | null
          attachment_path?: string | null
          company_id: number
          contract_number: string
          contract_type?: string
          created_at?: string
          created_by?: string | null
          discount_terms?: string | null
          duration_months?: number | null
          end_date: string
          id?: string
          is_current_version?: boolean
          last_renewal_date?: string | null
          next_renewal_date?: string | null
          notes?: string | null
          parent_contract_id?: string | null
          responsible_staff_id?: string | null
          responsible_staff_name?: string | null
          signed_date?: string | null
          start_date: string
          status?: string
          terms?: string | null
          updated_at?: string
          updated_by?: string | null
          version_number?: number
        }
        Update: {
          attachment_name?: string | null
          attachment_path?: string | null
          company_id?: number
          contract_number?: string
          contract_type?: string
          created_at?: string
          created_by?: string | null
          discount_terms?: string | null
          duration_months?: number | null
          end_date?: string
          id?: string
          is_current_version?: boolean
          last_renewal_date?: string | null
          next_renewal_date?: string | null
          notes?: string | null
          parent_contract_id?: string | null
          responsible_staff_id?: string | null
          responsible_staff_name?: string | null
          signed_date?: string | null
          start_date?: string
          status?: string
          terms?: string | null
          updated_at?: string
          updated_by?: string | null
          version_number?: number
        }
        Relationships: []
      }
      partner_followups: {
        Row: {
          activity_id: string | null
          assignee_name: string | null
          assignee_user_id: string | null
          closed_at: string | null
          company_id: number
          contact_id: string | null
          contract_id: string | null
          created_at: string
          created_by: string | null
          created_date: string
          description: string | null
          due_date: string
          followup_type: string
          id: string
          outcome: string | null
          priority: string
          status: string
          title: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          activity_id?: string | null
          assignee_name?: string | null
          assignee_user_id?: string | null
          closed_at?: string | null
          company_id: number
          contact_id?: string | null
          contract_id?: string | null
          created_at?: string
          created_by?: string | null
          created_date?: string
          description?: string | null
          due_date: string
          followup_type?: string
          id?: string
          outcome?: string | null
          priority?: string
          status?: string
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          activity_id?: string | null
          assignee_name?: string | null
          assignee_user_id?: string | null
          closed_at?: string | null
          company_id?: number
          contact_id?: string | null
          contract_id?: string | null
          created_at?: string
          created_by?: string | null
          created_date?: string
          description?: string | null
          due_date?: string
          followup_type?: string
          id?: string
          outcome?: string | null
          priority?: string
          status?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      partner_renewal_alert_logs: {
        Row: {
          alert_date: string
          company_id: number
          contract_id: string
          created_at: string
          created_by: string | null
          id: string
          message: string
          notification_id: string | null
          threshold_days: number
          title: string
        }
        Insert: {
          alert_date: string
          company_id: number
          contract_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          message: string
          notification_id?: string | null
          threshold_days: number
          title: string
        }
        Update: {
          alert_date?: string
          company_id?: number
          contract_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          message?: string
          notification_id?: string | null
          threshold_days?: number
          title?: string
        }
        Relationships: []
      }
      partners: {
        Row: {
          created_at: string
          description: string | null
          id: string
          logo: string | null
          name: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          logo?: string | null
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          logo?: string | null
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      payment_gateway_secrets: {
        Row: {
          hmac_last4: string | null
          hmac_secret_enc: string | null
          mode: string
          secret_key_enc: string | null
          secret_key_last4: string | null
          updated_at: string
        }
        Insert: {
          hmac_last4?: string | null
          hmac_secret_enc?: string | null
          mode: string
          secret_key_enc?: string | null
          secret_key_last4?: string | null
          updated_at?: string
        }
        Update: {
          hmac_last4?: string | null
          hmac_secret_enc?: string | null
          mode?: string
          secret_key_enc?: string | null
          secret_key_last4?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      payment_gateway_settings: {
        Row: {
          enabled: boolean
          id: number
          live_card_integration_id: number | null
          live_public_key: string | null
          live_wallet_integration_id: number | null
          mode: string
          test_card_integration_id: number | null
          test_public_key: string | null
          test_wallet_integration_id: number | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          enabled?: boolean
          id?: number
          live_card_integration_id?: number | null
          live_public_key?: string | null
          live_wallet_integration_id?: number | null
          mode?: string
          test_card_integration_id?: number | null
          test_public_key?: string | null
          test_wallet_integration_id?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          id?: number
          live_card_integration_id?: number | null
          live_public_key?: string | null
          live_wallet_integration_id?: number | null
          mode?: string
          test_card_integration_id?: number | null
          test_public_key?: string | null
          test_wallet_integration_id?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      payment_notifications: {
        Row: {
          amount: number
          created_at: string
          id: string
          is_read: boolean
          message: string
          patient_name: string
          payment_id: string | null
        }
        Insert: {
          amount: number
          created_at?: string
          id?: string
          is_read?: boolean
          message: string
          patient_name: string
          payment_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          is_read?: boolean
          message?: string
          patient_name?: string
          payment_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_notifications_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          booking_id: string | null
          created_at: string
          id: string
          matched_at: string | null
          notes: string | null
          patient_name: string
          patient_phone: string | null
          payment_type: Database["public"]["Enums"]["payment_type"]
          payment_type_detail: string | null
          status: Database["public"]["Enums"]["payment_status"]
          transaction_id: string
          updated_at: string
        }
        Insert: {
          amount: number
          booking_id?: string | null
          created_at?: string
          id?: string
          matched_at?: string | null
          notes?: string | null
          patient_name: string
          patient_phone?: string | null
          payment_type?: Database["public"]["Enums"]["payment_type"]
          payment_type_detail?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
          transaction_id: string
          updated_at?: string
        }
        Update: {
          amount?: number
          booking_id?: string | null
          created_at?: string
          id?: string
          matched_at?: string | null
          notes?: string | null
          patient_name?: string
          patient_phone?: string | null
          payment_type?: Database["public"]["Enums"]["payment_type"]
          payment_type_detail?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
          transaction_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      paymob_payments: {
        Row: {
          amount_cents: number
          booking_id: string
          created_at: string
          currency: string
          id: string
          intention_id: string | null
          mode: string
          payment_id: string | null
          paymob_order_id: number | null
          raw_callback: Json | null
          reference: string
          source_type: string | null
          status: string
          transaction_id: number | null
          updated_at: string
        }
        Insert: {
          amount_cents: number
          booking_id: string
          created_at?: string
          currency?: string
          id?: string
          intention_id?: string | null
          mode: string
          payment_id?: string | null
          paymob_order_id?: number | null
          raw_callback?: Json | null
          reference: string
          source_type?: string | null
          status?: string
          transaction_id?: number | null
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          booking_id?: string
          created_at?: string
          currency?: string
          id?: string
          intention_id?: string | null
          mode?: string
          payment_id?: string | null
          paymob_order_id?: number | null
          raw_callback?: Json | null
          reference?: string
          source_type?: string | null
          status?: string
          transaction_id?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "paymob_payments_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paymob_payments_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          id: string
          is_active: boolean | null
          login_username: string | null
          name: string
          permissions: Json | null
          updated_at: string
          user_id: string
          username: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean | null
          login_username?: string | null
          name: string
          permissions?: Json | null
          updated_at?: string
          user_id: string
          username?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean | null
          login_username?: string | null
          name?: string
          permissions?: Json | null
          updated_at?: string
          user_id?: string
          username?: string | null
        }
        Relationships: []
      }
      services: {
        Row: {
          color: string | null
          created_at: string
          description: string | null
          icon_name: string | null
          id: string
          price: number
          title: string
          updated_at: string
        }
        Insert: {
          color?: string | null
          created_at?: string
          description?: string | null
          icon_name?: string | null
          id?: string
          price?: number
          title: string
          updated_at?: string
        }
        Update: {
          color?: string | null
          created_at?: string
          description?: string | null
          icon_name?: string | null
          id?: string
          price?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      staff_invites: {
        Row: {
          claimed_at: string | null
          claimed_by: string | null
          created_at: string
          email: string
          login_username: string | null
          name: string
          permissions: Json
          role: Database["public"]["Enums"]["app_role"]
        }
        Insert: {
          claimed_at?: string | null
          claimed_by?: string | null
          created_at?: string
          email: string
          login_username?: string | null
          name: string
          permissions?: Json
          role?: Database["public"]["Enums"]["app_role"]
        }
        Update: {
          claimed_at?: string | null
          claimed_by?: string | null
          created_at?: string
          email?: string
          login_username?: string | null
          name?: string
          permissions?: Json
          role?: Database["public"]["Enums"]["app_role"]
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      app_settings_public: {
        Row: {
          addresses: string[] | null
          app_name: string | null
          created_at: string | null
          facebook_url: string | null
          hero_description: string | null
          hero_title: string | null
          id: string | null
          language: string | null
          logo_url: string | null
          map_location_url: string | null
          patient_mode: boolean | null
          phones: string[] | null
          stats: Json | null
          terms_ar: string | null
          terms_en: string | null
          updated_at: string | null
          whatsapp_number: string | null
          working_hours: Json | null
        }
        Insert: {
          addresses?: string[] | null
          app_name?: string | null
          created_at?: string | null
          facebook_url?: string | null
          hero_description?: string | null
          hero_title?: string | null
          id?: string | null
          language?: string | null
          logo_url?: string | null
          map_location_url?: string | null
          patient_mode?: boolean | null
          phones?: string[] | null
          stats?: Json | null
          terms_ar?: string | null
          terms_en?: string | null
          updated_at?: string | null
          whatsapp_number?: string | null
          working_hours?: Json | null
        }
        Update: {
          addresses?: string[] | null
          app_name?: string | null
          created_at?: string | null
          facebook_url?: string | null
          hero_description?: string | null
          hero_title?: string | null
          id?: string | null
          language?: string | null
          logo_url?: string | null
          map_location_url?: string | null
          patient_mode?: boolean | null
          phones?: string[] | null
          stats?: Json | null
          terms_ar?: string | null
          terms_en?: string | null
          updated_at?: string | null
          whatsapp_number?: string | null
          working_hours?: Json | null
        }
        Relationships: []
      }
      contracting_companies_public: {
        Row: {
          created_at: string | null
          documents: string[] | null
          id: number | null
          name: string | null
        }
        Insert: {
          created_at?: string | null
          documents?: string[] | null
          id?: number | null
          name?: string | null
        }
        Update: {
          created_at?: string | null
          documents?: string[] | null
          id?: number | null
          name?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      can_review_instapay: { Args: { _uid: string }; Returns: boolean }
      cancel_patient_booking: {
        Args: { _booking_id: string; _token: string }
        Returns: boolean
      }
      delete_instapay_submission: {
        Args: { _submission_id: string }
        Returns: string
      }
      delete_payment_record: { Args: { _payment_id: string }; Returns: boolean }
      get_bookings_by_phone: {
        Args: { phone_number: string }
        Returns: {
          booking_date: string
          booking_id: string
          booking_status: string
          booking_time: string
          created_at: string
          doctor_name: string
          service: string
        }[]
      }
      get_booking_slot_availability: {
        Args: { _date: string; _doctor_name: string; _location_id?: string | null }
        Returns: {
          hour_booked: number
          hour_key: string
          slot_booked: number
          slot_time: string
        }[]
      }
      get_doctor_hour_load: {
        Args: { _date: string; _doctor_name: string }
        Returns: {
          booked: number
          hour_key: string
        }[]
      }
      get_instapay_status: {
        Args: { _booking_ref: string; _phone: string }
        Returns: {
          amount_due: number
          booking_ref: string
          reason: string
          status: string
        }[]
      }
      get_payment_methods: { Args: never; Returns: Json }
      get_paymob_status: {
        Args: { _reference: string }
        Returns: {
          amount: number
          booking_id: string
          reference: string
          status: string
        }[]
      }
      get_user_by_login_username: {
        Args: { p_login_username: string }
        Returns: {
          email: string
          user_id: string
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      instapay_amount_due: {
        Args: { _doctor_id: string; _doctor_name: string; _service: string }
        Returns: number
      }
      is_staff_or_admin: { Args: { _user_id: string }; Returns: boolean }
      paymob_apply_transaction: {
        Args: {
          _amount_cents: number
          _paymob_order_id: number
          _pending: boolean
          _raw: Json
          _reference: string
          _source_type: string
          _success: boolean
          _transaction_id: number
        }
        Returns: string
      }
      paymob_is_enabled: { Args: never; Returns: boolean }
      review_instapay_payment: {
        Args: {
          _action: string
          _reason: string
          _submission_id: string
          _verified_amount: number
        }
        Returns: string
      }
      submit_instapay_payment: {
        Args: {
          _booking_id: string
          _declared_amount: number
          _evidence_path: string
          _phone: string
          _transaction_ref: string
        }
        Returns: {
          amount_due: number
          booking_ref: string
          status: string
        }[]
      }
    }
    Enums: {
      app_role: "admin" | "staff"
      payment_status: "pending" | "paid" | "failed"
      payment_type: "wallet" | "instapay" | "fawry" | "other"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "staff"],
      payment_status: ["pending", "paid", "failed"],
      payment_type: ["wallet", "instapay", "fawry", "other"],
    },
  },
} as const
