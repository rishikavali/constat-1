-- Mobile runtime state on the staging project. This schema is outside the Data API.
create schema constat_mobile;
revoke all on schema constat_mobile from public, anon, authenticated, service_role;

create table constat_mobile.sessions (
    id text primary key check (id ~ '^[0-9a-f]{64}$'),
    expires_at timestamptz not null,
    auth_state bytea not null
);

alter table constat_mobile.sessions enable row level security;
revoke all on constat_mobile.sessions from public, anon, authenticated, service_role;
create index mobile_sessions_expiry_idx on constat_mobile.sessions (expires_at);
