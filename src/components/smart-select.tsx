"use client";

import { Check, ChevronDown, Search } from "lucide-react";
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type SelectHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";

type Choice = { value: string; label: string; disabled: boolean };
type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  searchable?: boolean;
  displayValue?: string;
  fitContentMenu?: boolean;
};

/** Keeps a real select for form validation and existing change handlers. */
export const SmartSelect = forwardRef<HTMLSelectElement, SelectProps>(function SmartSelect(
  { children, className, searchable, displayValue, fitContentMenu, onChange, onKeyDown, onPointerDown, ...props },
  forwardedRef,
) {
  const selectRef = useRef<HTMLSelectElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState<React.CSSProperties>({});
  const [portalRoot, setPortalRoot] = useState<HTMLElement | null>(null);

  const filtered = choices.filter((choice) => choice.label.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const hasSearch = searchable ?? choices.length > 7;
  const label = props["aria-label"] ?? selectRef.current?.labels?.[0]?.querySelector("span")?.textContent?.trim()
    ?? selectRef.current?.labels?.[0]?.firstChild?.textContent?.trim() ?? "Options";

  const placeMenu = useCallback((options: Choice[] = choices) => {
    const select = selectRef.current;
    if (!select) return;
    const rect = select.getBoundingClientRect();
    const dialog = select.closest<HTMLElement>("[role='dialog']");
    const root = dialog ?? document.body;
    const bounds = dialog?.getBoundingClientRect() ?? { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    let contentWidth = 190;
    if (fitContentMenu && options.length) {
      const style = getComputedStyle(select);
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");
      if (context) {
        context.font = `650 ${style.fontSize} ${style.fontFamily}`;
        contentWidth = Math.max(...options.map((option) => context.measureText(option.label).width)) + 70;
      }
    }
    const width = Math.min(Math.max(rect.width, contentWidth), bounds.right - bounds.left - 16);
    const maxHeight = Math.min(290, bounds.bottom - bounds.top - 20);
    const below = bounds.bottom - rect.bottom;
    const above = rect.top - bounds.top;
    const showAbove = below < Math.min(190, maxHeight) && above > below;
    const left = Math.max(bounds.left + 8, Math.min(rect.left, bounds.right - width - 8));
    const top = showAbove ? rect.top - Math.min(maxHeight, above - 8) - 5 : rect.bottom + 5;
    setPortalRoot(root);
    setPosition({
      position: dialog ? "absolute" : "fixed",
      left: dialog ? left - bounds.left + dialog.scrollLeft : left,
      top: dialog ? top - bounds.top + dialog.scrollTop : top,
      width,
      maxHeight: showAbove ? Math.max(90, above - 8) : Math.max(90, Math.min(maxHeight, below - 10)),
    });
  }, [choices, fitContentMenu]);

  function openMenu() {
    if (props.disabled) return;
    const select = selectRef.current;
    if (!select) return;
    const nextChoices = Array.from(select.options).map((option) => ({
      value: option.value,
      label: option.label,
      disabled: option.disabled,
    }));
    setChoices(nextChoices);
    setQuery("");
    setActive(Math.max(0, nextChoices.findIndex((option) => option.value === select.value)));
    placeMenu(nextChoices);
    setOpen(true);
  }

  function closeMenu(restoreFocus = false) {
    setOpen(false);
    if (restoreFocus) requestAnimationFrame(() => selectRef.current?.focus());
  }

  function choose(value: string) {
    const select = selectRef.current;
    if (!select) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    setter?.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
    closeMenu(true);
  }

  useEffect(() => {
    if (!open) return;
    const focusFrame = requestAnimationFrame(() => (hasSearch ? searchRef.current : listRef.current)?.focus());
    const handlePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !selectRef.current?.contains(target)) closeMenu();
    };
    const handleFocus = (event: FocusEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && target !== selectRef.current) closeMenu();
    };
    const update = () => placeMenu();
    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    };
    document.addEventListener("pointerdown", handlePointer, true);
    document.addEventListener("focusin", handleFocus, true);
    document.addEventListener("keydown", handleEscape, true);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      cancelAnimationFrame(focusFrame);
      document.removeEventListener("pointerdown", handlePointer, true);
      document.removeEventListener("focusin", handleFocus, true);
      document.removeEventListener("keydown", handleEscape, true);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, hasSearch, placeMenu]);

  function move(event: KeyboardEvent, direction: number) {
    event.preventDefault();
    if (!filtered.length) return;
    let index = active;
    for (let step = 0; step < filtered.length; step++) {
      index = (index + direction + filtered.length) % filtered.length;
      if (!filtered[index].disabled) break;
    }
    setActive(index);
    requestAnimationFrame(() => document.getElementById(`${menuId}-${index}`)?.scrollIntoView({ block: "nearest" }));
  }

  function menuKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeMenu(true); }
    else if (event.key === "ArrowDown") move(event, 1);
    else if (event.key === "ArrowUp") move(event, -1);
    else if (event.key === "Enter") {
      event.preventDefault();
      if (filtered[active] && !filtered[active].disabled) choose(filtered[active].value);
    }
  }

  return (
    <span className={`smart-select${open ? " is-open" : ""}${displayValue !== undefined ? " has-display-value" : ""}${className ? ` ${className}` : ""}`}>
      {displayValue !== undefined && <span className="smart-select-display" aria-hidden="true">{displayValue}</span>}
      <select
        {...props}
        ref={(node) => {
          selectRef.current = node;
          if (typeof forwardedRef === "function") forwardedRef(node);
          else if (forwardedRef) forwardedRef.current = node;
        }}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onChange={onChange}
        onPointerDown={(event) => {
          onPointerDown?.(event);
          if (event.defaultPrevented || event.button !== 0) return;
          event.preventDefault();
          selectRef.current?.focus();
          if (open) closeMenu(); else openMenu();
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (event.defaultPrevented) return;
          if (open) {
            if (event.key === "ArrowDown") move(event, 1);
            else if (event.key === "ArrowUp") move(event, -1);
            else if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              if (filtered[active] && !filtered[active].disabled) choose(filtered[active].value);
            } else if (event.key === "Escape") {
              event.preventDefault(); closeMenu(true);
            }
          } else if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) {
            event.preventDefault(); openMenu();
          }
        }}
      >{children}</select>
      <ChevronDown className="smart-select-chevron" size={14} aria-hidden="true" />
      {open && portalRoot && createPortal(
        <div ref={menuRef} className={`smart-select-menu${fitContentMenu ? " fit-content-options" : ""}`} style={position} onKeyDown={menuKeyDown}>
          {hasSearch && <div className="smart-select-search"><Search size={14} aria-hidden="true" /><input ref={searchRef} role="combobox" aria-label={`Search ${label.toLowerCase()}`} aria-controls={menuId} aria-expanded="true" aria-activedescendant={filtered[active] ? `${menuId}-${active}` : undefined} placeholder="Search…" value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); }} /></div>}
          <div id={menuId} ref={listRef} role="listbox" tabIndex={-1} aria-label={label} aria-activedescendant={filtered[active] ? `${menuId}-${active}` : undefined} className="smart-select-options">
            {filtered.map((choice, index) => <div
              id={`${menuId}-${index}`}
              key={`${choice.value}-${index}`}
              role="option"
              aria-selected={choice.value === selectRef.current?.value}
              aria-disabled={choice.disabled}
              className={`smart-select-option${index === active ? " is-active" : ""}`}
              onPointerMove={() => setActive(index)}
              // Keep focus during mouse selection. Cancelling touch pointerdown suppresses WebKit's click.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => { if (!choice.disabled) choose(choice.value); }}
            ><span>{choice.label}</span>{choice.value === selectRef.current?.value && <Check size={15} aria-hidden="true" />}</div>)}
            {!filtered.length && <p className="smart-select-empty">No matching options</p>}
          </div>
        </div>, portalRoot)}
    </span>
  );
});
