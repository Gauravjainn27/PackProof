"use client";
import Link from "next/link";
import { useState } from "react";
import {
  ArrowRight,
  Search,
  ChevronRight,
  PackageOpen,
  Layers3,
  Package,
  Check,
} from "lucide-react";
import {
  dateIST,
  stage,
  statusLabel,
  labels,
  mayCreate,
  money,
  type Artwork,
  type Profile,
  type Product,
} from "@/lib/access";
import { NewArtwork } from "./Forms";

function Find({
  value,
  onChange,
}: {
  value: string;
  onChange: (s: string) => void;
}) {
  return (
    <div className="find">
      <Search />
      <input
        aria-label="Search"
        placeholder="Search by name or code"
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
function includes(text: string, q: string) {
  return text.toLowerCase().includes(q.trim().toLowerCase());
}
type Props = { products: Product[]; actor: Profile };
export function Queue({
  items,
  actor,
  products,
}: Props & { items: Artwork[] }) {
  const [filter, setFilter] = useState("All artworks"),
    [q, setQ] = useState("");
  const refs = new Map(products.map((p) => [p.id, p]));
  const prepared = items.map((a) => ({
    a,
    ...stage(a),
    p: refs.get(a.product_id ?? ""),
  }));
  const tabs = [
    { name: "All artworks", list: prepared },
    {
      name: "My reviews",
      list: prepared.filter(
        (x) =>
          x.status === "IN_REVIEW" &&
          x.owner === actor.role &&
          x.latest.uploaded_by !== actor.id,
      ),
    },
    {
      name: "Revision required",
      list: prepared.filter((x) => x.status === "REJECTED"),
    },
    { name: "Ready to print", list: prepared.filter((x) => x.printable) },
  ];
  const shown = tabs
    .find((t) => t.name === filter)!
    .list.filter(({ a, p }) =>
      includes(
        [a.title, a.artwork_code, p?.product_name, p?.product_code].join(" "),
        q,
      ),
    );
  return (
    <>
      <div className="row pageTitle">
        <div>
          <span className="overline">Review workspace</span>
          <h1>Artworks</h1>
        </div>
        {mayCreate(actor) && <NewArtwork products={products} />}
      </div>
      {!products.length && (
        <div role="alert">
          No products found. Check the Layer 2 product import.
        </div>
      )}
      <div className="tools">
        <div className="tabs">
          {tabs.map((t) => (
            <button
              key={t.name}
              onClick={() => setFilter(t.name)}
              aria-pressed={t.name === filter}
            >
              {t.name} <b>{t.list.length}</b>
            </button>
          ))}
        </div>
        <Find value={q} onChange={setQ} />
      </div>
      {!shown.length ? (
        <section className="empty">
          <div className="emptyIcon">
            <Layers3 size={34} />
          </div>
          <h2>
            {q
              ? "No matching artworks"
              : filter === "My reviews"
                ? "You’re all caught up"
                : filter !== "All artworks"
                  ? "No artworks in this view"
                  : "Your review queue is empty"}
          </h2>
          <p>
            {q
              ? "Try a different title or product code."
              : filter !== "All artworks"
                ? "You can still browse the full team queue."
                : mayCreate(actor)
                  ? "Start a draft from the product master to keep each pack and its revisions together."
                  : "New artwork records will appear here once a designer creates them."}
          </p>
          {q || filter !== "All artworks" ? (
            <button
              className="textLink"
              onClick={() => {
                setFilter("All artworks");
                setQ("");
              }}
            >
              Clear filters <ArrowRight />
            </button>
          ) : (
            <Link className="textLink" href="/products">
              Browse {products.length} products <ArrowRight />
            </Link>
          )}
        </section>
      ) : (
        <div className="queue">
          <div className="line tableHead">
            <span>Artwork</span>
            <span>Latest version</span>
            <span>Waiting on</span>
            <span>Created</span>
            <span />
          </div>
          {shown.map(({ a, p, latest, status, owner, printable }) => (
            <Link href={"/artworks/" + a.id} className="line" key={a.id}>
              <div className="record">
                <div className="tile">
                  <Package />
                </div>
                <div>
                  <strong>{a.title}</strong>
                  <small>
                    {a.artwork_code} / {p?.product_code ?? "Unlinked"}
                  </small>
                </div>
              </div>
              <div>
                <span className="badge">
                  {latest ? "v" + latest.version_number + " · " : ""}
                  {statusLabel[status] ?? status}
                </span>
                {printable && printable !== latest && (
                  <small>Printable v{printable.version_number}</small>
                )}
              </div>
              <span>{owner ? labels[owner] : "—"}</span>
              <small>{dateIST(a.created_at)}</small>
              <ChevronRight />
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

export function Catalogue({ products, actor }: Props) {
  const [q, setQ] = useState(""),
    [current, select] = useState("");
  const results = products.filter((p) =>
    includes([p.product_code, p.product_name, p.variant].join(" "), q),
  );
  const p = results.find((p) => p.id === current) ?? results[0];
  return (
    <>
      <div className="row pageTitle">
        <div>
          <span className="overline">Approved reference data</span>
          <h1>Product master</h1>
        </div>
        <Find value={q} onChange={setQ} />
      </div>
      {!p ? (
        <div className="empty">
          <PackageOpen />
          <h2>{products.length ? "No matching product" : "No master data"}</h2>
          <p>
            {products.length
              ? "Try another name or code."
              : "Run the Layer 2 seed and refresh this page."}
          </p>
        </div>
      ) : (
        <div className="catalogue">
          <div className="choices">
            {results.map((row) => (
              <button
                key={row.id}
                onClick={() => select(row.id)}
                aria-pressed={row.id === p.id}
              >
                <b>{row.product_code}</b>
                <span>{row.product_name}</span>
                <ChevronRight />
              </button>
            ))}
          </div>
          <article className="panel">
            <div className="row">
              <span className="overline">
                {p.product_code} / Product reference
              </span>
              {mayCreate(actor) && (
                <NewArtwork products={products} initial={p.id} />
              )}
            </div>
            <h2>{p.product_name}</h2>
            <p>{p.variant}</p>
            <div className="facts">
              <div>
                <small>Net quantity</small>
                <b>{p.net_quantity}</b>
              </div>
              <div>
                <small>MRP</small>
                <b>{money(p.mrp_paise)}</b>
              </div>
            </div>
            <h3>Ingredients in print order</h3>
            <ol className="ingredients">
              {p.ingredients_in_order.map((v, i) => (
                <li key={i}>{v}</li>
              ))}
            </ol>
            <h3>Approved claims</h3>
            {p.approved_claims.map((v, i) => (
              <div className="claim" key={i}>
                <Check />
                {v}
              </div>
            ))}
          </article>
        </div>
      )}
    </>
  );
}
