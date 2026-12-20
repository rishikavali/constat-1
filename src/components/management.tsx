"use client";
import { Suspense, useState } from "react";
import {
  Download,
  Upload,
  Database as DatabaseIcon,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import {
  emptyDatabase,
  Collection,
  Database,
} from "@/lib/models";
import { validateDatabase } from "@/lib/repository";
import { createDemoSeed, samplePhoto } from "@/lib/seed";
import { DEMO_PROJECT_ID } from "@/lib/demo-sample";
import { useStore } from "./store";
import { Badge, Button, Confirm, PageHeading } from "./ui";
import { CloudBillingGate } from "./cloud-billing-gate";
import { CloudDomainGate } from "./cloud-domain";
import { SiteReports } from "./site-reports";

export function ReportsPage({ projectId = "" }: { projectId?: string }) {
  const { mode, role } = useStore();
  return <div className="reports-page" id="reports">
    <PageHeading title="Reports" description="Preview and export reports for this site." />
    {projectId ? <CloudBillingGate projectId={projectId}>
      <CloudDomainGate domains={["customTracking"]}>
        <Suspense fallback={<p className="hint" role="status">Opening reports…</p>}>
          <SiteReports projectId={projectId} />
        </Suspense>
      </CloudDomainGate>
    </CloudBillingGate> : <p className="hint">Select a site to configure a report.</p>}
    {mode === "demo" && role === "Super Admin" && <DemoDataTools />}
  </div>;
}

function DemoDataTools() {
  const { db, repo, auth, mode, clearError } = useStore();
  const [action, setAction] = useState<"sample" | "reset" | "import" | null>(
    null,
  );
  const [pending, setPending] = useState<Database | null>(null);
  const [importError, setImportError] = useState("");
  const bytes = new Blob([JSON.stringify(db)]).size;
  const count = (
    Object.keys(db).filter((k) => k !== "version") as Collection[]
  ).reduce((n, k) => n + db[k].length, 0);
  function exportData() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(db, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `constat-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("Backup exported, including meter photos.");
  }
  async function importData(file?: File) {
    if (!file) return;
    setImportError("");
    try {
      if (file.size > 15 * 1024 * 1024)
        throw new Error("Backup is too large. Maximum import size is 15 MB.");
      const data = validateDatabase(JSON.parse(await file.text()));
      setPending(data);
      setAction("import");
    } catch (e) {
      setImportError(
        e instanceof SyntaxError
          ? "This file is not valid JSON. Choose a ConStat backup."
          : e instanceof Error
            ? `Import rejected: ${e.message}`
            : "Import failed.",
      );
    }
  }
  return (
    <>
      <div className="local-storage-banner">
        <DatabaseIcon size={24} />
        <div>
          <h2>Your data stays in this browser</h2>
          <p>
            {count} records · {(bytes / 1024 / 1024).toFixed(2)} MB of data.
            Export regularly to keep a backup. Other devices and browsers have
            separate data.
          </p>
        </div>
        <Badge>V1 beta</Badge>
      </div>
      <div className="management-grid">
        {[
          {
            title: "Export all data",
            description:
              "Download a JSON backup with all companies, projects, records, and meter photos.",
            icon: Download,
            button: "Export All Data",
            run: exportData,
          },
          {
            title: "Import a backup",
            description:
              "Restore a ConStat JSON export. The backup is validated before replacing current data.",
            icon: Upload,
            button: "Import Data",
            run: () => document.getElementById("backup-input")?.click(),
          },
          {
            title: "Explore sample data",
            description:
              "Load one company, one site, machines, employees, and a week of realistic activity. Replaces current data.",
            icon: DatabaseIcon,
            button: "Load Sample Data",
            run: () => setAction("sample"),
          },
          {
            title: "Reset the application",
            description:
              "Delete all companies, projects, records, and photos from this browser. This cannot be undone.",
            icon: RotateCcw,
            button: "Reset Application Data",
            run: () => setAction("reset"),
          },
        ].map((c) => (
          <div className="panel management-card" key={c.title}>
            <c.icon size={22} />
            <h2>{c.title}</h2>
            <p>{c.description}</p>
            <Button
              variant={c.title.startsWith("Reset") ? "danger" : "secondary"}
              onClick={c.run}
            >
              {c.button}
            </Button>
          </div>
        ))}
      </div>
      <input
        id="backup-input"
        hidden
        type="file"
        accept=".json,application/json"
        aria-label="Import backup file"
        onChange={(e) => {
          void importData(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {importError && (
        <div className="error-message" role="alert">
          {importError}
        </div>
      )}
      <div className="info-note">
        <p>
          Local demo · Account and site permissions, operational records and
          sample data stay in this browser. Clearing browser site data removes
          your records. Keep exported backups before changing browsers or
          resetting data.
        </p>
      </div>
      <Confirm
        open={!!action}
        onClose={() => {
          setAction(null);
          setPending(null);
        }}
        title={
          action === "reset"
            ? "Reset all application data?"
            : action === "sample"
              ? "Replace with sample data?"
              : "Replace data with this backup?"
        }
        description={
          action === "import"
            ? `This backup contains ${pending?.companies.length ?? 0} companies and ${pending?.projects.length ?? 0} projects. All current data will be replaced, including photos. Export first if you need a backup.`
            : "All current companies, projects, records, and photos will be replaced. Export a backup first if you need to keep them."
        }
        onConfirm={() => {
          try {
            repo.replace(
              action === "reset"
                ? emptyDatabase()
                : action === "sample"
                  ? createDemoSeed(samplePhoto(), samplePhoto("bill"))
                  : pending,
            );
            if (action === "sample" && mode === "demo") auth.restoreDemoSampleAccess(DEMO_PROJECT_ID);
            clearError();
            setAction(null);
            setPending(null);
            toast.success("Application data updated.");
          } catch (e) {
            toast.error(
              e instanceof Error ? e.message : "Unable to update data.",
            );
          }
        }}
      />
    </>
  );
}
