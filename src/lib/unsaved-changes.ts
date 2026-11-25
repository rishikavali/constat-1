function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, canonical(item)]));
  }
  return value;
}

export function sameDraft(left: unknown, right: unknown): boolean {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

const enteredValues = (values: Record<string, unknown> | undefined) => Object.fromEntries(
  Object.entries(values ?? {}).filter(([, value]) => value !== "" && value !== undefined),
);

export function fieldValuesChanged(draft: Record<string, unknown>, saved?: Record<string, unknown>): boolean {
  return !sameDraft(enteredValues(draft), enteredValues(saved));
}

export function sameAccessIds(left: string[], right: string[]): boolean {
  return sameDraft([...new Set(left)].sort(), [...new Set(right)].sort());
}

type AttendanceValue = {
  employeeId?: string;
  status?: "Present" | "Absent";
  notes?: string;
  trackingValues?: Record<string, unknown>;
};

export function attendanceChanged(
  draft: Record<string, AttendanceValue>,
  saved: AttendanceValue[],
): boolean {
  return Object.entries(draft).some(([id, value]) => {
    const original = saved.find(row => row.employeeId === id);
    return !sameDraft(
      { status: value.status, notes: value.notes ?? "", trackingValues: enteredValues(value.trackingValues) },
      { status: original?.status, notes: original?.notes ?? "", trackingValues: enteredValues(original?.trackingValues) },
    );
  });
}
