// Hand-maintained from supabase/migrations/20260919000100_initial_constat_schema.sql.
// Regenerate this file with the Supabase CLI after the migration is applied to
// an approved local/remote project; no CLI or remote project is used in Phase 1.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

type MembershipRole = "super_admin" | "employee";
type MembershipStatus = "pending" | "approved" | "rejected" | "inactive";
type AssignmentStatus = "active" | "revoked";
type RequestStatus = "pending" | "approved" | "rejected";
type ActiveStatus = "active" | "inactive";
type ProjectStatus = "active" | "on_hold" | "completed";
type MachineType = "excavator" | "concrete_mixer" | "tractor";
type MachineStatus = "active" | "maintenance" | "inactive";
type AttendanceStatus = "present" | "absent";
type MaterialKind =
  | "steel"
  | "cement"
  | "coarse_aggregate"
  | "fine_aggregate";
type MaterialTransactionType = "received" | "consumed";
type ConsumptionArea = "foundation" | "structural" | "super_structural";
type WorkStatus = "started" | "ongoing" | "completed";
type AccountEntryType = "expense" | "receipt";
type PaymentMode = "cash" | "upi" | "bank_transfer" | "cheque" | "other";
type IssueType =
  | "machinery_breakdown"
  | "store_equipment_breakdown"
  | "safety"
  | "quality"
  | "material"
  | "site_condition"
  | "other";
type IssueSeverity = "low" | "medium" | "high" | "critical";
type IssueStatus = "open" | "in_progress" | "resolved";
type CustomTrackingDataType = "number" | "text" | "yes_no" | "date";
type AuditAction = "insert" | "update" | "delete";

type AuditRow = {
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

type AuditInsert = {
  created_at?: string;
  updated_at?: string;
  created_by?: string | null;
  updated_by?: string | null;
};

type AuditUpdate = Partial<AuditInsert>;

type ProjectRow = {
  id: string;
  organization_id: string;
  project_id: string;
};

type ProjectInsert = {
  id?: string;
  organization_id: string;
  project_id: string;
};

type ForeignKey<
  Name extends string,
  Columns extends string[],
  ReferencedRelation extends string,
  ReferencedColumns extends string[],
  IsOneToOne extends boolean = false,
> = {
  foreignKeyName: Name;
  columns: Columns;
  isOneToOne: IsOneToOne;
  referencedRelation: ReferencedRelation;
  referencedColumns: ReferencedColumns;
};

type AuditRelationships<Table extends string> = [
  ForeignKey<`${Table}_created_by_fkey`, ["created_by"], "users", ["id"]>,
  ForeignKey<`${Table}_updated_by_fkey`, ["updated_by"], "users", ["id"]>,
];

type ProjectRelationships<Table extends string> = [
  ForeignKey<
    `${Table}_project_fk`,
    ["organization_id", "project_id"],
    "projects",
    ["organization_id", "id"]
  >,
  ...AuditRelationships<Table>,
];

type TableDefinition<Row, Insert, Update, Relationships = []> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: Relationships;
};

type ProfileRow = {
  id: string;
  full_name: string;
  username: string;
  created_at: string;
  updated_at: string;
};
type ProfileInsert = {
  id: string;
  full_name: string;
  username: string;
  created_at?: string;
  updated_at?: string;
};

type OrganizationRow = AuditRow & {
  id: string;
  name: string;
  status: ActiveStatus;
};
type OrganizationInsert = AuditInsert & {
  id?: string;
  name: string;
  status?: ActiveStatus;
};

type OrganizationMembershipRow = AuditRow & {
  id: string;
  organization_id: string;
  profile_id: string;
  role: MembershipRole;
  status: MembershipStatus;
  approved_at: string | null;
  approved_by: string | null;
};
type OrganizationMembershipInsert = AuditInsert & {
  id?: string;
  organization_id: string;
  profile_id: string;
  role: MembershipRole;
  status?: MembershipStatus;
  approved_at?: string | null;
  approved_by?: string | null;
};

type SiteProjectRow = AuditRow & {
  id: string;
  organization_id: string;
  name: string;
  site_name: string;
  location: string;
  description: string | null;
  start_date: string;
  status: ProjectStatus;
  next_account_number: number;
};
type SiteProjectInsert = AuditInsert & {
  id?: string;
  organization_id: string;
  name: string;
  site_name: string;
  location: string;
  description?: string | null;
  start_date: string;
  status?: ProjectStatus;
  next_account_number?: number;
};

type ProjectMembershipRow = AuditRow & {
  id: string;
  organization_id: string;
  project_id: string;
  profile_id: string;
  status: AssignmentStatus;
  granted_at: string;
  granted_by: string | null;
};
type ProjectMembershipInsert = AuditInsert & {
  id?: string;
  organization_id: string;
  project_id: string;
  profile_id: string;
  status?: AssignmentStatus;
  granted_at?: string;
  granted_by?: string | null;
};

type ProjectAccessRequestRow = AuditRow & {
  id: string;
  organization_id: string;
  project_id: string;
  requested_by: string;
  status: RequestStatus;
  optional_message: string;
  resolved_at: string | null;
  resolved_by: string | null;
};
type ProjectAccessRequestInsert = AuditInsert & {
  id?: string;
  organization_id: string;
  project_id: string;
  requested_by: string;
  status?: RequestStatus;
  optional_message?: string;
  resolved_at?: string | null;
  resolved_by?: string | null;
};

type MachineRowShape = AuditRow &
  ProjectRow & {
    name: string;
    type: MachineType;
    identification: string | null;
    status: MachineStatus;
  };
type MachineInsertShape = AuditInsert &
  ProjectInsert & {
    name: string;
    type: MachineType;
    identification?: string | null;
    status?: MachineStatus;
  };

type DieselLogRow = AuditRow &
  ProjectRow & {
    machine_id: string;
    record_date: string;
    litres: number;
    cost_per_litre: number;
    meter_reading: number;
    meter_photo: string;
    bill_photo: string | null;
    legacy_missing_bill: boolean;
    notes: string | null;
  };
type DieselLogInsert = AuditInsert &
  ProjectInsert & {
    machine_id: string;
    record_date: string;
    litres: number;
    cost_per_litre: number;
    meter_reading: number;
    meter_photo: string;
    bill_photo?: string | null;
    legacy_missing_bill?: boolean;
    notes?: string | null;
  };

type TechnicalEmployeeRow = AuditRow &
  ProjectRow & {
    name: string;
    designation: string;
    employee_code: string | null;
    status: ActiveStatus;
  };
type TechnicalEmployeeInsert = AuditInsert &
  ProjectInsert & {
    name: string;
    designation: string;
    employee_code?: string | null;
    status?: ActiveStatus;
  };

type TechnicalAttendanceRow = AuditRow &
  ProjectRow & {
    employee_id: string;
    record_date: string;
    status: AttendanceStatus;
    notes: string | null;
  };
type TechnicalAttendanceInsert = AuditInsert &
  ProjectInsert & {
    employee_id: string;
    record_date: string;
    status: AttendanceStatus;
    notes?: string | null;
  };

type LabourAttendanceRow = AuditRow &
  ProjectRow & {
    record_date: string;
    labour_count: number;
    notes: string | null;
  };
type LabourAttendanceInsert = AuditInsert &
  ProjectInsert & {
    record_date: string;
    labour_count: number;
    notes?: string | null;
  };

type MaterialTransactionRow = AuditRow &
  ProjectRow & {
    material: MaterialKind;
    transaction_type: MaterialTransactionType;
    quantity: number;
    record_date: string;
    supplier: string | null;
    reference: string | null;
    vehicle: string | null;
    consumption_area: ConsumptionArea | null;
    legacy_area_missing: boolean;
    notes: string | null;
  };
type MaterialTransactionInsert = AuditInsert &
  ProjectInsert & {
    material: MaterialKind;
    transaction_type: MaterialTransactionType;
    quantity: number;
    record_date: string;
    supplier?: string | null;
    reference?: string | null;
    vehicle?: string | null;
    consumption_area?: ConsumptionArea | null;
    legacy_area_missing?: boolean;
    notes?: string | null;
  };

type StoreItemRow = AuditRow &
  ProjectRow & {
    name: string;
    category: string | null;
    specification: string | null;
    total_quantity: number;
    unit: string;
    status: ActiveStatus;
    notes: string | null;
  };
type StoreItemInsert = AuditInsert &
  ProjectInsert & {
    name: string;
    category?: string | null;
    specification?: string | null;
    total_quantity: number;
    unit: string;
    status?: ActiveStatus;
    notes?: string | null;
  };

type StoreUsageRow = AuditRow &
  ProjectRow & {
    store_item_id: string;
    record_date: string;
    used: boolean;
    quantity: number | null;
    team: string | null;
    work_area: string | null;
    notes: string | null;
  };
type StoreUsageInsert = AuditInsert &
  ProjectInsert & {
    store_item_id: string;
    record_date: string;
    used: boolean;
    quantity?: number | null;
    team?: string | null;
    work_area?: string | null;
    notes?: string | null;
  };

type WorkActivityRow = AuditRow &
  ProjectRow & {
    name: string;
    default_unit: string | null;
    status: ActiveStatus;
  };
type WorkActivityInsert = AuditInsert &
  ProjectInsert & {
    name: string;
    default_unit?: string | null;
    status?: ActiveStatus;
  };

type WorkLogRow = AuditRow &
  ProjectRow & {
    activity_id: string;
    record_date: string;
    location: string | null;
    quantity: number | null;
    unit: string | null;
    description: string;
    status: WorkStatus;
    notes: string | null;
  };
type WorkLogInsert = AuditInsert &
  ProjectInsert & {
    activity_id: string;
    record_date: string;
    location?: string | null;
    quantity?: number | null;
    unit?: string | null;
    description: string;
    status: WorkStatus;
    notes?: string | null;
  };

type AccountCategoryRow = AuditRow &
  ProjectRow & {
    name: string;
    status: ActiveStatus;
  };
type AccountCategoryInsert = AuditInsert &
  ProjectInsert & {
    name: string;
    status?: ActiveStatus;
  };

type AccountEntryRow = AuditRow &
  ProjectRow & {
    entry_number: string;
    record_date: string;
    entry_type: AccountEntryType;
    category_id: string;
    description: string;
    amount: number;
    payment_mode: PaymentMode;
    party: string;
    reference: string | null;
    photo: string | null;
    notes: string | null;
  };
type AccountEntryInsert = AuditInsert &
  ProjectInsert & {
    entry_number?: string;
    record_date: string;
    entry_type: AccountEntryType;
    category_id: string;
    description: string;
    amount: number;
    payment_mode: PaymentMode;
    party: string;
    reference?: string | null;
    photo?: string | null;
    notes?: string | null;
  };

type SiteIssueRow = AuditRow &
  ProjectRow & {
    record_date: string;
    recorded_time: string | null;
    type: IssueType;
    title: string;
    description: string;
    severity: IssueSeverity;
    status: IssueStatus;
    machine_id: string | null;
    store_item_id: string | null;
    location: string | null;
    reported_by_name: string | null;
    photo: string | null;
    resolution_notes: string | null;
    resolved_date: string | null;
  };
type SiteIssueInsert = AuditInsert &
  ProjectInsert & {
    record_date: string;
    recorded_time?: string | null;
    type: IssueType;
    title: string;
    description: string;
    severity: IssueSeverity;
    status: IssueStatus;
    machine_id?: string | null;
    store_item_id?: string | null;
    location?: string | null;
    reported_by_name?: string | null;
    photo?: string | null;
    resolution_notes?: string | null;
    resolved_date?: string | null;
  };

type ConcreteConsumptionRow = AuditRow &
  ProjectRow & {
    record_date: string;
    quantity: number;
    consumption_area: ConsumptionArea;
    grade: string | null;
    pour_location: string | null;
    notes: string | null;
  };
type ConcreteConsumptionInsert = AuditInsert &
  ProjectInsert & {
    record_date: string;
    quantity: number;
    consumption_area: ConsumptionArea;
    grade?: string | null;
    pour_location?: string | null;
    notes?: string | null;
  };

type CustomTrackingDefinitionRow = AuditRow &
  ProjectRow & {
    name: string;
    description: string | null;
    data_type: CustomTrackingDataType;
    unit: string | null;
    show_on_dashboard: boolean;
    status: ActiveStatus;
    has_recorded_history: boolean;
  };
type CustomTrackingDefinitionInsert = AuditInsert &
  ProjectInsert & {
    name: string;
    description?: string | null;
    data_type: CustomTrackingDataType;
    unit?: string | null;
    show_on_dashboard?: boolean;
    status?: ActiveStatus;
    has_recorded_history?: boolean;
  };

type CustomTrackingEntryRow = AuditRow &
  ProjectRow & {
    definition_id: string;
    record_date: string;
    number_value: number | null;
    text_value: string | null;
    boolean_value: boolean | null;
    date_value: string | null;
  };
type CustomTrackingEntryInsert = AuditInsert &
  ProjectInsert & {
    definition_id: string;
    record_date: string;
    number_value?: number | null;
    text_value?: string | null;
    boolean_value?: boolean | null;
    date_value?: string | null;
  };

type AuditEventRow = {
  id: string;
  organization_id: string | null;
  project_id: string | null;
  table_name: string;
  record_id: string;
  action: AuditAction;
  actor_id: string | null;
  changed_fields: string[];
  before_data: Json | null;
  after_data: Json | null;
  transaction_id: number;
  occurred_at: string;
};

type AuditEventInsert = {
  id?: string;
  organization_id?: string | null;
  project_id?: string | null;
  table_name: string;
  record_id: string;
  action: AuditAction;
  actor_id?: string | null;
  changed_fields?: string[];
  before_data?: Json | null;
  after_data?: Json | null;
  transaction_id?: number;
  occurred_at?: string;
};

type UpdateFor<Row> = Partial<Omit<Row, keyof AuditRow>> & AuditUpdate;

export type Database = {
  public: {
    Tables: {
      profiles: TableDefinition<
        ProfileRow,
        ProfileInsert,
        Partial<ProfileInsert>,
        [ForeignKey<"profiles_id_fkey", ["id"], "users", ["id"], true>]
      >;
      organizations: TableDefinition<
        OrganizationRow,
        OrganizationInsert,
        UpdateFor<OrganizationRow>,
        AuditRelationships<"organizations">
      >;
      organization_memberships: TableDefinition<
        OrganizationMembershipRow,
        OrganizationMembershipInsert,
        UpdateFor<OrganizationMembershipRow>,
        [
          ForeignKey<
            "organization_memberships_organization_id_fkey",
            ["organization_id"],
            "organizations",
            ["id"]
          >,
          ForeignKey<
            "organization_memberships_profile_id_fkey",
            ["profile_id"],
            "profiles",
            ["id"]
          >,
          ForeignKey<
            "organization_memberships_approved_by_fkey",
            ["approved_by"],
            "users",
            ["id"]
          >,
          ...AuditRelationships<"organization_memberships">,
        ]
      >;
      projects: TableDefinition<
        SiteProjectRow,
        SiteProjectInsert,
        UpdateFor<SiteProjectRow>,
        [
          ForeignKey<
            "projects_organization_id_fkey",
            ["organization_id"],
            "organizations",
            ["id"]
          >,
          ...AuditRelationships<"projects">,
        ]
      >;
      project_memberships: TableDefinition<
        ProjectMembershipRow,
        ProjectMembershipInsert,
        UpdateFor<ProjectMembershipRow>,
        [
          ForeignKey<
            "project_memberships_project_fk",
            ["organization_id", "project_id"],
            "projects",
            ["organization_id", "id"]
          >,
          ForeignKey<
            "project_memberships_organization_membership_fk",
            ["organization_id", "profile_id"],
            "organization_memberships",
            ["organization_id", "profile_id"]
          >,
          ForeignKey<
            "project_memberships_profile_id_fkey",
            ["profile_id"],
            "profiles",
            ["id"]
          >,
          ForeignKey<
            "project_memberships_granted_by_fkey",
            ["granted_by"],
            "users",
            ["id"]
          >,
          ...AuditRelationships<"project_memberships">,
        ]
      >;
      project_access_requests: TableDefinition<
        ProjectAccessRequestRow,
        ProjectAccessRequestInsert,
        UpdateFor<ProjectAccessRequestRow>,
        [
          ForeignKey<
            "project_access_requests_project_fk",
            ["organization_id", "project_id"],
            "projects",
            ["organization_id", "id"]
          >,
          ForeignKey<
            "project_access_requests_organization_membership_fk",
            ["organization_id", "requested_by"],
            "organization_memberships",
            ["organization_id", "profile_id"]
          >,
          ForeignKey<
            "project_access_requests_requested_by_fkey",
            ["requested_by"],
            "profiles",
            ["id"]
          >,
          ForeignKey<
            "project_access_requests_resolved_by_fkey",
            ["resolved_by"],
            "users",
            ["id"]
          >,
          ...AuditRelationships<"project_access_requests">,
        ]
      >;
      machines: TableDefinition<
        MachineRowShape,
        MachineInsertShape,
        UpdateFor<MachineRowShape>,
        ProjectRelationships<"machines">
      >;
      diesel_logs: TableDefinition<
        DieselLogRow,
        DieselLogInsert,
        UpdateFor<DieselLogRow>,
        [
          ...ProjectRelationships<"diesel_logs">,
          ForeignKey<
            "diesel_logs_machine_fk",
            ["organization_id", "project_id", "machine_id"],
            "machines",
            ["organization_id", "project_id", "id"]
          >,
        ]
      >;
      technical_employees: TableDefinition<
        TechnicalEmployeeRow,
        TechnicalEmployeeInsert,
        UpdateFor<TechnicalEmployeeRow>,
        ProjectRelationships<"technical_employees">
      >;
      technical_attendance: TableDefinition<
        TechnicalAttendanceRow,
        TechnicalAttendanceInsert,
        UpdateFor<TechnicalAttendanceRow>,
        [
          ...ProjectRelationships<"technical_attendance">,
          ForeignKey<
            "technical_attendance_employee_fk",
            ["organization_id", "project_id", "employee_id"],
            "technical_employees",
            ["organization_id", "project_id", "id"]
          >,
        ]
      >;
      labour_attendance: TableDefinition<
        LabourAttendanceRow,
        LabourAttendanceInsert,
        UpdateFor<LabourAttendanceRow>,
        ProjectRelationships<"labour_attendance">
      >;
      material_transactions: TableDefinition<
        MaterialTransactionRow,
        MaterialTransactionInsert,
        UpdateFor<MaterialTransactionRow>,
        ProjectRelationships<"material_transactions">
      >;
      store_items: TableDefinition<
        StoreItemRow,
        StoreItemInsert,
        UpdateFor<StoreItemRow>,
        ProjectRelationships<"store_items">
      >;
      store_usage: TableDefinition<
        StoreUsageRow,
        StoreUsageInsert,
        UpdateFor<StoreUsageRow>,
        [
          ...ProjectRelationships<"store_usage">,
          ForeignKey<
            "store_usage_item_fk",
            ["organization_id", "project_id", "store_item_id"],
            "store_items",
            ["organization_id", "project_id", "id"]
          >,
        ]
      >;
      work_activities: TableDefinition<
        WorkActivityRow,
        WorkActivityInsert,
        UpdateFor<WorkActivityRow>,
        ProjectRelationships<"work_activities">
      >;
      work_logs: TableDefinition<
        WorkLogRow,
        WorkLogInsert,
        UpdateFor<WorkLogRow>,
        [
          ...ProjectRelationships<"work_logs">,
          ForeignKey<
            "work_logs_activity_fk",
            ["organization_id", "project_id", "activity_id"],
            "work_activities",
            ["organization_id", "project_id", "id"]
          >,
        ]
      >;
      account_categories: TableDefinition<
        AccountCategoryRow,
        AccountCategoryInsert,
        UpdateFor<AccountCategoryRow>,
        ProjectRelationships<"account_categories">
      >;
      account_entries: TableDefinition<
        AccountEntryRow,
        AccountEntryInsert,
        UpdateFor<AccountEntryRow>,
        [
          ...ProjectRelationships<"account_entries">,
          ForeignKey<
            "account_entries_category_fk",
            ["organization_id", "project_id", "category_id"],
            "account_categories",
            ["organization_id", "project_id", "id"]
          >,
        ]
      >;
      site_issues: TableDefinition<
        SiteIssueRow,
        SiteIssueInsert,
        UpdateFor<SiteIssueRow>,
        [
          ...ProjectRelationships<"site_issues">,
          ForeignKey<
            "site_issues_machine_fk",
            ["organization_id", "project_id", "machine_id"],
            "machines",
            ["organization_id", "project_id", "id"]
          >,
          ForeignKey<
            "site_issues_store_item_fk",
            ["organization_id", "project_id", "store_item_id"],
            "store_items",
            ["organization_id", "project_id", "id"]
          >,
        ]
      >;
      concrete_consumption: TableDefinition<
        ConcreteConsumptionRow,
        ConcreteConsumptionInsert,
        UpdateFor<ConcreteConsumptionRow>,
        ProjectRelationships<"concrete_consumption">
      >;
      custom_tracking_definitions: TableDefinition<
        CustomTrackingDefinitionRow,
        CustomTrackingDefinitionInsert,
        UpdateFor<CustomTrackingDefinitionRow>,
        ProjectRelationships<"custom_tracking_definitions">
      >;
      custom_tracking_entries: TableDefinition<
        CustomTrackingEntryRow,
        CustomTrackingEntryInsert,
        UpdateFor<CustomTrackingEntryRow>,
        [
          ...ProjectRelationships<"custom_tracking_entries">,
          ForeignKey<
            "custom_tracking_entries_definition_fk",
            ["organization_id", "project_id", "definition_id"],
            "custom_tracking_definitions",
            ["organization_id", "project_id", "id"]
          >,
        ]
      >;
      audit_events: TableDefinition<
        AuditEventRow,
        AuditEventInsert,
        Partial<AuditEventInsert>,
        [
          ForeignKey<
            "audit_events_organization_id_fkey",
            ["organization_id"],
            "organizations",
            ["id"]
          >,
          ForeignKey<
            "audit_events_project_fk",
            ["organization_id", "project_id"],
            "projects",
            ["organization_id", "id"]
          >,
        ]
      >;
    };
    Views: { [_ in never]: never };
    Functions: { [_ in never]: never };
    Enums: {
      membership_role: MembershipRole;
      membership_status: MembershipStatus;
      assignment_status: AssignmentStatus;
      request_status: RequestStatus;
      active_status: ActiveStatus;
      project_status: ProjectStatus;
      machine_type: MachineType;
      machine_status: MachineStatus;
      attendance_status: AttendanceStatus;
      material_kind: MaterialKind;
      material_transaction_type: MaterialTransactionType;
      consumption_area: ConsumptionArea;
      work_status: WorkStatus;
      account_entry_type: AccountEntryType;
      payment_mode: PaymentMode;
      issue_type: IssueType;
      issue_severity: IssueSeverity;
      issue_status: IssueStatus;
      custom_tracking_data_type: CustomTrackingDataType;
      audit_action: AuditAction;
    };
    CompositeTypes: { [_ in never]: never };
  };
};

export type Tables<
  TableName extends keyof Database["public"]["Tables"],
> = Database["public"]["Tables"][TableName]["Row"];

export type TablesInsert<
  TableName extends keyof Database["public"]["Tables"],
> = Database["public"]["Tables"][TableName]["Insert"];

export type TablesUpdate<
  TableName extends keyof Database["public"]["Tables"],
> = Database["public"]["Tables"][TableName]["Update"];

export type Enums<EnumName extends keyof Database["public"]["Enums"]> =
  Database["public"]["Enums"][EnumName];
