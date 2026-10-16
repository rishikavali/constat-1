import { Database } from "./models";
import { initialAccountCategories } from "./operations-models";
import { newId } from "./id";
export function addProjectDefaults(db: Database, projectId: string) {
  const stamp = new Date().toISOString();
  const base = () => ({
    id: newId(),
    projectId,
    createdAt: stamp,
    updatedAt: stamp,
    status: "Active" as const,
  });
  // New sites start with an empty Daily Work group. Activities are configured
  // through the shared metric editor; existing legacy activities stay intact.
  for (const name of initialAccountCategories)
    if (
      !db.accountCategories.some(
        (r) => r.projectId === projectId && r.name === name,
      )
    )
      db.accountCategories.push({ ...base(), name });
}
