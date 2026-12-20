import { notFound } from "next/navigation";
import { z } from "zod";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { listArtworks, listProducts } from "@/lib/data";
import { dateIST, stage, statusLabel, money, labels } from "@/lib/access";
import { VersionPanel } from "@/components/VersionPanel";
import { versionData } from "@/lib/version-data";
import "./proof.css";
import { Workspace } from "@/components/Workspace";

export default async function Detail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requirePage();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [[a], products, files] = await Promise.all([
    listArtworks(actor, id),
    listProducts(actor),
    versionData(actor, id),
  ]);
  if (!a) notFound();
  const product = products.find((p) => p.id === a.product_id);
  const { status, owner, printable } = stage(a);
  return (
    <Workspace tab="artworks" actor={actor}>
      <Link className="textLink" href="/artworks">
        <ArrowLeft />
        Back to artworks
      </Link>
      <div className="pageTitle">
        <span className="overline">
          {a.artwork_code} / Created {dateIST(a.created_at)}
        </span>
        <h1>{a.title}</h1>
        <span className="badge">{statusLabel[status] ?? status}</span>
        {owner && <span> &nbsp; Waiting on {labels[owner]}</span>}
        <p>
          {product?.product_name ?? "Unlinked"}{" "}
          {product &&
            " / " +
              product.net_quantity +
              " / MRP " +
              money(product.mrp_paise)}{" "}
          ·{" "}
          <strong>
            Printable version{" "}
            {printable ? "v" + printable.version_number : "none"}
          </strong>
        </p>
      </div>
      <VersionPanel artwork={id} versions={files} actor={actor} />
    </Workspace>
  );
}
