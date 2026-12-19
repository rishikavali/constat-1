import type { Database } from "@/lib/models";
import type { AccessSelection } from "@/lib/tracking-access-selection";
import { registerAccessCounts, type CurrentSiteAccess } from "@/lib/tracking-access-summary";

export function SiteAccessSummary({ db, projectId, grants, siteAccess, workValues }: {
  db: Database;
  projectId: string;
  grants: AccessSelection;
  siteAccess: CurrentSiteAccess;
  workValues: boolean;
}) {
  const { editable, viewOnly } = registerAccessCounts(db, projectId, grants, siteAccess);
  return (
    <div className="site-access-summary">
      <span>{editable} {editable === 1 ? "register" : "registers"} editable · {viewOnly} view-only</span>
      <span>Work rates and values {siteAccess !== "unavailable" && workValues ? "visible" : "hidden"}</span>
    </div>
  );
}
