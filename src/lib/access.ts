import { z } from "zod";

export const roles = [
  "DESIGNER",
  "DESIGN_LEAD",
  "BRAND_MANAGER",
  "REGULATORY",
  "QUALITY",
  "PRINT_VENDOR",
] as const;
export type Role = (typeof roles)[number];
export const labels: Record<Role, string> = {
  DESIGNER: "Designer",
  DESIGN_LEAD: "Design lead",
  BRAND_MANAGER: "Brand manager",
  REGULATORY: "Regulatory",
  QUALITY: "Quality",
  PRINT_VENDOR: "Print vendor",
};
export const profileSchema = z.object({
  id: z.uuid(),
  display_name: z.string(),
  role: z.enum(roles),
});
export type Profile = z.infer<typeof profileSchema>;
export const createInput = z.strictObject({
  title: z
    .string()
    .trim()
    .min(3)
    .max(100)
    .regex(/^[^\x00-\x1F\x7f]+$/),
  productId: z.uuid(),
});
export const mayCreate = (actor: Profile) => actor.role === "DESIGNER";
export function trustedWrite(
  origin: string | null,
  host: string | null,
  type: string | null,
) {
  return (
    type?.split(";")[0].trim() === "application/json" &&
    trustedOrigin(origin, host)
  );
}
export function trustedOrigin(origin: string | null, host: string | null) {
  if (!origin || !host) return false;
  try {
    const url = new URL(origin);
    return (
      url.host === host &&
      (url.protocol === "https:" ||
        (url.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
    );
  } catch {
    return false;
  }
}
export type Product = {
  id: string;
  product_code: string;
  product_name: string;
  variant: string;
  net_quantity: string;
  mrp_paise: number;
  ingredients_in_order: string[];
  approved_claims: string[];
};
export type Decision = {
  step: number | null;
  action: string;
  actor_role: Role;
  created_at: string;
  comment: string | null;
};
export type Version = {
  id: string;
  version_number: number;
  file_name: string;
  uploaded_at: string;
  status: string;
  uploaded_by: string;
  approval_events: Decision[];
};
export type Artwork = {
  id: string;
  title: string;
  artwork_code: string;
  product_id: string | null;
  created_at: string;
  artwork_versions: Version[];
};
export const money = (paise: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: paise % 100 ? 2 : 0,
  }).format(paise / 100);
export const dateIST = (s: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date(s));
export function stage(a: Artwork) {
  const versions = [...a.artwork_versions].sort(
    (a, b) => b.version_number - a.version_number,
  );
  const printable = versions.find((v) => v.status === "READY_TO_PRINT");
  const latest = versions[0];
  const status = latest?.status ?? "DRAFT";
  const approved =
    latest?.approval_events.filter((e) => e.action === "APPROVED").length ?? 0;
  const owner =
    status === "IN_REVIEW"
      ? roles[approved + 1]
      : ["DRAFT", "REJECTED", "UPLOADED", "INSPECTED"].includes(status)
        ? roles[0]
        : undefined;
  return { versions, printable, latest, status, owner };
}
export const statusLabel: Record<string, string> = {
  DRAFT: "Awaiting artwork",
  UPLOADED: "Uploaded",
  INSPECTING: "Inspecting",
  INSPECTED: "Inspected",
  IN_REVIEW: "In review",
  REJECTED: "Revision required",
  READY_TO_PRINT: "Ready to print",
  SUPERSEDED: "Superseded",
  WITHDRAWN: "Withdrawn",
};
