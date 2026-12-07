-- PRODE F1 2027 · esquema base (tests + cimientos del GP)
-- Todo horario en UTC (timestamptz). Hechos solo-agregar; puntajes derivados y regenerables.

-- gen_random_uuid() es nativo desde Postgres 13

-- ───────────── Jugadores e identidad ─────────────
create table public.player (
  id          text primary key,                       -- 'pato', 'lucas'…
  name        text not null,
  flag        text not null,                          -- 'AR','PY','ES'
  tz          text not null default 'America/Argentina/Buenos_Aires',
  whatsapp    text,                                   -- E.164
  is_admin    boolean not null default false
);

create table public.auth_link (
  auth_user_id uuid primary key,
  player_id    text not null unique references public.player(id),
  linked_at    timestamptz not null default now()
);

-- ───────────── Calendario ─────────────
create table public.event (
  code      text primary key check (code ~ '^[A-Z]{3}$'),   -- estable, independiente de la ronda
  season    int  not null default 2027,
  kind      text not null check (kind in ('GP','TEST')),
  format    text not null check (format in ('normal','sprint','test')),
  round_no  int,
  title     text not null,
  status    text not null default 'scheduled'
);

create table public.session (
  id                text primary key,                   -- 'BHR-FP1', 'TST-D1'
  event_code        text not null references public.event(code) on update cascade,
  type              text not null,                      -- FP1 FP2 FP3 SQ SR VR_S Q R VR_R PR TEST_DAY
  starts_at         timestamptz,
  closes_at         timestamptz not null,
  linked_session_id text references public.session(id),
  status            text not null default 'scheduled'
    check (status in ('scheduled','open','closed','finished','in_review','published','cancelled'))
);

create table public.question (
  session_id  text primary key references public.session(id),
  prompt      text not null,
  kind        text not null check (kind in ('choice','numeric','range')),
  options     jsonb,                                    -- choice / range
  value       int,                                      -- PR: 10/20/30; test: 1
  unit        text,
  tolerance   numeric,
  real_answer text,
  published_at timestamptz
);

-- ───────────── Votos (solo agregar) ─────────────
create table public.submission (
  id              uuid primary key default gen_random_uuid(),
  player_id       text not null references public.player(id),
  event_code      text not null references public.event(code) on update cascade,
  kind            text not null check (kind in ('initial','late','postqualy','test')),
  version         int  not null,
  confirmed_at    timestamptz not null default now(),
  idempotency_key text not null unique,
  receipt         text not null,
  created_by      text not null,                        -- jugador o 'admin:<id>' con motivo en audit_log
  unique (player_id, event_code, kind, version)
);

create table public.prediction (
  submission_id uuid not null references public.submission(id),
  session_id    text not null references public.session(id),
  position      int  not null check (position >= 1),
  pick          text not null,
  primary key (submission_id, session_id, position)
);

-- Pronóstico vigente: la última versión confirmada por jugador y sesión
create view public.current_prediction with (security_invoker = true) as
select distinct on (s.player_id, p.session_id, p.position)
       s.player_id, p.session_id, p.position, p.pick, s.version, s.receipt, s.confirmed_at
from public.prediction p join public.submission s on s.id = p.submission_id
order by s.player_id, p.session_id, p.position, s.version desc;

create table public.season_pick (
  player_id            text primary key references public.player(id),
  driver_champion      text not null,
  constructor_champion text not null,
  updated_at           timestamptz not null default now(),
  revealed             boolean not null default false
);

-- ───────────── Puntajes derivados ─────────────
create table public.award (
  event_code text not null references public.event(code) on update cascade,
  scope      text not null,                             -- sesión (tests) o código del GP
  player_id  text not null references public.player(id),
  kind       text not null check (kind in ('TEST','GP','SPRINT')),
  points     int  not null,
  computed_at timestamptz not null default now(),
  primary key (scope, player_id, kind)
);

create view public.standings as
select pl.id as player_id, pl.name, pl.flag, coalesce(sum(a.points),0)::int as points
from public.player pl left join public.award a on a.player_id = pl.id
group by pl.id, pl.name, pl.flag;

-- ───────────── Recordatorios (cola manual) ─────────────
create table public.reminder (
  dedupe_key text primary key,                          -- jugador:sesión:tipo
  player_id  text not null references public.player(id),
  session_id text not null references public.session(id),
  send_at    timestamptz not null,
  status     text not null default 'queued' check (status in ('queued','sent','skipped')),
  marked_by  text,
  marked_at  timestamptz
);

-- ───────────── Auditoría y banderas ─────────────
create table public.audit_log (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  actor   text not null,
  entity  text not null,
  before  jsonb,
  after   jsonb,
  reason  text
);

create table public.flag (name text primary key, enabled boolean not null);
insert into public.flag values ('constructors_enabled', false);
