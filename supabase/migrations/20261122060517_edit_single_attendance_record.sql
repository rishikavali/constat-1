-- Allow corrections to an existing mark without replacing the day's roster.
-- Site, metric, date and lifecycle restrictions are enforced by the existing
-- row policies and triggers. The record's identity and field snapshot stay fixed.
grant update (status, notes) on public.technical_attendance to authenticated;

create policy default_tracking_entries_delete_attendance
  on public.default_tracking_entries
  for delete to authenticated
  using (
    metric_id = 'attendance'
    and private.can_enter_tracking_metric(project_id, metric_id)
  );
