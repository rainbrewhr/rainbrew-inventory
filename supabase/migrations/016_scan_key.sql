-- Lets the scan-paper function read the Gemini key from the Vault. Only the server role can call it.
create or replace function public.scan_key() returns text
language sql stable security definer set search_path = '' as
$$ select btrim(decrypted_secret, E' \t\r\n') from vault.decrypted_secrets where name = 'GEMINI_API_KEY' order by created_at desc limit 1 $$;
revoke all on function public.scan_key() from public, anon, authenticated;
grant execute on function public.scan_key() to service_role;
