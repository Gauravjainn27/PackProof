import { z } from "zod";
import { roles, type Role, type Profile } from "./access";
export const stations = roles.slice(1);
const comment = z
  .string()
  .trim()
  .max(1000)
  .refine((s) => !s.includes("\0"));
export const reviewInput = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("SUBMIT"),
    step: z.literal(0),
    report: z.uuid(),
  }),
  z.strictObject({
    action: z.literal("APPROVED"),
    step: z.number().int().min(1).max(5),
    report: z.uuid(),
    comment: comment.optional(),
  }),
  z.strictObject({
    action: z.literal("REJECTED"),
    step: z.number().int().min(1).max(5),
    report: z.uuid(),
    comment: comment.refine((s) => /[^\s\u200B\uFEFF]/u.test(s)),
  }),
]);
export type ReviewInput = z.infer<typeof reviewInput>;
export type Recorded = {
  step: number | null;
  action: "APPROVED" | "REJECTED" | "WITHDRAWN";
  actor_role: Role;
  comment: string | null;
  created_at: string;
  reviewer: { display_name: string } | null;
};
export type Flow = {
  uploaded_by: string;
  uploaded_at: string;
  uploader: { display_name: string } | null;
  review_started_at: string | null;
  review_report_id: string | null;
  approval_events: Recorded[];
  status: string;
};
export function progress(v: Flow, actor: Profile) {
  const approved = v.approval_events.filter(
    (e) => e.action === "APPROVED",
  ).length;
  const current =
    v.status === "IN_REVIEW" && approved < 5 ? approved + 1 : null;
  const responsible = current ? stations[current - 1] : null;
  return {
    approved,
    current,
    responsible,
    canSubmit:
      v.status === "INSPECTED" &&
      actor.id === v.uploaded_by &&
      actor.role === "DESIGNER",
    canDecide:
      !!current && responsible === actor.role && actor.id !== v.uploaded_by,
  };
}
export function elapsed(start: string | null, end: string | null) {
  if (!start || !end) return "—";
  const ms = Date.parse(end) - Date.parse(start);
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return "<1s";
  const s = Math.floor(ms / 1000),
    m = Math.floor(s / 60),
    h = Math.floor(m / 60),
    d = Math.floor(h / 24);
  return d
    ? d + "d " + (h % 24) + "h"
    : h
      ? h + "h " + (m % 60) + "m"
      : m
        ? m + "m " + (s % 60) + "s"
        : s + "s";
}
export function clock(s: string) {
  return (
    new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZone: "Asia/Kolkata",
      hour12: false,
    }).format(new Date(s)) + " IST"
  );
}
export function timeline(v: Flow) {
  const withdrawn = v.approval_events.find((x) => x.action === "WITHDRAWN");
  let from = v.review_started_at;
  let stopped = false;
  return stations.map((role, i) => {
    const event = v.approval_events.find((x) => x.step === i + 1);
    const started = stopped ? null : from;
    const closed =
      event?.created_at ?? (started ? withdrawn?.created_at : null) ?? null;
    if (event?.action === "APPROVED") from = event.created_at;
    else stopped = true;
    return { role, step: i + 1, event, started, closed };
  });
}
export const auditSchema = z.object({
  ok: z.boolean(),
  checked: z.number(),
  brokenAt: z.number().nullable(),
  reason: z.string().nullable(),
  checkedAt: z.string(),
  head: z.string().nullable(),
  entries: z.array(
    z.object({
      seq: z.number(),
      event: z.string(),
      at: z.string(),
      actor: z.string(),
      version: z.number().nullable(),
      step: z.string().nullable(),
      hash: z.string(),
      previous: z.string(),
      comment: z.string().nullable(),
    }),
  ),
});
export type Audit = z.infer<typeof auditSchema>;
export function reviewError(message: string): [string, number] {
  if (/SELF_APPROVAL_FORBIDDEN/.test(message))
    return ["The uploader cannot decide this version.", 403];
  if (/WRONG_ROLE_FOR_STEP|FORBIDDEN_ROLE|PROFILE_NOT_FOUND/.test(message))
    return ["Only the assigned team member can do this.", 403];
  if (
    /STALE_STAGE|STALE_REPORT|VERSION_NOT_IN_REVIEW|VERSION_NOT_INSPECTED/.test(
      message,
    )
  )
    return [
      "The version, report or reviewer changed. Refresh and check the latest state.",
      409,
    ];
  if (/AUDIT_FAILED/.test(message))
    return [
      "Release stopped. Verify the artwork history and investigate the mismatch.",
      409,
    ];
  if (/REPORT_NOT_CLEARED/.test(message))
    return [
      "The submitted report has unresolved checks. Return this version to design.",
      409,
    ];
  if (/COMMENT_REQUIRED|COMMENT_TOO_LONG/.test(message))
    return ["Enter a rejection reason of up to 1,000 characters.", 400];
  if (/VERSION_NOT_FOUND/.test(message)) return ["Version unavailable.", 404];
  return [
    "Could not confirm the decision. Refresh before retrying and check migration 006.",
    503,
  ];
}
