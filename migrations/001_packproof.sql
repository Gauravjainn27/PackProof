-- PackProof schema, version 1
-- Target: Supabase Postgres (also runs on plain Postgres 15+ for tests).
-- Design rules:
--   1. The browser never talks to these tables. Only the server, using the secret key (service_role).
--   2. Workflow rules live in functions that lock rows, so two simultaneous requests cannot both win.
--   3. approval_events and audit_events are append-only, enforced by triggers.
--   4. Money is stored as integer paise. Never as float or text.

-- ---------------------------------------------------------------------------
-- Identity
-- ---------------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  role         text not null check (role in
                 ('DESIGNER','DESIGN_LEAD','BRAND_MANAGER','REGULATORY','QUALITY','PRINT_VENDOR')),
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Product master (imported from product_master.csv, never hardcoded in rules)
-- ---------------------------------------------------------------------------
create table public.products (
  id                   uuid primary key default gen_random_uuid(),
  product_code         text not null unique,
  product_name         text not null,
  variant              text not null,
  net_quantity         text not null,
  mrp_paise            integer not null check (mrp_paise > 0),
  ingredients_in_order text[] not null,
  approved_claims      text[] not null
);

-- ---------------------------------------------------------------------------
-- Artwork and versions
-- ---------------------------------------------------------------------------
create table public.artworks (
  id           uuid primary key default gen_random_uuid(),
  artwork_code text not null unique,
  title        text not null,
  product_id   uuid references public.products(id),   -- confirmed master match, may be null
  created_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now()
);

create table public.artwork_versions (
  id                uuid primary key default gen_random_uuid(),
  artwork_id        uuid not null references public.artworks(id),
  version_number    integer not null check (version_number >= 1),
  status            text not null default 'UPLOADED' check (status in
                      ('UPLOADED','INSPECTING','INSPECTED','IN_REVIEW','REJECTED',
                       'WITHDRAWN','READY_TO_PRINT','SUPERSEDED')),
  storage_path      text not null,
  file_name         text not null,
  file_sha256       text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  file_bytes        integer not null check (file_bytes > 0),
  width_px          integer not null check (width_px > 0),
  height_px         integer not null check (height_px > 0),
  uploaded_by       uuid not null references public.profiles(id),
  uploaded_at       timestamptz not null default now(),
  review_started_at timestamptz,
  unique (artwork_id, version_number),
  unique (artwork_id, file_sha256)
);

-- Only one version of an artwork may be ready to print.
create unique index one_ready_version_per_artwork
  on public.artwork_versions (artwork_id) where status = 'READY_TO_PRINT';

-- ---------------------------------------------------------------------------
-- AI extraction runs. This is a cache of what the model SAW, never of verdicts.
-- ---------------------------------------------------------------------------
create table public.extraction_runs (
  id                 uuid primary key default gen_random_uuid(),
  file_sha256        text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  provider           text not null,
  model_id           text not null,
  prompt_version     text not null,
  schema_version     text not null,
  preprocess_version text not null,
  source             text not null default 'MODEL'
                       check (source in ('MODEL','HUMAN_CORRECTED','TEST_FIXTURE')),
  status             text not null check (status in
                       ('PROCESSING','COMPLETED','NEEDS_REVIEW','FAILED_RETRYABLE')),
  attempt_count      integer not null default 1,
  started_at         timestamptz not null default now(),
  completed_at       timestamptz,
  last_error         text,
  raw_response       jsonb,        -- exactly what the model returned
  extraction         jsonb,        -- validated, possibly corrected
  usage              jsonb,        -- token counts for BUILD_LOG
  corrected_by       uuid references public.profiles(id),
  created_at         timestamptz not null default now()
);

-- One completed extraction per cache key and source.
create unique index extraction_cache_key
  on public.extraction_runs
  (file_sha256, provider, model_id, prompt_version, schema_version, preprocess_version, source)
  where status = 'COMPLETED';

-- Only one in-flight attempt per cache key (blocks duplicate clicks and double requests).
create unique index extraction_single_flight
  on public.extraction_runs
  (file_sha256, provider, model_id, prompt_version, schema_version, preprocess_version)
  where status = 'PROCESSING';

-- Marks attempts stuck in PROCESSING as retryable. Call before every inspect request.
create function public.recover_stale_extractions(p_max_age interval default interval '3 minutes')
returns integer language plpgsql as $$
declare n integer;
begin
  update public.extraction_runs
     set status = 'FAILED_RETRYABLE',
         last_error = coalesce(last_error, 'Timed out while processing'),
         completed_at = now()
   where status = 'PROCESSING' and started_at < now() - p_max_age;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Inspection output
-- ---------------------------------------------------------------------------
create table public.inspection_reports (
  id                 uuid primary key default gen_random_uuid(),
  version_id         uuid not null references public.artwork_versions(id),
  extraction_run_id  uuid references public.extraction_runs(id),
  rules_version      text not null,
  overall_status     text not null check (overall_status in
                       ('ISSUES_FOUND','NO_AUTOMATED_ISSUES','NEEDS_REVIEW','PARTIAL','EXTRACTION_FAILED')),
  master_match_status text not null check (master_match_status in ('MATCHED','AMBIGUOUS','UNMATCHED')),
  matched_product_id uuid references public.products(id),
  report             jsonb not null,
  created_at         timestamptz not null default now()
);
create index inspection_reports_version on public.inspection_reports (version_id, created_at desc);

-- A submitted review stays linked to the specific report shown to the reviewers.
alter table public.artwork_versions add column review_report_id uuid references public.inspection_reports(id);
create table public.inspection_findings (
  id             uuid primary key default gen_random_uuid(),
  report_id      uuid not null references public.inspection_reports(id) on delete cascade,
  finding_key    text not null,
  rule_codes     text[] not null,
  error_type     text not null,
  status         text not null check (status in ('FAIL','NEEDS_REVIEW','ADVISORY')),
  summary        text not null,
  detail         text not null,
  expected_value text,
  actual_value   text,
  evidence       jsonb not null default '[]'::jsonb,
  unique (report_id, finding_key)
);

-- ---------------------------------------------------------------------------
-- Approval history (append-only)
-- ---------------------------------------------------------------------------
create table public.approval_events (
  id         uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.artwork_versions(id),
  step       smallint check (step between 1 and 5),
  action     text not null check (action in ('APPROVED','REJECTED','WITHDRAWN')),
  actor_id   uuid references public.profiles(id),
  actor_role text,
  comment    text,
  created_at timestamptz not null default now(),
  check ((action = 'WITHDRAWN' and step is null) or (action <> 'WITHDRAWN' and step is not null)),
  check (action <> 'REJECTED' or length(trim(coalesce(comment, ''))) > 0)
);

-- A step can be decided once per version. A second approval or a duplicate click fails here.
create unique index one_decision_per_step
  on public.approval_events (version_id, step) where action in ('APPROVED','REJECTED');

create view public.stage_timings with (security_invoker=true) as
select e.version_id,
       e.step,
       e.action,
       e.actor_role,
       e.created_at,
       e.created_at - coalesce(
         lag(e.created_at) over (partition by e.version_id order by e.step),
         v.review_started_at) as time_in_stage
from public.approval_events e
join public.artwork_versions v on v.id = e.version_id
where e.action in ('APPROVED','REJECTED');

-- ---------------------------------------------------------------------------
-- Audit chain (append-only, one SHA-256 hash chain per artwork)
-- ---------------------------------------------------------------------------
create table public.audit_chain_heads (
  artwork_id uuid primary key references public.artworks(id),
  last_seq   integer not null,
  last_hash  text not null
);

create table public.audit_events (
  id         uuid primary key default gen_random_uuid(),
  artwork_id uuid not null references public.artworks(id),
  seq        integer not null,
  event_type text not null,
  actor_id   uuid,
  payload    jsonb not null default '{}'::jsonb,
  prev_hash  text not null,
  hash       text not null,
  created_at timestamptz not null,
  unique (artwork_id, seq)
);

create function public.forbid_mutation() returns trigger language plpgsql as $$
begin
  raise exception 'APPEND_ONLY: % on % is not allowed', tg_op, tg_table_name
    using errcode = '42501';
end $$;

create trigger approval_events_no_change before update or delete on public.approval_events
  for each row execute function public.forbid_mutation();
create trigger approval_events_no_truncate before truncate on public.approval_events
  for each statement execute function public.forbid_mutation();
create trigger audit_events_no_change before update or delete on public.audit_events
  for each row execute function public.forbid_mutation();
create trigger audit_events_no_truncate before truncate on public.audit_events
  for each statement execute function public.forbid_mutation();

create function public.audit_hash(p_prev text, p_seq integer, p_type text, p_actor uuid,
                                  p_payload jsonb, p_at timestamptz)
returns text language sql stable as $$
  select encode(sha256(convert_to(
    p_prev || '|' || p_seq::text || '|' || p_type || '|' || coalesce(p_actor::text, '') || '|' ||
    p_payload::text || '|' ||
    to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'UTF8')), 'hex')
$$;

create function public.append_audit_event(p_artwork uuid, p_type text, p_actor uuid, p_payload jsonb)
returns public.audit_events language plpgsql as $$
declare
  h public.audit_chain_heads;
  v_seq integer;
  v_at timestamptz := date_trunc('microseconds', clock_timestamp());
  v_hash text;
  r public.audit_events;
begin
  insert into public.audit_chain_heads (artwork_id, last_seq, last_hash)
  values (p_artwork, 0, repeat('0', 64))
  on conflict (artwork_id) do nothing;

  select * into h from public.audit_chain_heads where artwork_id = p_artwork for update;
  v_seq  := h.last_seq + 1;
  v_hash := public.audit_hash(h.last_hash, v_seq, p_type, p_actor, p_payload, v_at);

  insert into public.audit_events (artwork_id, seq, event_type, actor_id, payload, prev_hash, hash, created_at)
  values (p_artwork, v_seq, p_type, p_actor, p_payload, h.last_hash, v_hash, v_at)
  returning * into r;

  update public.audit_chain_heads set last_seq = v_seq, last_hash = v_hash where artwork_id = p_artwork;
  return r;
end $$;

-- Recomputes the whole chain. Returns ok=false and the first broken seq if anything differs.
create function public.verify_audit_chain(p_artwork uuid)
returns table (ok boolean, events_checked integer, broken_at_seq integer, reason text)
language plpgsql stable as $$
declare
  e record;
  v_prev text := repeat('0', 64);
  v_expected text;
  n integer := 0;
  h public.audit_chain_heads;
begin
  for e in select * from public.audit_events where artwork_id = p_artwork order by seq loop
    n := n + 1;
    if e.seq <> n then
      return query select false, n, e.seq, 'Sequence gap'::text; return;
    end if;
    if e.prev_hash <> v_prev then
      return query select false, n, e.seq, 'prev_hash does not match the previous event'::text; return;
    end if;
    v_expected := public.audit_hash(e.prev_hash, e.seq, e.event_type, e.actor_id, e.payload, e.created_at);
    if v_expected <> e.hash then
      return query select false, n, e.seq, 'Event content does not match its hash'::text; return;
    end if;
    v_prev := e.hash;
  end loop;

  select * into h from public.audit_chain_heads where artwork_id = p_artwork;
  if not found or n=0 then
    return query select false, n, null::integer, 'No verifiable history or missing chain head'::text;
    return;
  end if;
  if h.last_seq <> n or h.last_hash <> v_prev then
    return query select false, n, h.last_seq, 'Chain head does not match the last event (tail removed?)'::text;
    return;
  end if;
  return query select true, n, null::integer, null::text;
end $$;

-- ---------------------------------------------------------------------------
-- Workflow functions. The server passes the VERIFIED user id. Role comes from profiles.
-- ---------------------------------------------------------------------------
create function public.create_version(
  p_artwork uuid, p_actor uuid, p_storage_path text, p_file_name text,
  p_sha256 text, p_bytes integer, p_width integer, p_height integer)
returns public.artwork_versions language plpgsql as $$
declare
  a public.profiles;
  art public.artworks;
  old record;
  v_next integer;
  r public.artwork_versions;
begin
  select * into a from public.profiles where id = p_actor;
  if not found then raise exception 'PROFILE_NOT_FOUND'; end if;
  if a.role not in ('DESIGNER','DESIGN_LEAD') then raise exception 'FORBIDDEN_ROLE'; end if;

  select * into art from public.artworks where id = p_artwork for update;
  if not found then raise exception 'ARTWORK_NOT_FOUND'; end if;

  if exists (select 1 from public.artwork_versions where artwork_id = p_artwork and file_sha256 = p_sha256) then
    raise exception 'DUPLICATE_UPLOAD';
  end if;

  -- Withdraw unfinished versions. A READY_TO_PRINT version is deliberately left alone.
  for old in
    select id, status from public.artwork_versions
     where artwork_id = p_artwork and status in ('UPLOADED','INSPECTING','INSPECTED','IN_REVIEW')
     for update
  loop
    if old.status = 'IN_REVIEW' then
      insert into public.approval_events (version_id, step, action, actor_id, actor_role, comment)
      values (old.id, null, 'WITHDRAWN', p_actor, a.role, 'Withdrawn because a newer version was uploaded');
    end if;
    update public.artwork_versions set status = 'WITHDRAWN' where id = old.id;
  end loop;

  select coalesce(max(version_number), 0) + 1 into v_next
    from public.artwork_versions where artwork_id = p_artwork;

  insert into public.artwork_versions
    (artwork_id, version_number, storage_path, file_name, file_sha256, file_bytes, width_px, height_px, uploaded_by)
  values (p_artwork, v_next, p_storage_path, p_file_name, p_sha256, p_bytes, p_width, p_height, p_actor)
  returning * into r;

  perform public.append_audit_event(p_artwork, 'VERSION_UPLOADED', p_actor,
    jsonb_build_object('version_id', r.id, 'version_number', r.version_number, 'sha256', p_sha256));
  return r;
end $$;

-- Limited, audited status moves around inspection.
create function public.set_inspection_status(p_version uuid, p_status text)
returns public.artwork_versions language plpgsql as $$
declare v public.artwork_versions;
begin
  select * into v from public.artwork_versions where id = p_version for update;
  if not found then raise exception 'VERSION_NOT_FOUND'; end if;
  if p_status not in ('UPLOADED','INSPECTING','INSPECTED') then raise exception 'INVALID_STATUS'; end if;
  if v.status not in ('UPLOADED','INSPECTING','INSPECTED') then raise exception 'INVALID_STATE_TRANSITION'; end if;
  update public.artwork_versions set status = p_status where id = p_version returning * into v;
  return v;
end $$;

create function public.submit_for_review(p_version uuid, p_actor uuid)
returns public.artwork_versions language plpgsql as $$
declare v public.artwork_versions; a public.profiles; rep public.inspection_reports;
begin
  select * into v from public.artwork_versions where id = p_version for update;
  if not found then raise exception 'VERSION_NOT_FOUND'; end if;
  select * into a from public.profiles where id = p_actor;
  if not found then raise exception 'PROFILE_NOT_FOUND'; end if;
  if v.uploaded_by <> p_actor and a.role <> 'DESIGN_LEAD' then raise exception 'FORBIDDEN_ROLE'; end if;
  if v.status <> 'INSPECTED' then raise exception 'VERSION_NOT_INSPECTED'; end if;
  select * into rep from public.inspection_reports where version_id=p_version
    order by created_at desc, id desc limit 1;
  if not found then raise exception 'REPORT_REQUIRED'; end if;
  if rep.overall_status='EXTRACTION_FAILED' then raise exception 'EXTRACTION_FAILED'; end if;
  update public.artwork_versions set status = 'IN_REVIEW', review_report_id = rep.id, review_started_at = now()
   where id = p_version returning * into v;
  perform public.append_audit_event(v.artwork_id, 'SUBMITTED_FOR_REVIEW', p_actor,
    jsonb_build_object('version_id', v.id, 'version_number', v.version_number,
                       'report_id', rep.id, 'rules_version', rep.rules_version, 'overall_status', rep.overall_status));
  return v;
end $$;

create function public.record_review_action(
  p_version uuid, p_actor uuid, p_action text, p_comment text default null)
returns public.approval_events language plpgsql as $$
declare
  v public.artwork_versions;
  a public.profiles;
  r public.approval_events;
  steps constant text[] := array['DESIGN_LEAD','BRAND_MANAGER','REGULATORY','QUALITY','PRINT_VENDOR'];
  v_step integer;
begin
  select * into v from public.artwork_versions where id = p_version for update;
  if not found then raise exception 'VERSION_NOT_FOUND'; end if;
  select * into a from public.profiles where id = p_actor;
  if not found then raise exception 'PROFILE_NOT_FOUND'; end if;
  if p_action not in ('APPROVED','REJECTED') then raise exception 'INVALID_ACTION'; end if;
  if v.status <> 'IN_REVIEW' then raise exception 'VERSION_NOT_IN_REVIEW'; end if;
  if v.uploaded_by = p_actor then raise exception 'SELF_APPROVAL_FORBIDDEN'; end if;

  select count(*) + 1 into v_step
    from public.approval_events where version_id = p_version and action = 'APPROVED';
  if a.role <> steps[v_step] then
    raise exception 'WRONG_ROLE_FOR_STEP: step % needs %, caller is %', v_step, steps[v_step], a.role;
  end if;
  if p_action = 'REJECTED' and coalesce(p_comment, '') !~ '[^[:space:]]' then
    raise exception 'COMMENT_REQUIRED';
  end if;

  -- Conservative release policy. Issues may go to reviewers for rejection.
  if v_step=5 and p_action='APPROVED' and not exists (
    select 1 from public.inspection_reports ir
    where ir.id=v.review_report_id and ir.version_id=v.id
      and ir.overall_status='NO_AUTOMATED_ISSUES' and ir.master_match_status='MATCHED'
      and not exists (select 1 from public.inspection_findings x where x.report_id=ir.id and x.status in ('FAIL','NEEDS_REVIEW'))
  ) then raise exception 'REPORT_NOT_CLEARED'; end if;
  insert into public.approval_events (version_id, step, action, actor_id, actor_role, comment)
  values (p_version, v_step, p_action, p_actor, a.role, p_comment)
  returning * into r;

  if p_action = 'REJECTED' then
    update public.artwork_versions set status = 'REJECTED' where id = p_version;
  elsif v_step = 5 then
    -- Supersede the old printable version and promote this one in the same transaction.
    update public.artwork_versions set status = 'SUPERSEDED'
     where artwork_id = v.artwork_id and status = 'READY_TO_PRINT' and id <> v.id;
    update public.artwork_versions set status = 'READY_TO_PRINT' where id = p_version;
  end if;

  perform public.append_audit_event(v.artwork_id, 'REVIEW_' || p_action, p_actor,
    jsonb_build_object('version_id', v.id, 'version_number', v.version_number,
                       'step', v_step, 'role', a.role, 'comment', p_comment));
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- Privileges. Supabase no longer auto-grants new tables to the API roles, so be explicit.
-- Nothing is granted to anon or authenticated: the browser never queries these tables.
-- ---------------------------------------------------------------------------
alter table public.profiles            enable row level security;
alter table public.products            enable row level security;
alter table public.artworks            enable row level security;
alter table public.artwork_versions    enable row level security;
alter table public.extraction_runs     enable row level security;
alter table public.inspection_reports  enable row level security;
alter table public.inspection_findings enable row level security;
alter table public.approval_events     enable row level security;
alter table public.audit_chain_heads   enable row level security;
alter table public.audit_events        enable row level security;

do $$
declare f record;
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema public to service_role;
    grant select, insert, update, delete on
      public.profiles, public.products, public.artworks, public.artwork_versions,
      public.extraction_runs,
      public.audit_chain_heads to service_role;
    -- append-only tables: no update or delete privilege at all, on top of the triggers
    revoke update, delete, truncate on public.inspection_reports, public.inspection_findings, public.approval_events, public.audit_events from service_role;
    grant select, insert on public.inspection_reports, public.inspection_findings, public.approval_events, public.audit_events to service_role;
    grant select on public.stage_timings to service_role;
    for f in
      select p.oid::regprocedure as sig
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prokind = 'f' and p.oid in (
          'public.recover_stale_extractions(interval)'::regprocedure,
          'public.forbid_mutation()'::regprocedure,
          'public.audit_hash(text,integer,text,uuid,jsonb,timestamptz)'::regprocedure,
          'public.append_audit_event(uuid,text,uuid,jsonb)'::regprocedure,
          'public.verify_audit_chain(uuid)'::regprocedure,
          'public.create_version(uuid,uuid,text,text,text,integer,integer,integer)'::regprocedure,
          'public.set_inspection_status(uuid,text)'::regprocedure,
          'public.submit_for_review(uuid,uuid)'::regprocedure,
          'public.record_review_action(uuid,uuid,text,text)'::regprocedure)
    loop
      execute format('revoke execute on function %s from public', f.sig);
      if exists (select from pg_roles where rolname='anon') then
        execute format('revoke execute on function %s from anon', f.sig);
      end if;
      if exists (select from pg_roles where rolname='authenticated') then
        execute format('revoke execute on function %s from authenticated', f.sig);
      end if;
      execute format('grant execute on function %s to service_role', f.sig);
    end loop;
  end if;
end $$;

-- Pin the original nine invoker functions. Their table and function references are schema qualified.
alter function public.recover_stale_extractions(interval) set search_path = pg_catalog, pg_temp;
alter function public.forbid_mutation() set search_path = pg_catalog, pg_temp;
alter function public.audit_hash(text,integer,text,uuid,jsonb,timestamptz) set search_path = pg_catalog, pg_temp;
alter function public.append_audit_event(uuid,text,uuid,jsonb) set search_path = pg_catalog, pg_temp;
alter function public.verify_audit_chain(uuid) set search_path = pg_catalog, pg_temp;
alter function public.create_version(uuid,uuid,text,text,text,integer,integer,integer) set search_path = pg_catalog, pg_temp;
alter function public.set_inspection_status(uuid,text) set search_path = pg_catalog, pg_temp;
alter function public.submit_for_review(uuid,uuid) set search_path = pg_catalog, pg_temp;
alter function public.record_review_action(uuid,uuid,text,text) set search_path = pg_catalog, pg_temp;
