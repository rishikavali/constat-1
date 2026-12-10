set local lock_timeout = '5s';

-- Keep the virtual legacy registers and their stable IDs on existing sites.
-- Sites created after this migration use only explicitly added materials.
alter table public.projects
  add column legacy_material_defaults boolean not null default true;
alter table public.projects
  alter column legacy_material_defaults set default false;
