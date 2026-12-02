-- AUTONOMIQ: align persisted workflow validation with the live executor.
-- Safe, additive registry updates; no workflow or customer data is modified.

update public.node_definitions
set config_schema = '{
  "type":"object",
  "required":["format","title"],
  "properties":{
    "title":{"type":"string","maxLength":200,"minLength":1},
    "format":{"type":"string","enum":["pdf","docx","xlsx","pptx"]},
    "content":{"type":"string","maxLength":100000},
    "fileName":{"type":"string","maxLength":120},
    "includeTimestamp":{"type":"boolean","default":true},
    "columns":{"type":"array","maxItems":100,"items":{"type":"string","maxLength":200}},
    "rows":{"type":"array","maxItems":50000},
    "sheetName":{"type":"string","maxLength":31},
    "slides":{"type":"array","minItems":1,"maxItems":100},
    "pageSize":{"type":"string","enum":["A4","Letter"]}
  }
}'::jsonb,
aliases = array['pdf','docx','xlsx','pptx','report','document.generate','document'],
updated_at = now()
where key = 'document';

update public.node_definitions
set config_schema = jsonb_set(
  config_schema,
  '{properties,action,enum}',
  '["gmail.send","gmail.search","gmail.get","gmail.reply","gmail.digest","sheets.append","drive.search","drive.upload","calendar.list","calendar.create","chat.postMessage","issues.create","mail.send","whatsapp.send"]'::jsonb,
  true
),
updated_at = now()
where key = 'integration';

-- Patch the existing validator without replacing its complete, project-specific graph logic.
do $patch$
declare
  v_def text;
  v_original text;
begin
  v_def := pg_get_functiondef('private.validate_workflow_definition_impl(jsonb)'::regprocedure);
  v_original := v_def;

  v_def := replace(v_def,
    $old$'gmail.send','gmail.search','gmail.get','gmail.reply','gmail.digest','sheets.append','chat.postMessage','issues.create','mail.send','whatsapp.send'$old$,
    $new$'gmail.send','gmail.search','gmail.get','gmail.reply','gmail.digest','sheets.append','drive.search','drive.upload','calendar.list','calendar.create','chat.postMessage','issues.create','mail.send','whatsapp.send'$new$);

  -- PostgreSQL treats an untyped string literal in array concatenation as an array literal.
  -- Explicit array_append avoids malformed-array errors on valid workflow warnings and errors.
  v_def := replace(v_def,
    $old$v_errors := v_errors || 'A node is missing an id'$old$,
    $new$v_errors := array_append(v_errors, 'A node is missing an id')$new$);
  v_def := replace(v_def,
    $old$v_errors := v_errors || 'Workflow contains a connection to a missing node'$old$,
    $new$v_errors := array_append(v_errors, 'Workflow contains a connection to a missing node')$new$);
  v_def := replace(v_def,
    $old$v_errors := v_errors || 'Workflow graph contains a cycle'$old$,
    $new$v_errors := array_append(v_errors, 'Workflow graph contains a cycle')$new$);
  v_def := replace(v_def,
    $old$v_warnings := v_warnings || 'No trigger node: the workflow can only be started manually or via API'$old$,
    $new$v_warnings := array_append(v_warnings, 'No trigger node: the workflow can only be started manually or via API')$new$);

  if v_def = v_original then
    raise exception 'AUTONOMIQ validator patch found no applicable source changes';
  end if;
  execute v_def;
end
$patch$;
