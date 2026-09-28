import "server-only";

import { createClient } from "@/lib/supabase/server";

export async function authenticatedCompanyAdmin(organizationId: string) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return null;

  const { data: membership, error } = await supabase
    .from("organization_memberships")
    .select("role, status")
    .eq("organization_id", organizationId)
    .eq("profile_id", user.id)
    .maybeSingle();
  if (error || membership?.status !== "approved" || membership.role !== "super_admin") {
    return null;
  }
  const { data: organization, error: organizationError } = await supabase
    .from("organizations").select("status").eq("id", organizationId).maybeSingle();
  if (organizationError || organization?.status !== "active") return null;
  return { supabase, user };
}
