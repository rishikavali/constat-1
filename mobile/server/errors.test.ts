import assert from "node:assert/strict";
import { test } from "node:test";
import { FieldValidationError } from "@/lib/schema-fields";
import { ApiError, rethrowFieldValidation } from "./errors";

test("save validation reports the field and rethrows other errors unchanged", () => {
  assert.throws(() => rethrowFieldValidation(new FieldValidationError("quantity", "Enter a quantity.")), {
    status: 400, message: "Enter a quantity.", fieldId: "quantity",
  });
  for (const original of [new ApiError(403, "Access denied."), new ApiError(409, "Record changed."), new Error("Database unavailable")]) {
    assert.throws(() => rethrowFieldValidation(original), error => error === original);
  }
});
