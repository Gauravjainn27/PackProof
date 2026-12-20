"use client";
import { InspectionPanel, DetailCrop } from "./InspectionPanel";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { UploadCloud, ScanLine, ArrowUpRight, FileImage } from "lucide-react";
import type { View } from "@/lib/version-data";
import type { Extraction } from "@/services/vision/schema";
import { ReviewPanel, VersionHistory, AuditPanel } from "./ReviewPanel";
import { statusLabel, type Profile } from "@/lib/access";

type Box = [number, number, number, number];
type Line = { label: string; text: string; where: string; box?: Box };
function lines(e: Extraction): Line[] {
  const rows: Line[] = [];
  const {
    claims,
    notes,
    ingredients_block: i,
    section_headings,
    panels_seen,
    ...fields
  } = e;
  for (const [field, f] of Object.entries(fields)) {
    const label = field.replaceAll("_", " ");
    if (!f.occurrences.length)
      rows.push({
        label,
        text: f.status.replaceAll("_", " "),
        where: f.confidence,
      });
    for (const o of f.occurrences)
      rows.push({
        label,
        text: f.status === "UNREADABLE" ? "UNREADABLE" : o.text,
        where: o.panel + " / " + f.confidence,
        box: o.box_2d,
      });
  }
  rows.push({
    label: "Ingredients",
    text:
      i.status === "PRESENT"
        ? i.items_in_printed_order.join(", ")
        : i.status.replaceAll("_", " "),
    where: i.confidence,
    box: i.box_2d ?? undefined,
  });
  for (const o of section_headings)
    rows.push({
      label: "Heading",
      text: o.text,
      where: o.panel,
      box: o.box_2d,
    });
  for (const o of claims)
    rows.push({ label: "Claim", text: o.text, where: o.panel, box: o.box_2d });
  return rows;
}
function Readout({
  v,
  designer,
  artwork,
}: {
  v: View;
  designer: boolean;
  artwork: string;
}) {
  const [active, selectIssue] = useState(-1);
  const issue = v.inspection?.report.findings[active];
  function focus(n: number) {
    pick(-1);
    selectIssue(n === active ? -1 : n);
    if (window.innerWidth <= 800)
      document
        .querySelector(".proofPreview")
        ?.scrollIntoView({ block: "start" });
  }

  const [index, pick] = useState(-1);
  const [broken, setBroken] = useState(false);
  const r = v.run;
  const data = r?.extraction;
  const fields = data ? lines(data) : [];
  const b = fields[index]?.box;
  const boxes = issue ? issue.evidence.map((o) => o.box_2d) : b ? [b] : [];
  const url = "/api/versions/" + v.id + "/image";
  return (
    <div className="proofGrid">
      <div className="evidencePane">
        <div className="proofPreview">
          {broken ? (
            <p>Private preview unavailable. Refresh and check storage.</p>
          ) : (
            <div>
              <img
                src={url}
                alt={"Original artwork v" + v.version_number}
                onError={() => setBroken(true)}
              />
              {boxes.map((b, i) => (
                <span
                  key={i}
                  className={
                    boxes.length > 1 ? "focusBox multiBox" : "focusBox"
                  }
                  style={{
                    top: b[0] / 10 + "%",
                    left: b[1] / 10 + "%",
                    height: (b[2] - b[0]) / 10 + "%",
                    width: (b[3] - b[1]) / 10 + "%",
                  }}
                />
              ))}
            </div>
          )}
        </div>
        <div className="row proofCaption">
          <small>
            {v.width_px} × {v.height_px} px / {Math.ceil(v.file_bytes / 1024)}{" "}
            KiB
          </small>
          <a href={url} target="_blank" rel="noreferrer">
            Open original <ArrowUpRight size={14} />
          </a>
        </div>
        {issue &&
          (!issue.evidence.length ? (
            <p>
              Check both panels for the missing declaration. No location was
              detected.
            </p>
          ) : (
            issue.evidence.map((o, i) => (
              <DetailCrop key={active + "-" + i} o={o} url={url} />
            ))
          ))}
        <details>
          <summary>File and extraction details</summary>
          <p>
            SHA-256 <code>{v.file_sha256}</code>
          </p>
          {r && (
            <p>
              Run <code>{r.id}</code>
              <br />
              {r.model_id} / {r.status}
              <br />
              {r.completed_at &&
                new Date(r.completed_at).toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                }) + " IST"}
            </p>
          )}
        </details>
      </div>
      <section className="transcript">
        <InspectionPanel
          artwork={artwork}
          v={v}
          designer={designer}
          selected={active}
          show={focus}
        />
        <span className="overline">Gemini transcription</span>
        {r?.status === "COMPLETED" && data ? (
          <>
            <h3>
              {v.extraction_origin === "CACHE"
                ? "Reused saved extraction"
                : "Saved extraction"}
            </h3>
            <p>Select a line to see its approximate location.</p>
            {!r.current && <p>Model or extraction settings have changed.</p>}
            <div className="readLines">
              {fields.map((f, n) => (
                <button
                  type="button"
                  key={n}
                  disabled={!f.box}
                  aria-pressed={index === n}
                  onClick={() => {
                    selectIssue(-1);
                    pick(index === n ? -1 : n);
                  }}
                >
                  <span>
                    {f.label} <small>{f.where}</small>
                  </span>
                  <strong>{f.text}</strong>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <h3>
              {!r
                ? "Ready to read"
                : r.status === "PROCESSING"
                  ? "Extraction in progress"
                  : "Extraction needs attention"}
            </h3>
            <p>
              {!r
                ? "The file is private. Extraction sends this image to Gemini without the product master."
                : r.status === "PROCESSING"
                  ? "Refresh to check progress. If interrupted, retry after three minutes."
                  : (r.last_error ?? "Saved response invalid") +
                    ". Review the original before retrying."}
            </p>
          </>
        )}
      </section>
    </div>
  );
}

export function VersionPanel({
  artwork,
  versions,
  actor,
}: {
  artwork: string;
  versions: View[];
  actor: Profile;
}) {
  const designer = actor.role === "DESIGNER";
  const router = useRouter();
  const [pending, transition] = useTransition();
  const [work, setWork] = useState("");
  const [selected, select] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [msg, note] = useState({ error: false, text: "" });
  const v = versions.find((x) => x.id === selected) ?? versions[0];
  const busy = !!work || pending;
  const canRun =
    v?.status === "UPLOADED" &&
    (!v.run?.current || v.run.status !== "COMPLETED");
  async function send(upload: boolean) {
    if (busy || (upload && !file)) return;
    setWork(upload ? "Saving file…" : "Checking cache and reading artwork…");
    note({ error: false, text: "" });
    try {
      const res =
        upload && file
          ? await fetch("/api/artworks/" + artwork + "/versions", {
              method: "POST",
              headers: {
                "Content-Type": file.type,
                "X-Artwork-Name": encodeURIComponent(file.name),
              },
              body: file,
            })
          : await fetch("/api/versions/" + v.id + "/extract", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: "{}",
            });
      const result = await res.json();
      if (!res.ok) {
        if (result.versionId) select(result.versionId);
        note({
          error: true,
          text:
            result.error || "Unable to save. Refresh and check the version.",
        });
      } else {
        if (upload) {
          select(result.id);
          setFile(null);
        }
        note({
          error: false,
          text: upload
            ? "Saved v" + result.version + " privately."
            : result.source === "FRESH"
              ? "Gemini transcription saved."
              : "Loaded saved transcription. No new model request.",
        });
      }
    } catch {
      note({
        error: true,
        text: "Connection interrupted. Refresh before retrying.",
      });
    } finally {
      setWork("");
      transition(() => router.refresh());
    }
  }
  return (
    <>
      <section id="version-view" className="panel proof">
        <div className="row proofHead">
          <div>
            <span className="overline">Private artwork</span>
            <h2>
              {v
                ? "v" + v.version_number + " / " + v.file_name
                : "Attach the first version"}
            </h2>
          </div>
          {versions.length > 1 && (
            <select
              aria-label="View version"
              disabled={busy}
              value={v.id}
              onChange={(e) => {
                setFile(null);
                select(e.target.value);
                note({ error: false, text: "" });
              }}
            >
              {versions.map((x) => (
                <option key={x.id} value={x.id}>
                  v{x.version_number} / {statusLabel[x.status]}
                </option>
              ))}
            </select>
          )}
        </div>
        {v && (
          <ReviewPanel
            v={v}
            previous={versions.find(
              (x) => x.version_number === v.version_number - 1,
            )}
            actor={actor}
            disabled={busy || !!file}
            key={[
              v.id,
              v.status,
              v.inspection?.id,
              v.approval_events.length,
            ].join("-")}
          />
        )}
        {v ? (
          <Readout
            v={v}
            artwork={artwork}
            designer={designer}
            key={v.id + "-" + v.run?.id + "-" + v.inspection?.id}
          />
        ) : (
          <div className="waiting">
            <FileImage />{" "}
            {designer
              ? "Choose a complete front and back artwork."
              : "Waiting for the designer to upload artwork."}
          </div>
        )}
        {designer && (!v || v.id === versions[0].id) && (
          <div className="proofActions">
            <div className="filePick">
              <label>
                <UploadCloud size={18} />{" "}
                {v ? "Choose revision" : "Choose image"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    note({ error: false, text: "" });
                    if (
                      f &&
                      (!f.size ||
                        f.size > 4194304 ||
                        !["image/png", "image/jpeg", "image/webp"].includes(
                          f.type,
                        ))
                    ) {
                      setFile(null);
                      note({
                        error: true,
                        text: "Choose a nonempty PNG, JPEG or WebP up to 4 MiB.",
                      });
                      return;
                    }
                    setFile(f ?? null);
                  }}
                />
              </label>
              <small>
                {file ? file.name : "PNG, JPEG or WebP up to 4 MiB"}
              </small>
            </div>
            {file ? (
              <>
                <button
                  className="bare"
                  disabled={busy}
                  onClick={() => setFile(null)}
                >
                  Cancel
                </button>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => send(true)}
                >
                  Save version
                </button>
              </>
            ) : canRun ? (
              <button
                className="primary"
                disabled={busy}
                onClick={() => send(false)}
              >
                <ScanLine size={18} />
                {v.run ? "Retry extraction" : "Extract with Gemini"}
              </button>
            ) : null}
          </div>
        )}
        {file && v && (
          <small>
            A new version withdraws unfinished reviews. The last approved
            version stays printable.
          </small>
        )}
        <div
          role={msg.error ? "alert" : "status"}
          className={msg.error ? "proofError" : "proofInfo"}
        >
          {work || msg.text}
        </div>
      </section>
      {v && (
        <div className="reviewGrid">
          <VersionHistory
            versions={versions}
            selected={v.id}
            select={(id) => {
              if (busy) return;
              setFile(null);
              select(id);
              note({ error: false, text: "" });
              document.getElementById("version-view")?.scrollIntoView();
            }}
          />
          <AuditPanel
            artwork={artwork}
            key={versions
              .map((x) =>
                [
                  x.id,
                  x.status,
                  x.approval_events.length,
                  x.inspection?.id,
                  x.run?.status,
                ].join("-"),
              )
              .join("/")}
          />
        </div>
      )}
    </>
  );
}
