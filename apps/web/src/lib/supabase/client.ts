import { createBrowserClient } from "@supabase/ssr";
import { createSupabaseFetch } from "./fetch";

export function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase environment variables are not configured.");
  return createBrowserClient(url, key, {
    global: {
      fetch: createSupabaseFetch({
        edgeUrl: url,
        directUrl: process.env.NEXT_PUBLIC_SUPABASE_DIRECT_URL,
      }),
    },
  });
}
