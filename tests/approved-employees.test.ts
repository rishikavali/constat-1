import { describe, expect, it } from "vitest";
import { filterApprovedEmployees } from "@/lib/approved-employees";

const employees = Array.from({ length: 32 }, (_, index) => ({
  profile_id: `employee-${index}`,
  profile: { full_name: index === 27 ? "Mira Patel" : `Employee ${index}`, username: `employee_${index}` },
}));
const assignments = [
  { organization_id: "company-a", project_id: "north", profile_id: "employee-27", status: "active" },
  { organization_id: "company-a", project_id: "south", profile_id: "employee-2", status: "active" },
  { organization_id: "company-b", project_id: "north", profile_id: "employee-2", status: "active" },
  { organization_id: "company-a", project_id: "north", profile_id: "employee-3", status: "inactive" },
];
const emails = { "employee-27": "Mira.Patel@Example.test", "employee-2": "someone@example.test" };

describe("Approved Employee filters", () => {
  it("searches the full list before table pagination by name and Auth email", () => {
    expect(employees.slice(0, 15).some((employee) => employee.profile_id === "employee-27")).toBe(false);
    expect(filterApprovedEmployees(employees, assignments, "company-a", "all", "mIrA", emails)
      .map((employee) => employee.profile_id)).toEqual(["employee-27"]);
    expect(filterApprovedEmployees(employees, assignments, "company-a", "all", "MIRA.PATEL@EXAMPLE.TEST", emails)
      .map((employee) => employee.profile_id)).toEqual(["employee-27"]);
  });

  it("combines site access with search and ignores inactive and other-company assignments", () => {
    expect(filterApprovedEmployees(employees, assignments, "company-a", "north", "", emails)
      .map((employee) => employee.profile_id)).toEqual(["employee-27"]);
    expect(filterApprovedEmployees(employees, assignments, "company-a", "north", "mira.patel@", emails)
      .map((employee) => employee.profile_id)).toEqual(["employee-27"]);
    expect(filterApprovedEmployees(employees, assignments, "company-a", "south", "mira", emails)).toEqual([]);
    expect(filterApprovedEmployees(employees, assignments, "company-a", "unassigned", "", emails)).toEqual([]);
    expect(assignments).toHaveLength(4);
  });
});
