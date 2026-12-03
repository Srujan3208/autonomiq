-- Enable the code node only after deploying the isolated QuickJS runtime.
-- The worker executes user source in a fresh QuickJS WASM VM with memory,
-- stack and wall-clock limits; no host fetch, Deno, process or environment APIs
-- are exposed to the sandbox.
update public.node_definitions
set aliases = array['code','script','developers'],
    enabled = true,
    disabled_reason = null,
    config_schema = '{"type":"object","required":["code"],"properties":{"code":{"type":"string","minLength":1,"maxLength":32768},"source":{"type":"string","maxLength":32768}}}'::jsonb
where key = 'code';
