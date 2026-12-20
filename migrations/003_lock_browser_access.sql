-- Run once after migration 001. Also safe to reapply for this backend-only design.
-- Applies only to PackProof's public relations. No Auth/Storage grants changed.
revoke all privileges on table public.profiles,public.products,public.artworks,
  public.artwork_versions,public.extraction_runs,public.inspection_reports,
  public.inspection_findings,public.approval_events,public.audit_chain_heads,
  public.audit_events,public.stage_timings from public,anon,authenticated;
notify pgrst, 'reload schema';
