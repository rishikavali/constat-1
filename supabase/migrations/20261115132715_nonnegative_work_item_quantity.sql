-- Keep historical values untouched; reject negative quantities only on new writes.
-- The work-item field IDs identify this workflow independently of its name or unit.
create function private.validate_work_item_quantity()
returns trigger language plpgsql set search_path = '' as $$
declare
  quantity_text text;
begin
  if coalesce(new.definition_snapshot->'parameters', '[]'::jsonb) @>
    '[{"id":"work_sheet_quantity","dataType":"number"},
      {"id":"work_sheet_remarks","dataType":"text"},
      {"id":"work_sheet_removed","dataType":"yes_no"}]'::jsonb then
    quantity_text := btrim(coalesce(new.parameter_values->>'work_sheet_quantity', ''));
    if quantity_text ~ '^[-+]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][-+]?[0-9]+)?$'
      and quantity_text::numeric < 0 then
      raise exception 'Quantity executed must be 0 or greater' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.validate_work_item_quantity() from public, anon, authenticated;

-- The established validator sets the snapshot first; this trigger runs after it.
create trigger custom_tracking_entries_validate_work_quantity
before insert or update on public.custom_tracking_entries
for each row execute function private.validate_work_item_quantity();
