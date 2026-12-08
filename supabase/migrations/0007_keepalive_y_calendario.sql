-- 1) Keepalive: la única función abierta a usuarios sin sesión. Solo devuelve la hora y lee una tabla interna,
--    para que Supabase Free registre actividad y no pause el proyecto.
create or replace function public.keepalive() returns timestamptz
language sql stable security definer set search_path = public as $$
  select now() from public.flag limit 1
$$;
revoke execute on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;

-- 2) Calendario 2027 (fuente: formula1.com/en/racing/2027, consultado el 8/12/2026).
--    El código de tres letras es estable aunque cambie la ronda. Las sesiones se cargan
--    cuando F1 publique los horarios oficiales; sprint según la lista acordada con Pato.
alter table public.event add column if not exists starts_on date;
alter table public.event add column if not exists ends_on date;

insert into public.event(code, kind, format, round_no, title, starts_on, ends_on) values
  ('BHR','GP','sprint', 1,'GP de Bahréin',            '2027-03-12','2027-03-14'),
  ('SAU','GP','normal', 2,'GP de Arabia Saudita',     '2027-03-19','2027-03-21'),
  ('AUS','GP','sprint', 3,'GP de Australia',          '2027-04-02','2027-04-04'),
  ('JPN','GP','sprint', 4,'GP de Japón',              '2027-04-09','2027-04-11'),
  ('CHN','GP','normal', 5,'GP de China',              '2027-04-16','2027-04-18'),
  ('MIA','GP','normal', 6,'GP de Miami',              '2027-04-30','2027-05-02'),
  ('CAN','GP','sprint', 7,'GP de Canadá',             '2027-05-21','2027-05-23'),
  ('MCO','GP','sprint', 8,'GP de Mónaco',             '2027-06-04','2027-06-06'),
  ('POR','GP','normal', 9,'GP de Portugal',           '2027-06-18','2027-06-20'),
  ('GBR','GP','sprint',10,'GP de Gran Bretaña',       '2027-07-02','2027-07-04'),
  ('AUT','GP','normal',11,'GP de Austria',            '2027-07-09','2027-07-11'),
  ('BEL','GP','normal',12,'GP de Bélgica',            '2027-07-23','2027-07-25'),
  ('HUN','GP','normal',13,'GP de Hungría',            '2027-07-30','2027-08-01'),
  ('ITA','GP','sprint',14,'GP de Italia',             '2027-09-03','2027-09-05'),
  ('ESP','GP','normal',15,'GP de España',             '2027-09-10','2027-09-12'),
  ('AZE','GP','normal',16,'GP de Azerbaiyán',         '2027-09-24','2027-09-26'),
  ('TUR','GP','normal',17,'GP de Turquía',            '2027-10-01','2027-10-03'),
  ('SGP','GP','normal',18,'GP de Singapur',           '2027-10-08','2027-10-10'),
  ('USA','GP','normal',19,'GP de Estados Unidos',     '2027-10-22','2027-10-24'),
  ('MEX','GP','normal',20,'GP de México',             '2027-10-29','2027-10-31'),
  ('BRA','GP','sprint',21,'GP de São Paulo',          '2027-11-05','2027-11-07'),
  ('LVG','GP','normal',22,'GP de Las Vegas',          '2027-11-18','2027-11-20'),
  ('QAT','GP','sprint',23,'GP de Qatar',              '2027-12-03','2027-12-05'),
  ('ABU','GP','sprint',24,'GP de Abu Dabi',           '2027-12-10','2027-12-12')
on conflict (code) do nothing;

update public.event set starts_on = '2027-02-24', ends_on = '2027-02-27' where code = 'TST';
