-- PRODE F1 2027 · lógica, visibilidad y permisos
-- Toda escritura pasa por funciones; las tablas no tienen políticas de escritura.

-- ───────────── Identidad ─────────────
create or replace function public.current_player() returns text
language sql stable security definer set search_path = public as $$
  select player_id from public.auth_link where auth_user_id = auth.uid()
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.is_admin from public.player p where p.id = public.current_player()), false)
$$;

create or replace function public.claim_player(p_player text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if exists (select 1 from auth_link where auth_user_id = auth.uid()) then
    raise exception 'Tu cuenta ya está asociada a un jugador';
  end if;
  if exists (select 1 from auth_link where player_id = p_player) then
    raise exception 'Ese jugador ya está asociado a otra cuenta';
  end if;
  insert into auth_link(auth_user_id, player_id) values (auth.uid(), p_player);
  insert into audit_log(actor, entity, after) values (p_player, 'auth_link', jsonb_build_object('player', p_player));
  return p_player;
end $$;

create or replace function public.admin_unlink(p_player text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Solo admin'; end if;
  insert into audit_log(actor, entity, before, reason)
    select current_player(), 'auth_link', to_jsonb(a), p_reason from auth_link a where player_id = p_player;
  delete from auth_link where player_id = p_player;
end $$;

create or replace function public.update_profile(p_tz text, p_whatsapp text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if current_player() is null then raise exception 'Sin jugador'; end if;
  perform now() at time zone p_tz;                      -- valida el huso IANA
  update player set tz = p_tz, whatsapp = nullif(p_whatsapp,'') where id = current_player();
end $$;

-- ───────────── Cierres y visibilidad ─────────────
-- Cierre inicial de un GP: el cierre de su FP1 (FP1 - 30 min)
create or replace function public.initial_close(p_event text) returns timestamptz
language sql stable security definer set search_path = public as $$
  select closes_at from public.session where event_code = p_event and type = 'FP1'
$$;

create or replace function public.has_firm(p_player text, p_event text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.submission
                 where player_id = p_player and event_code = p_event and kind in ('initial','late','test'))
$$;

-- Regla de visibilidad del voto ajeno (sin excepción para admin: Pato también juega)
create or replace function public.can_view(p_owner text, p_session text, p_kind text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare s record; me text := current_player();
begin
  if me is null then return false; end if;
  if p_owner = me then return true; end if;
  select * into s from session where id = p_session;
  if p_kind = 'postqualy' then return now() >= s.closes_at; end if;   -- privado hasta la largada
  if now() >= s.closes_at then return true; end if;
  return initial_close(s.event_code) is not null
     and now() >= initial_close(s.event_code)
     and has_firm(me, s.event_code) and has_firm(p_owner, s.event_code);
end $$;

-- ───────────── Tests: responder y confirmar ─────────────
create or replace function public.confirm_test_answer(p_session text, p_answer text, p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me text := current_player(); s record; q record; v int; sid uuid; rcpt text; prev record;
begin
  if me is null then raise exception 'Asociá tu cuenta a un jugador'; end if;
  select * into prev from submission where idempotency_key = p_key;
  if found then                                           -- reintento: mismo recibo
    return jsonb_build_object('receipt', prev.receipt, 'version', prev.version, 'confirmed_at', prev.confirmed_at, 'repeated', true);
  end if;
  select * into s from session where id = p_session and type = 'TEST_DAY';
  if not found then raise exception 'Sesión inexistente'; end if;
  select * into q from question where session_id = p_session and published_at is not null;
  if not found then raise exception 'La pregunta todavía no está publicada'; end if;
  if now() >= s.closes_at then raise exception 'La pregunta ya cerró'; end if;
  if coalesce(trim(p_answer),'') = '' then raise exception 'Respuesta vacía: se conserva tu envío anterior'; end if;
  if q.kind = 'choice' and not (q.options ? p_answer) then raise exception 'Opción inválida'; end if;

  perform pg_advisory_xact_lock(hashtext(me || ':' || s.event_code));   -- dos dispositivos a la vez
  select coalesce(max(version),0) + 1 into v from submission where player_id = me and event_code = s.event_code and kind = 'test';
  sid := gen_random_uuid();
  rcpt := p_session || '-v' || v || ' · ' || upper(substr(md5(sid::text), 1, 4));
  insert into submission(id, player_id, event_code, kind, version, idempotency_key, receipt, created_by)
    values (sid, me, s.event_code, 'test', v, p_key, rcpt, me);
  insert into prediction(submission_id, session_id, position, pick) values (sid, p_session, 1, p_answer);
  return jsonb_build_object('receipt', rcpt, 'version', v, 'confirmed_at', now(), 'repeated', false);
end $$;

-- Publicar la respuesta real: idempotente, el punto se deriva y nunca se acumula
create or replace function public.publish_test_day(p_session text, p_real text) returns int
language plpgsql security definer set search_path = public as $$
declare s record; n int;
begin
  if not is_admin() then raise exception 'Solo admin'; end if;
  select * into s from session where id = p_session and type = 'TEST_DAY';
  if not found then raise exception 'Sesión inexistente'; end if;
  insert into audit_log(actor, entity, before, after)
    select current_player(), 'question', to_jsonb(q), jsonb_build_object('real_answer', p_real) from question q where session_id = p_session;
  update question set real_answer = p_real where session_id = p_session;
  update session set status = 'published' where id = p_session;
  delete from award where scope = p_session and kind = 'TEST';
  insert into award(event_code, scope, player_id, kind, points)
    select s.event_code, p_session, cp.player_id, 'TEST', 1
    from (select distinct on (sb.player_id) sb.player_id, p.pick
          from prediction p join submission sb on sb.id = p.submission_id
          where p.session_id = p_session order by sb.player_id, sb.version desc) cp
    where cp.pick = p_real;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.publish_question(p_session text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Solo admin'; end if;
  update question set published_at = coalesce(published_at, now()) where session_id = p_session;
  update session set status = 'open' where id = p_session and status = 'scheduled';
  perform queue_reminders(p_session);
end $$;

-- ───────────── Predicciones de temporada ─────────────
create or replace function public.save_season_pick(p_driver text, p_constructor text) returns void
language plpgsql security definer set search_path = public as $$
declare lock_at timestamptz;
begin
  if current_player() is null then raise exception 'Sin jugador'; end if;
  select min(se.closes_at) into lock_at from session se join event e on e.code = se.event_code where e.kind = 'GP';
  if lock_at is not null and now() >= lock_at then raise exception 'Las predicciones de temporada ya cerraron'; end if;
  insert into season_pick(player_id, driver_champion, constructor_champion)
    values (current_player(), p_driver, p_constructor)
  on conflict (player_id) do update set driver_champion = excluded.driver_champion,
    constructor_champion = excluded.constructor_champion, updated_at = now();
end $$;

-- ───────────── Recordatorios: cola que Pato manda a mano ─────────────
-- 2 h antes del cierre; si cae entre 22:00 y 07:59 locales, a las 21:00 previas a esa franja
create or replace function public.reminder_time(p_close timestamptz, p_tz text) returns timestamptz
language plpgsql immutable as $$
declare l timestamp := (p_close - interval '2 hours') at time zone p_tz; h int := extract(hour from l);
begin
  if h >= 22 then l := date_trunc('day', l) + interval '21 hours';
  elsif h < 8 then l := date_trunc('day', l) - interval '3 hours';
  end if;
  return l at time zone p_tz;
end $$;

create or replace function public.queue_reminders(p_session text) returns int
language plpgsql security definer set search_path = public as $$
declare s record; n int;
begin
  select * into s from session where id = p_session;
  insert into reminder(dedupe_key, player_id, session_id, send_at)
    select pl.id || ':' || p_session || ':close', pl.id, p_session, reminder_time(s.closes_at, pl.tz)
    from player pl
  on conflict (dedupe_key) do update set send_at = excluded.send_at where reminder.status = 'queued';
  get diagnostics n = row_count;
  return n;
end $$;

-- Lo que Pato tiene que mandar ahora: se re-verifica que el jugador siga pendiente
create or replace function public.reminder_queue() returns table(dedupe_key text, player text, whatsapp text, send_at timestamptz, message text)
language sql stable security definer set search_path = public as $$
  select r.dedupe_key, pl.name, pl.whatsapp, r.send_at,
         'PRODE F1: te falta votar ' || se.id || '. Cierra ' ||
         to_char(se.closes_at at time zone pl.tz, 'DD/MM HH24:MI') || ' (tu hora).'
  from reminder r join player pl on pl.id = r.player_id join session se on se.id = r.session_id
  where public.is_admin() and r.status = 'queued' and now() < se.closes_at
    and not exists (select 1 from prediction p join submission sb on sb.id = p.submission_id
                    where p.session_id = r.session_id and sb.player_id = r.player_id)
  order by r.send_at
$$;

create or replace function public.mark_reminder_sent(p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Solo admin'; end if;
  update reminder set status = 'sent', marked_by = current_player(), marked_at = now()
  where dedupe_key = p_key and status = 'queued';      -- un segundo toque no cambia nada
end $$;

-- ───────────── Vistas públicas ─────────────
create view public.player_public as select id, name, flag from public.player;

-- ───────────── RLS: lectura mínima, cero escritura directa ─────────────
alter table public.player       enable row level security;
alter table public.auth_link    enable row level security;
alter table public.event        enable row level security;
alter table public.session      enable row level security;
alter table public.question     enable row level security;
alter table public.submission   enable row level security;
alter table public.prediction   enable row level security;
alter table public.season_pick  enable row level security;
alter table public.award        enable row level security;
alter table public.reminder     enable row level security;
alter table public.audit_log    enable row level security;
alter table public.flag         enable row level security;

create policy own_player   on public.player     for select to authenticated using (id = public.current_player() or public.is_admin());
create policy own_link     on public.auth_link  for select to authenticated using (auth_user_id = auth.uid());
create policy read_event   on public.event      for select to authenticated using (true);
create policy read_session on public.session    for select to authenticated using (true);
create policy read_question on public.question  for select to authenticated using (published_at is not null or public.is_admin());
create policy read_award   on public.award      for select to authenticated using (true);
create policy read_flag    on public.flag       for select to authenticated using (true);
create policy own_pick     on public.season_pick for select to authenticated using (player_id = public.current_player() or revealed);
create policy admin_rem    on public.reminder   for select to authenticated using (public.is_admin());
create policy admin_audit  on public.audit_log  for select to authenticated using (public.is_admin());

-- Ayudantes sin RLS para evitar recursión entre las políticas de submission y prediction
create or replace function public.prediction_visible(p_sub uuid, p_session text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select can_view(s.player_id, p_session, s.kind) from submission s where s.id = p_sub), false)
$$;
create or replace function public.submission_visible(p_sub uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from prediction p join submission s on s.id = p.submission_id
                 where s.id = p_sub and can_view(s.player_id, p.session_id, s.kind))
$$;

create policy view_sub on public.submission for select to authenticated using (
  player_id = public.current_player() or public.submission_visible(id));
create policy view_pred on public.prediction for select to authenticated using (
  public.prediction_visible(submission_id, session_id));

revoke all on all tables in schema public from anon;
revoke all on public.player_public, public.standings from anon;
grant select on public.player_public, public.standings to authenticated;
revoke execute on all functions in schema public from anon, public;
grant execute on function public.claim_player(text), public.update_profile(text,text),
  public.confirm_test_answer(text,text,text), public.save_season_pick(text,text),
  public.publish_test_day(text,text), public.publish_question(text), public.admin_unlink(text,text),
  public.reminder_queue(), public.mark_reminder_sent(text), public.current_player(), public.is_admin(),
  public.can_view(text,text,text), public.initial_close(text), public.has_firm(text,text),
  public.reminder_time(timestamptz,text), public.prediction_visible(uuid,text), public.submission_visible(uuid)
  to authenticated;
