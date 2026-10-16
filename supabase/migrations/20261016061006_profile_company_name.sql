-- Existing organizations_update_admin RLS requires the company's approved
-- Super Admin. Only the display name becomes writable; IDs/status stay fixed.
grant update (name) on public.organizations to authenticated;
