-- 40001 means a transient serialization failure to PostgREST 14 and is retried.
-- Editor conflicts require user action; return HTTP 409 without retrying the RPC.
-- Changes only this function body; signature, ACLs and all records stay unchanged.
do $migration$
declare definition text;
begin
 select pg_get_functiondef('public.save_tracking_metric(uuid,uuid,text,text,jsonb,text,public.active_status,text,timestamptz,timestamptz)'::regprocedure) into definition;
 if (length(definition)-length(replace(definition, 'errcode=''40001''', '')))/length('errcode=''40001''') <> 5 then
  raise exception 'Review tracking conflict guards before migrating.';
 end if;
 execute replace(definition,'errcode=''40001''','errcode=''PT409''');
end;
$migration$;
