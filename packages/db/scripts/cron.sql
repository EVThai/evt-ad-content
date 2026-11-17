-- งานเบื้องหลังด้วย pg_cron + pg_net (ใช้เมื่อ Vercel ไม่ได้ตั้ง cron) — secret เก็บใน Vault
create extension if not exists pg_cron;
create extension if not exists pg_net;
select vault.create_secret('<CRON_SECRET>', 'evt_ad_cron_secret');

create or replace function public.evt_ad_run_job(job text) returns bigint
language sql security definer set search_path = '' as $$
  select net.http_get(
    url := 'https://<web-domain>/api/cron/' || job,
    headers := jsonb_build_object('Authorization', 'Bearer ' ||
      (select decrypted_secret from vault.decrypted_secrets where name = 'evt_ad_cron_secret')),
    timeout_milliseconds := 300000);
$$;
revoke all on function public.evt_ad_run_job(text) from public, anon, authenticated;

-- เวลาเป็น UTC: 20:10 UTC = 03:10 น.
select cron.schedule('evt-ad-sync-refs',    '10 20 * * *', $$select public.evt_ad_run_job('sync-refs')$$);
select cron.schedule('evt-ad-rollup-plays', '17 * * * *',  $$select public.evt_ad_run_job('rollup-plays')$$);
select cron.schedule('evt-ad-purge',        '40 20 * * *', $$select public.evt_ad_run_job('purge')$$);
select cron.schedule('evt-ad-purge-media',  '50 20 * * *', $$select public.evt_ad_run_job('purge-media')$$);
