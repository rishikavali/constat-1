-- Media URLs and storage objects follow the same metric-level read grant as
-- their records. This function is also used by the signed-media RPCs.
create or replace function private.can_access_media_object(object_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare folders text[]; target_organization_id uuid; target_project_id uuid;
begin
  folders := storage.foldername(object_name);
  if cardinality(folders) <> 4
    or folders[3] not in ('diesel', 'accounts', 'issues')
    or object_name !~ '\.jpg$' then return false; end if;
  begin
    target_organization_id := folders[1]::uuid;
    target_project_id := folders[2]::uuid;
    perform folders[4]::uuid;
  exception when invalid_text_representation then return false; end;
  return exists (
    select 1 from public.projects project
    where project.id = target_project_id
      and project.organization_id = target_organization_id
      and private.can_view_tracking_metric(project.id, folders[3])
  );
end;
$$;
