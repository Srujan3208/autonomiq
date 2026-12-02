-- Align editor node configuration schemas with deployed workflow worker capabilities.
update public.node_definitions
set config_schema='{"type":"object","properties":{"action":{"type":"string","enum":["gmail.send","gmail.search","gmail.get","gmail.reply","gmail.digest","sheets.append","drive.search","drive.upload","calendar.list","calendar.create","chat.postMessage","issues.create","mail.send","outlook.search","outlook.get","outlook.reply","outlook.calendar.list","outlook.calendar.create","onedrive.search","onedrive.upload","whatsapp.send","telegram.sendMessage","telegram.sendPhoto","telegram.sendDocument","discord.sendMessage","twilio.sendSms"]},"integrationId":{"type":"string","format":"uuid"},"payload":{"type":"object"}}}'::jsonb,
updated_at=now()
where key='integration';

update public.node_definitions
set config_schema='{"type":"object","required":["format","title"],"properties":{"title":{"type":"string","maxLength":200,"minLength":1},"format":{"type":"string","enum":["pdf","docx","xlsx","pptx"]},"content":{"type":"string","maxLength":100000},"fileName":{"type":"string","maxLength":120},"includeTimestamp":{"type":"boolean","default":true},"columns":{"type":"array","maxItems":100,"items":{"type":"string","maxLength":200}},"rows":{"type":"array","maxItems":50000},"sheetName":{"type":"string","maxLength":31},"slides":{"type":"array","minItems":1,"maxItems":100},"pageSize":{"type":"string","enum":["A4","Letter"]}}}'::jsonb,
updated_at=now()
where key='document';
