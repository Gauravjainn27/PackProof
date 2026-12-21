"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, ScanSearch } from "lucide-react";
import {
  declarations,
  missingFields,
  rowsFor,
  type Evidence,
  type Field,
} from "@/domain/compliance/report";
import { toCheckResultsCsv } from "@/domain/compliance/csv";
import type { View } from "@/lib/version-data";
import { prefixChecks, prefixLabels, type Prefix } from "@/domain/compliance/printed-labels";
import "./inspection.css";

export function DetailCrop({ url, o }: { url: string; o: Evidence }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      const canvas = ref.current;
      if (!canvas) return;
      const [y, x, b, r] = o.box_2d;
      const left = Math.max(0, Math.floor((x * img.width) / 1000) - 4),
        top = Math.max(0, Math.floor((y * img.height) / 1000) - 4);
      const w = Math.min(
          img.width - left,
          Math.ceil(((r - x) * img.width) / 1000) + 8,
        ),
        h = Math.min(
          img.height - top,
          Math.ceil(((b - y) * img.height) / 1000) + 8,
        );
      const scale = Math.min(5, 1100 / w, 360 / h);
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, left, top, w, h, 0, 0, canvas.width, canvas.height);
      }
    };
    img.src = url;
    return () => {
      img.onload = null;
    };
  }, [o, url]);
  return (
    <figure className="inkDetail">
      <canvas ref={ref} role="img" aria-label={"Detail of " + o.text} />
      <figcaption>
        {o.region || o.panel} / {o.text}
      </figcaption>
    </figure>
  );
}
export function InspectionPanel({
  v,
  artwork,
  designer,
  selected,
  show,
}: {
  v: View;
  artwork: string;
  designer: boolean;
  selected: number;
  show: (i: number) => void;
}) {
  const router = useRouter();
  const saved = v.inspection,
    report = saved?.report;
  const [confirm, setConfirm] = useState<Field[]>(report?.confirmed ?? []);
  const [verified, setVerified] = useState<Prefix[]>(report?.verifiedPrefixes ?? []);
  const [work, setWork] = useState(false);
  const [pending, transition] = useTransition();
  const [err, setErr] = useState("");
  const [message, setMessage] = useState("");
  const busy = pending || work;
  const e = v.run?.extraction;
  if (!e || v.run?.status !== "COMPLETED") return null;
  const absent = missingFields(e);
  const labels = prefixChecks(e);
  const editable = designer && ["UPLOADED", "INSPECTED"].includes(v.status);
  const errors =
    report?.findings.filter((f) => f.status === "FAIL").length || 0;
  const uncertain = (report?.findings.length || 0) - errors;
  async function run() {
    if (busy) return;
    setWork(true);
    setErr("");
    setMessage("");
    try {
      const res = await fetch("/api/versions/" + v.id + "/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          artwork,
          runId: v.run?.id,
          confirmed: confirm,
          verifiedPrefixes: verified,
          previous: saved?.id ?? null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.error || "Inspection failed.");
        return;
      }
      if (saved?.id === data.id)
        setMessage("Checked again. The saved report still matches.");
      transition(() => router.refresh());
    } catch {
      setErr("Unable to read the result. Refresh before retrying.");
    } finally {
      setWork(false);
    }
  }
  function download() {
    if (!report) return;
    const label = v.file_name.replace(/\.[^.]+$/, "") + " v" + v.version_number;
    const csv = toCheckResultsCsv(rowsFor(label, report));
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download =
      "PackProof-" + report.product + "-v" + v.version_number + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  return (
    <section className="inspection" aria-label="Artwork checks">
      <span className="overline">
        Artwork checks {report && " / " + report.product}
      </span>
      {report && saved ? (
        <>
          <h3>
            {report.overall === "NO_AUTOMATED_ISSUES"
              ? "No automated issues found"
              : errors
                ? errors +
                  (errors === 1 ? " issue" : " issues") +
                  (uncertain ? " · " + uncertain + " to review" : "")
                : "Human review needed"}
          </h3>
          <p>
            17 rules / v{v.version_number} / {saved.rules_version}
            <br />
            Human sign-off is still required for printing.
          </p>
          {!!report.verifiedPrefixes?.length && (
            <p>Designer checked the printed labels for {report.verifiedPrefixes.map(k => prefixLabels[k]).join(", ")}.</p>
          )}
          <div className="issueList">
            {report.findings.map((f, i) => (
              <button
                type="button"
                className="finding"
                key={i}
                aria-pressed={selected === i}
                onClick={() => show(i)}
              >
                <small>
                  {f.status === "FAIL" ? "Issue" : "Review"} / Rule{" "}
                  {f.rules.join(" + ")}
                </small>
                <strong>{f.detail}</strong>
                <span>
                  {f.evidence.length
                    ? "View " +
                      f.evidence.length +
                      (f.evidence.length === 1 ? " location" : " locations")
                    : "Whole pack · no printed location"}
                </span>
              </button>
            ))}
          </div>
          <details className="checkList">
            <summary>All 17 rules and measurements</summary>
            {report.checks.map((c) => (
              <div key={c.code}>
                <span>
                  {c.code} {c.label}
                </span>
                <b data-state={c.status}>{c.status.replaceAll("_", " ")}</b>
              </div>
            ))}
            <p>
              Ingredient reference{" "}
              {report.measurements.reference ?? "unavailable"} px
            </p>
            {report.measurements.targets.map((t) => (
              <p key={t.field}>
                {t.field === "mrp" ? "MRP" : "Net quantity"}{" "}
                {t.heights
                  .map((n) => (n === null ? "unmeasured" : n + " px"))
                  .join(" / ")}
              </p>
            ))}
            <small>
              Saved{" "}
              {new Date(saved.created_at).toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata",
              })}{" "}
              IST
            </small>
          </details>
          <button type="button" className="exportReport" onClick={download}>
            <Download size={16} />
            Export CSV
          </button>
        </>
      ) : (
        <p>
          {editable
            ? "Compare the saved text and original pixels with the linked product. No new Gemini call."
            : "No report saved for this version."}
        </p>
      )}
      {editable && (
        <>
          {labels.length > 0 && (
            <fieldset disabled={busy}>
              <legend>Check the printed labels</legend>
              <p>The reader captured only a value. Tick a box only if the original shows the label beside that value. Leave it unticked if missing or unclear.</p>
              {labels.map(k => <label key={k}>
                <input type="checkbox" checked={verified.includes(k)}
                  onChange={ev => setVerified(ev.target.checked ? [...verified,k] : verified.filter(v => v !== k))} />
                {prefixLabels[k]} beside {e[k].occurrences[0].text}
              </label>)}
            </fieldset>
          )}
          {absent.length > 0 && (
            <fieldset disabled={busy}>
              <legend>Confirm missing text</legend>
              <p>
                Check both panels. Tick only what you can confirm is absent.
                Leave uncertain items for review.
              </p>
              {absent.map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={confirm.includes(k)}
                    onChange={(ev) =>
                      setConfirm(
                        ev.target.checked
                          ? [...confirm, k]
                          : confirm.filter((x) => x !== k),
                      )
                    }
                  />
                  {declarations[k][1]} absent
                </label>
              ))}
            </fieldset>
          )}
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={run}
          >
            <ScanSearch size={18} />
            {busy ? "Checking…" : report ? "Run checks again" : "Run 17 checks"}
          </button>
          {err && <p role="alert">{err}</p>}
          {message && <p role="status">{message}</p>}
        </>
      )}
    </section>
  );
}
