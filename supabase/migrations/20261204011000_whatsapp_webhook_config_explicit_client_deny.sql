create policy "Deny client access to WhatsApp webhook configuration"
on public.whatsapp_webhook_configs
for all
to anon, authenticated
using (false)
with check (false);
