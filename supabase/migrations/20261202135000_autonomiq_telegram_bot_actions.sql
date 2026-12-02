-- AUTONOMIQ Telegram Bot API integration action catalog.
-- Credential secrets are stored by telegram-credentials in Supabase Vault.

update public.node_definitions
set config_schema=jsonb_set(config_schema,'{properties,action,enum}',
'["gmail.send","gmail.search","gmail.get","gmail.reply","gmail.digest","sheets.append","drive.search","drive.upload","calendar.list","calendar.create","chat.postMessage","issues.create","mail.send","whatsapp.send","telegram.sendMessage","telegram.sendPhoto","telegram.sendDocument"]'::jsonb,true),
updated_at=now()
where key='integration';

do $patch$
declare v_def text;
begin
 v_def:=pg_get_functiondef('private.validate_workflow_definition_impl(jsonb)'::regprocedure);
 v_def:=replace(v_def,
 $old$'mail.send','whatsapp.send'$old$,
 $new$'mail.send','whatsapp.send','telegram.sendMessage','telegram.sendPhoto','telegram.sendDocument'$new$);
 execute v_def;
end
$patch$;
