import { describe, it, expect } from 'vitest'
import * as E from './scoring.js'

const sum = (rs, keys) => keys.reduce((s, k) => s + E.maxOf(rs[k]), 0)

describe('máximos del reglamento', () => {
  it('GP normal 166 sin PR (176/186/196)', () => expect(sum(E.RULES.normal, Object.keys(E.RULES.normal))).toBe(166))
  it('GP sprint 138 sin PR (148/158/168)', () => expect(sum(E.RULES.sprint, Object.keys(E.RULES.sprint))).toBe(138))
  it('apartado sprint 26', () => expect(sum(E.RULES.sprint, ['SQ', 'SR', 'VR_S'])).toBe(26))
  it('37 y 29 respuestas', () => {
    const n = Object.values(E.RULES.normal).reduce((s, r) => s + r.top, 0) + 1
    const s = Object.values(E.RULES.sprint).reduce((s, r) => s + r.top, 0) + 1
    expect([n, s]).toEqual([37, 29])
  })
})

describe('casos de aceptación', () => {
  it('1 · 98,80,78,76,76,74 → 10,6,4,3,3,1', () => {
    const a = E.rankAward({ a: 98, b: 80, c: 78, d: 76, e: 76, f: 74 }, E.GP_TABLE)
    expect(['a', 'b', 'c', 'd', 'e', 'f'].map(k => a[k].pts)).toEqual([10, 6, 4, 3, 3, 1])
  })
  it('2 · tardío tras FP1 y QS: descuento 10; con 11 en sprint+VR el subtotal es 6', () => {
    const r = E.scoreEvent({ format: 'sprint', results: { SR: ['A', 'B', 'C'], VR_S: ['A'] },
      players: { x: { preds: { SR: ['A', 'B', 'D'], VR_S: ['A'] }, missed: ['FP1', 'SQ'] } } })
    expect(r.res.x.penalty).toBe(10)
    expect(r.res.x.sprint).toBe(6)
  })
  it('3 · PR 20 más cercanos cobran; PR 30 exige exactitud', () => {
    const ans = { a: 347, b: 349, c: 300 }
    expect(E.scorePR({ kind: 'numeric', value: 20, real: 348 }, ans)).toEqual({ a: 20, b: 20, c: 0 })
    expect(E.scorePR({ kind: 'numeric', value: 30, real: 348 }, ans)).toEqual({ a: 0, b: 0, c: 0 })
  })
  it('4 · sexto con −3 cobra 1; ausente no clasifica', () => {
    const a = E.rankAward({ a: 90, b: 80, c: 70, d: 60, e: 50, f: -3, g: null }, E.GP_TABLE)
    expect(a.f).toEqual({ pos: 6, pts: 1 }); expect(a.g).toBeUndefined()
  })
  it('6 · cierre 04:30 → aviso 21:00 del día anterior', () => {
    const day = 1440 * 10
    expect(E.reminderLocal(day + 270)).toBe(day - 1440 + 1260)
  })
  it('7 · joker: reintento consume 1; doble cancelación devuelve 1', () => {
    const j = E.jokerStore(); j.activate('p', 'BHR'); j.activate('p', 'BHR')
    expect(j.left('p')).toBe(5); j.refund('p', 'BHR'); j.refund('p', 'BHR'); expect(j.left('p')).toBe(6)
  })
  it('8 · ventana de 72 h', () => {
    expect(E.inWindow(0, (71 * 60 + 59) * 60e3)).toBe(true)
    expect(E.inWindow(0, (72 * 60 + 1) * 60e3)).toBe(false)
  })
  it('9 · test con 3 acertantes y doble publicación', () => {
    const ans = { a: 'X', b: 'X', c: 'X', d: 'Y' }
    expect(E.testDay(ans, 'X')).toEqual(E.testDay(ans, 'X'))
    expect(Object.values(E.testDay(ans, 'X')).reduce((s, v) => s + v, 0)).toBe(3)
  })
})

describe('posqualy (decisión 7/12)', () => {
  it('primero sustitución, después intercambio: A-B-C-D, D→X, 2↔4 → A-X-C-B', () => {
    expect(E.applyPostQualy(['A', 'B', 'C', 'D'], { subPos: 3, subIn: 'X', swap: [1, 3] })).toEqual(['A', 'X', 'C', 'B'])
  })
  it('no deja entrar a alguien que ya está en el top', () => {
    expect(() => E.applyPostQualy(['A', 'B'], { subPos: 0, subIn: 'B' })).toThrow()
  })
})
