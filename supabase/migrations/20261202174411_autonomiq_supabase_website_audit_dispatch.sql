do $$
declare existing_id bigint;
begin
  select jobid into existing_id from cron.job where jobname = 'autonomiq-website-audit-dispatch';
  if existing_id is not null then
    perform cron.unschedule(existing_id);
  end if;
  perform cron.schedule(
    'autonomiq-website-audit-dispatch',
    '15 seconds',
    $cmd$
      select net.http_post(
        url := 'https://bfcqbiewvpngscjybosp.supabase.co/functions/v1/website-audit-worker',
        headers := jsonb_build_object(
          'Content-Type','application/json',
          'apikey','sb_publishable_4q9PhWMD1x1goQ91z5oynA_RFLjSc8F',
          'Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='autonomiq_workflow_dispatch_token')
        ),
        body := jsonb_build_object('limit',1),
        timeout_milliseconds := 55000
      );
    $cmd$
  );
end $$;
