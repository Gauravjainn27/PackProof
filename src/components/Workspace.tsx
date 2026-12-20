import Link from "next/link";
import { Layers3, LibraryBig } from "lucide-react";
import { Brand } from "./Brand";
import { SignOut } from "./Forms";
import { labels, type Profile } from "@/lib/access";
export function Workspace({
  actor,
  tab,
  children,
}: {
  actor: Profile;
  tab: "artworks" | "products";
  children: React.ReactNode;
}) {
  return (
    <div className="shell">
      <header>
        <div className="bar">
          <Brand />
          <nav>
            <Link
              href="/artworks"
              aria-current={tab === "artworks" ? "page" : undefined}
            >
              <Layers3 />
              Artworks
            </Link>
            <Link
              href="/products"
              aria-current={tab === "products" ? "page" : undefined}
            >
              <LibraryBig />
              Product master
            </Link>
          </nav>
          <div className="identity">
            <div className="avatar">
              {actor.display_name.slice(0, 1).toUpperCase()}
            </div>
            <div className="who">
              {actor.display_name.toLowerCase() !==
                labels[actor.role].toLowerCase() && (
                <strong>{actor.display_name}</strong>
              )}
              <small>{labels[actor.role]}</small>
            </div>
            <SignOut />
          </div>
        </div>
      </header>
      <main className="workspace">{children}</main>
    </div>
  );
}
