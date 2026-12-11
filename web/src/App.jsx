import { useCallback, useEffect, useState } from 'react'
import { supabase, configured, fmtLocal, newKey } from './lib/supabase.js'
import { localInputToUtc, utcToLocalInput } from './lib/time.js'
import { PeopleProvider, PlayerName, Flag, Calendar, History, AvatarEditor } from './extras.jsx'

const TZS = [
  ['America/Argentina/Buenos_Aires', 'Buenos Aires'],
  ['America/Asuncion', 'Asunción'],
  ['Europe/Madrid', 'Madrid'],
]

export default function App() {
  const [session, setSession] = useState(null)
  const [me, setMe] = useState(undefined) // undefined = cargando, null = sin jugador
  const [tab, setTab] = useState('tests')
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!configured) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const loadMe = useCallback(async () => {
    if (!session) return setMe(undefined)
    const { data: pid, error: e1 } = await supabase.rpc('current_player')
    if (e1) return setErr(e1.message)
    if (!pid) return setMe(null)
    const { data, error } = await supabase.from('player').select('*').eq('id', pid).maybeSingle()
    if (error) setErr(error.message)
    setMe(data ?? null)
  }, [session])
  useEffect(() => { loadMe() }, [loadMe])

  if (!configured) return <Shell><p className="card">Falta configurar Supabase (VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY).</p></Shell>
  if (!session) return <Shell><Login /></Shell>
  if (me === undefined) return <Shell><p className="muted">Cargando…</p></Shell>
  if (me === null) return <Shell><PickPlayer onDone={loadMe} /></Shell>

  return (
    <Shell me={me}><PeopleProvider>
      {err && <p className="alert">{err}</p>}
      <nav className="tabs">
        {[['tests', 'Tests'], ['calendario', 'Calendario'], ['tabla', 'Tabla'], ['historial', 'Historial'], ['temporada', 'Temporada'], ['perfil', 'Perfil'], ...(me.is_admin ? [['admin', 'Admin']] : [])]
          .map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </nav>
      {tab === 'tests' && <Tests me={me} />}
      {tab === 'tabla' && <Standings />}
      {tab === 'temporada' && <SeasonPick />}
      {tab === 'perfil' && <Profile me={me} onSaved={loadMe} />}
      {tab === 'calendario' && <Calendar me={me} />}
      {tab === 'historial' && <History />}
      {tab === 'admin' && me.is_admin && <Admin me={me} />}
    </PeopleProvider></Shell>
  )
}

function Shell({ me, children }) {
  return (
    <div className="app">
      <header>
        <div className="brand">PRODE <span>F1</span> 2027</div>
        {me && <div className="who">{me.name} <Flag cc={me.flag} /> <button className="link" onClick={() => supabase.auth.signOut()}>Salir</button></div>}
      </header>
      {children}
    </div>
  )
}

function Login() {
  const go = () => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.href } })
  return (
    <section className="hero">
      <h1>Tests de Bahréin<br />24 al 27 de febrero</h1>
      <p className="muted">Una pregunta por día. Cada acierto suma 1 punto directo a la general.</p>
      <button className="primary light" onClick={go}>Entrar con Google</button>
    </section>
  )
}

function PickPlayer({ onDone }) {
  const [players, setPlayers] = useState([])
  const [err, setErr] = useState('')
  useEffect(() => { supabase.from('player_public').select('*').order('name').then(({ data }) => setPlayers(data ?? [])) }, [])
  const claim = async id => {
    const { error } = await supabase.rpc('claim_player', { p_player: id })
    if (error) return setErr(error.message)
    onDone()
  }
  return (
    <section>
      <h1>¿Quién sos?</h1>
      <p className="muted">Tu cuenta de Google queda asociada a un jugador. Solo Pato puede cambiarla.</p>
      {err && <p className="alert">{err}</p>}
      <div className="grid2">
        {players.map(p => <button key={p.id} className="tile" onClick={() => claim(p.id)}><b>{p.name}</b><small>{p.flag}</small></button>)}
      </div>
    </section>
  )
}

function Tests({ me }) {
  const [days, setDays] = useState([])
  const [mine, setMine] = useState({})
  const [others, setOthers] = useState([])
  const load = useCallback(async () => {
    const { data: q } = await supabase.from('question').select('*, session:session_id(id, closes_at, status)').order('session_id')
    setDays((q ?? []).filter(d => d.session_id.startsWith('TST-D')))
    const { data: p } = await supabase.from('current_prediction').select('*').like('session_id', 'TST-%')
    setMine(Object.fromEntries((p ?? []).filter(r => r.player_id === me.id).map(r => [r.session_id, r])))
    setOthers((p ?? []).filter(r => r.player_id !== me.id))
  }, [me.id])
  useEffect(() => { load() }, [load])

  if (!days.length) return <p className="card muted">Todavía no hay preguntas publicadas.</p>
  return days.map(d => <TestDay key={d.session_id} q={d} me={me} mine={mine[d.session_id]} others={others.filter(o => o.session_id === d.session_id)} onSaved={load} />)
}

function TestDay({ q, me, mine, others, onSaved }) {
  const [choice, setChoice] = useState(mine?.pick ?? null)
  const [key, setKey] = useState(newKey)
  const [msg, setMsg] = useState('')
  const closed = new Date(q.session.closes_at) <= new Date()
  const draft = choice && choice !== mine?.pick
  const confirm = async () => {
    const { data, error } = await supabase.rpc('confirm_test_answer', { p_session: q.session_id, p_answer: choice, p_key: key })
    if (error) return setMsg(error.message)
    setKey(newKey()); setMsg(''); onSaved(); if (data) setChoice(choice)
  }
  return (
    <article className="card">
      <div className="row muted small"><span>{q.session_id.replace('TST-D', 'TEST · DÍA ')}</span><span>{closed ? 'Cerrada' : `Cierra ${fmtLocal(q.session.closes_at, me.tz)} tu hora`}</span></div>
      <h2>{q.prompt}</h2>
      <div className="opts">
        {(q.options ?? []).map(o => (
          <button key={o} disabled={closed} className={choice === o ? 'opt sel' : 'opt'} onClick={() => setChoice(o)}>{o}</button>
        ))}
      </div>
      {draft && !closed && <p className="draft">Borrador · todavía no enviado. Si no confirmás, no cuenta.</p>}
      {mine && <p className="ok">✓ Confirmado: <b>{mine.pick}</b> · recibo {mine.receipt} · {fmtLocal(mine.confirmed_at, me.tz)} tu hora</p>}
      {msg && <p className="alert">{msg}</p>}
      {!closed && <button className="primary" disabled={!draft} onClick={confirm}>Confirmar respuesta</button>}
      {q.real_answer && <p className="muted">Respuesta real: <b>{q.real_answer}</b></p>}
      {closed && others.length > 0 && <p className="muted small">Otros: {others.map(o => `${o.player_id} → ${o.pick}`).join(' · ')}</p>}
    </article>
  )
}

function Standings() {
  const [rows, setRows] = useState([]); const [teams, setTeams] = useState([])
  useEffect(() => {
    supabase.from('standings').select('*').order('points', { ascending: false }).then(({ data }) => setRows(data ?? []))
    supabase.from('team_standings').select('*').order('points', { ascending: false }).then(({ data }) => setTeams(data ?? []))
  }, [])
  const rank = list => list.map(r => ({ ...r, pos: 1 + list.filter(o => o.points > r.points).length }))
  return (
    <>
      <section className="card">
        <h2>Campeonato</h2>
        {rank(rows).map(r => <div key={r.player_id} className="line"><span className="muted">{r.pos}</span><span className="grow"><PlayerName id={r.player_id} fallback={r.name} /></span><b>{r.points}</b></div>)}
      </section>
      {teams.length > 0 && <section className="card">
        <h2>Constructores</h2>
        {rank(teams).map(t => <div key={t.team_id} className="line"><span className="muted">{t.pos}</span><span className="grow">{t.name} <small className="muted">{t.members}</small></span><b>{t.points}</b></div>)}
      </section>}
    </>
  )
}

function SeasonPick() {
  const [d, setD] = useState(''); const [c, setC] = useState(''); const [msg, setMsg] = useState('')
  useEffect(() => { supabase.from('season_pick').select('*').maybeSingle().then(({ data }) => { if (data) { setD(data.driver_champion); setC(data.constructor_champion) } }) }, [])
  const save = async () => {
    const { error } = await supabase.rpc('save_season_pick', { p_driver: d, p_constructor: c })
    setMsg(error ? error.message : '✓ Guardado en sobre cerrado. Se abre en la gala final.')
  }
  return (
    <section className="card">
      <h2>Predicciones de temporada</h2>
      <p className="muted small">Sin puntos. Nadie las ve hasta la gala. Se pueden cambiar hasta el cierre previo al primer GP.</p>
      <label>Campeón de pilotos<input value={d} onChange={e => setD(e.target.value)} /></label>
      <label>Campeón de constructores<input value={c} onChange={e => setC(e.target.value)} /></label>
      <button className="primary" disabled={!d || !c} onClick={save}>Confirmar</button>
      {msg && <p className={msg.startsWith('✓') ? 'ok' : 'alert'}>{msg}</p>}
    </section>
  )
}

function Profile({ me, onSaved }) {
  const [tz, setTz] = useState(me.tz); const [wa, setWa] = useState(me.whatsapp ?? ''); const [msg, setMsg] = useState('')
  const save = async () => {
    const { error } = await supabase.rpc('update_profile', { p_tz: tz, p_whatsapp: wa })
    setMsg(error ? error.message : '✓ Guardado'); if (!error) onSaved()
  }
  return (
    <>
      <section className="card">
        <h2>Perfil</h2>
        <label>Huso horario<select value={tz} onChange={e => setTz(e.target.value)}>{TZS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label>WhatsApp (con código de país, ej. +5491122334455)<input value={wa} onChange={e => setWa(e.target.value)} inputMode="tel" /></label>
        <button className="primary" onClick={save}>Guardar</button>
        {msg && <p className={msg.startsWith('✓') ? 'ok' : 'alert'}>{msg}</p>}
      </section>
      <AvatarEditor me={me} />
      {me.team_id && <TeamName me={me} />}
    </>
  )
}

function TeamName({ me }) {
  const [team, setTeam] = useState(null); const [name, setName] = useState(''); const [msg, setMsg] = useState('')
  useEffect(() => { supabase.from('team_standings').select('*').eq('team_id', me.team_id).maybeSingle().then(({ data }) => { setTeam(data); setName(data?.name ?? '') }) }, [me.team_id])
  const save = async () => {
    const { data, error } = await supabase.rpc('rename_team', { p_name: name })
    setMsg(error ? error.message : `✓ Ahora son ${data}`)
  }
  if (!team) return null
  return (
    <section className="card">
      <h2>Tu escudería</h2>
      <p className="muted small">{team.members}. Cualquiera de los dos puede cambiar el nombre.</p>
      <label>Nombre<input value={name} maxLength={40} onChange={e => setName(e.target.value)} /></label>
      <button className="primary" disabled={name.trim().length < 2 || name.trim() === team.name} onClick={save}>Guardar nombre</button>
      {msg && <p className={msg.startsWith('✓') ? 'ok' : 'alert'}>{msg}</p>}
    </section>
  )
}

function Admin({ me }) {
  const [days, setDays] = useState([]); const [queue, setQueue] = useState([]); const [msg, setMsg] = useState('')
  const load = useCallback(async () => {
    const { data: ss } = await supabase.from('session').select('id, closes_at, status').eq('type', 'TEST_DAY').like('id', 'TST-D%').order('id')
    const { data: qs } = await supabase.from('question').select('*').like('session_id', 'TST-D%')
    const { data: votes } = await supabase.rpc('answered_sessions')
    const byId = Object.fromEntries((qs ?? []).map(q => [q.session_id, q]))
    setDays((ss ?? []).map(s => ({ ...s, q: byId[s.id] ?? null, answered: (votes ?? []).includes(s.id) })))
    const { data: r } = await supabase.rpc('reminder_queue'); setQueue(r ?? [])
  }, [])
  useEffect(() => { load() }, [load])
  const call = async (fn, args, ok) => { const { data, error } = await supabase.rpc(fn, args); setMsg(error ? '✗ ' + error.message : ok(data)); load(); return !error }
  const wa = r => `https://wa.me/${(r.whatsapp ?? '').replace(/\D/g, '')}?text=${encodeURIComponent(r.message)}`
  return (
    <section>
      {msg && <p className={msg.startsWith('✗') ? 'alert' : 'ok'}>{msg}</p>}
      <div className="card">
        <h2>Cola de recordatorios</h2>
        {!queue.length && <p className="muted small">Nada pendiente.</p>}
        {queue.map(r => (
          <div key={r.dedupe_key} className="line">
            <span className="grow">{r.player} · {fmtLocal(r.send_at, me.tz)} tu hora</span>
            {r.whatsapp ? <a className="btn" href={wa(r)} target="_blank" rel="noreferrer">Abrir WhatsApp</a> : <small className="muted">sin número</small>}
            <button className="btn" onClick={() => call('mark_reminder_sent', { p_key: r.dedupe_key }, () => '✓ Marcado como enviado')}>Enviado</button>
          </div>
        ))}
      </div>
      <h2>Preguntas de los tests</h2>
      {days.map(d => <TestQuestionEditor key={d.id} day={d} me={me} call={call} />)}
    </section>
  )
}

function TestQuestionEditor({ day, me, call }) {
  const [prompt, setPrompt] = useState(day.q?.prompt ?? '')
  const [opts, setOpts] = useState((day.q?.options ?? []).join('\n'))
  const [close, setClose] = useState(utcToLocalInput(day.closes_at, me.tz))
  const [real, setReal] = useState(day.q?.real_answer ?? '')
  const options = opts.split('\n').map(o => o.trim()).filter(Boolean)
  const closeUtc = localInputToUtc(close, me.tz)
  const published = Boolean(day.q?.published_at)
  const locked = day.answered
  const save = () => call('save_test_question', { p_session: day.id, p_prompt: prompt, p_options: options, p_closes_at: closeUtc }, () => `✓ ${day.id} guardada`)
  const label = day.id.replace('TST-D', 'Día ')
  const state = !day.q ? 'Sin pregunta' : day.status === 'published' ? 'Resultado publicado' : published ? (locked ? 'Publicada · con respuestas' : 'Publicada') : 'Borrador'
  return (
    <article className="card">
      <div className="row"><b>{label}</b><span className="muted small">{state}</span></div>
      <label>Pregunta<textarea rows="2" value={prompt} disabled={locked} onChange={e => setPrompt(e.target.value)} placeholder="¿Qué equipo marca el mejor tiempo de la jornada?" /></label>
      <label>Opciones, una por renglón (2 a 22)<textarea rows="6" value={opts} disabled={locked} onChange={e => setOpts(e.target.value)} placeholder={'Equipo A\nEquipo B\nOtro'} /></label>
      <p className="muted small">{options.length} opciones{options.length > 22 ? ' · máximo 22' : ''}</p>
      <label>Cierre (tu hora)<input type="datetime-local" value={close} disabled={locked} onChange={e => setClose(e.target.value)} /></label>
      {closeUtc && <p className="muted small">= {fmtLocal(closeUtc, 'Asia/Bahrain')} en Sakhir · {fmtLocal(closeUtc, 'Europe/Madrid')} en Madrid</p>}
      {locked
        ? <p className="muted small">Ya hay respuestas: la pregunta quedó fija.</p>
        : <button className="btn" disabled={!prompt.trim() || options.length < 2 || options.length > 22 || !closeUtc} onClick={save}>{day.q ? 'Guardar cambios' : 'Guardar pregunta'}</button>}
      {day.q && !published && <button className="primary" onClick={() => call('publish_question', { p_session: day.id }, () => `✓ ${label} publicada; recordatorios en cola`)}>Publicar pregunta</button>}
      {published && (
        <div className="row">
          <select value={real} onChange={e => setReal(e.target.value)}>
            <option value="">Respuesta real…</option>{(day.q.options ?? []).map(o => <option key={o}>{o}</option>)}
          </select>
          <button className="btn" disabled={!real} onClick={() => call('publish_test_day', { p_session: day.id, p_real: real }, n => `✓ Resultado publicado: ${n} acertante(s) con 1 punto`)}>Publicar resultado</button>
        </div>
      )}
    </article>
  )
}
