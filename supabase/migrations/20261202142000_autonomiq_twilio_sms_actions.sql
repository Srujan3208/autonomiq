-- AUTONOMIQ Twilio SMS action catalog.
-- Twilio credentials are verified by the credentials Edge Function and stored in Vault.

update public.node_definitions
set config_schema=jsonb_set(config_schema,'{properties,action,enum}',
'["gmail.send","gmail.search","gmail.get","gmail.reply","gmail.digest","sheets.append","drive.search","drive.upload","calendar.list","calendar.create","chat.postMessage","issues.create","mail.send","outlook.search","outlook.get","outlook.reply","outlook.calendar.list","outlook.calendar.create","onedrive.search","onedrive.upload","whatsapp.send","telegram.sendMessage","telegram.sendPhoto","telegram.sendDocument","discord.sendMessage","twilio.sendSms"]'::jsonb,true),
updated_at=now()
where key='integration';

do $patch$
declare v_def text;
begin
 v_def:=pg_get_functiondef('private.validate_workflow_definition_impl(jsonb)'::regprocedure);
 if position($needle
 execute v_def;
end
$patch$;
twilio.sendSms'$needle$ in v_def)=0 then\n  v_def:=replace(v_def,$old
 execute v_def;
end
$patch$;
discord.sendMessage'$old$,$new
 execute v_def;
end
$patch$;
discord.sendMessage','twilio.sendSms'$new$);\n end if;
 execute v_def;
end
$patch$;
