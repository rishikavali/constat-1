type ProjectStatus = { id: string; status: string };

const isCompleted = (project: ProjectStatus) =>
  project.status === "completed" || project.status === "Completed";

// Use the already-authorized catalog; billing state does not determine completion.
export function selectableProjects<T extends ProjectStatus>(
  projects: T[],
): T[] {
  return projects.filter((project) => !isCompleted(project));
}

export function resolveProjectSelection(
  projects: ProjectStatus[],
  selectedId: string,
  previousProjects: ProjectStatus[] = [],
): string {
  const selected = projects.find((project) => project.id === selectedId);
  const justCompleted =
    selected &&
    isCompleted(selected) &&
    previousProjects.some(
      (project) => project.id === selectedId && !isCompleted(project),
    );
  // An explicitly selected completed site is still available for history.
  // Only a newly confirmed completion changes an otherwise valid selection.
  if (selected && !justCompleted) return selected.id;
  return selectableProjects(projects)[0]?.id ?? "";
}
