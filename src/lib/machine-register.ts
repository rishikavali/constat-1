import { kolkataDay } from "./dashboard-date-range";
import { inRange } from "./format";

/** The register's date filter uses the original site-local day a machine was added. */
export function machineAddedInRange(createdAt: string, from: string, to: string) {
  return inRange(kolkataDay(createdAt), from, to);
}
