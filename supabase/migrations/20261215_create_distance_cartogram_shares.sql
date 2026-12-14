-- Public shares of distance-cartogram (https://distance-cartogram.dataviz.jp).
-- Rows are written by the Edge Function publish-distance-cartogram-share
-- (service role, in dataviz-core). Browsers only read.

create extension if not exists pgcrypto;

create table if not exists public.distance_cartogram_shares (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  chart_config jsonb not null,
  created_by uuid null,
  created_at timestamptz not null default timezone('utc', now()),
  source_project_id uuid null
);

create index if not exists distance_cartogram_shares_created_at_idx
  on public.distance_cartogram_shares (created_at desc);

-- One share per saved project: publishing again updates the same row.
create unique index if not exists distance_cartogram_shares_source_project_id_unique
  on public.distance_cartogram_shares (source_project_id)
  where source_project_id is not null;

alter table public.distance_cartogram_shares enable row level security;

-- Read only. There is no insert, update or delete policy, so anon and
-- authenticated clients cannot write.
drop policy if exists "Anyone can read shares" on public.distance_cartogram_shares;
create policy "Anyone can read shares"
  on public.distance_cartogram_shares for select using (true);

revoke insert, update, delete, truncate on public.distance_cartogram_shares from anon, authenticated;

-- Rollback: drop table public.distance_cartogram_shares;
