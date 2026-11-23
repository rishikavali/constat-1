import type { AuthDatabase } from "./auth-models";

export const DEMO_PROJECT_ID = "project-demo";
export const DEMO_EARTH_WORK_ID = "demo-earth-work";

const employeeEditMetrics = [`custom:${DEMO_EARTH_WORK_ID}`];
const employeeViewMetrics = ["attendance", "labour", "work-log", "daily-work-notes", "daily-machinery-usage", "issues", ...employeeEditMetrics];

// Apply only to a fresh browser-local demo or an explicit sample-data reload.
export function withDemoEmployeeTrackingAccess(db: AuthDatabase, projectId: string): AuthDatabase {
  if (projectId !== DEMO_PROJECT_ID || !db.users.some(user => user.id === "user-demo-employee")) return db;
  const next = structuredClone(db);
  const existing = next.memberships.find(row => row.userId === "user-demo-employee" && row.projectId === projectId);
  if (existing) {
    existing.status = "active";
    existing.trackingMetricIds = [...employeeEditMetrics];
    existing.trackingViewMetricIds = [...employeeViewMetrics];
  } else {
    const stamp = new Date().toISOString();
    next.memberships.push({
      id: "membership-demo", userId: "user-demo-employee", projectId,
      grantedAt: stamp, grantedBy: "user-demo-admin", status: "active",
      trackingMetricIds: [...employeeEditMetrics], trackingViewMetricIds: [...employeeViewMetrics],
    });
  }
  return next;
}
