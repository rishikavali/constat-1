import type { LabourZones } from "../../shared/labour-zones";
export type Site = {
  id: string;
  name: string;
  companyName?: string;
  role?: "Super Admin" | "Co-admin" | "Employee";
  canViewWorkValues?: boolean;
  accessVersion?: string;
  canViewStoresInventory?: boolean;
  canCreateRecords?: boolean;
  earliestRecordingDay?: string | null;
  earliestDay: string | null;
  readOnly: boolean;
};

export type SiteAccess = { site: Site; today: string };

export type Workspace = {
  profile: { id: string; name: string; email: string };
  today: string;
  sites: Site[];
  initialActivity?: { siteId: string; day: string; activity: DailyActivity };
};

export type Startup = Pick<Workspace, "profile" | "today"> & {
  site: Site | null;
  activity?: DailyActivity;
  sites?: Site[];
};

export type Field = {
  id: string;
  name: string;
  dataType: "text" | "number" | "yes_no" | "date" | "dropdown";
  unit: string;
  required: boolean;
  choices?: { id: string; label: string }[];
  sourceMetricId?: string;
  options?: { id: string; label: string; detail?: string }[];
  valueLabel?: string;
  multiline?: boolean;
  locked?: boolean;
  showIf?: { id: string; value: string };
};

export type Definition = { version: number; fields: Field[] };

export type Metric = {
  id: string;
  name: string;
  inventory?: boolean;
  screen: "attendance" | "reference" | "records" | "later" | MachineryRegister;
  definition: Definition;
  earlierDefinitions: Definition[];
};

export type MetricGroup = { id: string; name: string; metrics: Metric[] };
export type ReferenceItem = { id: string; label: string; active: boolean };
export type RegisterColumn = {
  key: string; label: string; width: number; primary?: boolean; numeric?: boolean; singleLine?: boolean; status?: boolean;
};
export type RegisterRow = {
  id: string; title: string; cells: Record<string, string>; note?: string;
};
export type ReferenceRegister = {
  managementPath?: string;
  sections: {
    id: string; heading?: string; columns: RegisterColumn[];
    records: (RegisterRow & { addedOn?: string; savedFields?: { id: string; label: string; value: string; numeric?: boolean }[] })[];
  }[];
};

export type MachineryRegister = "machinery-usage" | "diesel";
export type MachineChoice = { id: string; name: string; type: string; meterUnit: string };
export type MachineryRecord = {
  id: string;
  name: string;
  date: string;
  recordedName?: string;
  type: string;
  quantity: number | null;
  unit: string;
  amount?: number | null;
  opening?: string;
  closing?: string;
  status?: string;
};
export type MachineryDay = {
  label: string;
  canAdd: boolean;
  notice?: string;
  records: MachineryRecord[];
  next?: string;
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
  usageInput?: "meter" | "direct" | "none";
  machines: MachineChoice[];
  values: Record<string, string>;
  canEdit: boolean;
  notice?: string;
  savedUnit?: string;
  photoSlots?: { id: MachineryPhotoSlot; label: string; required: boolean }[];
  attachments?: Attachment[];
  previousClosing?: PreviousClosing;
  record?: MachineryRecord;
  details: { field: Field; value: string }[];
};
export type MachinerySave = { id: string; revision: string | null; version: number; values: Record<string, string>; attachments?: AttachmentDraft[] };
export type PreviousClosing = { date: string; closing: number; closingText?: string; unit: string } | null;

export type MaterialMovement = "Received" | "Consumed";
export type HistoryRange = { from: string; to: string };
export type EntryLink = { id?: string; date?: string; metric: string; editing: boolean; saved?: boolean; afterSave?: string; movement?: MaterialMovement };
export type RecordRow = RegisterRow & { metric: string; date: string; detail?: string; value?: string };
export type RecordsDay = {
  label: string;
  description?: string;
  records: RecordRow[];
  next?: string;
  columns: RegisterColumn[];
  serial?: boolean;
  materialMovements?: boolean;
  canAdd: boolean;
  notice?: string;
  workItems?: { id: string; label: string; detail?: string }[];
};
export type DieselPhotoSlot = "photo" | "billPhoto";
export type MachineryPhotoSlot = DieselPhotoSlot | import("../../shared/machinery-meter-photos").MeterPhotoSlot;
export type Attachment = { id: string; caption: string; mime: "image/jpeg" | "application/pdf"; slot?: MachineryPhotoSlot };
export type JournalEntry = {
  id: string; date: string; works: string; remarks: string; photoCount: number;
  photo?: Attachment;
};
export type JournalPage = { entries: JournalEntry[]; before?: string };
export type QuickRecordChoices = {
  actions: { id: string; label: string }[];
  materials: { id: string; label: string }[];
};
export type AttachmentDraft = Attachment & { base64?: string };
export type EntryForm = {
  id: string; date: string; revision: string | null; label: string;
  canEdit: boolean; allowDateChange: boolean; minimumDay: string | null; notice?: string;
  definition: Definition;
  values: Record<string, string>;
  details: { field: Field; value: string }[];
  attachments: Attachment[];
  attachmentMode?: "bill" | "photos";
  labourZones?: LabourZones | null;
  individualValue?: { rate: number; value: number; unit: string };
  stock?: { unit: string; available: number };
};
export type EntrySave = MachinerySave & { attachments?: AttachmentDraft[]; labourZones?: LabourZones };

export type DailyActivity = {
  workforce?: {
    attendance?: { present: number; absent: number } | null;
    labour?: number | null;
    attendanceWritable: boolean;
  };
  work?: { id: string; itemId?: string; label: string; quantity: number; unit: string }[];
  workWritable?: boolean;
  machinery?: {
    label?: string;
    recorded: boolean;
    writable?: boolean;
    rows: { id: string; name: string; type: string; quantity: number; unit: string }[];
  };
  diary?: Omit<JournalEntry, "date"> | null;
  diaryWritable?: boolean;
  recordingLinks?: { id: string; label: string }[];
  quickActions?: QuickRecordChoices["actions"];
};

export type AttendanceStatus = "present" | "absent";
export type Mark = { status: AttendanceStatus; notes: string; values: Record<string, string> };
export type AttendanceInput = Mark & { employeeId: string };

export type AttendanceSave = { revision: string; submissionId: string; entries: AttendanceInput[] };
export type AttendanceDay = {
  date: string;
  revision: string;
  submissionApplied: boolean;
  label: string;
  canEdit: boolean;
  notice?: string;
  configured?: boolean;
  rows: {
    employeeId: string;
    name: string;
    designation: string;
    category: string;
    saved: Mark | null;
    recordId?: string;
    definition: Definition;
  }[];
  configuredRecords: { id: string; name: string; definition: Definition; values: Record<string, string> }[];
};
