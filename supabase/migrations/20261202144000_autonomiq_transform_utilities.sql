-- AUTONOMIQ safe, non-eval transform operations.
-- All transformations are deterministic and bounded; no arbitrary JavaScript is evaluated.

update public.node_definitions
set config_schema='{
 "type":"object",
 "properties":{
  "operation":{"type":"string","enum":["map","filter","split","merge","sort","unique","aggregate","template","parse_json","stringify_json"]},
  "mapping":{"type":"object"},
  "path":{"type":"string","maxLength":500},
  "operator":{"type":"string","enum":["equals","not_equals","contains","greater_than","less_than"]},
  "value":{},
  "delimiter":{"type":"string","maxLength":100},
  "mode":{"type":"string","enum":["object","array"]},
  "direction":{"type":"string","enum":["asc","desc"]},
  "aggregate":{"type":"string","enum":["count","sum","avg","min","max","groupBy"]},
  "template":{"type":"string","maxLength":50000},
  "indent":{"type":"integer","minimum":0,"maximum":10}
 }
}'::jsonb,
updated_at=now()
where key='transform';

do $patch$
declare v_def text; v_original text;
begin
 v_def:=pg_get_functiondef('private.validate_workflow_definition_impl(jsonb)'::regprocedure);
 v_original:=v_def;
 v_def:=replace(v_def,
 $old$      if v_def.key = 'wait' then$old$,
 $new$      if v_def.key='transform' and v_cfg ? 'operation' then
        if v_cfg->>'operation' <> all(array['map','filter','split','merge','sort','unique','aggregate','template','parse_json','stringify_json']) then
          v_errors := v_errors || format('Node "%s" transform operation is unsupported',v_id);
        end if;
        if v_cfg->>'operation' in ('filter','sort','unique','aggregate') and coalesce(v_cfg->>'path','')='' then
          v_errors := v_errors || format('Node "%s" transform operation requires a path',v_id);
        end if;
        if v_cfg->>'operation'='filter' and coalesce(v_cfg->>'operator','equals') <> all(array['equals','not_equals','contains','greater_than','less_than']) then
          v_errors := v_errors || format('Node "%s" filter operator is unsupported',v_id);
        end if;
        if v_cfg->>'operation'='aggregate' and coalesce(v_cfg->>'aggregate','count') <> all(array['count','sum','avg','min','max','groupBy']) then
          v_errors := v_errors || format('Node "%s" aggregate operation is unsupported',v_id);
        end if;
        if v_cfg->>'operation'='template' and jsonb_typeof(v_cfg->'template')<>'string' then
          v_errors := v_errors || format('Node "%s" template transform requires a template string',v_id);
        end if;
      end if;
      if v_def.key = 'wait' then$new$);
 if v_def=v_original then raise exception 'Transform validator insertion point not found'; end if;
 execute v_def;
end
$patch$;
