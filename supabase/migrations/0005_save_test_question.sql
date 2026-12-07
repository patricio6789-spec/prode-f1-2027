-- Carga y edición de la pregunta diaria de tests desde el panel de Pato.
-- Se bloquea en cuanto alguien responde, para que nadie vote una pregunta distinta a la que puntúa.
create or replace function public.save_test_question(p_session text, p_prompt text, p_options jsonb, p_closes_at timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare s record; n int;
begin
  if not is_admin() then raise exception 'Solo admin'; end if;
  select * into s from session where id = p_session and type = 'TEST_DAY';
  if not found then raise exception 'Sesión inexistente'; end if;
  if coalesce(trim(p_prompt), '') = '' then raise exception 'Falta el texto de la pregunta'; end if;
  if p_options is null or jsonb_typeof(p_options) <> 'array' then raise exception 'Opciones inválidas'; end if;
  n := jsonb_array_length(p_options);
  if n < 2 or n > 8 then raise exception 'Tiene que haber entre 2 y 8 opciones'; end if;
  if exists (select 1 from jsonb_array_elements_text(p_options) x where trim(x) = '') then raise exception 'Hay una opción vacía'; end if;
  if (select count(distinct lower(trim(x))) from jsonb_array_elements_text(p_options) x) <> n then raise exception 'Hay opciones repetidas'; end if;
  if p_closes_at is null then raise exception 'Falta la hora de cierre'; end if;
  if p_closes_at <= now() then raise exception 'La hora de cierre ya pasó'; end if;
  if exists (select 1 from prediction where session_id = p_session) then
    raise exception 'Ya hay respuestas: la pregunta no se puede cambiar';
  end if;

  insert into audit_log(actor, entity, before, after)
    select current_player(), 'question',
           (select to_jsonb(q) from question q where q.session_id = p_session),
           jsonb_build_object('prompt', p_prompt, 'options', p_options, 'closes_at', p_closes_at);
  update session set closes_at = p_closes_at, starts_at = p_closes_at where id = p_session;
  insert into question(session_id, prompt, kind, options, value)
    values (p_session, trim(p_prompt), 'choice', p_options, 1)
  on conflict (session_id) do update set prompt = excluded.prompt, options = excluded.options;
  -- Si ya estaba publicada, el recordatorio se recalcula con el nuevo cierre
  if exists (select 1 from question where session_id = p_session and published_at is not null) then
    perform queue_reminders(p_session);
  end if;
end $$;

revoke execute on function public.save_test_question(text, text, jsonb, timestamptz) from anon, public;
grant execute on function public.save_test_question(text, text, jsonb, timestamptz) to authenticated;

-- Para el panel: qué sesiones ya tienen al menos una respuesta (sin revelar quién ni qué)
create or replace function public.answered_sessions() returns text[]
language sql stable security definer set search_path = public as $$
  select case when public.is_admin()
    then coalesce(array_agg(distinct session_id), '{}') else '{}' end
  from prediction
$$;
revoke execute on function public.answered_sessions() from anon, public;
grant execute on function public.answered_sessions() to authenticated;
