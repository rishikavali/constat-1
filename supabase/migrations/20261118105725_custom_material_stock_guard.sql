-- Site-created Materials trackers use the existing custom metric and entry
-- tables. Validate stock on the write path, including direct Data API writes.
create function private.validate_custom_material_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  definition public.custom_tracking_definitions;
  material_unit text;
  quantity numeric;
  balance numeric;
begin
  select * into definition from public.custom_tracking_definitions
    where id = new.definition_id and project_id = new.project_id and organization_id = new.organization_id
    for update;
  if definition.id is null then return new; end if;
  if not exists (
    select 1 from public.project_tracking_workspaces workspace,
      jsonb_array_elements(workspace.custom_items) item
    where workspace.project_id = new.project_id
      and item->>'definitionId' = new.definition_id::text
      and item->>'group' = 'Materials'
  ) or not exists (
    select 1 from jsonb_array_elements(definition.parameters) field
    where field->>'id' = 'type' and field->>'dataType' = 'text' and field->>'required' = 'true'
  ) or not exists (
    select 1 from jsonb_array_elements(definition.parameters) field
    where field->>'id' = 'quantity' and field->>'dataType' = 'number' and field->>'required' = 'true'
  ) or not exists (
    select 1 from jsonb_array_elements(definition.parameters) field
    where field->>'id' = 'supplier' and field->>'dataType' = 'text'
  ) or not exists (
    select 1 from jsonb_array_elements(definition.parameters) field
    where field->>'id' = 'reference' and field->>'dataType' = 'text'
  ) or not exists (
    select 1 from jsonb_array_elements(definition.parameters) field
    where field->>'id' = 'notes' and field->>'dataType' = 'text'
  ) then return new; end if;

  if coalesce(new.parameter_values->>'type', '') not in ('Received', 'Consumed') then
    raise exception 'Choose Received or Consumed.' using errcode = '23514';
  end if;
  if coalesce(new.parameter_values->>'quantity', '') !~ '^([0-9]+(\.[0-9]*)?|\.[0-9]+)$' then
    raise exception 'Quantity must be a positive number.' using errcode = '23514';
  end if;
  quantity := (new.parameter_values->>'quantity')::numeric;
  if quantity <= 0 or quantity > 1000000000000 then
    raise exception 'Quantity must be a positive number.' using errcode = '23514';
  end if;
  select field->>'unit' into material_unit
    from jsonb_array_elements(coalesce(new.definition_snapshot->'parameters', definition.parameters)) field
    where field->>'id' = 'quantity';
  if material_unit is null then raise exception 'Quantity unit is missing.' using errcode = '23514'; end if;

  select coalesce(sum(case when entry.parameter_values->>'type' = 'Received'
    then (entry.parameter_values->>'quantity')::numeric
    else -(entry.parameter_values->>'quantity')::numeric end), 0)
    into balance
    from public.custom_tracking_entries entry
    where entry.project_id = new.project_id and entry.definition_id = new.definition_id
      and entry.id <> new.id and entry.archived_at is null
      and entry.parameter_values->>'type' in ('Received', 'Consumed')
      and coalesce((select field->>'unit' from jsonb_array_elements(
        coalesce(entry.definition_snapshot->'parameters', definition.parameters)) field
        where field->>'id' = 'quantity'), '') = material_unit
      and coalesce(entry.parameter_values->>'quantity', '') ~ '^([0-9]+(\.[0-9]*)?|\.[0-9]+)$';
  if balance + (case when new.parameter_values->>'type' = 'Received' then quantity else -quantity end) < -0.000001 then
    raise exception 'Insufficient stock in %. Incompatible units are kept separate.', material_unit using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.validate_custom_material_stock() from public, anon, authenticated;
create trigger custom_tracking_entries_validate_material_stock
before insert or update on public.custom_tracking_entries
for each row execute function private.validate_custom_material_stock();
