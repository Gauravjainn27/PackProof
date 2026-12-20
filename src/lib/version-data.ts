import "server-only";
import { backend } from "./session";
import type { Profile } from "./access";
import { recipe } from "./extraction-config";
import { ExtractionSchema, type Extraction } from "@/services/vision/schema";
import type { Report } from "@/domain/compliance/report";
type Saved = {
  id: string;
  version_id: string;
  report: Report;
  rules_version: string;
  created_at: string;
};
import type { Flow } from "./review";
export type View = Flow & {
  inspection: Saved | null;
  id: string;
  version_number: number;
  file_name: string;
  file_bytes: number;
  file_sha256: string;
  width_px: number;
  height_px: number;
  status: string;
  extraction_origin: string | null;
  run: null | {
    id: string;
    model_id: string;
    status: string;
    completed_at: string | null;
    last_error: string | null;
    current: boolean;
    extraction: Extraction | null;
  };
};
export async function versionData(
  _actor: Profile,
  artwork: string,
): Promise<View[]> {
  const cfg = recipe();
  const { data, error } = await backend()
    .from("artwork_versions")
    .select(
      "id,version_number,file_name,file_bytes,file_sha256,width_px,height_px,status,uploaded_by,uploaded_at,review_started_at,review_report_id,uploader:profiles!uploaded_by(display_name),approval_events(step,action,actor_role,comment,created_at,reviewer:profiles!actor_id(display_name)),extraction_origin,run:extraction_runs!extraction_run_id(id,model_id,status,completed_at,last_error,extraction,prompt_version,schema_version,preprocess_version)",
    )
    .eq("artwork_id", artwork)
    .order("version_number", { ascending: false });
  if (error) throw Error("Version query failed. Check migration 004.");
  if (!data.length) return [];
  const { data: reports, error: read } = await backend()
    .from("inspection_reports")
    .select("id,version_id,report,rules_version,created_at")
    .in(
      "version_id",
      data.map((v) => v.id),
    )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (read) throw Error("Report query failed");
  return data.map(({ run, ...v }) => {
    const r = Array.isArray(run) ? run[0] : run;
    const parsed = ExtractionSchema.safeParse(r?.extraction);
    return {
      ...(v as unknown as View),
      inspection:
        (reports as Saved[]).find(
          (row) =>
            row.version_id === v.id &&
            (!v.review_report_id || v.review_report_id === row.id),
        ) ?? null,
      run: r
        ? {
            id: r.id,
            model_id: r.model_id,
            status: r.status,
            completed_at: r.completed_at,
            last_error: r.last_error,
            current:
              r.model_id === cfg.p_model &&
              r.prompt_version === cfg.p_prompt &&
              r.schema_version === cfg.p_schema &&
              r.preprocess_version === cfg.p_prep,
            extraction: parsed.success ? parsed.data : null,
          }
        : null,
    };
  });
}
