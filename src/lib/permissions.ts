import { Collection } from "./models";
export type TestingRole = "Super Admin" | "Employee";
export const masterCollections: Collection[] = [
  "companies",
  "projects",
  "machines",
  "employees",
  "storeItems",
  "workActivities",
  "accountCategories",
  "customTrackingDefinitions",
  "workItemRateEvents",
  "trackingWorkspaces",
];
export const canConfigure = (role: TestingRole) => role === "Super Admin";
// List records use their own metric edit grant. Their tracker configuration
// remains Super Admin only, like other site configuration.
const employeeEditableLists: Collection[] = ["machines", "employees", "storeItems"];
export function canWrite(role: TestingRole, collection: Collection) {
  return canConfigure(role) || employeeEditableLists.includes(collection) || !masterCollections.includes(collection);
}
