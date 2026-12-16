// Generated from the locally applied Supabase schema; later Employee and billing
// types were added manually. Billing migrations through 14 are on staging;
// the database remains in Test Mode and the separate Live adapter is disabled.
// Regenerate from the applied schema before any hosted release.
import type { RazorpayTestTables, RazorpayTestFunctions } from "./razorpay-test.types";
import type { RazorpayLiveTables, RazorpayLiveFunctions } from "./razorpay-live.types";
import type { PaymentMethodTables } from "./payment-method.types";
import type { SubscriptionHold } from "../site-subscription-hold";
import type { RegistrationTables, RegistrationFunctions } from "./registration.types";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: PaymentMethodTables & RegistrationTables & RazorpayTestTables & RazorpayLiveTables & {
      dashboard_total_preferences: {
        Row: { profile_id: string; project_id: string; selected_ids: string[]; updated_at: string;
          daily_selected_ids: string[] | null; daily_offered_ids: string[] | null;
          standing_selected_ids: string[] | null; standing_offered_ids: string[] | null };
        Insert: { profile_id: string; project_id: string; selected_ids: string[]; updated_at?: string;
          daily_selected_ids?: string[] | null; daily_offered_ids?: string[] | null;
          standing_selected_ids?: string[] | null; standing_offered_ids?: string[] | null };
        Update: { selected_ids?: string[]; updated_at?: string;
          daily_selected_ids?: string[] | null; daily_offered_ids?: string[] | null;
          standing_selected_ids?: string[] | null; standing_offered_ids?: string[] | null };
        Relationships: [];
      };
      feedback_submissions: {
        Row: { id: string; request_id: string; profile_id: string; organization_id: string | null; message: string; page_path: string; created_at: string };
        Insert: { id?: string; request_id: string; profile_id: string; organization_id?: string | null; message: string; page_path: string; created_at?: string };
        Update: never;
        Relationships: [];
      };
      site_deletions: { Row: import("../site-deletion").SiteDeletion; Insert: never; Update: never; Relationships: [] };
      site_subscription_holds: { Row: SubscriptionHold; Insert: never; Update: never; Relationships: [] };
      project_completions: {
        Row: {project_id:string;organization_id:string;completed_by:string;completed_at:string;renewal_stops_at:string|null;subscription_id:string|null;payment_mode:string;reopened_at:string|null;reopened_by:string|null};
        Insert: never; Update: never; Relationships: [];
      }
      default_tracking_entries: {
        Row: {
          entry_created_at: string | null; work_type_id:string|null; work_sheet_id:string|null; diary_photos:Json; meter_photos:Json; labour_zones:Json; meter_unit:string|null; id:string;organization_id:string;project_id:string;metric_id:string;definition:Json;field_values:Json;record_date:string;created_at:string;updated_at:string};
        Insert: {
          entry_created_at?: string | null; work_type_id?:string|null; work_sheet_id?:string|null; diary_photos?:Json; meter_photos?:Json; labour_zones?:Json; meter_unit?:string|null; id:string;organization_id:string;project_id:string;metric_id:string;definition:Json;field_values:Json;record_date:string};
        Update: {
          entry_created_at?: string | null; work_type_id?:string|null; work_sheet_id?:string|null; diary_photos?:Json; meter_photos?:Json; labour_zones?:Json; meter_unit?:string|null; definition?:Json;field_values?:Json;record_date?:string}; Relationships: [];
      }
      work_log_types: {
        Row: {id:string;organization_id:string;project_id:string;description:string;unit:string;sort_order:number;active:boolean;created_at:string;updated_at:string};
        Insert: {id?:string;organization_id:string;project_id:string;description:string;unit:string;sort_order:number;active?:boolean};
        Update: {description?:string;unit?:string;sort_order?:number;active?:boolean};
        Relationships: [];
      }
      project_tracking_workspaces: {
        Row: {
          default_group_overrides?: Json
          default_metric_versions?: Json
          default_metric_overrides?: Json
          created_at: string
          created_by: string | null
          custom_items: Json
          defaults_version: number
          deleted_groups: string[]
          deleted_items: string[]
          hidden_groups: string[]
          hidden_items: string[]
          id: string
          organization_id: string
          project_id: string
          tracking_groups: Json
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          default_group_overrides?: Json
          default_metric_versions?: Json
          default_metric_overrides?: Json
          created_at?: string
          created_by?: string | null
          custom_items?: Json
          defaults_version?: number
          deleted_groups?: string[]
          deleted_items?: string[]
          hidden_groups?: string[]
          hidden_items?: string[]
          id: string
          organization_id: string
          project_id: string
          tracking_groups?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          default_group_overrides?: Json
          default_metric_versions?: Json
          default_metric_overrides?: Json
          created_at?: string
          created_by?: string | null
          custom_items?: Json
          defaults_version?: number
          deleted_groups?: string[]
          deleted_items?: string[]
          hidden_groups?: string[]
          hidden_items?: string[]
          id?: string
          organization_id?: string
          project_id?: string
          tracking_groups?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "project_tracking_workspaces_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_tracking_workspaces_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tracking_workspace_project"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      account_categories: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          name: string
          organization_id: string
          project_id: string
          status: Database["public"]["Enums"]["active_status"]
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          organization_id: string
          project_id: string
          status?: Database["public"]["Enums"]["active_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          organization_id?: string
          project_id?: string
          status?: Database["public"]["Enums"]["active_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "account_categories_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      account_entries: {
        Row: {
          entry_created_at: string | null
          tracking_values?: Json
          amount: number
          category_id: string | null
          created_at: string
          created_by: string | null
          description: string
          entry_number: string
          entry_type: Database["public"]["Enums"]["account_entry_type"]
          id: string
          notes: string | null
          organization_id: string
          party: string | null
          payment_mode: Database["public"]["Enums"]["payment_mode"] | null
          photo: string | null
          project_id: string
          record_date: string
          reference: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          entry_created_at?: string | null
          tracking_values?: Json
          amount: number
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          description: string
          entry_number?: string
          entry_type: Database["public"]["Enums"]["account_entry_type"]
          id?: string
          notes?: string | null
          organization_id: string
          party?: string | null
          payment_mode?: Database["public"]["Enums"]["payment_mode"] | null
          photo?: string | null
          project_id: string
          record_date: string
          reference?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          entry_created_at?: string | null
          tracking_values?: Json
          amount?: number
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          entry_number?: string
          entry_type?: Database["public"]["Enums"]["account_entry_type"]
          id?: string
          notes?: string | null
          organization_id?: string
          party?: string | null
          payment_mode?: Database["public"]["Enums"]["payment_mode"] | null
          photo?: string | null
          project_id?: string
          record_date?: string
          reference?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "account_entries_category_fk"
            columns: ["organization_id", "project_id", "category_id"]
            isOneToOne: false
            referencedRelation: "account_categories"
            referencedColumns: ["organization_id", "project_id", "id"]
          },
          {
            foreignKeyName: "account_entries_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      audit_events: {
        Row: {
          action: Database["public"]["Enums"]["audit_action"]
          actor_id: string | null
          after_data: Json | null
          before_data: Json | null
          changed_fields: string[]
          id: string
          occurred_at: string
          organization_id: string | null
          project_id: string | null
          record_id: string
          table_name: string
          transaction_id: number
        }
        Insert: {
          action: Database["public"]["Enums"]["audit_action"]
          actor_id?: string | null
          after_data?: Json | null
          before_data?: Json | null
          changed_fields?: string[]
          id?: string
          occurred_at?: string
          organization_id?: string | null
          project_id?: string | null
          record_id: string
          table_name: string
          transaction_id?: number
        }
        Update: {
          action?: Database["public"]["Enums"]["audit_action"]
          actor_id?: string | null
          after_data?: Json | null
          before_data?: Json | null
          changed_fields?: string[]
          id?: string
          occurred_at?: string
          organization_id?: string | null
          project_id?: string | null
          record_id?: string
          table_name?: string
          transaction_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "audit_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_events_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      concrete_consumption: {
        Row: {
          entry_created_at: string | null
          consumption_area: Database["public"]["Enums"]["consumption_area"]
          created_at: string
          created_by: string | null
          grade: string | null
          id: string
          notes: string | null
          organization_id: string
          pour_location: string | null
          project_id: string
          quantity: number
          record_date: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          entry_created_at?: string | null
          consumption_area: Database["public"]["Enums"]["consumption_area"]
          created_at?: string
          created_by?: string | null
          grade?: string | null
          id?: string
          notes?: string | null
          organization_id: string
          pour_location?: string | null
          project_id: string
          quantity: number
          record_date: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          entry_created_at?: string | null
          consumption_area?: Database["public"]["Enums"]["consumption_area"]
          created_at?: string
          created_by?: string | null
          grade?: string | null
          id?: string
          notes?: string | null
          organization_id?: string
          pour_location?: string | null
          project_id?: string
          quantity?: number
          record_date?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "concrete_consumption_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      custom_tracking_definitions: {
        Row: {
          created_at: string
          created_by: string | null
          data_type: Database["public"]["Enums"]["custom_tracking_data_type"]
          description: string | null
          metric_role?: "register" | "activity"
          has_recorded_history: boolean
          id: string
          name: string
          organization_id: string
          configuration_version: number
          configuration_versions: Json
          parameters: Json
          project_id: string
          show_on_dashboard: boolean
          status: Database["public"]["Enums"]["active_status"]
          unit: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          data_type: Database["public"]["Enums"]["custom_tracking_data_type"]
          description?: string | null
          metric_role?: "register" | "activity"
          has_recorded_history?: boolean
          id?: string
          name: string
          organization_id: string
          configuration_version?: number
          configuration_versions?: Json
          parameters?: Json
          project_id: string
          show_on_dashboard?: boolean
          status?: Database["public"]["Enums"]["active_status"]
          unit?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          data_type?: Database["public"]["Enums"]["custom_tracking_data_type"]
          description?: string | null
          metric_role?: "register" | "activity"
          has_recorded_history?: boolean
          id?: string
          name?: string
          organization_id?: string
          configuration_version?: number
          configuration_versions?: Json
          parameters?: Json
          project_id?: string
          show_on_dashboard?: boolean
          status?: Database["public"]["Enums"]["active_status"]
          unit?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "custom_tracking_definitions_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      work_item_rate_events: {
        Row: { id: string; organization_id: string; project_id: string; definition_id: string;
          unit: string; rate: number; effective_at: string; created_by: string | null }
        Insert: never
        Update: never
        Relationships: []
      }
      custom_tracking_entries: {
        Row: {
          archived_at?: string | null
          entry_created_at: string | null
          definition_snapshot: Json | null
          boolean_value: boolean | null
          created_at: string
          created_by: string | null
          date_value: string | null
          definition_id: string
          id: string
          number_value: number | null
          organization_id: string
          parameter_values: Json | null
          project_id: string
          record_date: string
          text_value: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          archived_at?: string | null
          entry_created_at?: string | null
          definition_snapshot?: Json | null
          boolean_value?: boolean | null
          created_at?: string
          created_by?: string | null
          date_value?: string | null
          definition_id: string
          id?: string
          number_value?: number | null
          organization_id: string
          parameter_values?: Json | null
          project_id: string
          record_date: string
          text_value?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          archived_at?: string | null
          entry_created_at?: string | null
          definition_snapshot?: Json | null
          boolean_value?: boolean | null
          created_at?: string
          created_by?: string | null
          date_value?: string | null
          definition_id?: string
          id?: string
          number_value?: number | null
          organization_id?: string
          parameter_values?: Json | null
          project_id?: string
          record_date?: string
          text_value?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "custom_tracking_entries_definition_fk"
            columns: ["organization_id", "project_id", "definition_id"]
            isOneToOne: false
            referencedRelation: "custom_tracking_definitions"
            referencedColumns: ["organization_id", "project_id", "id"]
          },
          {
            foreignKeyName: "custom_tracking_entries_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      diesel_logs: {
        Row: {
          entry_created_at: string | null
          tracking_values?: Json
          tracking_definition?: Json | null
          bill_photo: string | null
          cost_per_litre: number
          total_amount: number | null
          created_at: string
          created_by: string | null
          id: string
          legacy_missing_bill: boolean
          litres: number
          machine_id: string
          meter_photo: string
          meter_reading: number
          meter_unit: string | null
          notes: string | null
          organization_id: string
          project_id: string
          record_date: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          entry_created_at?: string | null
          tracking_values?: Json
          bill_photo?: string | null
          cost_per_litre: number
          total_amount?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          legacy_missing_bill?: boolean
          litres: number
          machine_id: string
          meter_photo: string
          meter_reading: number
          meter_unit?: string | null
          notes?: string | null
          organization_id: string
          project_id: string
          record_date: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          entry_created_at?: string | null
          tracking_values?: Json
          bill_photo?: string | null
          cost_per_litre?: number
          total_amount?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          legacy_missing_bill?: boolean
          litres?: number
          machine_id?: string
          meter_photo?: string
          meter_reading?: number
          meter_unit?: string | null
          notes?: string | null
          organization_id?: string
          project_id?: string
          record_date?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "diesel_logs_machine_fk"
            columns: ["organization_id", "project_id", "machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["organization_id", "project_id", "id"]
          },
          {
            foreignKeyName: "diesel_logs_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      employee_invitations: {
        Row: {
          can_view_summaries: boolean
          accepted_at: string | null
          accepted_by: string | null
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          invitee_email: string
          organization_id: string
          status: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          can_view_summaries?: boolean
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          invitee_email: string
          organization_id: string
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          can_view_summaries?: boolean
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          invitee_email?: string
          organization_id?: string
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employee_invitations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      labour_attendance: {
        Row: {
          entry_created_at: string | null
          tracking_values?: Json
          created_at: string
          created_by: string | null
          id: string
          labour_count: number
          labour_zones: Json
          notes: string | null
          organization_id: string
          project_id: string
          record_date: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          labour_zones?: Json
          entry_created_at?: string | null
          tracking_values?: Json
          created_at?: string
          created_by?: string | null
          id?: string
          labour_count: number
          notes?: string | null
          organization_id: string
          project_id: string
          record_date: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          labour_zones?: Json
          entry_created_at?: string | null
          tracking_values?: Json
          created_at?: string
          created_by?: string | null
          id?: string
          labour_count?: number
          notes?: string | null
          organization_id?: string
          project_id?: string
          record_date?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "labour_attendance_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      machines: {
        Row: {
          tracking_values?: Json
          created_at: string
          created_by: string | null
          id: string
          identification: string | null
          meter_unit: string | null
          name: string
          organization_id: string
          project_id: string
          status: Database["public"]["Enums"]["machine_status"]
          type: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          tracking_values?: Json
          created_at?: string
          created_by?: string | null
          id?: string
          identification?: string | null
          meter_unit?: string | null
          name: string
          organization_id: string
          project_id: string
          status?: Database["public"]["Enums"]["machine_status"]
          type: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          tracking_values?: Json
          created_at?: string
          created_by?: string | null
          id?: string
          identification?: string | null
          meter_unit?: string | null
          name?: string
          organization_id?: string
          project_id?: string
          status?: Database["public"]["Enums"]["machine_status"]
          type?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "machines_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      material_transactions: {
        Row: {
          entry_created_at: string | null
          tracking_values?: Json
          consumption_area:
            | Database["public"]["Enums"]["consumption_area"]
            | null
          created_at: string
          created_by: string | null
          id: string
          legacy_area_missing: boolean
          material: Database["public"]["Enums"]["material_kind"]
          notes: string | null
          organization_id: string
          project_id: string
          quantity: number
          record_date: string
          reference: string | null
          supplier: string | null
          transaction_type: Database["public"]["Enums"]["material_transaction_type"]
          updated_at: string
          updated_by: string | null
          vehicle: string | null
        }
        Insert: {
          entry_created_at?: string | null
          tracking_values?: Json
          consumption_area?:
            | Database["public"]["Enums"]["consumption_area"]
            | null
          created_at?: string
          created_by?: string | null
          id?: string
          legacy_area_missing?: boolean
          material: Database["public"]["Enums"]["material_kind"]
          notes?: string | null
          organization_id: string
          project_id: string
          quantity: number
          record_date: string
          reference?: string | null
          supplier?: string | null
          transaction_type: Database["public"]["Enums"]["material_transaction_type"]
          updated_at?: string
          updated_by?: string | null
          vehicle?: string | null
        }
        Update: {
          entry_created_at?: string | null
          tracking_values?: Json
          consumption_area?:
            | Database["public"]["Enums"]["consumption_area"]
            | null
          created_at?: string
          created_by?: string | null
          id?: string
          legacy_area_missing?: boolean
          material?: Database["public"]["Enums"]["material_kind"]
          notes?: string | null
          organization_id?: string
          project_id?: string
          quantity?: number
          record_date?: string
          reference?: string | null
          supplier?: string | null
          transaction_type?: Database["public"]["Enums"]["material_transaction_type"]
          updated_at?: string
          updated_by?: string | null
          vehicle?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "material_transactions_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      organization_memberships: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          can_view_summaries: boolean
          created_at: string
          created_by: string | null
          id: string
          organization_id: string
          profile_id: string
          role: Database["public"]["Enums"]["membership_role"]
          status: Database["public"]["Enums"]["membership_status"]
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          can_view_summaries?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id: string
          profile_id: string
          role: Database["public"]["Enums"]["membership_role"]
          status?: Database["public"]["Enums"]["membership_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          can_view_summaries?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id?: string
          profile_id?: string
          role?: Database["public"]["Enums"]["membership_role"]
          status?: Database["public"]["Enums"]["membership_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_memberships_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_memberships_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          name: string
          status: Database["public"]["Enums"]["active_status"]
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          status?: Database["public"]["Enums"]["active_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          status?: Database["public"]["Enums"]["active_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string
          id: string
          updated_at: string
          username: string
        }
        Insert: {
          created_at?: string
          full_name: string
          id: string
          updated_at?: string
          username: string
        }
        Update: {
          created_at?: string
          full_name?: string
          id?: string
          updated_at?: string
          username?: string
        }
        Relationships: []
      }
      project_access_requests: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          optional_message: string
          organization_id: string
          project_id: string
          requested_by: string
          resolved_at: string | null
          resolved_by: string | null
          status: Database["public"]["Enums"]["request_status"]
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          optional_message?: string
          organization_id: string
          project_id: string
          requested_by: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["request_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          optional_message?: string
          organization_id?: string
          project_id?: string
          requested_by?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["request_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "project_access_requests_organization_membership_fk"
            columns: ["organization_id", "requested_by"]
            isOneToOne: false
            referencedRelation: "organization_memberships"
            referencedColumns: ["organization_id", "profile_id"]
          },
          {
            foreignKeyName: "project_access_requests_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "project_access_requests_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      project_memberships: {
        Row: {
          tracking_metric_ids: string[]
          tracking_view_metric_ids: string[]
          view_work_values: boolean
          created_at: string
          created_by: string | null
          granted_at: string
          granted_by: string | null
          id: string
          organization_id: string
          profile_id: string
          project_id: string
          status: Database["public"]["Enums"]["assignment_status"]
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          tracking_metric_ids?: string[]
          tracking_view_metric_ids?: string[]
          view_work_values?: boolean
          created_at?: string
          created_by?: string | null
          granted_at?: string
          granted_by?: string | null
          id?: string
          organization_id: string
          profile_id: string
          project_id: string
          status?: Database["public"]["Enums"]["assignment_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          tracking_metric_ids?: string[]
          tracking_view_metric_ids?: string[]
          view_work_values?: boolean
          created_at?: string
          created_by?: string | null
          granted_at?: string
          granted_by?: string | null
          id?: string
          organization_id?: string
          profile_id?: string
          project_id?: string
          status?: Database["public"]["Enums"]["assignment_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "project_memberships_organization_membership_fk"
            columns: ["organization_id", "profile_id"]
            isOneToOne: false
            referencedRelation: "organization_memberships"
            referencedColumns: ["organization_id", "profile_id"]
          },
          {
            foreignKeyName: "project_memberships_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_memberships_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      projects: {
        Row: {
          requires_payment: boolean
          legacy_material_defaults: boolean
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          location: string
          name: string
          next_account_number: number
          organization_id: string
          site_name: string
          start_date: string | null
          status: Database["public"]["Enums"]["project_status"]
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          requires_payment?: boolean
          legacy_material_defaults?: boolean
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          location: string
          name: string
          next_account_number?: number
          organization_id: string
          site_name: string
          start_date: string | null
          status?: Database["public"]["Enums"]["project_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          requires_payment?: boolean
          legacy_material_defaults?: boolean
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          location?: string
          name?: string
          next_account_number?: number
          organization_id?: string
          site_name?: string
          start_date?: string | null
          status?: Database["public"]["Enums"]["project_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "projects_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      company_billing_accounts: {
        Row: {
          id: string
          organization_id: string
          status: string
          renewal_at: string | null
          paid_through: string | null
          cancel_at_period_end: boolean
          authorized_site_count: number
          enforcement_started_at: string | null
          created_at: string
          updated_at: string
          created_by: string | null
          updated_by: string | null
        }
        Insert: {
          id?: string
          organization_id: string
          status?: string
          renewal_at?: string | null
          paid_through?: string | null
          cancel_at_period_end?: boolean
          authorized_site_count?: number
          enforcement_started_at?: string | null
          created_at?: string
          updated_at?: string
          created_by?: string | null
          updated_by?: string | null
        }
        Update: {
          id?: string
          organization_id?: string
          status?: string
          renewal_at?: string | null
          paid_through?: string | null
          cancel_at_period_end?: boolean
          authorized_site_count?: number
          enforcement_started_at?: string | null
          created_at?: string
          updated_at?: string
          created_by?: string | null
          updated_by?: string | null
        }
        Relationships: [{
          foreignKeyName: "company_billing_accounts_organization_id_fkey"
          columns: ["organization_id"]
          isOneToOne: true
          referencedRelation: "organizations"
          referencedColumns: ["id"]
        }]
      }
      company_billing_site_selections: {
        Row: {
          id: string
          project_id: string
          organization_id: string
          status: string
          ever_paid: boolean
          created_at: string
          updated_at: string
          created_by: string | null
          updated_by: string | null
        }
        Insert: {
          id?: string
          project_id: string
          organization_id: string
          status?: string
          ever_paid?: boolean
          created_at?: string
          updated_at?: string
          created_by?: string | null
          updated_by?: string | null
        }
        Update: {
          id?: string
          project_id?: string
          organization_id?: string
          status?: string
          ever_paid?: boolean
          created_at?: string
          updated_at?: string
          created_by?: string | null
          updated_by?: string | null
        }
        Relationships: [{
          foreignKeyName: "company_billing_site_project_fk"
          columns: ["organization_id", "project_id"]
          isOneToOne: true
          referencedRelation: "projects"
          referencedColumns: ["organization_id", "id"]
        }]
      }
      company_billing_verified_events: {
        Row: {
          id: string
          organization_id: string
          provider_event_id: string
          provider_payment_id: string | null
          event_kind: string
          state: string
          amount_paise: number
          currency: string
          project_ids: string[]
          period_start: string | null
          period_end: string | null
          authorized_next_monthly_paise: number
          received_at: string
          applied_at: string | null
        }
        Insert: {
          id?: string
          organization_id: string
          provider_event_id: string
          provider_payment_id?: string | null
          event_kind: string
          state: string
          amount_paise: number
          currency: string
          project_ids?: string[]
          period_start?: string | null
          period_end?: string | null
          authorized_next_monthly_paise: number
          received_at?: string
          applied_at?: string | null
        }
        Update: {
          id?: string
          organization_id?: string
          provider_event_id?: string
          provider_payment_id?: string | null
          event_kind?: string
          state?: string
          amount_paise?: number
          currency?: string
          project_ids?: string[]
          period_start?: string | null
          period_end?: string | null
          authorized_next_monthly_paise?: number
          received_at?: string
          applied_at?: string | null
        }
        Relationships: [{
          foreignKeyName: "company_billing_verified_events_organization_id_fkey"
          columns: ["organization_id"]
          isOneToOne: false
          referencedRelation: "organizations"
          referencedColumns: ["id"]
        }]
      }
      site_issues: {
        Row: {
          assigned_to: string | null
          assigned_to_name: string | null
          target_resolution_date: string | null
          resolved_by: string | null
          resolved_by_name: string | null
          entry_created_at: string | null
          tracking_values?: Json
          created_at: string
          created_by: string | null
          description: string
          id: string
          location: string | null
          machine_id: string | null
          organization_id: string
          photo: string | null
          project_id: string
          record_date: string
          recorded_time: string | null
          reported_by_name: string | null
          resolution_notes: string | null
          resolved_date: string | null
          resolved_at: string | null
          severity: Database["public"]["Enums"]["issue_severity"] | null
          status: Database["public"]["Enums"]["issue_status"]
          store_item_id: string | null
          title: string
          type: Database["public"]["Enums"]["issue_type"] | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          assigned_to?: string | null
          assigned_to_name?: string | null
          target_resolution_date?: string | null
          resolved_by?: string | null
          resolved_by_name?: string | null
          entry_created_at?: string | null
          tracking_values?: Json
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          location?: string | null
          machine_id?: string | null
          organization_id: string
          photo?: string | null
          project_id: string
          record_date: string
          recorded_time?: string | null
          reported_by_name?: string | null
          resolution_notes?: string | null
          resolved_date?: string | null
          resolved_at?: string | null
          severity?: Database["public"]["Enums"]["issue_severity"] | null
          status: Database["public"]["Enums"]["issue_status"]
          store_item_id?: string | null
          title: string
          type?: Database["public"]["Enums"]["issue_type"] | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          assigned_to?: string | null
          assigned_to_name?: string | null
          target_resolution_date?: string | null
          resolved_by?: string | null
          resolved_by_name?: string | null
          entry_created_at?: string | null
          tracking_values?: Json
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          location?: string | null
          machine_id?: string | null
          organization_id?: string
          photo?: string | null
          project_id?: string
          record_date?: string
          recorded_time?: string | null
          reported_by_name?: string | null
          resolution_notes?: string | null
          resolved_date?: string | null
          resolved_at?: string | null
          severity?: Database["public"]["Enums"]["issue_severity"] | null
          status?: Database["public"]["Enums"]["issue_status"]
          store_item_id?: string | null
          title?: string
          type?: Database["public"]["Enums"]["issue_type"] | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "site_issues_machine_fk"
            columns: ["organization_id", "project_id", "machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["organization_id", "project_id", "id"]
          },
          {
            foreignKeyName: "site_issues_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "site_issues_store_item_fk"
            columns: ["organization_id", "project_id", "store_item_id"]
            isOneToOne: false
            referencedRelation: "store_items"
            referencedColumns: ["organization_id", "project_id", "id"]
          },
        ]
      }
      store_items: {
        Row: {
          category: string | null
          created_at: string
          created_by: string | null
          id: string
          name: string
          notes: string | null
          organization_id: string
          project_id: string
          specification: string | null
          status: Database["public"]["Enums"]["machine_status"]
          total_quantity: number
          unit: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          category?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          notes?: string | null
          organization_id: string
          project_id: string
          specification?: string | null
          status?: Database["public"]["Enums"]["machine_status"]
          total_quantity: number
          unit: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          category?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          notes?: string | null
          organization_id?: string
          project_id?: string
          specification?: string | null
          status?: Database["public"]["Enums"]["machine_status"]
          total_quantity?: number
          unit?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "store_items_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      store_usage: {
        Row: {
          entry_created_at: string | null
          tracking_values?: Json
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          organization_id: string
          project_id: string
          quantity: number | null
          record_date: string
          store_item_id: string
          team: string | null
          updated_at: string
          updated_by: string | null
          used: boolean
          work_area: string | null
        }
        Insert: {
          entry_created_at?: string | null
          tracking_values?: Json
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          organization_id: string
          project_id: string
          quantity?: number | null
          record_date: string
          store_item_id: string
          team?: string | null
          updated_at?: string
          updated_by?: string | null
          used: boolean
          work_area?: string | null
        }
        Update: {
          entry_created_at?: string | null
          tracking_values?: Json
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          organization_id?: string
          project_id?: string
          quantity?: number | null
          record_date?: string
          store_item_id?: string
          team?: string | null
          updated_at?: string
          updated_by?: string | null
          used?: boolean
          work_area?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "store_usage_item_fk"
            columns: ["organization_id", "project_id", "store_item_id"]
            isOneToOne: false
            referencedRelation: "store_items"
            referencedColumns: ["organization_id", "project_id", "id"]
          },
          {
            foreignKeyName: "store_usage_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      technical_attendance: {
        Row: {
          entry_created_at: string | null
          tracking_values?: Json
          created_at: string
          created_by: string | null
          employee_id: string
          id: string
          notes: string | null
          organization_id: string
          project_id: string
          record_date: string
          status: Database["public"]["Enums"]["attendance_status"]
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          entry_created_at?: string | null
          tracking_values?: Json
          created_at?: string
          created_by?: string | null
          employee_id: string
          id?: string
          notes?: string | null
          organization_id: string
          project_id: string
          record_date: string
          status: Database["public"]["Enums"]["attendance_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          entry_created_at?: string | null
          tracking_values?: Json
          created_at?: string
          created_by?: string | null
          employee_id?: string
          id?: string
          notes?: string | null
          organization_id?: string
          project_id?: string
          record_date?: string
          status?: Database["public"]["Enums"]["attendance_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "technical_attendance_employee_fk"
            columns: ["organization_id", "project_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "technical_employees"
            referencedColumns: ["organization_id", "project_id", "id"]
          },
          {
            foreignKeyName: "technical_attendance_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      technical_employees: {
        Row: {
          tracking_values?: Json
          created_at: string
          created_by: string | null
          employee_type: "technical" | "non_technical"
          designation: string
          employee_code: string | null
          id: string
          name: string
          organization_id: string
          project_id: string
          status: Database["public"]["Enums"]["active_status"]
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          tracking_values?: Json
          created_at?: string
          created_by?: string | null
          employee_type?: "technical" | "non_technical"
          designation: string
          employee_code?: string | null
          id?: string
          name: string
          organization_id: string
          project_id: string
          status?: Database["public"]["Enums"]["active_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          tracking_values?: Json
          created_at?: string
          created_by?: string | null
          employee_type?: "technical" | "non_technical"
          designation?: string
          employee_code?: string | null
          id?: string
          name?: string
          organization_id?: string
          project_id?: string
          status?: Database["public"]["Enums"]["active_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "technical_employees_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      work_activities: {
        Row: {
          created_at: string
          created_by: string | null
          default_unit: string | null
          id: string
          name: string
          organization_id: string
          project_id: string
          status: Database["public"]["Enums"]["active_status"]
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          default_unit?: string | null
          id?: string
          name: string
          organization_id: string
          project_id: string
          status?: Database["public"]["Enums"]["active_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          default_unit?: string | null
          id?: string
          name?: string
          organization_id?: string
          project_id?: string
          status?: Database["public"]["Enums"]["active_status"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "work_activities_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      work_logs: {
        Row: {
          entry_created_at: string | null
          tracking_values?: Json
          activity_id: string
          created_at: string
          created_by: string | null
          description: string
          id: string
          location: string | null
          notes: string | null
          organization_id: string
          project_id: string
          quantity: number | null
          record_date: string
          status: Database["public"]["Enums"]["work_status"]
          unit: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          entry_created_at?: string | null
          tracking_values?: Json
          activity_id: string
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          location?: string | null
          notes?: string | null
          organization_id: string
          project_id: string
          quantity?: number | null
          record_date: string
          status: Database["public"]["Enums"]["work_status"]
          unit?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          entry_created_at?: string | null
          tracking_values?: Json
          activity_id?: string
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          location?: string | null
          notes?: string | null
          organization_id?: string
          project_id?: string
          quantity?: number | null
          record_date?: string
          status?: Database["public"]["Enums"]["work_status"]
          unit?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "work_logs_activity_fk"
            columns: ["organization_id", "project_id", "activity_id"]
            isOneToOne: false
            referencedRelation: "work_activities"
            referencedColumns: ["organization_id", "project_id", "id"]
          },
          {
            foreignKeyName: "work_logs_project_fk"
            columns: ["organization_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: RegistrationFunctions & RazorpayTestFunctions & RazorpayLiveFunctions & {
      store_usage_items: { Args: { target_project_id: string }; Returns: {
        id: string; name: string; status: string; created_at: string;
      }[] };
      daily_usage_fleet: { Args: { target_project_id: string }; Returns: {
        id: string; name: string; status: string; meter_unit: string;
      }[] };
      mobile_recording_fleet: { Args: { target_project_id: string; target_metric: string }; Returns: {
        id: string; name: string; machine_type: string; status: string; meter_unit: string; configured: boolean;
      }[] };
      site_issue_assignees: { Args: { target_project_id: string }; Returns: { id: string; name: string }[] };
      attendance_employee_roster: { Args: { target_project_id: string }; Returns: {
        id: string; name: string; designation: string; employee_type: string; status: string;
      }[] };
      tracking_entry_clock: { Args: Record<PropertyKey, never>; Returns: string }
      reserve_site_delete_attempt: { Args: { target_project: string; actor: string }; Returns: string };
      site_deletion_step: { Args: { target_project: string; actor: string; proof: string; action: string; subscription_key?: string; provider_status?: string }; Returns: Json };
      begin_site_subscription_hold: { Args: {target_project:string;actor:string;action:string;facts:Json;expected_generation?:string}; Returns: SubscriptionHold };
      dispatch_site_subscription_hold: { Args: {target_project:string;operation:string}; Returns: boolean };
      fail_site_subscription_hold: { Args: {target_project:string;operation:string;rejected:boolean}; Returns: undefined };
      finish_site_subscription_hold: { Args: {target_project:string;operation:string;facts:Json;checked:string}; Returns: SubscriptionHold };
      due_site_subscription_holds: { Args: Record<never,never>; Returns: SubscriptionHold[] };
      authorize_site_lifecycle_worker: { Args: {token:string}; Returns: boolean };
      project_renewal_status: { Args: {target_project_id:string}; Returns: Json };
      reopen_completed_site: { Args: {target_project:string;actor:string}; Returns: Json };
      finish_site_completion: { Args: {target_project:string;actor:string;facts:Json;checked:string}; Returns: Database["public"]["Tables"]["project_completions"]["Row"][] };
      release_rejected_site_cancellation: { Args: {target_link:string;target_mode:string}; Returns: undefined };
      preview_tracking_deletion: {
        Args: {
          target_id: string
          target_kind: string
          target_project_id: string
        }
        Returns: Json
      }
      permanently_delete_tracking: {
        Args: {
          confirm_erase: boolean
          expected_signature: string
          target_id: string
          target_kind: string
          target_project_id: string
        }
        Returns: Json
      }
      save_tracking_metric: {
        Args: {
          expected_updated_at: string | null
          expected_workspace_updated_at: string | null
          save_mode: "create" | "edit"
          metric_description: string
          metric_id: string
          metric_name: string
          metric_parameters: Json
          metric_status?: Database["public"]["Enums"]["active_status"]
          sidebar_group: string
          target_project_id: string
        }
        Returns: Json
      }
      save_tracking_metric_with_role: {
        Args: {
          expected_updated_at: string | null
          expected_workspace_updated_at: string | null
          save_mode: "create" | "edit"
          metric_description: string
          metric_id: string
          metric_name: string
          metric_parameters: Json
          metric_role: "register" | "activity"
          metric_status?: Database["public"]["Enums"]["active_status"]
          sidebar_group: string
          target_project_id: string
        }
        Returns: Json
      }
      set_work_item_rate: { Args: { target_project_id: string; work_item_id: string;
        rate_unit: string; rate_amount: number }; Returns: Json }
      create_work_item_with_rate: { Args: {
        target_project_id: string; metric_id: string; metric_name: string; metric_description: string;
        metric_parameters: Json; sidebar_group: string; metric_status: Database["public"]["Enums"]["active_status"];
        save_mode: "create"; expected_updated_at: string | null; expected_workspace_updated_at: string | null;
        metric_role: "activity"; rate_unit: string; rate_amount: number;
      }; Returns: Json }
      save_work_item_with_rate: { Args: {
        target_project_id: string; metric_id: string; metric_name: string; metric_description: string;
        metric_parameters: Json; sidebar_group: string; metric_status: Database["public"]["Enums"]["active_status"];
        save_mode: "create" | "edit"; expected_updated_at: string | null; expected_workspace_updated_at: string | null;
        metric_role: "activity"; rate_unit: string; rate_amount: number;
      }; Returns: Json }
      billing_runtime_mode: { Args: Record<PropertyKey, never>; Returns: string };
      list_approved_employee_emails: {
        Args: { target_organization_id: string }
        Returns: { id: string; email: string }[]
      }
      accept_employee_invitation: {
        Args: { invitation_code: string }
        Returns: string
      }
      approve_employee_membership: {
        Args: { target_membership_id: string; target_project_ids: string[] }
        Returns: undefined
      }
      approve_employee_membership_with_access: {
        Args: { target_membership_id: string; target_project_ids: string[]; enabled: boolean }
        Returns: undefined
      }
      can_view_site_summaries: {
        Args: { target_project_id: string }
        Returns: boolean
      }
      set_employee_summary_access: {
        Args: { target_membership_id: string; enabled: boolean }
        Returns: undefined
      }
      create_employee_invitation: {
        Args: { target_email: string; target_organization_id: string }
        Returns: string
      }
      create_employee_invitation_with_access: {
        Args: { target_email: string; target_organization_id: string; enabled: boolean }
        Returns: string
      }
      deactivate_employee_membership: {
        Args: { target_membership_id: string }
        Returns: undefined
      }
      set_company_billing_site_request: {
        Args: { target_project_id: string; requested: boolean }
        Returns: undefined
      }
      project_billing_access_status: {
        Args: { target_project_id: string }
        Returns: string
      }
      apply_trusted_company_billing_event: {
        Args: {
          target_organization_id: string
          external_event_id: string
          external_payment_id: string | null
          event_type: string
          selected_project_ids: string[]
          captured_amount_paise: number
          captured_currency: string
          cycle_start: string | null
          cycle_end: string | null
          authorized_next_monthly_paise: number
        }
        Returns: string
      }
      create_organization_with_owner: {
        Args: { organization_name: string }
        Returns: string
      }
      ensure_my_profile: { Args: never; Returns: undefined }
      initialize_default_account_categories: {
        Args: { target_project_id: string }
        Returns: undefined
      }
      initialize_default_work_activities: {
        Args: { target_project_id: string }
        Returns: undefined
      }
      read_technical_attendance_day: {
        Args: { target_project_id: string; target_date: string; target_submission_id?: string }
        Returns: Json
      }
      clear_technical_attendance_day: {
        Args: {
          target_project_id: string
          target_date: string
          expected_revision: string
          target_submission_id: string
        }
        Returns: undefined
      }
      delete_technical_attendance_mark: {
        Args: { target_project_id: string; target_record_id: string }
        Returns: undefined
      }
      save_web_technical_attendance_day: {
        Args: {
          target_project_id: string
          target_date: string
          expected_revision: string
          target_submission_id: string
          attendance_entries: Json
        }
        Returns: undefined
      }
      save_mobile_technical_attendance_day: Database["public"]["Functions"]["save_web_technical_attendance_day"]
      save_technical_attendance_day: {
        Args: {
          attendance_entries: Json
          target_date: string
          target_project_id: string
        }
        Returns: undefined
      }
    }
    Enums: {
      account_entry_type: "expense" | "receipt"
      active_status: "active" | "inactive"
      assignment_status: "active" | "revoked"
      attendance_status: "present" | "absent"
      audit_action: "insert" | "update" | "delete"
      consumption_area: "foundation" | "structural" | "super_structural"
      custom_tracking_data_type: "number" | "text" | "yes_no" | "date"
      issue_severity: "low" | "medium" | "high" | "critical"
      issue_status: "open" | "in_progress" | "resolved"
      issue_type:
        | "machinery_breakdown"
        | "store_equipment_breakdown"
        | "safety"
        | "quality"
        | "material"
        | "site_condition"
        | "other"
      machine_status: "active" | "maintenance" | "inactive"
      machine_type: "excavator" | "concrete_mixer" | "tractor"
      material_kind: "steel" | "cement" | "coarse_aggregate" | "fine_aggregate"
      material_transaction_type: "received" | "consumed"
      membership_role: "super_admin" | "employee"
      membership_status: "pending" | "approved" | "rejected" | "inactive"
      payment_mode: "cash" | "upi" | "bank_transfer" | "cheque" | "other"
      project_status: "active" | "on_hold" | "completed"
      request_status: "pending" | "approved" | "rejected"
      work_status: "started" | "ongoing" | "completed"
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      account_entry_type: ["expense", "receipt"],
      active_status: ["active", "inactive"],
      assignment_status: ["active", "revoked"],
      attendance_status: ["present", "absent"],
      audit_action: ["insert", "update", "delete"],
      consumption_area: ["foundation", "structural", "super_structural"],
      custom_tracking_data_type: ["number", "text", "yes_no", "date"],
      issue_severity: ["low", "medium", "high", "critical"],
      issue_status: ["open", "in_progress", "resolved"],
      issue_type: [
        "machinery_breakdown",
        "store_equipment_breakdown",
        "safety",
        "quality",
        "material",
        "site_condition",
        "other",
      ],
      machine_status: ["active", "maintenance", "inactive"],
      machine_type: ["excavator", "concrete_mixer", "tractor"],
      material_kind: ["steel", "cement", "coarse_aggregate", "fine_aggregate"],
      material_transaction_type: ["received", "consumed"],
      membership_role: ["super_admin", "employee"],
      membership_status: ["pending", "approved", "rejected", "inactive"],
      payment_mode: ["cash", "upi", "bank_transfer", "cheque", "other"],
      project_status: ["active", "on_hold", "completed"],
      request_status: ["pending", "approved", "rejected"],
      work_status: ["started", "ongoing", "completed"],
    },
  },
} as const
