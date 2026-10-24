export function machineTypesForSite(
  machines: readonly { projectId: string; type: string }[],
  projectId: string,
): string[] {
  return [...new Set(
    machines
      .filter((machine) => machine.projectId === projectId)
      .map((machine) => machine.type),
  )].sort((left, right) => left.localeCompare(right));
}
