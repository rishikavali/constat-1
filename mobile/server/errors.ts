import { FieldValidationError } from "@/lib/schema-fields";

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly fieldId?: string, readonly code?: string) {
    super(message);
  }
}

export function rethrowFieldValidation(error: unknown): never {
  if (error instanceof FieldValidationError) throw new ApiError(400, error.message, error.fieldId);
  throw error;
}

export function dataOrThrow<T>(result: { data: T; error: { code?: string } | null }) {
  if (result.error?.code === "42501") throw new ApiError(403, "You don’t have access to this site or record.");
  if (result.error) throw result.error;
  return result.data;
}
