// Jugadores con foto, banderas y estrellas; calendario con ficha de GP; historial del PRODE.
import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { supabase, fmtLocal } from './lib/supabase.js'

const PeopleCtx = createContext({ byId: {}, reload: () => {} })

export function PeopleProvider({ children }) {
  const [byId, setById] = useState({})
  const reload = useCallback(async () => {
    const [{ data: ps }, { data: ts }] = await Promise.all([
      supabase.from('player_public').select('*'),
      supabase.from('player_titles').select('*'),
    ])
    const titles = Object.fromEntries((ts ?? []).map(t => [t.player_id, t]))
    setById(Object.fromEntries((ps ?? []).map(p => [p.id, { ...p, titles: titles[p.id]?.titles ?? 0, titleYears: titles[p.id]?.years ?? [] }])))
  }, [])
  useEffect(() => { reload() }, [reload])
  return <PeopleCtx.Provider value={{ byId, reload }}>{children}</PeopleCtx.Provider>
}
export const usePeople = () => useContext(PeopleCtx)

export function Flag({ cc, title }) {
  if (!cc) return null
  const c = cc.toLowerCase()
  return <img className="flag" src={`https://flagcdn.com/${c}.svg`} alt={c.toUpperCase()} title={title ?? c.toUpperCase()} loading="lazy" />
}

export function Stars({ n, years }) {
  if (!n) return null
  return <span className="stars" title={`Campeón ${years?.join(', ') ?? ''}`}>{'★'.repeat(n)}</span>
}

export function Avatar({ p, size = 32 }) {
  const style = { width: size, height: size, fontSize: size * 0.42 }
  if (p?.avatar) return <img className="avatar" src={p.avatar} alt="" style={style} />
  return <span className="avatar" style={style}>{(p?.name ?? '?').slice(0, 1)}</span>
}

// Nombre de jugador con foto, estrellas y bandera
export function PlayerName({ id, fallback, avatar = true }) {
  const { byId } = usePeople()
  const p = byId[id] ?? { name: fallback ?? id }
  return (
    <span className="pname">
      {avatar && <Avatar p={p} size={28} />}
      <span>{p.name}</span>
      <Stars n={p.titles} years={p.titleYears} />
      <Flag cc={p.flag} />
    </span>
  )
}

// ───────── Foto de perfil ─────────
async function shrink(file, px = 160) {
  const bmp = await createImageBitmap(file)
  const s = Math.min(bmp.width, bmp.height)
  const c = document.createElement('canvas'); c.width = c.height = px
  c.getContext('2d').drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, px, px)
  const webp = c.toDataURL('image/webp', 0.82)
  return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/jpeg', 0.82)
}

export function AvatarEditor({ me }) {
  const { byId, reload } = usePeople()
  const [msg, setMsg] = useState('')
  const p = byId[me.id] ?? me
  const save = async data => {
    const { error } = await supabase.rpc('update_avatar', { p_avatar: data })
    setMsg(error ? error.message : data ? '✓ Foto actualizada' : '✓ Foto quitada'); if (!error) reload()
  }
  const pick = async e => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    if (!f.type.startsWith('image/')) return setMsg('Elegí una imagen')
    try { await save(await shrink(f)) } catch { setMsg('No se pudo leer la imagen') }
  }
  return (
    <section className="card">
      <h2>Foto de perfil</h2>
      <div className="row" style={{ justifyContent: 'flex-start', gap: 14 }}>
        <Avatar p={p} size={72} />
        <label className="btn">Elegir foto<input type="file" accept="image/*" onChange={pick} hidden /></label>
        {p.avatar && <button className="link" onClick={() => save(null)}>Quitar</button>}
      </div>
      <p className="muted small">Se recorta cuadrada y se achica. La ven solo los jugadores del PRODE.</p>
      {msg && <p className={msg.startsWith('✓') ? 'ok' : 'alert'}>{msg}</p>}
    </section>
  )
}

// ───────── Calendario y ficha de GP ─────────
const SESSION_NAMES = { FP1: 'Práctica 1', FP2: 'Práctica 2', FP3: 'Práctica 3', SQ: 'Qualy sprint', SR: 'Sprint', Q: 'Qualy', R: 'Carrera' }
const fmtDay = (d) => new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('es-AR', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export function Calendar({ me }) {
  const [events, setEvents] = useState([]); const [open, setOpen] = useState(null)
  useEffect(() => { supabase.from('event').select('*').eq('kind', 'GP').order('round_no').then(({ data }) => setEvents(data ?? [])) }, [])
  return (
    <section className="card">
      <h2>Calendario 2027</h2>
      {events.map(e => (
        <div key={e.code}>
          <button className="gpline" onClick={() => setOpen(open === e.code ? null : e.code)}>
            <span className="muted round">{e.round_no}</span>
            <Flag cc={e.country} title={e.title} />
            <span className="grow">{e.title}{e.format === 'sprint' && <small className="tag">Sprint</small>}</span>
            <small className="muted">{e.starts_on && `${fmtDay(e.starts_on)} – ${fmtDay(e.ends_on)}`}</small>
          </button>
          {open === e.code && <GpProfile ev={e} me={me} />}
        </div>
      ))}
    </section>
  )
}

function GpProfile({ ev, me }) {
  const [sessions, setSessions] = useState([]); const [prev, setPrev] = useState(null)
  useEffect(() => {
    supabase.from('session').select('id, type, starts_at').eq('event_code', ev.code).in('type', Object.keys(SESSION_NAMES)).order('starts_at')
      .then(({ data }) => setSessions(data ?? []))
    supabase.from('hist_gp_rank').select('*').eq('event_code', ev.code).order('year', { ascending: false }).order('pos')
      .then(({ data }) => { const y = data?.[0]?.year; setPrev(y ? { year: y, rows: data.filter(r => r.year === y) } : { rows: [] }) })
  }, [ev.code])
  return (
    <div className="gpcard">
      <h3>Horarios · tu hora</h3>
      {!sessions.length && <p className="muted small">Todavía sin horarios.</p>}
      {sessions.map(s => <div key={s.id} className="line"><span className="grow">{SESSION_NAMES[s.type]}</span><span>{fmtLocal(s.starts_at, me.tz)}</span></div>)}
      <p className="muted small">Prácticas y qualy sprint: se cargan cuando F1 publique los horarios.</p>
      <h3>{prev?.year ? `Así salió en ${prev.year}` : 'Año anterior'}</h3>
      {prev && !prev.rows.length && <p className="muted small">Sin datos de este GP en temporadas anteriores.</p>}
      {prev?.rows.length > 0 && <Podium rows={prev.rows} />}
    </div>
  )
}

function Podium({ rows }) {
  const top = rows.filter(r => r.pos <= 3); const rest = rows.filter(r => r.pos > 3)
  const medal = { 1: '🥇', 2: '🥈', 3: '🥉' }
  return (
    <>
      <div className="podium">
        {top.map(r => <div key={r.player_id} className={`step p${r.pos}`}><span className="medal">{medal[r.pos]}</span><PlayerName id={r.player_id} fallback={r.name} /><b>{r.points} pts</b></div>)}
      </div>
      {rest.map(r => <div key={r.player_id} className="line small"><span className="muted">{r.pos}</span><span className="grow"><PlayerName id={r.player_id} fallback={r.name} avatar={false} /></span><span>{r.points}</span></div>)}
    </>
  )
}

// ───────── Historial ─────────
const SES_LABEL = { fp1: 'FP1', fp2: 'FP2', fp3: 'FP3', spq: 'Qualy sprint', spr: 'Sprint', svr: 'VR sprint', q: 'Qualy', r: 'Carrera', vr: 'Vuelta rápida', pr: 'Pregunta random' }

export function History() {
  const [seasons, setSeasons] = useState([]); const [stats, setStats] = useState([]); const [ses, setSes] = useState([]); const [gps, setGps] = useState([])
  const [final, setFinal] = useState([]); const [rounds, setRounds] = useState(0)
  const [year, setYear] = useState(null)
  useEffect(() => {
    supabase.from('hist_season').select('*').order('year', { ascending: false }).then(({ data }) => { setSeasons(data ?? []); setYear(data?.[0]?.year ?? null) })
  }, [])
  useEffect(() => {
    if (!year) return
    supabase.from('hist_player_stats').select('*').eq('year', year).order('points', { ascending: false }).then(({ data }) => setStats(data ?? []))
    supabase.from('hist_session_result').select('session, player_id, result').eq('year', year).then(({ data }) => setSes(data ?? []))
    supabase.from('hist_gp_rank').select('*').eq('year', year).eq('pos', 1).order('round_no').then(({ data }) => setGps(data ?? []))
    supabase.from('hist_season_standing').select('*').eq('year', year).order('pos').then(({ data }) => setFinal(data ?? []))
    supabase.from('hist_gp').select('gp_key').eq('year', year).then(({ data }) => setRounds(data?.length ?? 0))
  }, [year])
  const season = seasons.find(s => s.year === year)
  const players = stats.map(s => s.player_id)
  const count = (sess, pid, res) => ses.filter(x => x.session === sess && x.player_id === pid && x.result === res).length
  const winners = Object.values(gps.reduce((m, r) => { (m[r.gp_key] ??= { ...r, ids: [] }).ids.push(r.player_id); return m }, {}))
  return (
    <>
      <section className="card">
        <h2>Campeones</h2>
        {seasons.map(s => (
          <div key={s.year} className="line">
            <span className="muted">{s.year}</span>
            <span className="grow">{s.champion ? <PlayerName id={s.champion} /> : <span className="muted">{s.complete ? 'Sin campeón' : 'Temporada sin cerrar en la app'}</span>}</span>
            {s.team_champion && <small>{s.team_champion}</small>}
          </div>
        ))}
        {seasons.length > 1 && <label>Temporada<select value={year ?? ''} onChange={e => setYear(Number(e.target.value))}>{seasons.map(s => <option key={s.year}>{s.year}</option>)}</select></label>}
        {season?.note && <p className="muted small">{season.note}</p>}
      </section>
      {final.length > 0 && <section className="card">
        <h2>Clasificación final {year}</h2>
        {final.map(f => (
          <div key={f.player_id} className="line">
            <span className="muted round">{{ 1: '🏆', 2: '🥈', 3: '🥉' }[f.pos] ?? f.pos}</span>
            <span className="grow"><PlayerName id={f.player_id} /></span>
            <small className="muted">{f.pos > 1 ? `−${final[0].points - f.points}` : ''}</small>
            <b>{f.points.toLocaleString('es-AR')}</b>
          </div>
        ))}
      </section>}
      <section className="card">
        <h2>Estadísticas {year}</h2>
        {rounds > 0 && winners.length < rounds && <p className="muted small">Detalle GP por GP: {winners.length} de {rounds} fechas cargadas. Los puntos de esta tabla son solo de esas fechas.</p>}
        <div className="scroll">
          <table className="stats">
            <thead><tr><th></th><th title="GP ganados">GP 🏆</th><th>Podios</th><th>Puntos</th><th>Mejor GP</th><th>Promedio</th><th>Sesiones ganadas</th></tr></thead>
            <tbody>{stats.map(s => <tr key={s.player_id}><td><PlayerName id={s.player_id} fallback={s.name} /></td><td>{s.gp_wins}</td><td>{s.podiums}</td><td>{s.points}</td><td>{s.best}</td><td>{s.avg_points}</td><td>{s.sessions_won}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
      <section className="card">
        <h2>Sesiones ganadas {year}</h2>
        <p className="muted small">Veces que cada uno fue el mejor de la sesión (y entre paréntesis, el peor).</p>
        <div className="scroll">
          <table className="stats">
            <thead><tr><th></th>{players.map(id => <th key={id}><PlayerName id={id} avatar={false} /></th>)}</tr></thead>
            <tbody>{Object.entries(SES_LABEL).map(([k, l]) => (
              <tr key={k}><td>{l}</td>{players.map(id => { const w = count(k, id, 'win'), lo = count(k, id, 'loss'); return <td key={id}>{w || '·'}{lo ? <small className="muted"> ({lo})</small> : null}</td> })}</tr>
            ))}</tbody>
          </table>
        </div>
      </section>
      <section className="card">
        <h2>Ganadores por GP {year}</h2>
        {winners.map(w => (
          <div key={w.gp_key} className="line">
            <span className="muted round">{w.round_no}</span><Flag cc={w.country} title={w.gp_name} />
            <span className="grow">{w.gp_name}</span>
            <span>{w.ids.map(id => <PlayerName key={id} id={id} avatar={false} />)}</span><b>{w.points}</b>
          </div>
        ))}
      </section>
    </>
  )
}
