"use client";
import { useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Eye,
  EyeOff,
  LogOut,
  Plus,
  X,
  LoaderCircle,
} from "lucide-react";
import type { Product } from "@/lib/access";

async function send(path: string, body: unknown) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error || "Could not complete your request.");
  return result;
}
function message(e: unknown) {
  return e instanceof Error &&
    !(e instanceof TypeError || e instanceof SyntaxError)
    ? e.message
    : "Connection interrupted. Please try again.";
}
export function LoginForm({ hint }: { hint?: string }) {
  const [visible, toggle] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(hint);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const data = new FormData(e.currentTarget);
    try {
      await send("/api/auth/login", {
        email: data.get("email"),
        password: data.get("password"),
      });
      window.location.replace("/artworks");
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }
  return (
    <form
      onSubmit={submit}
      className="stack"
      method="post"
      action="/api/auth/login"
    >
      <label>
        Email address
        <input
          name="email"
          type="email"
          required
          autoComplete="username"
          placeholder="you@company.com"
          maxLength={254}
        />
      </label>
      <label htmlFor="password">Password</label>
      <div className="secret">
        <input
          id="password"
          name="password"
          type={visible ? "text" : "password"}
          required
          autoComplete="current-password"
          placeholder="Enter your password"
          maxLength={512}
        />
        <button
          type="button"
          className="bare"
          aria-label={visible ? "Hide password" : "Show password"}
          onClick={() => toggle(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
      {error && <div role="alert">{error}</div>}
      <button className="primary wide" disabled={busy}>
        {busy ? "Signing in…" : "Sign in to workspace"}
        {busy ? <LoaderCircle className="spin" /> : <ArrowRight />}
      </button>
    </form>
  );
}
export function SignOut() {
  const [error, setError] = useState(false);
  return (
    <div>
      <button
        className="bare out"
        onClick={async () => {
          try {
            const result = await send("/api/auth/logout", {});
            window.location.replace(
              result.confirmed ? "/login" : "/login?reason=local",
            );
          } catch {
            setError(true);
          }
        }}
      >
        <LogOut />
        Sign out
      </button>
      {error && <span role="alert">Sign-out failed. Retry.</span>}
    </div>
  );
}
export function NewArtwork({
  products,
  initial,
}: {
  products: Product[];
  initial?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [selected, setSelected] = useState(""),
    [title, setTitle] = useState("");
  function choose(id: string) {
    setSelected(id);
    setTitle(products.find((x) => x.id === id)?.product_name ?? "");
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { id } = await send("/api/artworks", {
        title,
        productId: selected,
      });
      window.location.assign("/artworks/" + id);
    } catch (e) {
      setBusy(false);
      setError(message(e));
    }
  }
  return (
    <>
      <button
        className="primary"
        disabled={!products.length}
        onClick={() => {
          choose(initial ?? "");
          setError("");
          dialog.current?.showModal();
        }}
      >
        <Plus />
        New artwork
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="new-title"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <div className="row">
          <h2 id="new-title">New artwork</h2>
          <button
            className="bare"
            aria-label="Close"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        <p>
          Create a draft linked to the product master. File upload is a separate
          step.
        </p>
        <form className="stack" onSubmit={submit}>
          <label>
            Product
            <select
              required
              value={selected}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Select a product</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.product_code} / {p.product_name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Artwork title
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              minLength={3}
              maxLength={100}
              required
              placeholder="Product and pack format"
            />
          </label>
          {error && <div role="alert">{error}</div>}
          <button
            className="primary wide"
            disabled={busy || !selected || title.trim().length < 3}
          >
            {busy ? "Creating…" : "Create draft"}
            <ArrowRight />
          </button>
        </form>
      </dialog>
    </>
  );
}
