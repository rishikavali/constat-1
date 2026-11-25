export type Site = {
  id: string;
  name: string;
  earliestDay: string | null;
  readOnly: boolean;
};

export type Workspace = {
  profile: { id: string; name: string; email: string };
  today: string;
  sites: Site[];
};

export type Field = {
  id: string;
  name: string;
  dataType: "text" | "number" | "yes_no" | "date" | "dropdown";
  unit: string;
  required: boolean;
  choices?: { id: string; label: string }[];
  sourceMetricId?: string;
};

export type Definition = { version: number; fields: Field[] };

export type Metric = {
  id: string;
  name: string;
  screen: "attendance" | "reference" | "later" | MachineryRegister;
  definition: Definition;
  earlierDefinitions: Definition[];
};

export type MetricGroup = { id: string; name: string; metrics: Metric[] };
export type ReferenceItem = { id: string; label: string; active: boolean };

export type MachineryRegister = "machinery-usage" | "diesel";
export type MachineChoice = { id: string; name: string; type: string; meterUnit: string };
export type MachineryRecord = {
  id: string;
  name: string;
  recordedName?: string;
  type: string;
  quantity: number | null;
  unit: string;
  amount?: number | null;
  status?: string;
};
export type MachineryDay = {
  label: string;
  canAdd: boolean;
  notice?: string;
  records: MachineryRecord[];
};
export type MachineryForm = {
  id: string;
  date: string;
  revision: string | null;
  definition: Definition;
  allowDateChange: boolean;
  minimumDay: string | null;
  machineField: boolean;
  legacyDiesel?: boolean;
  machines: MachineChoice[];
  values: Record<string, string>;
  canEdit: boolean;
  notice?: string;
  savedUnit?: string;
  record?: MachineryRecord;
  details: { field: Field; value: string }[];
};
export type MachinerySave = { id: string; revision: string | null; version: number; values: Record<string, string> };
export type PreviousClosing = { date: string; closing: number; unit: string } | null;

export type DailyActivity = {
  workforce?: {
    attendance?: { present: number; absent: number } | null;
    labour?: number | null;
    attendanceWritable: boolean;
  };
  work?: { id: string; label: string; quantity: number; unit: string }[];
  machinery?: {
    recorded: boolean;
    rows: { id: string; name: string; type: string; quantity: number; unit: string }[];
  };
  diary?: { works: string; remarks: string; photoCount: number } | null;
};

export type AttendanceStatus = "present" | "absent";
export type Mark = { status: AttendanceStatus; notes: string; values: Record<string, string> };
export type AttendanceInput = Mark & { employeeId: string };

export type AttendanceDay = {
  date: string;
  label: string;
  canEdit: boolean;
  notice?: string;
  rows: {
    employeeId: string;
    name: string;
    designation: string;
    category: string;
    saved: Mark | null;
    definition: Definition;
  }[];
  configuredRecords: { id: string; name: string; definition: Definition; values: Record<string, string> }[];
};
