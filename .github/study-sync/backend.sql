-- Run in the SQL editor of the learning-space Supabase project. The public
-- client has no direct table access; only explicitly enabled accounts can sync.
begin;
create schema if not exists study_sync_private;
revoke all on schema study_sync_private from public, anon, authenticated;
create table if not exists study_sync_private.members (
  account_id uuid primary key references auth.users(id) on delete cascade
);
create table if not exists study_sync_private.documents (
  account_id uuid primary key references auth.users(id) on delete cascade,
  revision integer not null check (revision > 0),
  records jsonb not null
);
alter table study_sync_private.members enable row level security;
alter table study_sync_private.documents enable row level security;
revoke all on all tables in schema study_sync_private from public, anon, authenticated;

create or replace function public.study_sync_read(owner uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a uuid := auth.uid(); output jsonb;
begin
  if a is null or a is distinct from owner or not exists (select 1 from study_sync_private.members where account_id = a) then
    raise exception using errcode = '42501', message = 'Sync account not enabled';
  end if;
  select pg_catalog.jsonb_build_object('revision',revision,'records',records)
    into output from study_sync_private.documents where account_id = a;
  return coalesce(output, '{"revision":0,"records":{}}'::jsonb);
end;
$$;

create or replace function public.study_sync_write(owner uuid, expected integer, incoming jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare a uuid := auth.uid(); next_revision integer;
begin
  if a is null or a is distinct from owner or not exists (select 1 from study_sync_private.members where account_id = a) then
    raise exception using errcode = '42501', message = 'Sync account not enabled';
  end if;
  if expected is null or expected < 0 or incoming is null or
     pg_catalog.jsonb_typeof(incoming) <> 'object' or pg_catalog.octet_length(incoming::text) > 825000 then
    raise exception using errcode = '22023', message = 'Invalid sync document';
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_each(incoming) e(k,v) where
    pg_catalog.length(k) > 150 or pg_catalog.jsonb_typeof(v) not in ('string','null') or
    not (k in ('hanzi-error-book-v1','hanzi-recognition-v1','guoxue-favorites-v5','guoxue-read-v5','guoxue-prefs-v5','guoxue-history-v1','guoxue-memorized-v1','guoxue-completed-days-v1','waiyan-book','waiyan-review-v1','xiaoyuan:show-chinese','xiaoyuan:media-show-chinese','math-book')
         or k ~ '^xiaoyuan:(progress|video-position):.+$')
  ) then
    raise exception using errcode = '22023', message = 'Invalid sync key or value';
  end if;
  if expected = 0 then
    insert into study_sync_private.documents as d (account_id,revision,records) values (a,1,incoming)
      on conflict (account_id) do nothing returning d.revision into next_revision;
  else
    update study_sync_private.documents d set revision = d.revision + 1, records = incoming
      where d.account_id = a and d.revision = expected returning d.revision into next_revision;
  end if;
  -- Null means another device won the revision race. No data was overwritten.
  return next_revision;
end;
$$;
revoke all on function public.study_sync_read(uuid), public.study_sync_write(uuid,integer,jsonb) from public, anon, authenticated;
grant execute on function public.study_sync_read(uuid), public.study_sync_write(uuid,integer,jsonb) to authenticated;
commit;

