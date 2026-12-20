import { requirePage } from "@/lib/auth";
import { listProducts, listArtworks } from "@/lib/data";
import { Workspace } from "@/components/Workspace";
import { Queue } from "@/components/Queue";
export default async function Artworks() {
  const actor = await requirePage();
  const [products, items] = await Promise.all([
    listProducts(actor),
    listArtworks(actor),
  ]);
  return (
    <Workspace tab="artworks" actor={actor}>
      <Queue actor={actor} products={products} items={items} />
    </Workspace>
  );
}
