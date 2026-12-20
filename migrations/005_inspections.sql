-- Run once after migrations 001 through 004. Re-running this definition is safe.
begin;
create or replace function public.save_inspection(
 p_version uuid, p_run uuid, p_actor uuid, p_product uuid,
 p_rules text, p_report jsonb, p_previous uuid default null
) returns uuid language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
 v public.artwork_versions;
 prev public.inspection_reports;
 rid uuid;
 art uuid;
begin
 if not exists(select from public.profiles where id=p_actor and role='DESIGNER')
 then raise exception 'FORBIDDEN_ROLE'; end if;
 select artwork_id into art from public.artwork_versions where id=p_version;
 if art is null then raise exception 'VERSION_NOT_FOUND'; end if;
 -- Serialize with creation of a replacement version.
 perform 1 from public.artworks where id=art and product_id=p_product for update;
 if not found then raise exception 'MASTER_CHANGED'; end if;
 select * into v from public.artwork_versions where id=p_version for update;
 if v.status not in ('UPLOADED','INSPECTED') then raise exception 'VERSION_CLOSED'; end if;
 if v.extraction_run_id is distinct from p_run or not exists(
   select from public.extraction_runs where id=p_run and status='COMPLETED'
   and file_sha256=v.file_sha256 and source='MODEL' and extraction is not null
 ) then raise exception 'STALE_EXTRACTION'; end if;
 if jsonb_typeof(p_report->'checks') is distinct from 'array'
  or jsonb_array_length(p_report->'checks')<>17
  or jsonb_typeof(p_report->'findings') is distinct from 'array'
  or not exists(select from public.products where id=p_product and product_code=p_report->>'product')
  or coalesce(p_report->>'overall','') not in ('ISSUES_FOUND','NEEDS_REVIEW','NO_AUTOMATED_ISSUES')
 then raise exception 'INVALID_REPORT'; end if;
 select * into prev from public.inspection_reports where version_id=p_version order by created_at desc,id desc limit 1;
 if prev.report=p_report and prev.extraction_run_id=p_run and prev.rules_version=p_rules
 then return prev.id; end if;
 if prev.id is distinct from p_previous then raise exception 'REPORT_CHANGED'; end if;
 insert into public.inspection_reports(version_id,extraction_run_id,rules_version,overall_status,
 master_match_status,matched_product_id,report,created_at)
 values(p_version,p_run,p_rules,p_report->>'overall','MATCHED',p_product,p_report,clock_timestamp())
 returning id into rid;
 insert into public.inspection_findings(report_id,finding_key,rule_codes,error_type,status,summary,detail,evidence)
 select rid,n::text,array(select jsonb_array_elements_text(f->'rules')),f->>'kind',f->>'status',
 replace(f->>'kind','_',' '),f->>'detail',f->'evidence'
 from jsonb_array_elements(p_report->'findings') with ordinality as items(f,n);
 update public.artwork_versions set status='INSPECTED' where id=p_version;
 perform public.append_audit_event(art,'INSPECTION_SAVED',p_actor,jsonb_build_object(
  'version_id',p_version,'report_id',rid,'run_id',p_run,'rules_version',p_rules,
  'overall',p_report->>'overall','confirmed_absences',p_report->'confirmed',
  'finding_count',jsonb_array_length(p_report->'findings')));
 return rid;
end $$;
revoke all on function public.save_inspection(uuid,uuid,uuid,uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.save_inspection(uuid,uuid,uuid,uuid,text,jsonb,uuid) to service_role;
notify pgrst, 'reload schema';
commit;
