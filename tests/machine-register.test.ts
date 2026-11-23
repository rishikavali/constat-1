import { describe, expect, it } from "vitest";
import { machineAddedInRange, machineRegisterValue } from "@/lib/machine-register";

describe("machine register date filtering", () => {
  const first = "2026-11-08T18:20:00Z"; // 8 Nov in Kolkata
  const second = "2026-11-08T18:40:00Z"; // 9 Nov in Kolkata

  it("uses the creation day in the site's business timezone", () => {
    expect(machineAddedInRange(first, "2026-11-08", "2026-11-08")).toBe(true);
    expect(machineAddedInRange(second, "2026-11-08", "2026-11-08")).toBe(false);
    expect(machineAddedInRange(second, "2026-11-09", "2026-11-09")).toBe(true);
  });

  it("includes both custom-range endpoints and all-time records", () => {
    expect(machineAddedInRange(first, "2026-11-08", "2026-11-09")).toBe(true);
    expect(machineAddedInRange(second, "2026-11-08", "2026-11-09")).toBe(true);
    expect(machineAddedInRange(first, "", "")).toBe(true);
  });

  it("uses the saved machine type and leaves historical blanks unclassified", () => {
    expect(machineRegisterValue({ name: "Excavator A", type: "Concrete mixer" }, "type")).toBe("Concrete mixer");
    expect(machineRegisterValue({ name: "Tractor" }, "type")).toBe("—");
    expect(machineRegisterValue({ name: "Tractor", type: " " }, "type")).toBe("—");
  });
});
