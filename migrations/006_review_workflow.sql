-- Additive Layer 6. Run after 001 through 005 in the dedicated PackProof project.
begin;

-- Record automatic version transitions, including withdrawal before review began.
create or replace function public.log_version_exit()
returns trigger language plpgsql security invoker set search_path=pg_catalog,public as $$
begin
 perform public.append_audit_event(new.artwork_id,'VERSION_'||new.status,null,
  jsonb_build_object('version_id',new.id,'version_number',new.version_number,
                     'previous_status',old.status));
 return new;
end $$;
drop trigger if exists pp_version_exit on public.artwork_versions;
create trigger pp_version_exit after update of status on public.artwork_versions
 for each row when (new.status is distinct from old.status and new.status in ('WITHDRAWN','SUPERSEDED'))
 execute function public.log_version_exit();

-- The original 001 verifier checks the per-artwork chain and its head.
-- In addition, reconcile actual decisions with the actor, step, role and comment in that chain.
create or replace function public.verify_review_history(p_artwork uuid)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog,public as $$
declare
 c record; mismatch boolean; entries jsonb; last_digest text;
begin
 if not exists(select from public.artworks where id=p_artwork) then raise exception 'ARTWORK_NOT_FOUND'; end if;
 select * into c from public.verify_audit_chain(p_artwork);
 with decisions as (
   select v.id::text as vid, e.step::text as step, 'REVIEW_'||e.action as typ,
          e.actor_id as actor, e.actor_role as role_name,e.comment as note
   from public.approval_events e join public.artwork_versions v on e.version_id=v.id
   where v.artwork_id=p_artwork and e.action in ('APPROVED','REJECTED')
 ), logged as (
   select payload->>'version_id',payload->>'step',event_type,actor_id,
          payload->>'role',payload->>'comment'
   from public.audit_events where artwork_id=p_artwork and event_type in ('REVIEW_APPROVED','REVIEW_REJECTED')
 )
 select exists((select * from decisions except all select * from logged)
    union all (select * from logged except all select * from decisions)) into mismatch;
 select coalesce(jsonb_agg(jsonb_build_object(
   'seq',e.seq,'event',e.event_type,'at',e.created_at,'actor',coalesce(p.display_name,'System'),
   'version',v.version_number,'step',e.payload->>'step','hash',e.hash,
   'previous',e.prev_hash,'comment',e.payload->>'comment') order by e.seq),'[]'::jsonb)
 into entries from public.audit_events e
 left join public.profiles p on p.id=e.actor_id
 left join public.artwork_versions v on v.artwork_id=p_artwork and v.id::text=e.payload->>'version_id'
 where e.artwork_id=p_artwork;
 select last_hash into last_digest from public.audit_chain_heads where artwork_id=p_artwork;
 return jsonb_build_object('ok',c.ok and not mismatch,'checked',c.events_checked,'brokenAt',c.broken_at_seq,
  'reason',case when not c.ok then c.reason when mismatch then 'Review decisions differ from the audit log' end,
  'checkedAt',statement_timestamp(),'head',last_digest,'entries',entries);
end $$;

-- One application entry point for actions. All clients pass a report and expected step,
-- never an assigned reviewer role. p_actor comes from the verified server session.
create or replace function public.apply_review(
 p_version uuid, p_actor uuid, p_report uuid, p_step integer, p_action text, p_comment text default null
) returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
 art uuid; v public.artwork_versions; actor public.profiles; rep public.inspection_reports;
 current_step integer; note text; state text;
begin
 select artwork_id into art from public.artwork_versions where id=p_version;
 if art is null then raise exception 'VERSION_NOT_FOUND'; end if;
 -- Same lock order as create_version and save_inspection.
 perform 1 from public.artworks where id=art for update;
 select * into strict v from public.artwork_versions where id=p_version for update;
 select * into actor from public.profiles where id=p_actor for share;
 if not found then raise exception 'PROFILE_NOT_FOUND'; end if;
 if p_action is null or p_action not in ('SUBMIT','APPROVED','REJECTED') then raise exception 'INVALID_ACTION'; end if;
 if p_action='SUBMIT' then
   if actor.role<>'DESIGNER' or p_actor<>v.uploaded_by then raise exception 'FORBIDDEN_ROLE'; end if;
   if v.status<>'INSPECTED' or p_step is distinct from 0 then raise exception 'STALE_STAGE'; end if;
   select * into rep from public.inspection_reports where version_id=v.id order by created_at desc,id desc limit 1;
   if not found or rep.id is distinct from p_report or rep.extraction_run_id is distinct from v.extraction_run_id
     or v.extraction_run_id is null then raise exception 'STALE_REPORT'; end if;
   perform public.submit_for_review(p_version,p_actor);
 else
   if v.uploaded_by=p_actor then raise exception 'SELF_APPROVAL_FORBIDDEN'; end if;
   if v.status<>'IN_REVIEW' then raise exception 'VERSION_NOT_IN_REVIEW'; end if;
   if v.review_report_id is null or v.review_report_id is distinct from p_report then raise exception 'STALE_REPORT'; end if;
   select 1+count(*) into current_step from public.approval_events where version_id=v.id and action='APPROVED';
   if p_step is distinct from current_step then raise exception 'STALE_STAGE'; end if;
   note:=nullif(regexp_replace(coalesce(p_comment,''),'^[[:space:]]+|[[:space:]]+$','','g'),'');
   if char_length(note)>1000 then raise exception 'COMMENT_TOO_LONG'; end if;
   if p_action='REJECTED' and (note is null or translate(note,chr(160)||chr(8203)||chr(65279),'') !~ '[^[:space:]]')
    then raise exception 'COMMENT_REQUIRED'; end if;
   -- Only the last sign-off releases the pack. Refuse release if recorded decisions disagree.
   if p_step=5 and p_action='APPROVED' and
      (public.verify_review_history(art)->>'ok')::boolean is not true then raise exception 'AUDIT_FAILED'; end if;
   -- 001 checks the role, self-approval, comment, pinned report and atomic print swap.
   perform public.record_review_action(p_version,p_actor,p_action,note);
 end if;
 select status into state from public.artwork_versions where id=p_version;
 return jsonb_build_object('status',state,'step',p_step,'version',v.version_number);
end $$;
revoke all on function public.log_version_exit(),public.verify_review_history(uuid),
 public.apply_review(uuid,uuid,uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.log_version_exit(),public.verify_review_history(uuid),
 public.apply_review(uuid,uuid,uuid,integer,text,text) to service_role;
notify pgrst,'reload schema';
commit;
