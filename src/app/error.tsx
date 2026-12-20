"use client";
export default function ErrorPage() {
  return (
    <main className="empty">
      <h2>Workspace unavailable</h2>
      <p>Check your connection and Supabase setup, then reload the page.</p>
      <button className="primary" onClick={() => window.location.reload()}>
        Try again
      </button>{" "}
      <a href="/login">Sign in again</a>
    </main>
  );
}
