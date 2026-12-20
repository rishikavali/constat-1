-- Auth inserts the identity first, then writes admin-supplied app_metadata
-- in the same transaction. A deferred trigger's NEW still holds the insert
-- image, so validate the completed row before allowing the transaction to commit.
create or replace function private.require_registration_auth_evidence()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  account record;
begin
  -- Preserve the existing postgres maintenance exception.
  if session_user <> 'postgres' then
    select id, email, raw_app_meta_data, email_confirmed_at
      into strict account
      from auth.users
      where id = new.id;
    perform private.assert_registration_auth_evidence(
      account.id, account.email, account.raw_app_meta_data, account.email_confirmed_at
    );
  end if;
  return new;
end;
$$;

drop trigger auth_users_require_registration_evidence on auth.users;
create constraint trigger auth_users_require_registration_evidence
after insert on auth.users
deferrable initially deferred
for each row execute function private.require_registration_auth_evidence();
