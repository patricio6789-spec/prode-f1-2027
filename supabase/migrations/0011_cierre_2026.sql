-- Cierre del PRODE 2026: campeón y clasificación final oficial (22 GP), según el resumen de la gala de cierre.
-- El detalle GP por GP sigue cargado hasta Azerbaiyán; faltan Singapur, Texas, México, Brasil, Las Vegas, Qatar y Abu Dhabi.
create table public.hist_season_standing (
  year      int  not null references public.hist_season(year),
  player_id text not null references public.player(id),
  pos       int  not null,
  points    int  not null,
  primary key (year, player_id)
);
insert into public.hist_season_standing(year, player_id, pos, points) values
  (2026, 'pato', 1, 1803), (2026, 'juanjo', 2, 1552), (2026, 'adrian', 3, 1549),
  (2026, 'manu', 4, 1495), (2026, 'paz', 5, 1373), (2026, 'lucas', 6, 1293);

update public.hist_season set champion = 'pato', complete = true,
  note = 'Primer PRODE, 22 GP. Clasificación final oficial; el detalle GP por GP está cargado hasta Azerbaiyán.'
where year = 2026;

-- Qatar se corrió en 2026 entre Las Vegas y Abu Dhabi (consagración de Pato)
update public.hist_gp set round_no = 22 where year = 2026 and gp_key = 'abu';
insert into public.hist_gp(year, gp_key, round_no, name, country, event_code) values (2026, 'qat', 21, 'Qatar', 'qa', 'QAT');

alter table public.hist_season_standing enable row level security;
create policy hist_season_standing_read on public.hist_season_standing for select to authenticated using (true);
revoke all on public.hist_season_standing from anon;
revoke insert, update, delete on public.hist_season_standing from authenticated;
grant select on public.hist_season_standing to authenticated;
