-- Next route names can contain URL-encoded spaces, for example Site%20Operations.
alter table public.feedback_submissions
  drop constraint feedback_submissions_page_path_check,
  add constraint feedback_submissions_page_path_check
    check (char_length(page_path) between 1 and 200
      and page_path ~ '^/([A-Za-z0-9/_-]|%[0-9A-Fa-f]{2})*$');
