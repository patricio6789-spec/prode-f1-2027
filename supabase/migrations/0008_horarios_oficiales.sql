-- Horarios oficiales 2027 (formula1.com, artículo "Official Grand Prix start times for 2027", consultado el 9/12/2026).
-- F1 los publica en hora local del circuito; acá se convierten a UTC con el huso de cada sede.
-- Carrera = fecha del GP; qualy principal y carrera sprint = día anterior.
-- FP1, FP2, FP3 y qualy sprint todavía no tienen horario oficial: se cargan cuando salgan
-- (y con FP1 queda definido el cierre inicial, FP1 − 30 min).
alter table public.event add column if not exists venue_tz text;

with h(code, tz, race_day, sprint_t, quali_t, race_t) as (values
  ('BHR','Asia/Bahrain',          date '2027-03-14', time '15:00', time '19:00', time '18:00'),
  ('SAU','Asia/Riyadh',           date '2027-03-21', null,         time '20:00', time '21:00'),
  ('AUS','Australia/Melbourne',   date '2027-04-04', time '12:00', time '16:00', time '15:00'),
  ('JPN','Asia/Tokyo',            date '2027-04-11', time '11:00', time '15:00', time '15:00'),
  ('CHN','Asia/Shanghai',         date '2027-04-18', null,         time '16:00', time '15:00'),
  ('MIA','America/New_York',      date '2027-05-02', null,         time '16:00', time '16:00'),
  ('CAN','America/Toronto',       date '2027-05-23', time '12:00', time '16:00', time '15:00'),
  ('MCO','Europe/Monaco',         date '2027-06-06', time '12:00', time '16:00', time '15:00'),
  ('POR','Europe/Lisbon',         date '2027-06-20', null,         time '16:00', time '15:00'),
  ('GBR','Europe/London',         date '2027-07-04', time '12:00', time '16:00', time '15:00'),
  ('AUT','Europe/Vienna',         date '2027-07-11', null,         time '16:00', time '15:00'),
  ('BEL','Europe/Brussels',       date '2027-07-25', null,         time '16:00', time '15:00'),
  ('HUN','Europe/Budapest',       date '2027-08-01', null,         time '16:00', time '15:00'),
  ('ITA','Europe/Rome',           date '2027-09-05', time '12:00', time '16:00', time '15:00'),
  ('ESP','Europe/Madrid',         date '2027-09-12', null,         time '16:00', time '15:00'),
  ('AZE','Asia/Baku',             date '2027-09-26', null,         time '16:00', time '15:00'),
  ('TUR','Europe/Istanbul',       date '2027-10-03', null,         time '16:00', time '15:00'),
  ('SGP','Asia/Singapore',        date '2027-10-10', null,         time '21:00', time '20:00'),
  ('USA','America/Chicago',       date '2027-10-24', null,         time '16:00', time '15:00'),
  ('MEX','America/Mexico_City',   date '2027-10-31', null,         time '15:00', time '14:00'),
  ('BRA','America/Sao_Paulo',     date '2027-11-07', time '11:00', time '15:00', time '14:00'),
  ('LVG','America/Los_Angeles',   date '2027-11-20', null,         time '20:00', time '20:00'),
  ('QAT','Asia/Qatar',            date '2027-12-05', time '17:00', time '21:00', time '19:00'),
  ('ABU','Asia/Dubai',            date '2027-12-12', time '14:00', time '18:00', time '17:00')
),
s as (
  select code, tz, 'R' typ, (race_day + race_t) at time zone tz ts from h
  union all select code, tz, 'Q',  ((race_day - 1) + quali_t)  at time zone tz from h
  union all select code, tz, 'SR', ((race_day - 1) + sprint_t) at time zone tz from h where sprint_t is not null
),
upd as (update public.event e set venue_tz = h.tz from h where e.code = h.code returning e.code)
insert into public.session(id, event_code, type, starts_at, closes_at)
select code || '-' || typ, code, typ, ts, ts from s
on conflict (id) do update set starts_at = excluded.starts_at, closes_at = excluded.closes_at;

-- Vueltas rápidas: cierran con su carrera
insert into public.session(id, event_code, type, starts_at, closes_at, linked_session_id)
select replace(id, '-R', '-VR_R'), event_code, 'VR_R', starts_at, closes_at, id from public.session where type = 'R'
union all
select replace(id, '-SR', '-VR_S'), event_code, 'VR_S', starts_at, closes_at, id from public.session where type = 'SR'
on conflict (id) do update set starts_at = excluded.starts_at, closes_at = excluded.closes_at, linked_session_id = excluded.linked_session_id;
