-- Deploy the website using the narrow deletion RPCs before applying this.
-- A table delete cannot distinguish Clear day from a one-mark day in RLS.
revoke delete on public.technical_attendance from public, anon, authenticated;
