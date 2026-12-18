do $migration$
declare
  definition text := pg_get_functiondef('private.protect_custom_tracking_definition()'::regprocedure);
  delete_branch text := 'if tg_op = ''DELETE'' then';
begin
  if strpos(definition, delete_branch) = 0 then
    raise exception 'Review the custom tracking history guard before restoring site purge authorization.';
  end if;
  -- Only the verified site finalizer creates this site-scoped authorization.
  -- Ordinary metric deletion still follows the existing history checks.
  execute replace(definition, delete_branch, delete_branch ||
    E'\n    if private.site_purge_authorized(old.project_id) then return old; end if;');
end;
$migration$;
