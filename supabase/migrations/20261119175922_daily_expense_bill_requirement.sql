begin;

-- The compact expense form does not collect these legacy account fields.
alter table public.account_entries
  alter column category_id drop not null,
  alter column payment_mode drop not null,
  alter column party drop not null,
  add constraint account_receipt_details_required check (
    entry_type <> 'receipt' or (
      category_id is not null and payment_mode is not null and party is not null
    )
  );

-- Older expenses remain editable without backfilling a bill. The existing
-- media trigger still validates the path, upload and ownership of any bill.
create function private.require_new_expense_bill()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.entry_type = 'expense'
    and (tg_op = 'INSERT' or old.entry_type <> new.entry_type)
    and nullif(btrim(new.photo), '') is null
  then
    raise exception 'Upload a bill photo before recording an expense.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke execute on function private.require_new_expense_bill() from public, anon, authenticated;
create trigger account_entries_require_new_expense_bill
before insert or update of entry_type, photo on public.account_entries
for each row execute function private.require_new_expense_bill();

commit;
