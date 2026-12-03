-- AUTONOMIQ Password Guard
-- Private SHA-256 blocklist and guarded Auth signup hook.
-- The HMAC secret is provisioned separately in Supabase Vault; never commit it.

create table if not exists private.password_blocklist (
  password_sha256 text primary key check (password_sha256 ~ '^[0-9a-f]{64}$'),
  reason text not null default 'common_or_weak_password',
  created_at timestamptz not null default now()
);
alter table private.password_blocklist enable row level security;
revoke all on table private.password_blocklist from public, anon, authenticated;
grant select on table private.password_blocklist to service_role;

create table if not exists private.password_guard_rate_limits (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 0)
);
alter table private.password_guard_rate_limits enable row level security;
revoke all on table private.password_guard_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on table private.password_guard_rate_limits to service_role;

insert into private.password_blocklist(password_sha256,reason) values
('5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8','common_password'),
('15e2b0d3c33891ebb0f1ef609ec419420c20e320ce94c65fbc8c3312448eb225','common_password'),
('ef797c8118f02dfb649607dd5d3f8c7623048c9c063d532cc95c5ed7a898a64f','common_password'),
('daaad6e5604e8e17bd9f108d91e26afe6281dac8fda0091040a7a6d7bd9b43b5','common_password'),
('ef92b778bafe771e89245b89ecbc08a44a4e166c06659911881f383d4473e94f','common_password'),
('240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9','common_password'),
('1c8bfe8f801d79745c4631d09fff36c82aa37fc4cce4fc946683d7b336b63032','common_password'),
('a68349561396ec264a350847024a4521d00beaa3358660c2709a80f31c7acdd0','common_password'),
('e4ad93ca07acb8d908a3aa41e920ea4f4ef4f26e7f86cf8291c5db289780a5ae','common_password'),
('b03ddf3ca2e714a6548e7495e2a03f5e824eaac9837cd7f159c67b90fb4b7342','common_password'),
('19513fdc9da4fb72a4a05eb66917548d3c90ff94d5419e1f2363eea89dfee1dd','common_password'),
('c775e7b757ede630cd0aa1113bd102661ab38829ca52a6422ab782862f268646','common_password'),
('65e84be33532fb784c48129675f9eff3a682b27168c0ea744b2cf58ee02337c5','common_password'),
('6ca13d52ca70c883e0f0bb101e425a89e8624de51db2d2392593af6a84118090','common_password'),
('e48443929f57ec4cb965d358a825849155b2828873c4ed2929fd711bc9f01347','common_password'),
('c20cf9879666a76500bb136af3d0cf4d15683064b3ef5bdad5ced4ca083926ba','common_password'),
('a941a4c4fd0c01cddef61b8be963bf4c1e2b0811c037ce3f1835fddf6ef6c223','common_password')
on conflict (password_sha256) do nothing;

create or replace function public.password_guard_is_blocklisted(p_hash text)
returns boolean language sql security definer
set search_path = pg_catalog, private
as $$ select exists(select 1 from private.password_blocklist where password_sha256 = p_hash); $$;
revoke all on function public.password_guard_is_blocklisted(text) from public, anon, authenticated;
grant execute on function public.password_guard_is_blocklisted(text) to service_role;

create or replace function public.password_guard_consume_rate_limit(p_key_hash text, p_max integer default 8, p_window_seconds integer default 600)
returns boolean language plpgsql security definer
set search_path = pg_catalog, private
as $$
declare v_allowed boolean;
begin
  if p_key_hash !~ '^[0-9a-f]{64}$' or p_max < 1 or p_window_seconds < 1 then return false; end if;
  insert into private.password_guard_rate_limits(key_hash,window_started_at,request_count)
  values(p_key_hash,clock_timestamp(),1)
  on conflict(key_hash) do update set
    window_started_at = case when private.password_guard_rate_limits.window_started_at < clock_timestamp() - make_interval(secs => p_window_seconds) then clock_timestamp() else private.password_guard_rate_limits.window_started_at end,
    request_count = case when private.password_guard_rate_limits.window_started_at < clock_timestamp() - make_interval(secs => p_window_seconds) then 1 else private.password_guard_rate_limits.request_count + 1 end;
  select request_count <= p_max into v_allowed from private.password_guard_rate_limits where key_hash = p_key_hash;
  return coalesce(v_allowed,false);
end;
$$;
revoke all on function public.password_guard_consume_rate_limit(text,integer,integer) from public, anon, authenticated;
grant execute on function public.password_guard_consume_rate_limit(text,integer,integer) to service_role;

-- Configure this function as the Auth > Hooks > Before User Created Postgres hook.
-- It allows Google OAuth, but email signups must carry a valid HMAC generated only
-- by the Password Guard Edge Function after successful local + HIBP checks.
create or replace function public.hook_password_guard_before_user_created(event jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, extensions, vault
as $$
declare
  v_provider text;
  v_email text;
  v_ts bigint;
  v_sig text;
  v_secret text;
  v_expected text;
begin
  v_provider := coalesce(event->'user'->'app_metadata'->>'provider','');
  if v_provider <> 'email' then return '{}'::jsonb; end if;

  v_email := lower(btrim(coalesce(event->'user'->>'email','')));
  v_sig := coalesce(event->'user'->'user_metadata'->>'_autonomiq_pg_sig','');
  begin
    v_ts := (event->'user'->'user_metadata'->>'_autonomiq_pg_ts')::bigint;
  exception when others then v_ts := null;
  end;

  if v_email = '' or v_ts is null
     or abs(extract(epoch from clock_timestamp())::bigint - v_ts) > 300
     or v_sig !~ '^[a-f0-9]{64}$' then
    return jsonb_build_object('error',jsonb_build_object('http_code',403,'message','Email signup must pass AUTONOMIQ Password Guard.'));
  end if;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'autonomiq_password_guard_hook_secret'
  limit 1;

  if v_secret is null then
    return jsonb_build_object('error',jsonb_build_object('http_code',503,'message','Password security verification is unavailable.'));
  end if;

  v_expected := encode(extensions.hmac(convert_to(v_email || ':' || v_ts::text,'UTF8'),convert_to(v_secret,'UTF8'),'sha256'),'hex');
  if v_expected <> v_sig then
    return jsonb_build_object('error',jsonb_build_object('http_code',403,'message','Email signup must pass AUTONOMIQ Password Guard.'));
  end if;
  return '{}'::jsonb;
end;
$$;
revoke all on function public.hook_password_guard_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_password_guard_before_user_created(jsonb) to supabase_auth_admin;
