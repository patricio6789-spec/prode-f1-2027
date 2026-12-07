-- Datos iniciales. Jugadores reales del grupo; horarios de los tests son DE EJEMPLO
-- (07:00 UTC = 10:00 en Sakhir) hasta confirmar con el cronograma oficial.
insert into public.player(id, name, flag, tz, is_admin) values
  ('pato',   'Pato',   'AR', 'America/Argentina/Buenos_Aires', true),
  ('lucas',  'Lucas',  'AR', 'America/Argentina/Buenos_Aires', false),
  ('manu',   'Manu',   'PY', 'America/Asuncion', false),
  ('juanjo', 'Juanjo', 'ES', 'Europe/Madrid', false),
  ('paz',    'Paz',    'ES', 'Europe/Madrid', false),
  ('adrian', 'Adrián', 'ES', 'Europe/Madrid', false);

insert into public.event(code, kind, format, title) values ('TST', 'TEST', 'test', 'Tests de Bahréin 2027');

insert into public.session(id, event_code, type, starts_at, closes_at) values
  ('TST-D1', 'TST', 'TEST_DAY', '2027-02-24 07:00Z', '2027-02-24 07:00Z'),
  ('TST-D2', 'TST', 'TEST_DAY', '2027-02-25 07:00Z', '2027-02-25 07:00Z'),
  ('TST-D3', 'TST', 'TEST_DAY', '2027-02-26 07:00Z', '2027-02-26 07:00Z'),
  ('TST-D4', 'TST', 'TEST_DAY', '2027-02-27 07:00Z', '2027-02-27 07:00Z');
