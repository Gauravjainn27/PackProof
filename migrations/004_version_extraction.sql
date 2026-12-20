-- Additive Layer 4 migration. Run after 001, 002 and 003 in the SQL editor.
begin;
alter table public.artwork_versions
 add column if not exists extraction_run_id uuid references public.extraction_runs(id),
 add column if not exists extraction_origin text check (extraction_origin in ('FRESH','CACHE'));
create index if not exists version_run on public.artwork_versions(extraction_run_id);

-- The lock lives for this short transaction only. No network waits inside SQL.
create or replace function public.claim_extraction(
 p_version uuid, p_actor uuid, p_model text, p_prompt text, p_schema text, p_prep text
) returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
 v public.artwork_versions;
 r public.extraction_runs;
 mode text;
begin
 if not exists(select from public.profiles where id=p_actor and role='DESIGNER')
 then raise exception 'FORBIDDEN_ROLE'; end if;
 select * into v from public.artwork_versions where id=p_version for update;
 if not found then raise exception 'VERSION_NOT_FOUND'; end if;
 if v.status <> 'UPLOADED' then raise exception 'VERSION_CLOSED'; end if;

 perform pg_advisory_xact_lock(hashtextextended(v.file_sha256, 41));
 update public.extraction_runs set status='FAILED_RETRYABLE', last_error='TIMEOUT',
   completed_at=clock_timestamp()
 where file_sha256=v.file_sha256 and status='PROCESSING'
   and started_at < clock_timestamp()-interval '3 minutes';

 if exists(select from public.extraction_runs where id=v.extraction_run_id and status='PROCESSING')
 then return jsonb_build_object('kind','BUSY'); end if;
 select * into r from public.extraction_runs
 where file_sha256=v.file_sha256 and provider='google' and model_id=p_model
 and prompt_version=p_prompt and schema_version=p_schema and preprocess_version=p_prep
 and source='MODEL' and status in ('COMPLETED','PROCESSING')
 order by (status='COMPLETED') desc limit 1;

 if found then
   if r.status='PROCESSING' then return jsonb_build_object('kind','BUSY'); end if;
   if r.extraction is null then raise exception 'INVALID_CACHE'; end if;
   if v.extraction_run_id=r.id then
     return jsonb_build_object('kind','EXISTING','run_id',r.id);
   end if;
   mode := 'CACHE';
 else
   insert into public.extraction_runs(file_sha256,provider,model_id,prompt_version,schema_version,preprocess_version,status)
   values(v.file_sha256,'google',p_model,p_prompt,p_schema,p_prep,'PROCESSING') returning * into r;
   mode := 'FRESH';
 end if;
 update public.artwork_versions set extraction_run_id=r.id, extraction_origin=mode where id=v.id;
 perform public.append_audit_event(v.artwork_id,case when mode='CACHE' then 'EXTRACTION_REUSED' else 'EXTRACTION_STARTED' end,
  p_actor,jsonb_build_object('version_id',v.id,'run_id',r.id,'model',p_model));
 return jsonb_build_object('kind',mode,'run_id',r.id);
end $$;

create or replace function public.finish_extraction(
 p_version uuid, p_actor uuid, p_run uuid, p_result jsonb, p_raw text, p_usage jsonb, p_error text
) returns boolean language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
 v public.artwork_versions;
 outcome text;
begin
 if not exists(select from public.profiles where id=p_actor and role='DESIGNER')
 then raise exception 'FORBIDDEN_ROLE'; end if;
 select * into v from public.artwork_versions where id=p_version for update;
 if not found or v.extraction_run_id is distinct from p_run or v.extraction_origin is distinct from 'FRESH'
 then return false; end if;
 if p_error is null and (jsonb_typeof(p_result) is distinct from 'object' or p_raw is null)
 then raise exception 'INVALID_RESULT'; end if;
 outcome := case when p_error is null then 'COMPLETED'
                 when p_error='BAD_OUTPUT' then 'NEEDS_REVIEW' else 'FAILED_RETRYABLE' end;
 -- A late completion can never revive an expired lease or reopen a withdrawn version.
 update public.extraction_runs set status=outcome, completed_at=clock_timestamp(),
   last_error=p_error, extraction=case when p_error is null then p_result end,
   raw_response=case when p_error is null then to_jsonb(p_raw) end, usage=p_usage
 where id=p_run and file_sha256=v.file_sha256 and source='MODEL' and status='PROCESSING';
 if not found then return false; end if;
 perform public.append_audit_event(v.artwork_id,'EXTRACTION_'||outcome,p_actor,
  jsonb_build_object('version_id',v.id,'run_id',p_run,'error',p_error));
 return true;
end $$;

revoke execute on function public.claim_extraction(uuid,uuid,text,text,text,text),
 public.finish_extraction(uuid,uuid,uuid,jsonb,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.claim_extraction(uuid,uuid,text,text,text,text),
 public.finish_extraction(uuid,uuid,uuid,jsonb,text,jsonb,text) to service_role;
notify pgrst, 'reload schema';
commit;
