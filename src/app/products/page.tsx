import { requirePage } from "@/lib/auth";
import { listProducts } from "@/lib/data";
import { Workspace } from "@/components/Workspace";
import { Catalogue } from "@/components/Queue";
export default async function Products() {
  const actor = await requirePage();
  return (
    <Workspace tab="products" actor={actor}>
      <Catalogue actor={actor} products={await listProducts(actor)} />
    </Workspace>
  );
}
