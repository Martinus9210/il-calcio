create function il_calcio.current_profile() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  profile il_calcio.profiles%rowtype;
begin
  if uid is null or not exists (
    select 1 from auth.users u join auth.sessions s on s.user_id=u.id
    where u.id=uid and s.id=(auth.jwt()->>'session_id')::uuid
      and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until < now())
      and (s.not_after is null or s.not_after>now())
  ) then raise exception 'Verified session required' using errcode='42501'; end if;
  insert into il_calcio.profiles(id,username,role)
  values(uid,'u_'||replace(uid::text,'-',''),'cliente') on conflict(id) do nothing;
  select * into strict profile from il_calcio.profiles where id=uid;
  return jsonb_build_object('id',profile.id,'role',profile.role,'username',profile.username);
end $$;
revoke all on function il_calcio.current_profile() from public,anon,authenticated;
grant usage on schema il_calcio to authenticated;
grant execute on function il_calcio.current_profile() to authenticated;
create function public.il_calcio_me() returns jsonb language sql security invoker set search_path='' as $$
 select il_calcio.current_profile()
$$;
revoke all on function public.il_calcio_me() from public,anon,authenticated;
grant execute on function public.il_calcio_me() to authenticated;
