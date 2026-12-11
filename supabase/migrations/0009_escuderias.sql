-- Constructores 2027: aprobado en la votación del 8/12/2026; duplas por sorteo.
-- Cada escudería suma los puntos de sus dos pilotos. El nombre lo elige cualquiera de los dos.
create table public.team (
  id         text primary key,
  name       text not null check (length(trim(name)) between 2 and 40),
  named_by   text references public.player(id),
  named_at   timestamptz
);
alter table public.player add column team_id text references public.team(id);

insert into public.team(id, name) values
  ('E1', 'Escudería Juanjo y Pato'),
  ('E2', 'Escudería Lucas y Paz'),
  ('E3', 'Escudería Manu y Adrián');
update public.player set team_id = case id
  when 'juanjo' then 'E1' when 'pato' then 'E1'
  when 'lucas'  then 'E2' when 'paz'  then 'E2'
  when 'manu'   then 'E3' when 'adrian' then 'E3' end;
update public.flag set enabled = true where name = 'constructors_enabled';

alter table public.team enable row level security;
create policy team_read on public.team for select to authenticated using (true);
revoke all on public.team from anon;
revoke insert, update, delete on public.team from authenticated;
grant select on public.team to authenticated;

create or replace function public.rename_team(p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare me text := current_player(); t text; n text := trim(p_name);
begin
  if me is null then raise exception 'Primero asociá tu cuenta a un jugador'; end if;
  select team_id into t from player where id = me;
  if t is null then raise exception 'No tenés escudería'; end if;
  if n is null or length(n) not between 2 and 40 then raise exception 'El nombre tiene que tener entre 2 y 40 caracteres'; end if;
  if exists (select 1 from team where lower(name) = lower(n) and id <> t) then raise exception 'Ese nombre ya lo usa otra escudería'; end if;
  insert into audit_log(actor, entity, before, after)
    select me, 'team:' || t, jsonb_build_object('name', name), jsonb_build_object('name', n) from team where id = t;
  update team set name = n, named_by = me, named_at = now() where id = t;
  return n;
end $$;
revoke execute on function public.rename_team(text) from anon, public;
grant execute on function public.rename_team(text) to authenticated;

create view public.team_standings as
select t.id as team_id, t.name, coalesce(sum(s.points), 0)::int as points,
       string_agg(s.name, ' + ' order by s.name) as members
from public.team t join public.player p on p.team_id = t.id
join public.standings s on s.player_id = p.id
group by t.id, t.name;
revoke all on public.team_standings from anon;
grant select on public.team_standings to authenticated;
