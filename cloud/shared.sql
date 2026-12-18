alter table il_calcio.turns
 add column if not exists channel text not null default 'web' check(channel in ('web','whatsapp','manual')),
 add column if not exists series_id uuid,
 add column if not exists created_at timestamptz not null default now(),
 add column if not exists attendance text check(attendance in ('pending','confirmed','review','expired','absent')),
 add column if not exists confirm_by timestamptz,
 add column if not exists canceled_by text check(canceled_by in ('client','staff','system')),
 add column if not exists request_key uuid unique;
create unique index if not exists contacts_phone_international on il_calcio.contacts(phone) where phone ~ '^\+[1-9][0-9]{7,14}$';
create or replace function il_calcio.book_shared(p_court bigint,p_contact bigint,p_start timestamptz,p_channel text,p_key uuid)
returns bigint language plpgsql security invoker set search_path='' as $$
declare c il_calcio.courts%rowtype; local_start timestamp; result bigint; prev il_calcio.turns%rowtype;
begin
 if p_key is null or p_channel is null then raise exception 'Missing reference'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_key::text,0));
 select * into prev from il_calcio.turns where request_key=p_key;
 if found then
 if (prev.court,prev.contact,prev.starts_at,prev.channel) is distinct from (p_court,p_contact,p_start,p_channel) then raise exception 'Key mismatch'; end if;
 return prev.id;
 end if;
 select * into strict c from il_calcio.courts where id=p_court for share;
 local_start:=p_start at time zone 'America/Argentina/Mendoza';
 if p_start<=now() or date_trunc('hour',local_start)<>local_start or extract(hour from local_start)<c.start_hour or extract(hour from local_start)+1>c.end_hour then raise exception 'Invalid time'; end if;
 insert into il_calcio.turns(court,contact,starts_at,ends_at,total,channel,request_key)
 values(p_court,p_contact,p_start,p_start+interval '1 hour',c.price,p_channel,p_key) returning id into result;
 return result;
end $$;
revoke all on function il_calcio.book_shared(bigint,bigint,timestamptz,text,uuid) from public,anon,authenticated;
create or replace view il_calcio.shared_agenda with (security_invoker=true) as
 select t.*,p.paid,case when canceled then 0 else greatest(total-p.paid,0) end as balance
 from il_calcio.turns t cross join lateral (select coalesce(sum(amount),0) paid from il_calcio.payments where turn_id=t.id) p;
revoke all on il_calcio.shared_agenda from public,anon,authenticated;
