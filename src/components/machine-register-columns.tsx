import { machineIdentity, machineRegisterFields, machineRegisterValue, machineTypeField, type MachineRegisterValues } from "@/lib/machine-register";
import { Badge } from "./ui";

export function MachineIdentity({ machine, recordedName }: { machine?: MachineRegisterValues; recordedName?: string }) {
  const identity = machineIdentity(machine, recordedName);
  return <span>{identity.name}{identity.recordedName &&
    <small className="machine-recorded-name">Recorded as {identity.recordedName}</small>}</span>;
}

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

export function machineTypeColumn<Row>(machine: (row: Row) => MachineRegisterValues | undefined) {
  return { title: machineTypeField.title, className: machineTypeField.className,
    render: (row: Row) => machineRegisterValue(machine(row), "type") };
}
