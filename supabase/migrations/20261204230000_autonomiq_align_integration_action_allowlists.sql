-- Keep the database validator, workflow editor schema and execution worker in sync.
update public.node_definitions
set config_schema = jsonb_set(
  coalesce(config_schema, '{}'::jsonb),
  '{properties,action,enum}',
  '["gmail.send","gmail.search","gmail.get","gmail.reply","gmail.digest","sheets.append","drive.search","drive.upload","calendar.list","calendar.create","youtube.search","youtube.comment","chat.postMessage","issues.create","mail.send","outlook.search","outlook.get","outlook.reply","outlook.calendar.list","outlook.calendar.create","onedrive.search","onedrive.upload","whatsapp.send","telegram.sendMessage","telegram.sendPhoto","telegram.sendDocument","discord.sendMessage","twilio.sendSms","web.search","browser.open","browser.inspect"]'::jsonb,
  true
),
updated_at = now()
where key = 'integration';

do $patch$
declare
  v_def text;
  v_old text := $old$'gmail.send','gmail.search','gmail.get','gmail.reply','gmail.digest','sheets.append','drive.search','drive.upload','calendar.list','calendar.create','chat.postMessage','issues.create','mail.send','outlook.search','outlook.get','outlook.reply','outlook.calendar.list','outlook.calendar.create','onedrive.search','onedrive.upload','whatsapp.send','telegram.sendMessage','telegram.sendPhoto','telegram.sendDocument','discord.sendMessage','twilio.sendSms','discord.sendMessage','twilio.sendSms'$old$;
  v_new text := $new$'gmail.send','gmail.search','gmail.get','gmail.reply','gmail.digest','sheets.append','drive.search','drive.upload','calendar.list','calendar.create','youtube.search','youtube.comment','chat.postMessage','issues.create','mail.send','outlook.search','outlook.get','outlook.reply','outlook.calendar.list','outlook.calendar.create','onedrive.search','onedrive.upload','whatsapp.send','telegram.sendMessage','telegram.sendPhoto','telegram.sendDocument','discord.sendMessage','twilio.sendSms','web.search','browser.open','browser.inspect'$new$;
begin
  v_def := pg_get_functiondef('private.validate_workflow_definition_impl(jsonb)'::regprocedure);
  if position(v_old in v_def) = 0 then
    raise exception 'Expected workflow integration action allowlist was not found; refusing to overwrite validator';
  end if;
  v_def := replace(v_def, v_old, v_new);
  execute v_def;
end
$patch$;
