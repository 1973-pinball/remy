-- Review state is separate from notification delivery. Existing rows stay pending.
alter table public.remy_access_requests
  add column access_status text not null default 'pending' check(access_status in ('pending','approved','denied')),
  add column reviewed_at timestamptz,
  add column reviewed_by uuid references auth.users(id),
  add constraint remy_access_review_consistent check (
    (access_status='pending' and reviewed_at is null and reviewed_by is null)
    or (access_status in ('approved','denied') and reviewed_at is not null and reviewed_by is not null)
  );

-- Server-only. The application authenticates and verifies the configured operator
-- before calling; browser roles cannot invoke this or update the request table.
create function public.remy_review_access_request(p_actor uuid, p_user uuid, p_decision text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved public.remy_access_requests;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'REMY_FORBIDDEN'; end if;
  if p_actor is null or p_user is null or p_actor=p_user or p_decision is null or p_decision not in ('approved','denied')
    or not exists(select 1 from auth.users u where u.id=p_actor and u.email_confirmed_at is not null)
  then raise exception 'REMY_INVALID_ACCESS_DECISION'; end if;
  select * into saved from public.remy_access_requests where user_id=p_user for update;
  if not found then raise exception 'REMY_ACCESS_REQUEST_MISSING'; end if;
  if p_decision='approved' and (
    not exists(select 1 from auth.users u where u.id=p_user and lower(trim(u.email))=saved.email and u.email_confirmed_at is not null)
    or not exists(select 1 from auth.identities i where i.user_id=p_user and i.provider='google')
  ) then raise exception 'REMY_ACCESS_IDENTITY_REQUIRED'; end if;
  if saved.access_status=p_decision then return to_jsonb(saved); end if;
  if saved.access_status <> 'pending' then raise exception 'REMY_ACCESS_ALREADY_REVIEWED'; end if;
  update public.remy_access_requests set access_status=p_decision, reviewed_at=now(), reviewed_by=p_actor
    where user_id=p_user returning * into saved;
  return to_jsonb(saved);
end $$;
revoke all on function public.remy_review_access_request(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.remy_review_access_request(uuid,uuid,text) to service_role;
