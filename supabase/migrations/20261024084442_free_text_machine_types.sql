-- Preserve machine IDs and relationships while replacing the closed type enum.
-- Convert legacy enum keys to the names already shown in the application.
alter table public.machines
  alter column type type text
  using case type::text
    when 'excavator' then 'Excavator'
    when 'concrete_mixer' then 'Concrete Mixer'
    when 'tractor' then 'Tractor'
    else type::text
  end;

create function private.normalize_machine_type()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.type := btrim(new.type);
  return new;
end;
$$;

create trigger a0_normalize_machine_type
  before insert or update of type on public.machines
  for each row execute function private.normalize_machine_type();

alter table public.machines
  add constraint machines_type_required_check
  check (type = btrim(type) and type <> '' and char_length(type) <= 200);
