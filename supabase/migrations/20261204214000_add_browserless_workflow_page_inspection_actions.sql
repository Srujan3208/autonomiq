update public.node_definitions
set config_schema = jsonb_set(
  config_schema,
  '{properties,action,enum}',
  coalesce(config_schema #> '{properties,action,enum}', '[]'::jsonb) || '["browser.open","browser.inspect"]'::jsonb,
  true
)
where key = 'integration'
  and not coalesce(config_schema #> '{properties,action,enum}', '[]'::jsonb) @> '["browser.open","browser.inspect"]'::jsonb;