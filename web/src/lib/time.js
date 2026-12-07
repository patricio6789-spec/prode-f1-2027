// Conversión entre la hora local de un huso IANA (campo datetime-local) y UTC, sin librerías.

const parts = (ms, tz) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms)).map(x => [x.type, x.value]))
  return p
}

// Diferencia (ms) entre la hora de pared del huso y UTC en ese instante
const offsetAt = (ms, tz) => {
  const p = parts(ms, tz)
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000
}

// '2027-02-24T04:00' en tz → ISO UTC
export function localInputToUtc(value, tz) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value ?? '')
  if (!m) return null
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
  let utc = wall - offsetAt(wall, tz)
  utc = wall - offsetAt(utc, tz) // segunda pasada por cambios de horario
  return new Date(utc).toISOString()
}

// ISO UTC → '2027-02-24T04:00' en tz
export function utcToLocalInput(iso, tz) {
  if (!iso) return ''
  const p = parts(Date.parse(iso), tz)
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}
