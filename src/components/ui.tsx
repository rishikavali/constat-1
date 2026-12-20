"use client";
import * as Dialog from "@radix-ui/react-dialog";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { X, ChevronLeft, ChevronRight, Search, FolderOpen, Building2, ClipboardList, Database, FileChartColumn, LayoutDashboard, Layers3, Package, SlidersHorizontal, Truck, UserRound, Users, Wallet } from "lucide-react";
import { Children, Fragment, cloneElement, createContext, isValidElement, useContext, useEffect, useId, useRef, useState } from "react";
import type { RefObject } from "react";
import { flushSync } from "react-dom";
import { clsx } from "clsx";
import { useTrackingDisplay, trackingFieldLabel, defaultRecordSupports, TrackingRecordValues, registerDisplayLabel, renameTrackingText } from "./tracking-display";
import { defaultExtraParameters } from "@/lib/default-tracking";
import { EmptyIllustration, type EmptyIllustrationKind } from "./empty-illustration";
import { interactionEase, useReducedMotion } from "./interaction-motion";
import { recordListEmptyKind, type RecordListState } from "@/lib/record-list-state";
import { registerPage, rememberRegisterPage } from "./register-navigation";
import { DateInput } from "./date-input";
import { SmartSelect } from "./smart-select";

gsap.registerPlugin(useGSAP);
const ExternalDialogContext = createContext<null | (() => () => void)>(null);
export const useExternalDialogHandoff = () => useContext(ExternalDialogContext);

function useVisibleDialogViewport(open: boolean) {
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!open || !viewport) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const content = contentRef.current;
        if (!content) return;
        content.style.setProperty("--dialog-visible-center-x", `${viewport.offsetLeft + viewport.width / 2}px`);
        content.style.setProperty("--dialog-visible-center-y", `${viewport.offsetTop + viewport.height / 2}px`);
        content.style.setProperty("--dialog-visible-width", `${viewport.width}px`);
        content.style.setProperty("--dialog-visible-height", `${viewport.height}px`);
        content.style.setProperty("--dialog-visible-bottom", `${viewport.offsetTop + viewport.height}px`);

        const focused = document.activeElement;
        if (!(focused instanceof HTMLElement) || !content.contains(focused) ||
          !focused.matches("input, select, textarea, [contenteditable]")) return;
        let scrollRegion = focused.parentElement;
        while (scrollRegion && scrollRegion !== content) {
          if (scrollRegion.scrollHeight > scrollRegion.clientHeight && /auto|scroll/.test(getComputedStyle(scrollRegion).overflowY)) break;
          scrollRegion = scrollRegion.parentElement;
        }
        if (!scrollRegion) return;
        const field = focused.getBoundingClientRect();
        const bounds = scrollRegion.getBoundingClientRect();
        const actions = content.querySelector<HTMLElement>(".record-form > .form-actions, .attendance-footer");
        const sticky = actions && getComputedStyle(actions).position === "sticky" ? actions.getBoundingClientRect() : undefined;
        const error = focused.closest(".field")?.querySelector(".field-error")?.getBoundingClientRect();
        const visibleBottom = Math.min(bounds.bottom, sticky?.top ?? bounds.bottom) - 12;
        const fieldBottom = Math.max(field.bottom, error?.bottom ?? field.bottom);
        if (fieldBottom > visibleBottom) scrollRegion.scrollTop += fieldBottom - visibleBottom;
        else if (field.top < bounds.top + 12) scrollRegion.scrollTop += field.top - bounds.top - 12;
      });
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
    };
  }, [open]);
  return contentRef;
}

function useDialogMotion(
  open: boolean,
  onClose: () => void,
  contentRef: React.RefObject<HTMLDivElement | null>,
  overlayRef: React.RefObject<HTMLDivElement | null>,
) {
  const reduced = useReducedMotion();
  const closing = useRef(false);
  const { contextSafe } = useGSAP(() => {
    if (!open || !contentRef.current || !overlayRef.current) return;
    closing.current = false;
    gsap.set(overlayRef.current, { opacity: 1 });
    gsap.fromTo(contentRef.current, { opacity: reduced ? 1 : 0, y: reduced ? 0 : 8, scale: reduced ? 1 : 0.985 }, {
      opacity: 1, y: 0, scale: 1, duration: reduced ? 0 : 0.2,
      ease: interactionEase, overwrite: "auto",
    });
  }, { dependencies: [open, reduced], scope: contentRef });

  return () => contextSafe(() => {
    if (closing.current || !open) return;
    closing.current = true;
    if (!contentRef.current || !overlayRef.current || reduced) {
      onClose();
      return;
    }
    gsap.killTweensOf([contentRef.current, overlayRef.current]);
    gsap.to(contentRef.current, { opacity: 0, y: 5, scale: 0.99, duration: 0.14, ease: "power1.in", overwrite: "auto", onComplete: onClose });
  })();
}
export function IconTile({ children, small = false }: { children: React.ReactNode; small?: boolean }) {
  return <span className={clsx("icon-tile", small && "icon-tile-small")} aria-hidden="true">{children}</span>;
}

function headingIcon(title: string) {
  const name = title.toLowerCase();
  const iconProps = { size: 18, strokeWidth: 1.7 };
  if (name === "site overview") return <LayoutDashboard {...iconProps} />;
  if (name === "my sites") return <Building2 {...iconProps} />;
  if (name === "reports") return <FileChartColumn {...iconProps} />;
  if (name.includes("daily work") || name.includes("activity") || name.includes("attendance")) return <ClipboardList {...iconProps} />;
  if (/employee|workforce|labour|user/.test(name)) return <Users {...iconProps} />;
  if (/material|cement|steel|inventory|stock|store/.test(name)) return <Package {...iconProps} />;
  if (/machin|diesel/.test(name)) return <Truck {...iconProps} />;
  if (/metric|tracking/.test(name)) return <SlidersHorizontal {...iconProps} />;
  if (/account|expense|payment|purchase/.test(name)) return <Wallet {...iconProps} />;
  if (name.includes("profile")) return <UserRound {...iconProps} />;
  if (name.includes("data")) return <Database {...iconProps} />;
  return <Layers3 {...iconProps} />;
}

export function Button({
  className,
  variant = "primary",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
}) {
  const display=useTrackingDisplay();
  return (
    <button className={clsx("btn", `btn-${variant}`, className)} {...props}>{Children.map(props.children,child=>typeof child==="string"?renameTrackingText(display,child):child)}</button>
  );
}
export function ModalDismiss({ children }: { children: React.ReactElement }) {
  return <Dialog.Close asChild>{children}</Dialog.Close>;
}
export function Modal({
  open,
  onClose,
  onBeforeClose,
  hasUnsavedChanges,
  title,
  description,
  className,
  initialFocusRef,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onBeforeClose?: () => boolean;
  hasUnsavedChanges?: boolean;
  title: string;
  description?: string | null;
  className?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  children: React.ReactNode;
}) {
  const display=useTrackingDisplay();
  const displayTitle=renameTrackingText(display,title);
  const [externalOpen, setExternalOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const contentRef = useVisibleDialogViewport(open && !externalOpen);
  const overlayRef = useRef<HTMLDivElement>(null);
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(() =>
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement
      ? document.activeElement : null,
  );
  const animatedClose = useDialogMotion(open && !externalOpen, onClose, contentRef, overlayRef);
  const requestClose = () => {
    if (onBeforeClose?.() === false) return;
    const incompleteDate = hasUnsavedChanges !== undefined && contentRef.current?.querySelector("[data-unparsed-date]");
    if (hasUnsavedChanges || incompleteDate) setConfirmDiscard(true);
    else animatedClose();
  };
  function handoff() {
    // Unmount Radix's focus/pointer/aria lock before Razorpay mounts its own
    // dialog. The Modal owner stays mounted and can restore it on dismissal.
    flushSync(() => setExternalOpen(true));
    return () => setExternalOpen(false);
  }
  return (
    <ExternalDialogContext.Provider value={handoff}>
    <Dialog.Root open={open && !externalOpen} onOpenChange={(v) => !v && !externalOpen && requestClose()}>
      <Dialog.Portal>
        <Dialog.Overlay ref={overlayRef} className="overlay" />
        <Dialog.Content ref={contentRef} className={clsx("modal", hasUnsavedChanges !== undefined && "record-entry-modal", className)} {...(description === null ? { "aria-describedby": undefined } : {})} onOpenAutoFocus={(event) => {
          if (document.activeElement instanceof HTMLElement && !contentRef.current?.contains(document.activeElement)) {
            setReturnFocus(document.activeElement);
          }
          if (initialFocusRef?.current) {
            event.preventDefault();
            initialFocusRef.current.focus();
            initialFocusRef.current.scrollIntoView({ block: "nearest" });
          }
        }} onCloseAutoFocus={(event) => {
          if (!returnFocus?.isConnected) return;
          event.preventDefault();
          queueMicrotask(() => { if (returnFocus.isConnected) returnFocus.focus({ preventScroll: true }); });
        }} onEscapeKeyDown={(event) => {
          if (document.querySelector(".smart-select-menu, .metric-add-field-menu[data-state='open']")) event.preventDefault();
        }}>
          <div className="modal-heading">
            <div>
              <Dialog.Title>{displayTitle}</Dialog.Title>
              {description !== null && <Dialog.Description>
                {description ??
                  "Enter the details below. Required fields are marked with an asterisk."}
              </Dialog.Description>}
            </div>
            <Dialog.Close className="icon-button" aria-label="Close">
              <X size={20} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
    {confirmDiscard && <UnsavedChangesPrompt
      open={open}
      onStay={() => setConfirmDiscard(false)}
      onDiscard={() => {
        setConfirmDiscard(false);
        animatedClose();
      }}
    />}
    </ExternalDialogContext.Provider>
  );
}
export function Confirm({
  open,
  onClose,
  onConfirm,
  title,
  description,
  details,
  busy = false,
  confirmLabel = "Confirm",
  busyLabel = "Deleting…",
  variant = "danger",
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  details?: React.ReactNode;
  busy?: boolean;
  confirmLabel?: string;
  busyLabel?: string;
  variant?: "primary" | "danger";
}) {
  const contentRef = useVisibleDialogViewport(open);
  const overlayRef = useRef<HTMLDivElement>(null);
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(() =>
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement
      ? document.activeElement : null,
  );
  const requestClose = useDialogMotion(open, onClose, contentRef, overlayRef);
  return (
    <AlertDialog.Root open={open} onOpenChange={(v) => !v && requestClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay ref={overlayRef} className="overlay" />
        <AlertDialog.Content ref={contentRef} className="modal confirm" onOpenAutoFocus={() => {
          if (document.activeElement instanceof HTMLElement && !contentRef.current?.contains(document.activeElement)) {
            setReturnFocus(document.activeElement);
          }
        }} onCloseAutoFocus={(event) => {
          if (!returnFocus?.isConnected) return;
          event.preventDefault();
          queueMicrotask(() => { if (returnFocus.isConnected) returnFocus.focus(); });
        }}>
          <AlertDialog.Title>{title}</AlertDialog.Title>
          <AlertDialog.Description>{description}</AlertDialog.Description>
          {details}
          <div className="form-actions">
            <AlertDialog.Cancel asChild>
              <Button variant="secondary" disabled={busy}>
                Cancel
              </Button>
            </AlertDialog.Cancel>
            <Button variant={variant} onClick={onConfirm} disabled={busy}>
              {busy ? busyLabel : confirmLabel}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

export function UnsavedChangesPrompt({
  open, onStay, onDiscard, onSave, switching = false, busy = false,
}: {
  open: boolean;
  onStay: () => void;
  onDiscard: () => void;
  onSave?: () => void;
  switching?: boolean;
  busy?: boolean;
}) {
  const contentRef = useVisibleDialogViewport(open);
  const overlayRef = useRef<HTMLDivElement>(null);
  const requestClose = useDialogMotion(open, onStay, contentRef, overlayRef);
  const returnFocus = useRef<HTMLElement | null>(null);
  return <AlertDialog.Root open={open} onOpenChange={value => !value && !busy && requestClose()}>
    <AlertDialog.Portal>
      <AlertDialog.Overlay ref={overlayRef} className="overlay unsaved-prompt-overlay" />
      <AlertDialog.Content ref={contentRef} className="modal confirm unsaved-prompt-content" onOpenAutoFocus={() => {
        if (document.activeElement instanceof HTMLElement && !contentRef.current?.contains(document.activeElement)) {
          returnFocus.current = document.activeElement;
        }
      }} onCloseAutoFocus={event => {
        if (!returnFocus.current?.isConnected) return;
        event.preventDefault();
        const target = returnFocus.current;
        queueMicrotask(() => { if (target.isConnected) target.focus(); });
      }}>
        <AlertDialog.Title>Unsaved changes</AlertDialog.Title>
        <AlertDialog.Description>
          {switching ? "Save or discard your changes before switching sites." : "Discard the changes you made in this form?"}
        </AlertDialog.Description>
        <div className="form-actions unsaved-prompt-actions">
          <AlertDialog.Cancel asChild><Button type="button" variant="secondary" disabled={busy}>
            {switching ? "Stay here" : "Keep editing"}
          </Button></AlertDialog.Cancel>
          <Button type="button" variant="secondary" disabled={busy} onClick={onDiscard}>
            {switching ? "Discard and switch" : "Discard changes"}
          </Button>
          {onSave && <Button type="button" disabled={busy} onClick={onSave}>
            {busy ? "Saving…" : "Save and switch"}
          </Button>}
        </div>
      </AlertDialog.Content>
    </AlertDialog.Portal>
  </AlertDialog.Root>;
}
export function PageHeading({
  title,
  description,
  headingId,
  action,
  titleLabel,
  hideIcon = false,
}: {
  title: string;
  description?: string;
  headingId?: string;
  action?: React.ReactNode;
  titleLabel?: React.ReactNode;
  hideIcon?: boolean;
}) {
  const display=useTrackingDisplay();
  const headingTitle = display?.overridden ? display.config.name : title;
  const heading = <h1 id={headingId}>{registerDisplayLabel(display?.config.id, headingTitle)}</h1>;
  const subtitle = display?.overridden ? display.config.description || description : description;
  return (
    <div className={`page-heading${hideIcon ? " page-heading-no-icon" : ""}`}>
      <div className="page-heading-main">
        <IconTile>{headingIcon(title)}</IconTile>
        <div className="page-heading-copy">
          {titleLabel ? <div className="page-heading-title">
            {heading}
            {titleLabel}
          </div> : heading}
          {subtitle && <p>{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}
export function Badge({ children, className }: { children: React.ReactNode; className?: string }) {
  const status = String(children);
  return (
    <span
      className={clsx("badge", {
        "badge-green": [
          "Active",
          "Present",
          "Received",
          "Resolved",
          "Completed",
          "Payment Successful",
        ].includes(status),
        "badge-amber": [
          "Maintenance",
          "On Hold",
          "In Progress",
          "High",
          "Pending Payment",
        ].includes(status),
        "badge-red": ["Absent", "Inactive", "Critical"].includes(status),
      }, className)}
    >
      <span aria-hidden="true" />
      {children}
    </span>
  );
}
export function Stat({
  label,
  value,
  detail,
  icon,
}: {
  label: string;
  value: React.ReactNode;
  detail?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="stat">
      <div className="stat-label">
        {label}
        {icon && <IconTile small>{icon}</IconTile>}
      </div>
      <strong>{value}</strong>
      {detail && <small>{detail}</small>}
    </div>
  );
}
export function Empty({
  title,
  description,
  action,
  illustration,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  illustration?: EmptyIllustrationKind;
}) {
  return (
    <div className={`empty ${illustration ? "empty-with-illustration" : ""}`}>
      {illustration ? <EmptyIllustration kind={illustration} /> : <FolderOpen size={28} />}
      <h3>{title}</h3>
      <p>{description ?? (action ? "Add your first record to get started." : "Nothing to show here yet.")}</p>
      {action}
    </div>
  );
}
export function SearchInput({
  value,
  onChange,
  placeholder = "Search records…",
  ariaLabel,
  type = "text",
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  type?: "text" | "search";
}) {
  const display=useTrackingDisplay();
  const displayedPlaceholder=renameTrackingText(display,placeholder);
  return (
    <div className="search-input">
      <Search size={16} />
      <input
        type={type}
        aria-label={ariaLabel ?? displayedPlaceholder}
        placeholder={displayedPlaceholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
type TableColumnRole = "serial" | "date" | "actions" | "data";

export function Table<T extends { id: string }>({
  rows,
  columns,
  className,
  empty = "No records yet.",
  emptyDescription,
  action,
  illustration,
  pageSize = 15,
  recordList,
  showAdditionalFields = true,
  register = false,
  recordNoun = "record",
  rowView,
  tableFooter,
}: {
  rows: T[];
  columns: { id?: string; title: string; className?: string; role?: TableColumnRole; render: (row: T, index: number) => React.ReactNode }[];
  className?: string;
  empty?: string;
  emptyDescription?: string;
  action?: React.ReactNode;
  illustration?: EmptyIllustrationKind;
  pageSize?: number;
  recordList?: RecordListState;
  showAdditionalFields?: boolean;
  register?: boolean;
  recordNoun?: string;
  rowView?: { label: (row: T) => string; open: (row: T) => void };
  tableFooter?: React.ReactNode;
}) {
  const history = recordList?.history;
  const scope = history?.scope;
  const filters = history?.filters;
  const [page, setPage] = useState(() => history ? registerPage(history.scope, history.filters) : 0);
  const selectPage = (index: number) => {
    setPage(index);
    if (history) rememberRegisterPage(history.scope, history.filters, index);
  };
  useEffect(() => {
    if (scope === undefined || filters === undefined) return;
    const restore = () => setPage(registerPage(scope, filters));
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [scope, filters]);
  const recordRegister = register || Boolean(recordList);
  const display=useTrackingDisplay();
  const displayedColumns: typeof columns = showAdditionalFields && display && defaultExtraParameters(display.config).length && rows.some(row=>defaultRecordSupports(display,row as unknown as Record<string,unknown>))
    ? [...columns.filter(c=>c.title!=="Actions"),{id:"tracking-values",title:"Additional fields",className:undefined,role:"data" as const,render:(row:T)=><TrackingRecordValues record={row as unknown as {trackingValues?:Record<string,string>}}/>},...columns.filter(c=>c.title==="Actions")]
    : columns;
  const declaredColumns = displayedColumns.map(column => ({
    ...column,
    role: column.role ?? (column.title === "Sl. No." ? "serial" : column.title === "Date" ? "date" :
      ["Actions", "View", ""].includes(column.title) ? "actions" : "data"),
  }));
  const tableColumns = recordRegister && !declaredColumns.some(column => column.role === "serial")
    ? [{ id: "record-serial", title: "Sl. No.", className: "work-serial", role: "serial" as const,
      render: (_row: T, index: number) => index + 1 }, ...declaredColumns]
    : declaredColumns;
  const count = Math.ceil(rows.length / pageSize);
  const current = Math.min(page, Math.max(0, count - 1));
  const emptyKind = recordList ? recordListEmptyKind(rows.length, recordList) : null;
  const recordEmpty = emptyKind === "matching"
    ? { title: "No matching records", description: "Clear the search or filters to see records.", action: <Button variant="secondary" onClick={recordList!.onClear}>Clear search and filters</Button> }
    : emptyKind === "period"
      ? { title: "No records in this period", description: "Choose another reporting period to see records.", action: <Button variant="secondary" onClick={recordList!.onChangePeriod}>Change period</Button> }
      : emptyKind === "entries"
        ? { title: "No entries yet.", description: "Records will appear here when they are added.", action }
        : null;
  const emptyMessage = recordList?.emptyMessage ?? recordEmpty;
  const footer = <div className="pagination">
    <span>{count > 1 || !recordRegister ? `${current * pageSize + 1}–${Math.min(rows.length, (current + 1) * pageSize)} of ` : ""}{rows.length} {recordNoun}{rows.length === 1 ? "" : "s"}</span>
    {(!recordRegister || count > 1) && <div>
      <Button variant="secondary" aria-label="Previous page" disabled={current === 0} onClick={() => selectPage(current - 1)}><ChevronLeft size={16} /></Button>
      <span>Page {current + 1} of {count}</span>
      <Button variant="secondary" aria-label="Next page" disabled={current + 1 >= count} onClick={() => selectPage(current + 1)}><ChevronRight size={16} /></Button>
    </div>}
  </div>;
  if (!rows.length)
    return (
      <div className={clsx("panel", recordRegister && "record-table-frame", className)}>
        <Empty title={emptyMessage?.title ?? empty} description={emptyMessage?.description ?? emptyDescription}
          action={recordEmpty?.action ?? action} illustration={emptyKind && emptyKind !== "entries" ? undefined : illustration} />
        {recordRegister && footer}
      </div>
    );
  return (
    <div className={clsx("panel table-panel", recordRegister && "record-table-frame", className)}>
      <div className="table-scroll" tabIndex={recordRegister ? 0 : undefined}
        role={recordRegister ? "region" : undefined} aria-label={recordRegister ? "Records table" : undefined}>
        <table className="workspace-table">
          <thead>
            <tr>
              {tableColumns.map((c) => (
                <th key={c.id ?? c.title} scope="col" data-table-column={c.role === "data" ? undefined : c.role}
                  className={clsx(c.className, c.title === "Actions" && "table-action-column")}>{trackingFieldLabel(display,c.title)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(current * pageSize, current * pageSize + pageSize).map((row, index) => (
              <tr key={row.id} className={rowView && "workspace-record-row"}>
                {tableColumns.map((c, columnIndex) => (
                  <td key={c.id ?? c.title} data-table-column={c.role === "data" ? undefined : c.role} className={clsx(c.className, c.title === "Actions" && "table-action-column")}>
                    {columnIndex === 0 && rowView && <RecordRowTrigger label={rowView.label(row)} onOpen={() => rowView.open(row)} />}
                    {c.render(row, current * pageSize + index)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {tableFooter}
        </table>
      </div>
      {footer}
    </div>
  );
}
export function RecordRowTrigger({ label, onOpen }: { label: string; onOpen: () => void }) {
  return <button type="button" className="workspace-record-trigger" aria-label={label} onClick={onOpen} />;
}
/** Associates the visible message with the control, including wrapped date and select inputs. */
function describeFieldError(children: React.ReactNode, labelId: string, errorId?: string): React.ReactNode {
  return Children.map(children, child => {
    if (!isValidElement<React.AriaAttributes & { children?: React.ReactNode }>(child)) return child;
    if (child.type === Fragment)
      return cloneElement(child, {}, describeFieldError(child.props.children, labelId, errorId));
    if (!errorId || (child.type !== "input" && child.type !== "textarea" && child.type !== "select" &&
      child.type !== DateInput && child.type !== SmartSelect)) return child;
    const { "aria-label": label, "aria-labelledby": labelledBy, "aria-describedby": describedBy } = child.props;
    return cloneElement(child, {
      "aria-invalid": true,
      "aria-labelledby": labelledBy ?? (label ? undefined : labelId),
      "aria-describedby": [describedBy, errorId].filter(Boolean).join(" "),
    });
  });
}

export function focusInvalidField(form: HTMLFormElement) {
  requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]:enabled')?.focus());
}

export function Field({
  label,
  required,
  error,
  children,
  literalLabel = false,
  className,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: React.ReactNode;
  literalLabel?: boolean;
  className?: string;
}) {
  const display=useTrackingDisplay();
  const [nativeError, setNativeError] = useState("");
  const displayedError = error || nativeError;
  const labelId = useId();
  const errorId = `${labelId}-error`;
  return (
    <label className={clsx("field", className)} onInvalid={event => {
      if (!event.currentTarget.closest(".record-entry-modal")) return;
      const control = event.target;
      if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement || control instanceof HTMLTextAreaElement)
        setNativeError(control.validationMessage);
    }} onChange={() => { if (nativeError) setNativeError(""); }}>
      <span id={labelId}>
        {literalLabel ? label : trackingFieldLabel(display,label)}
        {required && <b> *</b>}
      </span>
      {describeFieldError(children, labelId, displayedError ? errorId : undefined)}
      {displayedError && (
        <small id={errorId} className="field-error" role="alert">
          {displayedError}
        </small>
      )}
    </label>
  );
}
