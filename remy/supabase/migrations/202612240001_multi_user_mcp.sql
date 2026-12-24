-- A public OAuth client registration identifies an application, not a user's
-- identity. Only explicitly shared trusted clients can be used by approved
-- accounts. Grants, authorization codes, families, tokens and guards stay
-- scoped to the authenticated journal owner.
alter table public.remy_mcp_clients add column shared_with_approved boolean not null default false;

-- Only the existing, verified Remy ChatGPT registration is shared in production.
-- No arbitrary registered application is automatically made available.
update public.remy_mcp_clients set shared_with_approved=true
where client_id='80052d0c-a605-4602-88db-7e0e4c7038ab'
  and name='Remy Mux for ChatGPT'
  and resource='https://remy-mux.vercel.app/api/mcp'
  and redirect_uris=array['https://chatgpt.com/connector_platform_oauth_redirect']
  and enabled;

create function public.remy_mcp_client_permitted(p_client uuid,p_owner uuid)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists(
    select 1 from public.remy_mcp_clients c
    where c.client_id=p_client and c.enabled and (
      c.owner=p_owner or (c.shared_with_approved and exists(
        select 1 from public.remy_access_requests r join auth.users u on u.id=r.user_id
        where r.user_id=p_owner and r.access_status='approved'
          and u.email_confirmed_at is not null and r.email=lower(trim(u.email))
          and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
          and exists(select 1 from auth.identities i where i.user_id=u.id and i.provider='google')
      ))
    )
  );
$$;
revoke all on function public.remy_mcp_client_permitted(uuid,uuid) from public,anon,authenticated;
grant execute on function public.remy_mcp_client_permitted(uuid,uuid) to service_role;

create or replace function public.remy_mcp_decide_authorization(
  p_owner uuid,p_id uuid,p_approve boolean,p_code_hash text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.remy_mcp_authorizations;c public.remy_mcp_clients;v bigint;
begin
 perform public.remy_assert_writable(p_owner,null);
 select * into a from public.remy_mcp_authorizations where id=p_id for update;
 if not found or a.used_at is not null or a.expires_at<=now() then raise exception 'REMY_OAUTH_EXPIRED'; end if;
 select * into c from public.remy_mcp_clients where client_id=a.client_id and enabled and public.remy_mcp_client_permitted(a.client_id,p_owner);
 if not found or c.resource<>a.resource or not(a.redirect_uri=any(c.redirect_uris)) then raise exception 'REMY_OAUTH_CLIENT_DENIED'; end if;
 if p_approve then
   insert into public.remy_mcp_grants(owner,client_id,scopes) values(p_owner,c.client_id,a.scopes) on conflict(owner,client_id) do update set scopes=excluded.scopes,version=remy_mcp_grants.version+1,approved_at=now(),revoked_at=null returning version into v;
   perform public.remy_mcp_bump_guard(p_owner,true);
   insert into public.remy_mcp_codes(hash,owner,client_id,grant_version,redirect_uri,resource,scopes,challenge) values(p_code_hash,p_owner,c.client_id,v,a.redirect_uri,a.resource,a.scopes,a.challenge);
 end if;
 update public.remy_mcp_authorizations set used_at=now() where id=p_id;
 return jsonb_build_object('redirect_uri',a.redirect_uri,'state',a.state,'approved',p_approve);
end $$;

create or replace function public.remy_mcp_exchange_code(
  p_client uuid,p_code_hash text,p_redirect text,p_resource text,p_challenge text,
  p_access_hash text,p_refresh_hash text,p_family uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.remy_mcp_codes;g public.remy_mcp_grants;
begin
 select * into c from public.remy_mcp_codes where hash=p_code_hash;
 if not found then return '{"error":"invalid_grant"}'; end if;
 perform public.remy_assert_writable(c.owner,null);
 select * into c from public.remy_mcp_codes where hash=p_code_hash for update;
 if c.client_id is distinct from p_client or c.redirect_uri is distinct from p_redirect or c.resource is distinct from p_resource or c.challenge is distinct from p_challenge or c.expires_at<=now() then return '{"error":"invalid_grant"}'; end if;
 if c.used_at is not null then
   update public.remy_mcp_families set revoked_at=now() where id=c.family;
   perform public.remy_mcp_bump_guard(c.owner);
   return '{"error":"invalid_grant"}';
 end if;
 select * into g from public.remy_mcp_grants where owner=c.owner and client_id=c.client_id and version=c.grant_version and revoked_at is null;
 if not found or not exists(select 1 from public.remy_mcp_clients where client_id=c.client_id and enabled and public.remy_mcp_client_permitted(c.client_id,c.owner) and resource=p_resource and p_redirect=any(redirect_uris)) then return '{"error":"invalid_grant"}'; end if;
 insert into public.remy_mcp_families(id,owner,client_id,grant_version) values(p_family,c.owner,c.client_id,c.grant_version);
 insert into public.remy_mcp_tokens(hash,family,kind,scopes,resource,expires_at) values(p_access_hash,p_family,'access',c.scopes,c.resource,now()+interval '10 minutes'),(p_refresh_hash,p_family,'refresh',c.scopes,c.resource,now()+interval '30 days');
 update public.remy_mcp_codes set used_at=now(),family=p_family where hash=p_code_hash;
 return jsonb_build_object('scope',array_to_string(c.scopes,' '),'expires_in',600);
end $$;

create or replace function public.remy_mcp_refresh_token(
  p_client uuid,p_refresh_hash text,p_resource text,p_access_hash text,p_next_refresh_hash text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.remy_mcp_tokens;f public.remy_mcp_families;
begin
 select * into t from public.remy_mcp_tokens where hash=p_refresh_hash and kind='refresh';
 if not found then return '{"error":"invalid_grant"}'; end if;
 select * into f from public.remy_mcp_families where id=t.family;
 perform public.remy_assert_writable(f.owner,null);
 select * into t from public.remy_mcp_tokens where hash=p_refresh_hash for update;
 select * into f from public.remy_mcp_families where id=t.family for update;
 if f.client_id is distinct from p_client or t.resource is distinct from p_resource or f.revoked_at is not null or f.expires_at<=now() or t.expires_at<=now() then return '{"error":"invalid_grant"}'; end if;
 if t.used_at is not null then
   update public.remy_mcp_families set revoked_at=now() where id=f.id;
   perform public.remy_mcp_bump_guard(f.owner);
   return '{"error":"invalid_grant"}';
 end if;
 if not exists(select 1 from public.remy_mcp_grants where owner=f.owner and client_id=f.client_id and version=f.grant_version and revoked_at is null) or not exists(select 1 from public.remy_mcp_clients where client_id=f.client_id and enabled and resource=p_resource and public.remy_mcp_client_permitted(f.client_id,f.owner)) then return '{"error":"invalid_grant"}'; end if;
 update public.remy_mcp_tokens set used_at=now() where hash=p_refresh_hash;
 insert into public.remy_mcp_tokens(hash,family,kind,scopes,resource,expires_at) values(p_access_hash,f.id,'access',t.scopes,t.resource,least(f.expires_at,now()+interval '10 minutes')),(p_next_refresh_hash,f.id,'refresh',t.scopes,t.resource,f.expires_at);
 return jsonb_build_object('scope',array_to_string(t.scopes,' '),'expires_in',least(600,greatest(0,floor(extract(epoch from(f.expires_at-now()))))));
end $$;

create or replace function public.remy_mcp_authorize_token(p_hash text,p_resource text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.remy_mcp_tokens;f public.remy_mcp_families;captured_guard jsonb;
begin
 select * into t from public.remy_mcp_tokens where hash=p_hash and kind='access';
 if not found then return null; end if;
 select * into f from public.remy_mcp_families where id=t.family;
 perform public.remy_assert_owner(f.owner);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(f.owner::text,0));
 select * into t from public.remy_mcp_tokens where hash=p_hash;
 select * into f from public.remy_mcp_families where id=t.family;
 if t.expires_at<=now() or t.resource<>p_resource or f.revoked_at is not null or f.expires_at<=now() then return null; end if;
 if not exists(select 1 from public.remy_mcp_grants where owner=f.owner and client_id=f.client_id and version=f.grant_version and revoked_at is null) or not exists(select 1 from public.remy_mcp_clients where client_id=f.client_id and enabled and public.remy_mcp_client_permitted(f.client_id,f.owner) and resource=p_resource) then return null; end if;
 captured_guard:=public.remy_operation_state(f.owner,'remy-mcp');
 if coalesce((captured_guard->>'disabled')::boolean,true) then return null; end if;
 return jsonb_build_object('owner',f.owner,'client_id',f.client_id,'scopes',t.scopes,'guard',captured_guard);
end $$;
