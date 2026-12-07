-- Permisos explícitos (no depender de los permisos automáticos del proyecto).
-- Las tablas son legibles solo para usuarios con sesión y siempre filtradas por RLS.
grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;
revoke insert, update, delete, truncate on all tables in schema public from authenticated, anon;
revoke all on all tables in schema public from anon;
