-- Privacy-preserving per-user IP security telemetry.
-- Only keyed HMAC fingerprints are persisted; raw client IP addresses are never stored.
create table if not exists public.user_ip_activity (
  user_id uuid not null references auth.users(id) on delete cascade,
  ip_fingerprint text not null check (ip_fingerprint ~ '^[a-f0-9]{64}$'),
  user_agent_fingerprint text check (user_agent_fingerprint is null or user_agent_fingerprint ~ '^[a-f0-9]{64}$'),
  last_path text not null default '/',
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  request_count bigint not null default 1 check (request_count >= 1),
  expires_at timestamptz not null default (now() + interval '90 days'),
  primary key (user_id, ip_fingerprint)
);

create index if not exists user_ip_activity_expiry_idx
  on public.user_ip_activity (expires_at);
create index if not exists user_ip_activity_user_last_seen_idx
  on public.user_ip_activity (user_id, last_seen_at desc);

alter table public.user_ip_activity enable row level security;
revoke all on table public.user_ip_activity from anon, authenticated;
grant select, insert, update on table public.user_ip_activity to authenticated;

drop policy if exists user_ip_activity_select_own on public.user_ip_activity;
drop policy if exists user_ip_activity_insert_own on public.user_ip_activity;
drop policy if exists user_ip_activity_update_own on public.user_ip_activity;
create policy user_ip_activity_select_own on public.user_ip_activity
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy user_ip_activity_insert_own on public.user_ip_activity for insert to authenticated with check (user_id = (select auth.uid()));
create policy user_ip_activity_update_own on public.user_ip_activity for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create or replace function public.record_user_ip_activity(
  p_ip_fingerprint text,
  p_user_agent_fingerprint text,
  p_path text
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if p_ip_fingerprint is null or p_ip_fingerprint !~ '^[a-f0-9]{64}$' then
    raise exception 'invalid IP fingerprint' using errcode = '22023';
  end if;
  if p_user_agent_fingerprint is not null and p_user_agent_fingerprint !~ '^[a-f0-9]{64}$' then
    raise exception 'invalid user-agent fingerprint' using errcode = '22023';
  end if;

  insert into public.user_ip_activity (
    user_id, ip_fingerprint, user_agent_fingerprint, last_path,
    first_seen_at, last_seen_at, request_count, expires_at
  ) values (
    v_user_id, p_ip_fingerprint, p_user_agent_fingerprint,
    left(coalesce(nullif(p_path, ''), '/'), 200),
    now(), now(), 1, now() + interval '90 days'
  )
  on conflict (user_id, ip_fingerprint) do update
    set user_agent_fingerprint = excluded.user_agent_fingerprint,
        last_path = excluded.last_path,
        last_seen_at = now(),
        request_count = least(public.user_ip_activity.request_count + 1, 2147483647),
        expires_at = now() + interval '90 days'
  where public.user_ip_activity.last_seen_at < now() - interval '5 minutes';
end;
$$;

revoke execute on function public.record_user_ip_activity(text, text, text) from public, anon;
grant execute on function public.record_user_ip_activity(text, text, text) to authenticated;

create or replace function public.cleanup_expired_user_ip_activity()
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_deleted bigint;
begin
  delete from public.user_ip_activity where expires_at < now();
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
revoke execute on function public.cleanup_expired_user_ip_activity() from public, anon, authenticated;
grant execute on function public.cleanup_expired_user_ip_activity() to service_role;
