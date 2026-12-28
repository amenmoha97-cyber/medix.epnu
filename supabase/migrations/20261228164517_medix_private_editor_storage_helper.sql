create schema if not exists medix_private;
revoke all on schema medix_private from public, anon;
grant usage on schema medix_private to authenticated;
alter function public.medix_editor_owns_unlinked_path(text) set schema medix_private;
