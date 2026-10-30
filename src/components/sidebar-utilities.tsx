"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, CircleHelp, Lightbulb, Moon, Sun } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { toast } from "sonner";
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_STORAGE_KEY,
  readAppearance,
  saveAppearance,
  type Appearance,
} from "@/lib/appearance";
import { FEEDBACK_MAX_LENGTH, FEEDBACK_MIN_LENGTH } from "@/lib/feedback";
import { Button, Modal, ModalDismiss } from "./ui";

const choices = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
] as const;

export function SidebarUtilities({ companyId, demo = false, shortcut = false, onHelpNavigate }: {
  companyId: string;
  demo?: boolean;
  shortcut?: boolean;
  onHelpNavigate?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const pathname = usePathname();
  const popupId = useId();
  const [appearance, setAppearance] = useState<Appearance>("light");
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const appearanceTrigger = useRef<HTMLButtonElement>(null);
  const feedbackTrigger = useRef<HTMLButtonElement>(null);
  const appearancePanel = useRef<HTMLDivElement>(null);
  const sending = useRef(false);
  const requestId = useRef("");

  useEffect(() => {
    const sync = () => setAppearance(readAppearance());
    const onStorage = (event: StorageEvent) => {
      if (event.key === APPEARANCE_STORAGE_KEY || event.key === null) sync();
    };
    sync();
    window.addEventListener("storage", onStorage);
    window.addEventListener(APPEARANCE_CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(APPEARANCE_CHANGE_EVENT, sync);
    };
  }, []);

  useEffect(() => {
    if (!appearanceOpen) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!appearancePanel.current?.contains(target) && !appearanceTrigger.current?.contains(target)) {
        setAppearanceOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [appearanceOpen]);

  const closeFeedback = () => {
    setFeedbackOpen(false);
    window.requestAnimationFrame(() => feedbackTrigger.current?.focus());
  };
  async function submitFeedback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const trimmed = message.trim();
    if (trimmed.length < FEEDBACK_MIN_LENGTH || trimmed.length > FEEDBACK_MAX_LENGTH) {
      setError(`Write ${FEEDBACK_MIN_LENGTH}–${FEEDBACK_MAX_LENGTH} characters before sending.`);
      return;
    }
    if (demo) {
      setError("Sign in with a registered account to send feedback.");
      return;
    }
    sending.current = true;
    setBusy(true);
    setError("");
    if (!requestId.current) requestId.current = crypto.randomUUID();
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: trimmed,
          pagePath: pathname,
          requestId: requestId.current,
          companyId: companyId || null,
        }),
      });
      const result = await response.json() as { success?: boolean; error?: string };
      if (!response.ok || !result.success) throw new Error(result.error || "Feedback could not be saved. Please try again.");
      setMessage("");
      requestId.current = "";
      closeFeedback();
      toast.success("Feedback sent. Thank you.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Feedback could not be saved. Please try again.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <div className={`sidebar-utilities ${shortcut ? "sidebar-utilities-shortcut" : ""}`} aria-label="Workspace utilities">
      <div className="appearance-anchor">
        <button
          ref={appearanceTrigger}
          type="button"
          className="sidebar-utility"
          aria-label="Appearance"
          title="Appearance"
          aria-expanded={appearanceOpen}
          aria-controls={popupId}
          onClick={() => setAppearanceOpen((open) => !open)}
        >
          {appearance === "dark" ? <Moon size={18} /> : <Sun size={18} />}
        </button>
        {appearanceOpen && (
          <div
            id={popupId}
            ref={appearancePanel}
            className="appearance-popover"
            role="radiogroup"
            aria-label="Appearance preference"
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                setAppearanceOpen(false);
                appearanceTrigger.current?.focus();
              } else if (["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].includes(event.key)) {
                event.preventDefault();
                const items = [...appearancePanel.current!.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
                const index = items.indexOf(document.activeElement as HTMLButtonElement);
                const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
                items[(index + step + items.length) % items.length]?.focus();
              }
            }}
          >
            <strong>Appearance</strong>
            {choices.map((choice) => (
              <button
                key={choice.value}
                type="button"
                role="radio"
                aria-checked={appearance === choice.value}
                className="appearance-choice"
                onClick={() => {
                  saveAppearance(choice.value);
                  setAppearance(choice.value);
                  setAppearanceOpen(false);
                  appearanceTrigger.current?.focus();
                }}
              >
                <choice.icon size={16} aria-hidden="true" />
                {choice.label}
                {appearance === choice.value && <Check size={16} aria-hidden="true" />}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="sidebar-utility-right">
        <button
          ref={feedbackTrigger}
          type="button"
          className="sidebar-utility"
          aria-label="Share feedback"
          title="Share feedback"
          onClick={() => { setError(""); setFeedbackOpen(true); }}
        >
          <Lightbulb size={18} />
        </button>
        <Link className="sidebar-utility" href="/help" aria-label="Help" title="Help" onClick={onHelpNavigate}>
          <CircleHelp size={18} />
        </Link>
      </div>
      <Modal open={feedbackOpen} onClose={closeFeedback} title="Share feedback" description="Tell us what would make ConStat better." className="feedback-modal">
        <form onSubmit={submitFeedback}>
          <label className="field" htmlFor={`feedback-message-${popupId}`}>
            <span className="visually-hidden">Your thoughts, ideas, or suggestions</span>
            <textarea
              id={`feedback-message-${popupId}`}
              placeholder="Your thoughts, ideas, or suggestions"
              value={message}
              onChange={(event) => { setMessage(event.target.value); setError(""); requestId.current = ""; }}
              maxLength={FEEDBACK_MAX_LENGTH}
              rows={6}
              autoFocus
              required
            />
          </label>
          <p className="feedback-count">{message.trim().length}/{FEEDBACK_MAX_LENGTH}</p>
          {error && <p className="error-message" role="alert">{error}</p>}
          <div className="form-actions">
            <ModalDismiss><Button type="button" variant="secondary">Cancel</Button></ModalDismiss>
            <Button type="submit" disabled={busy}>{busy ? "Sending…" : "Send"}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
