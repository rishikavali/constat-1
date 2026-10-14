-- The shared material form no longer collects consumption area.
-- Retain the column, its enum and all historical values; change no rows.
set local lock_timeout = '5s';
alter table public.material_transactions
  drop constraint material_transactions_area_check,
  add constraint material_transactions_area_check check (
    material = 'steel'
    or (consumption_area is null and not legacy_area_missing)
  );
