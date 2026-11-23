import { machineRegisterFields, machineRegisterValue, type MachineRegisterValues } from "@/lib/machine-register";
import { Badge } from "./ui";

export function machineRegisterColumns<Row>(machine: (row: Row) => MachineRegisterValues) {
  return machineRegisterFields.map(({ key, title, className }) => ({
    title,
    className,
    render: (row: Row) => {
      const value = machineRegisterValue(machine(row), key);
      return key === "status" && value !== "—" ? <Badge>{value}</Badge> : value;
    },
  }));
}
