"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  X,
  ShieldCheck,
  RotateCw,
  History,
  Send,
  Clock3,
} from "lucide-react";
import { labels, statusLabel, type Profile } from "@/lib/access";
import type { View } from "@/lib/version-data";
import {
  timeline,
  progress,
  elapsed,
  clock,
  auditSchema,
  type Audit,
  type ReviewInput,
} from "@/lib/review";
import "./review.css";

function Waiting({ since }: { since: string }) {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date().toISOString());
    tick();
    const id = setInterval(tick, 10000);
    return () => clearInterval(id);
  }, []);
  return <span title={clock(since)}>Waiting {elapsed(since, now)}</span>;
}
export function ReviewPanel({
  v,
  actor,
  previous,
  disabled,
}: {
  v: View;
  actor: Profile;
  previous?: View;
  disabled: boolean;
}) {
  const router = useRouter();
  const [intent, choose] = useState<"APPROVED" | "REJECTED" | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, transition] = useTransition();
  const locked = busy || pending || disabled;
  const { current, responsible, approved, canDecide, canSubmit } = progress(
    v,
    actor,
  );
  const saved = v.inspection;
  const rejection = v.approval_events.find((x) => x.action === "REJECTED");
  const clear =
    saved?.report.overall === "NO_AUTOMATED_ISSUES" &&
    !saved.report.findings.length;
  const canApprove = current !== 5 || clear;
  const old = previous?.inspection;
  const price = (item: View | undefined) =>
    item?.run?.extraction?.mrp.occurrences[0]?.text;
  const changed = price(v) && price(previous) && price(v) !== price(previous);
  async function post(input: ReviewInput) {
    if (locked) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/versions/" + v.id + "/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Decision could not be saved.");
        return;
      }
      choose(null);
      setComment("");
      transition(() => router.refresh());
    } catch {
      setError(
        "Connection interrupted. Refresh to check the saved state before retrying.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="signoff" aria-label="Approval workflow">
      <div className="reviewLine">
        <span className="overline">Review / v{v.version_number}</span>
        <strong>{approved} of 5 approved</strong>
        <button
          type="button"
          className="bare"
          disabled={locked}
          onClick={() => transition(() => router.refresh())}
        >
          <RotateCw size={14} />
          Refresh
        </button>
      </div>
      <ol className="stations">
        {timeline(v).map(({ role, event, step, started, closed }) => {
          const state =
            event?.action ??
            (current === step
              ? "CURRENT"
              : started && closed
                ? "WITHDRAWN"
                : "LATER");
          return (
            <li key={role} data-stage={state}>
              <span className="dotStage">
                {event ? (
                  event.action === "APPROVED" ? (
                    <Check size={15} />
                  ) : (
                    <X size={15} />
                  )
                ) : (
                  step
                )}
              </span>
              <div>
                <strong>{labels[role]}</strong>
                <small>
                  {event ? (
                    (event.action === "REJECTED" ? "Rejected" : "Approved") +
                    " · " +
                    elapsed(started, closed)
                  ) : state === "CURRENT" && started ? (
                    <Waiting since={started} />
                  ) : state === "WITHDRAWN" ? (
                    "Withdrawn"
                  ) : v.status === "REJECTED" || v.status === "WITHDRAWN" ? (
                    "Not reached"
                  ) : (
                    "Pending"
                  )}
                </small>
              </div>
            </li>
          );
        })}
      </ol>
      {previous && old && saved && (
        <div className="revDelta">
          <b>
            v{previous.version_number} → v{v.version_number}
          </b>
          <span>
            {old.report.findings.length} → {saved.report.findings.length}{" "}
            {saved.report.findings.length === 1 ? "finding" : "findings"}
          </span>
          {changed && (
            <span>
              Price changed from {price(previous)} to {price(v)}
            </span>
          )}
        </div>
      )}
      {rejection ? (
        <div className="returnNote">
          <strong>Returned by {labels[rejection.actor_role]}</strong>
          <p>{rejection.comment}</p>
          <small>
            {clock(rejection.created_at)} · This decision applies only to v
            {v.version_number}.
          </small>
        </div>
      ) : null}
      {v.status === "READY_TO_PRINT" && (
        <p className="released">
          Ready to print · All five reviewers approved this version.
        </p>
      )}
      {v.status === "INSPECTED" && (
        <p>
          {canSubmit
            ? "Review the inspection below, then submit this version."
            : "Waiting for the uploading designer to submit this version."}
        </p>
      )}
      {v.status === "IN_REVIEW" && responsible && (
        <p>
          <strong>Step {current} of 5</strong> · Waiting on{" "}
          {labels[responsible]}
        </p>
      )}
      {v.status === "UPLOADED" && (
        <p>Complete the inspection below before submitting this version.</p>
      )}
      {["WITHDRAWN", "SUPERSEDED"].includes(v.status) && (
        <p>This version is closed. Select the latest revision to continue.</p>
      )}
      {["INSPECTED", "IN_REVIEW"].includes(v.status) && !clear && (
        <p className="flagged">
          Print release is blocked.{" "}
          {saved
            ? "Check unresolved findings below. A reviewer can return the pack for correction."
            : "The inspection report is unavailable."}
        </p>
      )}
      {canSubmit && saved && (
        <button
          className="primary"
          type="button"
          disabled={locked}
          onClick={() => post({ action: "SUBMIT", step: 0, report: saved.id })}
        >
          <Send size={16} />
          Submit for review
        </button>
      )}
      {canDecide && current && saved && (
        <>
          {!intent ? (
            <div className="reviewButtons">
              <button
                type="button"
                className="primary"
                disabled={!canApprove || locked}
                onClick={() => {
                  choose("APPROVED");
                  setError("");
                }}
              >
                {current === 5 ? "Approve for print" : "Approve step"}
              </button>
              <button
                type="button"
                className="negative"
                disabled={locked}
                onClick={() => {
                  choose("REJECTED");
                  setError("");
                }}
              >
                Reject
              </button>
            </div>
          ) : (
            <form
              onSubmit={(ev) => {
                ev.preventDefault();
                if (
                  intent === "REJECTED" &&
                  !/[^\s\u200b\ufeff]/u.test(comment)
                ) {
                  setError("Write a reason for the designer.");
                  return;
                }
                post({
                  action: intent,
                  step: current,
                  report: saved.id,
                  comment: comment.trim(),
                });
              }}
            >
              <label htmlFor="step-note">
                {intent === "REJECTED"
                  ? "Rejection reason (required)"
                  : "Approval note (optional)"}
              </label>
              <textarea
                autoFocus
                id="step-note"
                maxLength={1000}
                disabled={locked}
                value={comment}
                onChange={(ev) => {
                  setComment(ev.target.value);
                  setError("");
                }}
                rows={3}
                placeholder={
                  intent === "REJECTED"
                    ? "What must the designer change?"
                    : "What did you check?"
                }
              />
              <small>
                v{v.version_number} · {labels[actor.role]} · The decision and
                note are permanent.
              </small>
              <div className="reviewButtons">
                <button
                  disabled={locked}
                  type="submit"
                  className={intent === "REJECTED" ? "negative" : "primary"}
                >
                  {intent === "REJECTED"
                    ? "Confirm rejection"
                    : current === 5
                      ? "Confirm print release"
                      : "Confirm approval"}
                </button>
                <button
                  type="button"
                  disabled={locked}
                  className="bare"
                  onClick={() => {
                    choose(null);
                    setComment("");
                    setError("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="flagged">
          {error}
        </p>
      )}
      {(busy || pending) && <small role="status">Updating workflow…</small>}
    </section>
  );
}

export function VersionHistory({
  versions,
  select,
  selected,
}: {
  versions: View[];
  selected: string;
  select: (id: string) => void;
}) {
  return (
    <section className="panel ledger">
      <h2>
        <History size={20} />
        Version history
      </h2>
      <p>
        Each version retains its own review, report and comments. Times shown in
        IST.
      </p>
      {versions.map((v) => (
        <article key={v.id} className="versionRow">
          <div className="reviewLine">
            <strong>
              v{v.version_number} · {statusLabel[v.status]}
            </strong>
            <button
              type="button"
              className="textLink"
              onClick={() => select(v.id)}
            >
              {v.id === selected ? "Viewing v" : "Open v"}
              {v.version_number}
            </button>
          </div>
          <div>{v.file_name}</div>
          <small>
            Uploaded by {v.uploader?.display_name ?? "Designer"} ·{" "}
            {clock(v.uploaded_at)}
          </small>
          {v.review_started_at && (
            <small>Submitted {clock(v.review_started_at)}</small>
          )}
          {v.inspection && (
            <details>
              <summary>
                {v.review_report_id ? "Submitted report" : "Latest inspection"}{" "}
                · {v.inspection.report.findings.length}{" "}
                {v.inspection.report.findings.length === 1
                  ? "finding"
                  : "findings"}
              </summary>
              <small>
                {v.inspection.rules_version} · {clock(v.inspection.created_at)}
              </small>
              <code>{v.inspection.id}</code>
              <small>Original SHA-256</small>
              <code>{v.file_sha256}</code>
            </details>
          )}
          {timeline(v).map(
            ({ event, role, step, started, closed }) =>
              started && (
                <div key={role} className="decision">
                  <b>
                    {step}. {labels[role]} ·{" "}
                    {event
                      ? event.action === "REJECTED"
                        ? "Rejected"
                        : "Approved"
                      : closed
                        ? "Withdrawn"
                        : "Waiting"}
                  </b>
                  <small>
                    {event?.reviewer?.display_name ?? labels[role]} ·{" "}
                    {closed ? clock(closed) : "Since " + clock(started)}
                  </small>
                  <small>
                    <Clock3 size={12} />{" "}
                    {closed ? (
                      elapsed(started, closed) + " in this step"
                    ) : (
                      <Waiting since={started} />
                    )}
                  </small>
                  {event?.comment && <blockquote>{event.comment}</blockquote>}
                </div>
              ),
          )}
          {v.approval_events
            .filter((e) => e.action === "WITHDRAWN")
            .map((e) => (
              <small key={e.created_at}>
                {e.comment} · {clock(e.created_at)}
              </small>
            ))}
        </article>
      ))}
    </section>
  );
}

export function AuditPanel({ artwork }: { artwork: string }) {
  const [data, setData] = useState<Audit | null>(null),
    [pending, setPending] = useState(false),
    [err, setErr] = useState("");
  async function verify() {
    if (pending) return;
    setPending(true);
    setData(null);
    setErr("");
    try {
      const r = await fetch("/api/artworks/" + artwork + "/audit", {
        cache: "no-store",
      });
      const result = await r.json();
      if (!r.ok) {
        setErr(result.error || "Unable to verify.");
        return;
      }
      setData(auditSchema.parse(result));
    } catch {
      setErr("No verification result. Refresh and retry.");
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="panel ledger">
      <h2>
        <ShieldCheck size={20} />
        Audit history
      </h2>
      <p>
        Recompute the event hashes for every version and compare decisions with
        their logged roles and comments.
      </p>
      <button
        type="button"
        className="primary"
        onClick={verify}
        disabled={pending}
      >
        {pending ? "Verifying…" : "Verify history"}
      </button>
      {err && (
        <p role="alert" className="flagged">
          {err}
        </p>
      )}
      {data && (
        <>
          <p className={data.ok ? "released" : "flagged"} role="status">
            {data.ok ? "History verified" : data.reason}
            {data.brokenAt !== null ? " · Event " + data.brokenAt : ""}
          </p>
          <small>
            {data.checked} events checked · {clock(data.checkedAt)}
          </small>
          <details>
            <summary>Chain head</summary>
            <code>{data.head ?? "Unavailable"}</code>
          </details>
          <div className="eventList">
            {[...data.entries].reverse().map((x) => (
              <details key={x.seq}>
                <summary>
                  #{x.seq} {x.version !== null ? "v" + x.version + " · " : ""}
                  {x.event.toLowerCase().replaceAll("_", " ")}
                </summary>
                <small>
                  {x.actor} · {clock(x.at)} {x.step ? " · Step " + x.step : ""}
                </small>
                {x.comment && <blockquote>{x.comment}</blockquote>}
                <small>Previous</small>
                <code>{x.previous}</code>
                <small>Event hash</small>
                <code>{x.hash}</code>
              </details>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
