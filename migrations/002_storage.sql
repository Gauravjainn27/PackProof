-- Private Storage bucket for artwork images. Safe to run more than once.
-- No Storage policies are created on purpose: the browser never touches Storage.
-- The server checks the caller's role, then hands out short-lived signed URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'artwork-files',
  'artwork-files',
  false,
  10485760,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
