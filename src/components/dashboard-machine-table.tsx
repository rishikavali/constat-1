import { machineTypeField } from "@/lib/machine-register";
import { SummaryRecordLink } from "./summary-register-link";

export function DashboardMachineTable({ rows }: {
  rows: { id: string; name: string; type: string; href: string; usage: { quantity: string; unit: string }[] }[];
}) {
  return <div className="table-scroll dashboard-machine-table" role="region" aria-label="Machinery usage table" tabIndex={0}>
    <table className="workspace-table">
      <thead><tr><th scope="col">Machine</th><th scope="col">{machineTypeField.title}</th>
        <th scope="col" className="numeric-column">Usage</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <th scope="row"><SummaryRecordLink href={row.href}>{row.name}</SummaryRecordLink></th>
        <td>{row.type}</td>
        <td className="numeric-column dashboard-machine-usage">{row.usage.map(line => <div key={line.unit}>
          <strong>{line.quantity}</strong>{line.unit && <>{" "}<span className="work-unit">{line.unit}</span></>}
        </div>)}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}
