alter table public.website_audit_jobs
  add column if not exists live_screenshot_path text,
  add column if not exists live_page_url text,
  add column if not exists live_action text,
  add column if not exists live_updated_at timestamptz;
