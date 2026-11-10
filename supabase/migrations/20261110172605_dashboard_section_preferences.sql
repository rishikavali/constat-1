-- Retain selected_ids for legacy shared choices. Null section arrays identify
-- rows that have not yet been split; empty arrays mean explicitly hide all.
alter table public.dashboard_total_preferences
  add column daily_selected_ids text[],
  add column daily_offered_ids text[],
  add column standing_selected_ids text[],
  add column standing_offered_ids text[];

alter table public.dashboard_total_preferences
  add constraint dashboard_daily_selected_limit check (cardinality(daily_selected_ids) <= 500),
  add constraint dashboard_daily_offered_limit check (cardinality(daily_offered_ids) <= 500),
  add constraint dashboard_standing_selected_limit check (cardinality(standing_selected_ids) <= 500),
  add constraint dashboard_standing_offered_limit check (cardinality(standing_offered_ids) <= 500);
