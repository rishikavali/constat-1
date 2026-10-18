import { z } from "zod";

export const FEEDBACK_MIN_LENGTH = 10;
export const FEEDBACK_MAX_LENGTH = 2000;

export const feedbackSchema = z.object({
  message: z.string().trim().min(FEEDBACK_MIN_LENGTH, "Please add a little more detail.").max(FEEDBACK_MAX_LENGTH, "Keep feedback under 2,000 characters."),
  pagePath: z.string().min(1).max(200).regex(/^\/(?:[A-Za-z0-9/_-]|%[0-9A-Fa-f]{2})*$/, "Page context is invalid."),
  requestId: z.uuid(),
  companyId: z.uuid().nullable(),
}).strict();

export function feedbackErrorCode(code?: string, message?: string) {
  if (code === "23505") return { status: 200, error: "" };
  if (message?.includes("Feedback limit reached")) return { status: 429, error: "You have sent several suggestions recently. Please try again later." };
  return { status: 503, error: "Feedback could not be saved. Please try again." };
}
