-- Daily retention cleanup for pseudonymous IP activity (90-day TTL).
do $$
begin
  if not exists (select 1 from cron.job where jobname = 'cleanup-user-ip-activity') then
    perform cron.schedule(
      'cleanup-user-ip-activity',
      '17 3 * * *',
      'select public.cleanup_expired_user_ip_activity();'
    );
  end if;
end
$$;
