import { z } from "zod";
import { signupSchema } from "./auth-models";
import { companySchema } from "./models";
import type { createClient } from "./supabase/client";

export const companyNameSchema = companySchema.pick({ name: true });
export const passwordChangeSchema = z.object({
  password: signupSchema.shape.password,
  confirmPassword: z.string().min(1, "Confirm your new password."),
}).refine(value => value.password === value.confirmPassword, {
  path: ["confirmPassword"], message: "Passwords do not match.",
});
export const recoveryEmailSchema = z.string().trim().toLowerCase().email("Enter a valid email address.");
export const recoveryNotice = "If an account exists for that email, a password-reset link will be sent. Check your inbox and spam folder. Open the link in this browser.";
export function recoveryRedirect(origin: string) {
  return new URL("/auth/callback?next=/reset-password", new URL(origin).origin).href;
}

export async function requestPasswordReset(client: ReturnType<typeof createClient>, email: string, origin: string, signedIn = false) {
  const result = await client.auth.resetPasswordForEmail(recoveryEmailSchema.parse(email), { redirectTo: recoveryRedirect(origin) });
  // On the public form, account-specific errors receive the same neutral response.
  if (result.error && signedIn) throw new Error("The reset email could not be sent. Please wait a minute and try again.");
  return recoveryNotice;
}

export async function updateCompanyName(client: ReturnType<typeof createClient>, id: string, input: unknown) {
  const { name } = companyNameSchema.parse(input);
  const { data, error } = await client.from("organizations").update({ name }).eq("id", id).select("id, name").maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Only this company’s approved Super Admin can change its name. Reload and try again.");
  return data;
}
