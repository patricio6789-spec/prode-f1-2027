import { describe, it, expect } from 'vitest'
import { localInputToUtc, utcToLocalInput } from './time.js'

describe('hora local ↔ UTC', () => {
  it('Buenos Aires (UTC−3): 04:00 → 07:00 UTC', () => {
    expect(localInputToUtc('2027-02-24T04:00', 'America/Argentina/Buenos_Aires')).toBe('2027-02-24T07:00:00.000Z')
  })
  it('Sakhir (UTC+3): 10:00 → 07:00 UTC', () => {
    expect(localInputToUtc('2027-02-24T10:00', 'Asia/Bahrain')).toBe('2027-02-24T07:00:00.000Z')
  })
  it('Madrid en invierno (UTC+1) y en verano (UTC+2)', () => {
    expect(localInputToUtc('2027-02-24T08:00', 'Europe/Madrid')).toBe('2027-02-24T07:00:00.000Z')
    expect(localInputToUtc('2027-07-04T16:00', 'Europe/Madrid')).toBe('2027-07-04T14:00:00.000Z')
  })
  it('ida y vuelta', () => {
    const iso = '2027-02-24T07:00:00.000Z'
    expect(utcToLocalInput(iso, 'America/Asuncion')).toBe('2027-02-24T04:00')
    expect(localInputToUtc(utcToLocalInput(iso, 'Europe/Madrid'), 'Europe/Madrid')).toBe(iso)
  })
  it('texto inválido devuelve null', () => expect(localInputToUtc('mañana', 'Europe/Madrid')).toBeNull())
})
