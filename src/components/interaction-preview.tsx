"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import {
  ChevronRight,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings2,
  UsersRound,
  X,
} from "lucide-react";
import styles from "@/app/interaction-preview/preview.module.css";
import { labourRegisterLabel } from "@/lib/register-links";

gsap.registerPlugin(useGSAP);

function mediaValue(query: string) {
  return typeof window !== "undefined" && window.matchMedia(query).matches;
}

function subscribeMedia(query: string, callback: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

function useMedia(query: string) {
  return useSyncExternalStore(
    (callback) => subscribeMedia(query, callback),
    () => mediaValue(query),
    () => false,
  );
}

const groups = [
  { id: "workforce", name: "Workforce", items: ["Daily Attendance", labourRegisterLabel] },
  { id: "materials", name: "Materials", items: ["Materials Received", "Materials Consumed"] },
] as const;
const tabs = ["Overview", "Activity", "People"] as const;

function PreviewFrame({ theme }: { theme: "light" | "dark" }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const tabListRef = useRef<HTMLDivElement>(null);
  const tabBodyRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dialogTriggerRef = useRef<HTMLButtonElement>(null);
  const dialogInputRef = useRef<HTMLInputElement>(null);
  const groupRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const chevronRefs = useRef<Record<string, SVGSVGElement | null>>({});
  const sidebarAnimated = useRef(false);
  const drawerOpened = useRef(false);
  const closing = useRef(false);
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selected, setSelected] = useState("Dashboard");
  const [activeTab, setActiveTab] = useState<(typeof tabs)[number]>("Overview");
  const [dialogOpen, setDialogOpen] = useState(false);
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const mobile = useMedia("(max-width: 700px)");
  const prefix = `interaction-${theme}`;

  const { contextSafe } = useGSAP({ scope: frameRef });

  useGSAP(() => {
    const frame = frameRef.current;
    if (!frame || mobile) return;
    const width = collapsed ? "62px" : "192px";
    if (!sidebarAnimated.current || reduced) {
      gsap.set(frame, { "--sidebar-width": width });
      sidebarAnimated.current = true;
    } else {
      gsap.to(frame, { "--sidebar-width": width, duration: 0.22, ease: "power2.out", overwrite: "auto" });
    }
    const labels = frame.querySelectorAll(`.${styles.navLabel}, .${styles.brandText}`);
    gsap.to(labels, {
      opacity: collapsed ? 0 : 1,
      x: collapsed ? -5 : 0,
      duration: reduced ? 0 : 0.13,
      ease: "power1.out",
      overwrite: "auto",
    });
  }, { dependencies: [collapsed, mobile, reduced], scope: frameRef });

  useGSAP(() => {
    for (const group of groups) {
      const panel = groupRefs.current[group.id];
      const chevron = chevronRefs.current[group.id];
      if (!panel || !chevron) continue;
      const open = expanded === group.id && !collapsed;
      gsap.to(panel, {
        height: open ? panel.scrollHeight : 0,
        opacity: open ? 1 : 0,
        duration: reduced ? 0 : 0.2,
        ease: "power2.out",
        overwrite: "auto",
      });
      gsap.to(chevron, { rotation: open ? 90 : 0, duration: reduced ? 0 : 0.18, overwrite: "auto" });
    }
  }, { dependencies: [expanded, collapsed, reduced], scope: frameRef });

  useGSAP(() => {
    const list = tabListRef.current;
    const indicator = indicatorRef.current;
    const body = tabBodyRef.current;
    const button = list?.querySelector<HTMLElement>(`[data-tab="${activeTab}"]`);
    if (!list || !button || !indicator || !body) return;
    const target = { x: button.offsetLeft, width: button.offsetWidth };
    gsap.to(indicator, { ...target, duration: reduced ? 0 : 0.18, ease: "power2.out", overwrite: "auto" });
    gsap.fromTo(body, { opacity: reduced ? 1 : 0.6, y: reduced ? 0 : 3 }, {
      opacity: 1, y: 0, duration: reduced ? 0 : 0.16, ease: "power1.out", overwrite: "auto",
    });
  }, { dependencies: [activeTab, reduced], scope: frameRef });

  useGSAP(() => {
    if (!dialogOpen || !dialogRef.current) return;
    closing.current = false;
    if (!dialogRef.current.open) dialogRef.current.showModal();
    dialogInputRef.current?.focus();
    gsap.fromTo(dialogRef.current, { opacity: 0, y: reduced ? 0 : 8, scale: reduced ? 1 : 0.985 }, {
      opacity: 1, y: 0, scale: 1, duration: reduced ? 0 : 0.2, ease: "power2.out", overwrite: "auto",
    });
  }, { dependencies: [dialogOpen, reduced] });

  useEffect(() => {
    if (mobile && drawerOpen) {
      drawerOpened.current = true;
      closeRef.current?.focus();
    } else if (drawerOpened.current && !drawerOpen) {
      toggleRef.current?.focus();
    }
  }, [drawerOpen, mobile]);

  useGSAP(() => {
    if (!sidebarRef.current) return;
    if (!mobile) {
      gsap.set(sidebarRef.current, { clearProps: "left,transform" });
      return;
    }
    gsap.to(sidebarRef.current, {
      left: drawerOpen ? "0%" : "-102%",
      duration: reduced ? 0 : 0.22,
      ease: "power2.out",
      overwrite: "auto",
    });
  }, { dependencies: [drawerOpen, mobile, reduced], scope: frameRef });

  function closeDialog() { contextSafe(() => {
    if (closing.current || !dialogOpen) return;
    closing.current = true;
    if (!dialogRef.current) return;
    gsap.killTweensOf(dialogRef.current);
    const finish = () => {
      dialogRef.current?.close();
      setDialogOpen(false);
      dialogTriggerRef.current?.focus();
    };
    if (reduced) finish();
    else gsap.to(dialogRef.current, { opacity: 0, y: 5, scale: 0.99, duration: 0.14, ease: "power1.in", overwrite: "auto", onComplete: finish });
  })(); }

  function navigate(label: string) {
    setSelected(label);
    if (mobile) setDrawerOpen(false);
  }

  function handleSidebarKeys(event: React.KeyboardEvent<HTMLElement>) {
    if (!mobile || !drawerOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setDrawerOpen(false);
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...(sidebarRef.current?.querySelectorAll<HTMLElement>("button:not([disabled])") ?? [])]
      .filter((element) => element.getClientRects().length > 0 && !element.closest("[inert]"));
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  function tabKey(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    setActiveTab(tabs[next]);
    tabListRef.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  }

  function dialogKeys(event: React.KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab") return;
    const controls = [...(dialogRef.current?.querySelectorAll<HTMLElement>("button, input") ?? [])];
    if (!controls.length) return;
    const first = controls[0];
    const last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <section className={styles.previewColumn} aria-label={`${theme === "light" ? "Light" : "Dark"} interaction preview`}>
      <div className={styles.themeHeading}><span className={styles.themeDot} />{theme === "light" ? "Light" : "Dark"}</div>
      <div ref={frameRef} className={`${styles.frame} ${theme === "dark" ? styles.dark : ""} ${collapsed ? styles.collapsed : ""} ${drawerOpen ? styles.drawerOpen : ""}`}>
        {mobile && drawerOpen && <button className={styles.drawerScrim} aria-label="Close navigation" onClick={() => setDrawerOpen(false)} tabIndex={-1} />}
        <aside ref={sidebarRef} className={styles.sidebar} aria-label={`${theme} sample navigation`} inert={mobile && !drawerOpen} onKeyDown={handleSidebarKeys}>
          <div className={styles.brandRow}>
            <span className={styles.brandMark} aria-hidden="true">C</span>
            <span className={styles.brandText}>ConStat</span>
            <button ref={closeRef} className={styles.mobileClose} type="button" aria-label="Close navigation" title="Close navigation" onClick={() => setDrawerOpen(false)}><X size={18} /></button>
          </div>
          <nav className={styles.nav} aria-label="Sample pages">
            <button type="button" className={`${styles.navItem} ${selected === "Dashboard" ? styles.selected : ""}`} aria-current={selected === "Dashboard" ? "page" : undefined} aria-label="Dashboard" onClick={() => navigate("Dashboard")}><LayoutDashboard size={17} /><span className={styles.navLabel}>Dashboard</span></button>
            {groups.map((group) => (
              <div key={group.id} className={styles.group}>
                <div className={styles.groupRow}>
                  <button type="button" className={`${styles.groupLink} ${selected === group.name ? styles.selected : ""}`} aria-current={selected === group.name ? "page" : undefined} aria-label={group.name} onClick={() => navigate(group.name)}><span className={styles.groupIcon}>{group.id === "workforce" ? <UsersRound size={17} /> : <Settings2 size={17} />}</span><span className={styles.navLabel}>{group.name}</span></button>
                  <button type="button" className={styles.groupToggle} aria-label={`${expanded === group.id ? "Collapse" : "Expand"} ${group.name}`} aria-expanded={expanded === group.id} aria-controls={`${prefix}-${group.id}-items`} title={`${expanded === group.id ? "Collapse" : "Expand"} ${group.name}`} onClick={() => { if (collapsed && !mobile) setCollapsed(false); setExpanded(expanded === group.id ? null : group.id); }}><ChevronRight ref={(node) => { chevronRefs.current[group.id] = node; }} size={16} /></button>
                </div>
                <div id={`${prefix}-${group.id}-items`} ref={(node) => { groupRefs.current[group.id] = node; }} className={styles.groupItems} inert={expanded !== group.id || (collapsed && !mobile)}>
                  {group.items.map((item) => <button key={item} type="button" className={`${styles.childLink} ${selected === item ? styles.selected : ""}`} aria-current={selected === item ? "page" : undefined} onClick={() => navigate(item)}>{item}</button>)}
                </div>
              </div>
            ))}
          </nav>
          <div className={styles.sidebarFooter}>Sample navigation</div>
        </aside>
        <div ref={mainRef} className={styles.main} inert={mobile && drawerOpen}>
          <header className={styles.header}>
            <button ref={toggleRef} type="button" className={styles.iconButton} aria-label={mobile ? "Open navigation" : collapsed ? "Expand sidebar" : "Collapse sidebar"} title={mobile ? "Open navigation" : collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => mobile ? setDrawerOpen(true) : setCollapsed((value) => !value)}>{mobile ? <Menu size={18} /> : collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}</button>
            <span className={styles.breadcrumb}>Workspace <ChevronRight size={13} /> {selected}</span>
            <span className={styles.samplePill}>Preview</span>
          </header>
          <div className={styles.content}>
            <p className={styles.eyebrow}>INTERACTION STUDY</p>
            <h2>{selected}</h2>
            <p className={styles.supporting}>Sample content for reviewing navigation, tabs and dialogs.</p>
            <div ref={tabListRef} className={styles.tabList} role="tablist" aria-label="Sample section tabs">
              <span ref={indicatorRef} className={styles.tabIndicator} aria-hidden="true" />
              {tabs.map((tab, index) => <button key={tab} type="button" role="tab" data-tab={tab} id={`${prefix}-tab-${index}`} aria-controls={`${prefix}-panel`} aria-selected={activeTab === tab} tabIndex={activeTab === tab ? 0 : -1} onClick={() => setActiveTab(tab)} onKeyDown={(event) => tabKey(event, index)}>{tab}</button>)}
            </div>
            <div ref={tabBodyRef} className={styles.tabBody} id={`${prefix}-panel`} role="tabpanel" aria-labelledby={`${prefix}-tab-${tabs.indexOf(activeTab)}`} tabIndex={0}>
              <div className={styles.cardTop}><span className={styles.cardIcon}><UsersRound size={18} /></span><span className={styles.cardTag}>Sample data</span></div>
              <h3>{activeTab === "Overview" ? "Site overview" : activeTab === "Activity" ? "Recent activity" : "Team access"}</h3>
              <p>{activeTab === "Overview" ? "A compact place to review site work." : activeTab === "Activity" ? "New records appear here after a confirmed save." : "Review who can work on this sample site."}</p>
              <button ref={dialogTriggerRef} type="button" className={styles.primaryButton} onClick={() => setDialogOpen(true)}>Open sample dialog</button>
            </div>
          </div>
        </div>
      </div>
        <dialog ref={dialogRef} className={`${styles.dialog} ${theme === "dark" ? styles.dark : ""}`} aria-labelledby={`${prefix}-dialog-title`} aria-describedby={`${prefix}-dialog-description`} onCancel={(event) => { event.preventDefault(); closeDialog(); }} onKeyDown={dialogKeys}>
            <div className={styles.dialogTop}><h2 id={`${prefix}-dialog-title`} className={styles.dialogTitle}>Add sample record</h2><button type="button" className={styles.iconButton} aria-label="Close dialog" title="Close dialog" onClick={closeDialog}><X size={18} /></button></div>
            <p id={`${prefix}-dialog-description`} className={styles.dialogDescription}>This is a motion preview. No record will be saved.</p>
            <label className={styles.fieldLabel} htmlFor={`${prefix}-record`}>Record name</label>
            <input ref={dialogInputRef} className={styles.field} id={`${prefix}-record`} placeholder="Example entry" autoComplete="off" />
            <div className={styles.dialogActions}><button type="button" className={styles.secondaryButton} onClick={closeDialog}>Cancel</button><button type="button" className={styles.primaryButton} onClick={closeDialog}>Done</button></div>
        </dialog>
    </section>
  );
}

export function InteractionPreview() {
  return <main id="main-content" className={styles.page}>
    <div className={styles.intro}><p className={styles.eyebrow}>LOCAL PREVIEW · SAMPLE CONTENT</p><h1>Interaction motion</h1><p>Try the sidebar, group chevrons, tabs and dialog. Light and Dark use the same timing and layout.</p></div>
    <div className={styles.comparison}><PreviewFrame theme="light" /><PreviewFrame theme="dark" /></div>
  </main>;
}
