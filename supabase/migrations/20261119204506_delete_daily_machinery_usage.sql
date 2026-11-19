create policy default_tracking_entries_delete_machinery_usage
  on public.default_tracking_entries
  for delete to authenticated
  using (
    metric_id = 'daily-machinery-usage'
    and private.can_enter_tracking_metric(project_id, metric_id)
  );

create policy default_tracking_entries_delete_work_diary
  on public.default_tracking_entries
  for delete to authenticated
  using (
    metric_id = 'daily-work-notes'
    and private.can_enter_tracking_metric(project_id, metric_id)
  );
