"use client";

import { DateInput } from "./date-input";
import { useEffect, useId, useRef, useState } from "react";
import { useRegisterNavigation } from "./register-navigation";
import { Camera, Plus } from "lucide-react";
import { toast } from "sonner";
import { businessDay } from "@/lib/entry-edit-window";
import { isEmbeddedBillPdf, isPrivateBillPdf, prepareExpenseBill } from "@/lib/expense-bill";
import { displayDate, money } from "@/lib/format";
import { dailyExpensesScope, expensesInPeriod } from "@/lib/expense-register";
import { newId } from "@/lib/id";
import { accountSchema, validateNewExpenseBill, type AccountEntry } from "@/lib/operations-models";
import { canWrite } from "@/lib/permissions";
import { viewableRecordCount } from "@/lib/record-list-state";
import { daySchema } from "@/lib/schema-fields";
import { removePrivateMedia, uploadRecordMedia } from "@/lib/supabase/media";
import { UnconfirmedExpenseSave } from "@/lib/supabase/operations";
import { AttachmentViewer, RecordAttachment } from "./record-attachment";
import { ExpensePdfBill } from "./expense-pdf-bill";
import { RecordViewActions } from "./record-view-actions";
import { useEntryWindow } from "./entry-edit-window";
import { relationName } from "./operation-config";
import { RegisterHeader, RegisterToolbar } from "./overview-header";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { useStore } from "./store";
import { RecordDefinitionBoundary, TrackingRecordValues, useLegacyHistory } from "./tracking-display";
import { Button, Field, Modal, ModalDismiss, SearchInput, Table } from "./ui";

const pdfBill = (path: string) => isPrivateBillPdf(path) || isEmbeddedBillPdf(path);

export function DailyExpensesPage({ projectId, companyId }: { projectId: string; companyId: string }) {
  const { db, role, readOnly, deleteOperationalRecord } = useStore();
  const legacyOnly = useLegacyHistory();
  const { from, to, outsideBoundary, minimumDate } = useReportingPeriod();
  const { search, setSearch, detailId, openDetail, closeDetail, scope } = useRegisterNavigation(projectId, "expense");
  const [editing, setEditing] = useState<AccountEntry | "new" | null>(null);
  const [bill, setBill] = useState("");
  const writable = !readOnly && canWrite(role, "accounts");
  const canAdd = writable && !legacyOnly;
  const allExpenses = expensesInPeriod(db.accounts, projectId);
  const view = allExpenses.find(entry => entry.id === detailId && (!minimumDate || entry.date >= minimumDate));
  const showPdf = view && pdfBill(view.photo);
  const filters = `${from}:${to}:${search}`;
  const periodExpenses = outsideBoundary ? [] : expensesInPeriod(allExpenses, projectId, from, to);
  const term = search.trim().toLowerCase();
  const rows = periodExpenses.filter(entry => !term || [
    entry.description, entry.entryNumber, entry.date, displayDate(entry.date), String(entry.amount), money(entry.amount),
    entry.party, entry.reference, entry.notes, entry.paymentMode,
    entry.categoryId ? relationName(db, "categoryId", entry.categoryId) : "",
  ].some(value => value?.toLowerCase().includes(term)));
  const total = rows.reduce((sum, expense) => sum + expense.amount, 0);
  const add = <Button onClick={() => setEditing("new")}><Plus size={16} />Record expense</Button>;
  return <div className="daily-expenses-page">
    <RegisterHeader title="Daily Expenses" description={dailyExpensesScope} />
    <RegisterToolbar search={<SearchInput value={search} onChange={setSearch} placeholder="Search expenses…" />}
      action={canAdd ? add : undefined} />
    {outsideBoundary && <p className="error-message">This period is before this site’s reporting start date.</p>}
    {detailId && !view && <p className="info-note" role="status">
      This expense is unavailable. <button className="text-link" type="button" onClick={closeDetail}>Dismiss</button>
    </p>}
    <Table
      key={filters}
      className="daily-expenses-table work-value-table"
      rows={rows}
      rowView={{ label: entry => `View expense ${entry.entryNumber}`, open: entry => openDetail(entry.id) }}
      showAdditionalFields={false}
      action={canAdd ? add : undefined}
      recordList={{ totalCount: viewableRecordCount(allExpenses, minimumDate), periodCount: periodExpenses.length,
        history: { scope, filters }, onClear: () => setSearch(""), onChangePeriod: openReportingPeriodSelector }}
      columns={[
        { title: "Sl. No.", className: "work-serial", render: (_row, index) => index + 1 },
        { title: "Date", render: entry => displayDate(entry.date) },
        { title: "Description", render: entry => entry.description },
        { title: "Amount (₹)", className: "work-numeric", render: entry => <strong>{money(entry.amount)}</strong> },
        { title: "Bill", render: entry => entry.photo ?
          <button type="button" className="work-item-open" onClick={() => pdfBill(entry.photo) ? openDetail(entry.id) : setBill(entry.photo)}>Open bill</button> : "—" },
      ]}
      tableFooter={<tfoot><tr>
        <th scope="row" colSpan={3}>Total expenses</th>
        <td className="work-numeric">{money(total)}</td>
        <td />
      </tr></tfoot>}
    />
    {editing && <ExpenseEntryForm
      key={editing === "new" ? "new" : editing.id} companyId={companyId} projectId={projectId}
      record={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    {view && <RecordDefinitionBoundary record={view}><Modal open title={`Expense · ${displayDate(view.date)}`} description={null}
      className={showPdf ? "expense-pdf-dialog" : undefined} onClose={closeDetail}>
      <div className={showPdf ? "expense-pdf-layout" : undefined}>
      <dl className="details">
        <div className="expense-description"><dt>Description</dt><dd>{view.description}</dd></div>
        <div><dt>Date</dt><dd>{displayDate(view.date)}</dd></div>
        <div><dt>Amount</dt><dd>{money(view.amount)}</dd></div>
        <div><dt>Entry number</dt><dd>{view.entryNumber}</dd></div>
        {view.categoryId && <div><dt>Category</dt><dd>{relationName(db, "categoryId", view.categoryId)}</dd></div>}
        {view.paymentMode && <div><dt>Payment mode</dt><dd>{view.paymentMode}</dd></div>}
        {view.party && <div><dt>Paid to</dt><dd>{view.party}</dd></div>}
        {view.reference && <div><dt>Reference number</dt><dd>{view.reference}</dd></div>}
        {view.notes && <div><dt>Notes</dt><dd>{view.notes}</dd></div>}
        <TrackingRecordValues record={view} details />
      </dl>
      {showPdf ? <ExpensePdfBill path={view.photo} /> : view.photo && <RecordAttachment path={view.photo} title="Expense bill" />}
      </div>
      <RecordViewActions record={view} onClose={closeDetail} deleteTitle={`Delete expense ${view.entryNumber}?`}
        onEdit={writable ? () => { setEditing(view); closeDetail(); } : undefined}
        onDelete={writable ? () => deleteOperationalRecord("accounts", view.id) : undefined} />
    </Modal></RecordDefinitionBoundary>}
    {bill && <AttachmentViewer path={bill} title="Expense bill" onClose={() => setBill("")} />}
  </div>;
}

function ExpenseEntryForm({ record, projectId, companyId, onClose }: {
  record?: AccountEntry; projectId: string; companyId: string; onClose: () => void;
}) {
  const { mode, supabase, saveOperationalRecord } = useStore();
  const entryWindow = useEntryWindow(record);
  const [id] = useState(() => record?.id ?? newId());
  const [initial] = useState(() => ({
    date: record?.date ?? businessDay(),
    amount: record ? String(record.amount) : "",
    description: record?.description ?? "",
    photo: record?.photo ?? "",
  }));
  const [date, setDate] = useState(initial.date);
  const [amount, setAmount] = useState(initial.amount);
  const [description, setDescription] = useState(initial.description);
  const [photo, setPhoto] = useState(initial.photo);
  const changed = date !== initial.date || amount !== initial.amount || description !== initial.description || photo !== initial.photo;
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const uploadErrorId = useId();
  const [saveError, setSaveError] = useState("");
  const [pendingEntry, setPendingEntry] = useState<AccountEntry>();
  const mounted = useRef(false);
  const uploadingNow = useRef(false);
  const savingNow = useRef(false);
  const stagedPhoto = useRef("");
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (stagedPhoto.current && !savingNow.current) void removePrivateMedia(supabase, [stagedPhoto.current]);
    };
  }, [supabase]);

  const amountNumber = Number(amount);
  const ready = daySchema.safeParse(date).success && amountNumber > 0 && amountNumber <= 1e9
    && Boolean(description.trim()) && (!!record || !!photo)
    && !entryWindow.locked && !entryWindow.isDateLocked(date);

  const draft = (photoValue: string) => {
    const stamp = new Date().toISOString();
    return { ...record, id, projectId, date, type: "Expense" as const,
      entryNumber: record?.entryNumber ?? "AUTO", amount: amountNumber, description, photo: photoValue,
      createdAt: record?.createdAt ?? stamp, updatedAt: stamp };
  };

  async function attach(file?: File) {
    if (!file || pendingEntry || uploadingNow.current || savingNow.current) return;
    uploadingNow.current = true;
    setUploading(true);
    setUploadError("");
    try {
      const prepared = await prepareExpenseBill(file).catch((error: unknown) => {
        if (mounted.current) setUploadError(error instanceof Error ? error.message : "Choose a valid photo or PDF.");
        return "";
      });
      if (!prepared || !mounted.current) return;
      if (mode !== "supabase") {
        setPhoto(prepared);
        return;
      }
      const { record: uploaded } = await uploadRecordMedia(supabase, "accounts", { id, projectId, photo: prepared }, companyId);
      if (!mounted.current) {
        await removePrivateMedia(supabase, [uploaded.photo]);
        return;
      }
      const prior = stagedPhoto.current;
      stagedPhoto.current = uploaded.photo;
      setPhoto(uploaded.photo);
      if (prior) void removePrivateMedia(supabase, [prior]);
    } catch {
      if (mounted.current) setUploadError("Could not upload the bill. Choose the file again to retry.");
    } finally {
      uploadingNow.current = false;
      if (mounted.current) setUploading(false);
    }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || uploadingNow.current || savingNow.current) return;
    savingNow.current = true;
    setSaving(true);
    setSaveError("");
    let entry: AccountEntry | undefined;
    let submittedBill = "";
    try {
      entryWindow.check(date);
      entry = pendingEntry ?? accountSchema.parse(draft(photo));
      validateNewExpenseBill(entry, record?.type);
      const newExpense = !record && mode === "supabase" ? (pendingEntry ? "retry" : "submit") : undefined;
      if (newExpense) {
        // A submitted bill may now belong to a committed expense, even if the reply is lost.
        submittedBill = stagedPhoto.current;
        stagedPhoto.current = "";
      }
      await saveOperationalRecord("accounts", entry, newExpense);
      stagedPhoto.current = "";
      toast.success(record ? "Expense updated." : "Expense saved.");
      if (mounted.current) onClose();
    } catch (error) {
      if (error instanceof UnconfirmedExpenseSave) {
        if (mounted.current) setPendingEntry(entry);
      } else if (submittedBill) {
        stagedPhoto.current = submittedBill;
      }
      if (mounted.current) setSaveError(error instanceof Error ? error.message : "Could not save this expense.");
      else if (stagedPhoto.current) void removePrivateMedia(supabase, [stagedPhoto.current]);
    } finally {
      savingNow.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  return <Modal open title={record ? "Edit expense" : "Record expense"} className="daily-expense-modal"
    onBeforeClose={() => !savingNow.current && !uploadingNow.current} hasUnsavedChanges={changed} onClose={onClose}>
    <form className="record-form daily-expense-form" onSubmit={save}>
      {entryWindow.messageForDate(date) && <p className="hint" role="status">{entryWindow.messageForDate(date)}</p>}
      <fieldset className="form-fields entry-window-fields" disabled={entryWindow.locked || saving || !!pendingEntry}>
        <Field label="Date" required literalLabel>
          <DateInput value={date} required {...entryWindow.dateProps} onChange={setDate} />
        </Field>
        <Field label="Amount (₹)" required literalLabel>
          <input type="number" inputMode="decimal" step="any" min="0" max="1000000000" required
            value={amount} placeholder="Enter amount" onChange={event => setAmount(event.target.value)} />
        </Field>
        <Field label="Description" required literalLabel className="daily-expense-wide">
          <input type="text" value={description} required maxLength={200} onChange={event => setDescription(event.target.value)} />
        </Field>
        <Field label="Bill photo or PDF" required={!record || !!record.photo} literalLabel className="daily-expense-wide">
          <span className="daily-expense-upload">
            <Camera aria-hidden="true" size={17} />
            <span>{uploading ? "Uploading bill…" : photo ? "Replace bill" : "Take a photo or upload a bill"}</span>
            <input aria-label="Bill photo or PDF" type="file" accept="image/*,application/pdf,.pdf" disabled={uploading}
              aria-invalid={!!uploadError || undefined} aria-describedby={uploadError ? uploadErrorId : undefined}
              onChange={event => { void attach(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
          </span>
          {photo && !uploading && <small className="hint" role="status">Bill ready</small>}
          {uploadError && <small id={uploadErrorId} className="field-error" role="alert">{uploadError}</small>}
        </Field>
      </fieldset>
      {saveError && <p className="error-message" role="alert">{saveError}</p>}
      <div className="form-actions">
        <ModalDismiss><Button type="button" variant="secondary" disabled={saving || uploading}>Cancel</Button></ModalDismiss>
        <Button type="submit" disabled={!ready || saving || uploading}>{saving ? "Saving…" : "Save expense"}</Button>
      </div>
    </form>
  </Modal>;
}
