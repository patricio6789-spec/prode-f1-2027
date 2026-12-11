// Pruebas de la base con Postgres embebido (PGlite), simulando roles de Supabase.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
const dir = new URL('../migrations/', import.meta.url);
const U = { lucas: '00000000-0000-0000-0000-000000000001', paz: '00000000-0000-0000-0000-000000000002', pato: '00000000-0000-0000-0000-000000000003', intruso: '00000000-0000-0000-0000-000000000004' };

await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
`);
for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) await db.exec(readFileSync(new URL(f, dir), 'utf8'));

const as = async (who, sql, params) => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${who ? U[who] : ''}', false); set role ${who ? 'authenticated' : 'anon'};`);
  try { return (await db.query(sql, params)).rows; } finally { await db.exec('reset role;'); }
};
const fails = async (p, msg) => { await assert.rejects(p, msg ? e => e.message.includes(msg) : undefined); };
let n = 0; const ok = async (name, fn) => { try { await fn(); n++; console.log('OK  ', name); } catch (e) { console.log('FAIL', name, '\n     ', e.message); process.exitCode = 1; } };

// Sesión de prueba abierta (como superusuario)
await db.exec(`
  insert into session(id, event_code, type, starts_at, closes_at) values ('TST-T0','TST','TEST_DAY', now() + interval '1 day', now() + interval '1 day');
  insert into question(session_id, prompt, kind, options, value) values ('TST-T0','¿Equipo más rápido? (ejemplo)','choice','["Norte","Sur","Este"]',1);
`);

await ok('asociación: cada cuenta toma un jugador libre', async () => {
  await as('lucas', `select claim_player('lucas')`);
  await as('paz', `select claim_player('paz')`);
  await as('pato', `select claim_player('pato')`);
  await fails(as('intruso', `select claim_player('lucas')`), 'ya está asociado');
  await fails(as('lucas', `select claim_player('manu')`), 'ya está asociada');
});

await ok('pregunta sin publicar no se ve ni se puede votar', async () => {
  assert.equal((await as('lucas', `select * from question where session_id='TST-T0'`)).length, 0);
  await fails(as('lucas', `select confirm_test_answer('TST-T0','Norte','k0')`), 'no está publicada');
});

await ok('solo el admin publica', async () => {
  await fails(as('lucas', `select publish_question('TST-T0')`), 'Solo admin');
  await as('pato', `select publish_question('TST-T0')`);
  assert.equal((await as('lucas', `select * from question where session_id='TST-T0'`)).length, 1);
});

await ok('confirmar da recibo; reintento con la misma clave devuelve el mismo', async () => {
  const [a] = await as('lucas', `select confirm_test_answer('TST-T0','Norte','k1') r`);
  const [b] = await as('lucas', `select confirm_test_answer('TST-T0','Sur','k1') r`);
  assert.equal(a.r.receipt, b.r.receipt); assert.equal(b.r.repeated, true);
  const [c] = await as('lucas', `select confirm_test_answer('TST-T0','Sur','k2') r`);
  assert.equal(c.r.version, 2);
});

await ok('respuesta vacía o inválida se rechaza y vale el envío anterior', async () => {
  await fails(as('lucas', `select confirm_test_answer('TST-T0','','k3')`), 'vacía');
  await fails(as('lucas', `select confirm_test_answer('TST-T0','Oeste','k4')`), 'inválida');
  const r = await as('lucas', `select pick from current_prediction where session_id='TST-T0'`);
  assert.deepEqual(r.map(x => x.pick), ['Sur']);
});

await ok('antes del cierre cada uno ve solo lo suyo (también Pato)', async () => {
  await as('paz', `select confirm_test_answer('TST-T0','Norte','p1')`);
  assert.deepEqual((await as('paz', `select player_id from current_prediction where session_id='TST-T0'`)).map(r => r.player_id), ['paz']);
  assert.deepEqual((await as('pato', `select player_id from current_prediction where session_id='TST-T0'`)).map(r => r.player_id), []);
  assert.equal((await as('paz', `select * from submission where player_id='lucas'`)).length, 0);
});

await ok('anon no lee nada', async () => {
  await fails(as(null, `select * from submission`));
  await fails(as(null, `select * from standings`));
  await fails(as(null, `select confirm_test_answer('TST-T0','Norte','x')`));
});

await ok('nadie escribe directo en las tablas', async () => {
  await fails(as('lucas', `insert into award(event_code,scope,player_id,kind,points) values ('TST','TST-T0','lucas','TEST',1)`));
  await fails(as('lucas', `update player set is_admin=true where id='lucas'`), 'permission denied');
});

await db.exec(`update session set closes_at = now() - interval '1 minute' where id='TST-T0'`);

await ok('después del cierre: no se vota y se ven los votos ajenos', async () => {
  await fails(as('lucas', `select confirm_test_answer('TST-T0','Norte','k9')`), 'cerró');
  const r = await as('paz', `select player_id, pick from current_prediction where session_id='TST-T0' order by 1`);
  assert.deepEqual(r, [{ player_id: 'lucas', pick: 'Sur' }, { player_id: 'paz', pick: 'Norte' }]);
});

await ok('publicar dos veces: 1 punto por acertante, sin duplicar', async () => {
  const [a] = await as('pato', `select publish_test_day('TST-T0','Sur') n`);
  const [b] = await as('pato', `select publish_test_day('TST-T0','Sur') n`);
  assert.equal(a.n, 1); assert.equal(b.n, 1);
  const s = await as('paz', `select player_id, points from standings where points > 0`);
  assert.deepEqual(s, [{ player_id: 'lucas', points: 1 }]);
});

await ok('predicción de temporada: solo la ve su dueño', async () => {
  await as('paz', `select save_season_pick('Piloto 07','Escudería Norte')`);
  assert.equal((await as('paz', `select * from season_pick`)).length, 1);
  assert.equal((await as('pato', `select * from season_pick`)).length, 0);
});

await ok('recordatorio: cierre 04:30 en Buenos Aires → 21:00 del día anterior', async () => {
  const [r] = await as('pato', `select to_char(reminder_time('2027-03-13 04:30-03','America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires','DD HH24:MI') t`);
  assert.equal(r.t, '12 21:00');
  const [m] = await as('pato', `select to_char(reminder_time('2027-03-13 15:00+01','Europe/Madrid') at time zone 'Europe/Madrid','DD HH24:MI') t`);
  assert.equal(m.t, '13 13:00');
});

await ok('cola de recordatorios: solo pendientes, solo admin, marcar dos veces no cambia', async () => {
  await db.exec(`
    insert into session(id, event_code, type, starts_at, closes_at) values ('TST-T1','TST','TEST_DAY', now()+interval '3 hours', now()+interval '3 hours');
    insert into question(session_id, prompt, kind, options, value) values ('TST-T1','Ejemplo','choice','["A","B"]',1);`);
  await as('pato', `select publish_question('TST-T1')`);
  await as('lucas', `select confirm_test_answer('TST-T1','A','t1')`);
  const q = await as('pato', `select player from reminder_queue() order by 1`);
  assert.ok(!q.map(r => r.player).includes('Lucas')); assert.equal(q.length, 5);
  await fails(as('lucas', `select * from reminder_queue()`).then(r => { if (r.length) throw new Error('vio la cola'); throw new Error('vacía'); }), 'vacía');
  await as('pato', `select mark_reminder_sent('paz:TST-T1:close')`);
  await as('pato', `select mark_reminder_sent('paz:TST-T1:close')`);
  assert.equal((await as('pato', `select player from reminder_queue()`)).length, 4);
});


await ok('pregunta de test: solo admin, validaciones y bloqueo tras la primera respuesta', async () => {
  const save = (who, s, prompt, opts, close) => as(who, `select save_test_question($1,$2,$3::jsonb,$4::timestamptz)`, [s, prompt, JSON.stringify(opts), close]);
  const future = new Date(Date.now() + 864e5).toISOString();
  await fails(save('lucas', 'TST-D2', 'X', ['A', 'B'], future), 'Solo admin');
  await fails(save('pato', 'TST-D2', '', ['A', 'B'], future), 'Falta el texto');
  await fails(save('pato', 'TST-D2', 'X', ['A'], future), 'entre 2 y 22');
  const pilotos = Array.from({ length: 22 }, (_, i) => `Piloto ${i + 1}`);
  await fails(save('pato', 'TST-D2', 'X', [...pilotos, 'Piloto 23'], future), 'entre 2 y 22');
  await save('pato', 'TST-D2', 'Vuelta rápida (ejemplo)', pilotos, future);
  await fails(save('pato', 'TST-D2', 'X', ['A', 'a '], future), 'repetidas');
  await fails(save('pato', 'TST-D2', 'X', ['A', ' '], future), 'vacía');
  await fails(save('pato', 'TST-D2', 'X', ['A', 'B'], new Date(Date.now() - 6e4).toISOString()), 'ya pasó');
  await save('pato', 'TST-D2', '¿Quién da más vueltas? (ejemplo)', ['Norte', 'Sur'], future);
  await save('pato', 'TST-D2', '¿Quién da más vueltas? (ejemplo)', ['Norte', 'Sur', 'Este'], future);
  const [q] = await as('pato', `select options from question where session_id='TST-D2'`);
  assert.deepEqual(q.options, ['Norte', 'Sur', 'Este']);
  const [s] = await as('pato', `select closes_at from session where id='TST-D2'`);
  assert.equal(new Date(s.closes_at).toISOString(), future);
  await as('pato', `select publish_question('TST-D2')`);
  await as('paz', `select confirm_test_answer('TST-D2','Sur','d2')`);
  await fails(save('pato', 'TST-D2', 'Otra', ['A', 'B'], future), 'Ya hay respuestas');
  const [a] = await as('pato', `select answered_sessions() s`); assert.ok(a.s.includes('TST-D2'));
  const [b] = await as('lucas', `select answered_sessions() s`); assert.deepEqual(b.s, []);
});


await ok('keepalive: anon puede llamarla y sigue sin ver nada más', async () => {
  const [r] = await as(null, `select keepalive() t`); assert.ok(r.t);
  await fails(as(null, `select * from event`));
});

await ok('calendario 2027: 24 GP con código estable, 10 sprint, en orden', async () => {
  const gp = await as('lucas', `select code, format, round_no from event where kind='GP' order by round_no`);
  assert.equal(gp.length, 24); assert.equal(gp.filter(g => g.format === 'sprint').length, 10);
  assert.deepEqual(gp.map(g => g.round_no), Array.from({ length: 24 }, (_, i) => i + 1));
  assert.equal(gp[0].code, 'BHR'); assert.equal(gp.at(-1).code, 'ABU');
});


await ok('horarios oficiales: hora local de cada sede → UTC, VR cierra con su carrera', async () => {
  const t = async id => new Date((await as('lucas', `select closes_at from session where id=$1`, [id]))[0].closes_at).toISOString();
  assert.equal(await t('BHR-R'), '2027-03-14T15:00:00.000Z');   // 18:00 en Sakhir (UTC+3)
  assert.equal(await t('BHR-SR'), '2027-03-13T12:00:00.000Z');  // sábado 15:00
  assert.equal(await t('AUS-Q'), '2027-04-03T05:00:00.000Z');   // 16:00 en Melbourne con horario de verano (UTC+11)
  assert.equal(await t('AUS-R'), '2027-04-04T05:00:00.000Z');   // 15:00, ya sin horario de verano (UTC+10)
  assert.equal(await t('LVG-R'), '2027-11-21T04:00:00.000Z');   // sábado 20:00 en Las Vegas
  assert.equal(await t('BHR-VR_R'), await t('BHR-R'));
  const [c] = await as('lucas', `select count(*) filter (where type='R')::int r, count(*) filter (where type='SR')::int sr, count(*) filter (where type in ('VR_R','VR_S'))::int vr from session`);
  assert.deepEqual(c, { r: 24, sr: 10, vr: 34 });
});


await ok('escuderías: duplas del sorteo, cada uno renombra solo la suya, suman sus dos pilotos', async () => {
  const ts = await as('lucas', `select team_id, members, points from team_standings order by team_id`);
  assert.deepEqual(ts.map(t => [t.team_id, t.members]), [['E1','Juanjo + Pato'],['E2','Lucas + Paz'],['E3','Adrián + Manu']]);
  const sum = async ids => (await as('lucas', `select coalesce(sum(points),0)::int p from standings where player_id = any($1)`, [ids]))[0].p;
  assert.equal(ts[1].points, await sum(['lucas','paz']));
  assert.equal((await as('paz', `select rename_team('  Los Tifosi ')`))[0].rename_team, 'Los Tifosi');
  assert.equal((await as('lucas', `select name from team where id='E2'`))[0].name, 'Los Tifosi');
  await fails(as('pato', `select rename_team('los tifosi')`), 'ya lo usa');
  await fails(as('pato', `select rename_team('x')`), 'entre 2 y 40');
  await as('pato', `select rename_team('Scuderia Mate')`);
  assert.equal((await as('pato', `select name from team where id='E2'`))[0].name, 'Los Tifosi');
  await fails(as('lucas', `update team set name='hack' where id='E1'`));
  await fails(as(null, `select * from team`));
  assert.equal((await as('lucas', `select enabled from flag where name='constructors_enabled'`))[0]?.enabled ?? true, true);
});


await ok('historial 2026: puntos y podio por GP, estadísticas, sin escritura', async () => {
  const pod = await as('paz', `select name, points, pos from hist_gp_rank where year=2026 and event_code='AUT' order by pos limit 3`);
  assert.deepEqual(pod.map(r => [r.name, r.points, r.pos]), [['Lucas',90,1],['Pato',81,2],['Juanjo',77,3]]);
  const [pt] = await as('paz', `select gp_wins, gps, points from hist_player_stats where player_id='pato' and year=2026`);
  assert.equal(pt.gps, 14); assert.equal(pt.points, 880);
  const [fp1] = await as('paz', `select count(*)::int n from hist_session_result where player_id='pato' and session='fp1' and result='win'`);
  assert.equal(fp1.n, 10);
  await fails(as('paz', `insert into hist_season(year) values (2025)`));
  await fails(as(null, `select * from hist_gp_score`));
});

await ok('estrellas y cierre 2026: Pato campeón con 1 estrella, clasificación final oficial', async () => {
  const t = Object.fromEntries((await as('paz', `select player_id, titles from player_titles`)).map(r => [r.player_id, r.titles]));
  assert.deepEqual(t, { pato: 1, lucas: 0, manu: 0, juanjo: 0, paz: 0, adrian: 0 });
  const fin = await as('paz', `select player_id, points from hist_season_standing where year=2026 order by pos`);
  assert.deepEqual(fin.map(r => r.player_id), ['pato','juanjo','adrian','manu','paz','lucas']);
  assert.equal(fin[1].points - fin[2].points, 3);
  await fails(as('paz', `update hist_season_standing set points=0`));
});

await ok('foto de perfil: cada uno la suya, solo imágenes chicas', async () => {
  await as('lucas', `select update_avatar('data:image/webp;base64,AAAA')`);
  assert.equal((await as('paz', `select avatar from player_public where id='lucas'`))[0].avatar, 'data:image/webp;base64,AAAA');
  await fails(as('lucas', `select update_avatar('javascript:alert(1)')`), 'imagen');
  await fails(as('lucas', `select update_avatar($1)`, ['data:image/png;base64,' + 'A'.repeat(160000)]), '150 KB');
  await as('lucas', `select update_avatar(null)`);
  assert.equal((await as('paz', `select country from event where code='SAU'`))[0].country, 'sa');
});

console.log(`\n${n} pruebas OK`);
