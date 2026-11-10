-- A machine's chosen unit applies to future readings. Existing machines and
-- diesel logs remain unset so historical readings are never relabelled.
alter table public.machines
  add column meter_unit text;

alter table public.machines
  add constraint machines_meter_unit_check
  check (meter_unit is null or meter_unit in ('Hours', 'Kilometres'));

alter table public.diesel_logs
  add column meter_unit text;

alter table public.diesel_logs
  add constraint diesel_logs_meter_unit_check
  check (meter_unit is null or (btrim(meter_unit) <> '' and char_length(meter_unit) <= 50));

alter table public.default_tracking_entries
  add column meter_unit text;

alter table public.default_tracking_entries
  add constraint default_tracking_entries_meter_unit_check
  check (meter_unit is null or (metric_id = 'diesel' and btrim(meter_unit) <> '' and char_length(meter_unit) <= 50));
