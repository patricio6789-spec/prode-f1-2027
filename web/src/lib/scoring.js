// Motor de puntuación PRODE F1 2027. Una sola definición para resultados, auditoría, prensa y estadísticas.
export const RULES = {
  normal: {
    FP1: { top: 5, exact: 2, other: 1 }, FP2: { top: 5, exact: 2, other: 1 }, FP3: { top: 5, exact: 3, other: 1 },
    Q: { top: 10, exact: 5, other: 2 }, R: { top: 10, exact: 8, other: 3 }, VR_R: { top: 1, exact: 1, other: 0 },
  },
  sprint: {
    FP1: { top: 3, exact: 2, other: 1 }, SQ: { top: 5, exact: 2, other: 1 }, SR: { top: 3, exact: 5, other: 2 },
    VR_S: { top: 1, exact: 1, other: 0 }, Q: { top: 5, exact: 5, other: 2 }, R: { top: 10, exact: 8, other: 3 },
    VR_R: { top: 1, exact: 1, other: 0 },
  },
};
const SPRINT_SECTION = ['SQ', 'SR', 'VR_S'];
export const maxOf = r => r.top * r.exact;

// Un valor único por puesto: exacto, en el top votado en otra posición, o cero.
export function scoreSession(rule, pred, result) {
  const top = result.slice(0, rule.top);
  return pred.slice(0, rule.top).reduce((s, d, i) => {
    if (d == null) return s;
    if (top[i] === d) return s + rule.exact;
    if (top.includes(d)) return s + rule.other;
    return s;
  }, 0);
}

// Pregunta random: 10/20 numéricas cobran exactos o, si nadie acierta, los más cercanos; 30 exige exactitud o tolerancia.
export function scorePR(q, answers) {
  const out = {};
  const ids = Object.keys(answers);
  if (q.kind === 'range' || q.kind === 'choice') { ids.forEach(p => out[p] = answers[p] === q.real ? q.value : 0); return out; }
  const dist = p => Math.abs(answers[p] - q.real);
  const tol = q.tolerance ?? 0;
  const hits = ids.filter(p => dist(p) <= tol);
  if (hits.length || q.value === 30) { ids.forEach(p => out[p] = hits.includes(p) ? q.value : 0); return out; }
  const best = Math.min(...ids.map(dist));
  ids.forEach(p => out[p] = dist(p) === best ? q.value : 0);
  return out;
}

// Ranking con empates: comparten puesto y se saltan plazas (1,2,3,4,4,6). Solo clasifican los participantes.
export function rankAward(totals, table) {
  const ids = Object.keys(totals).filter(p => totals[p] != null);
  const sorted = ids.sort((a, b) => totals[b] - totals[a]);
  const award = {};
  sorted.forEach(p => {
    const pos = 1 + sorted.filter(q => totals[q] > totals[p]).length;
    award[p] = { pos, pts: table[pos - 1] ?? 0 };
  });
  return award;
}
export const GP_TABLE = [10, 6, 4, 3, 2, 1];
export const SPRINT_TABLE = [3, 2, 1];

// Sanción por sesión perdida: 5 si el máximo de esa sesión supera 5. La PR nunca descuenta.
function missedPenalty(rule) { return maxOf(rule) > 5 ? 5 : 0; }

export function scoreEvent({ format, results, players, cancelled = [] }) {
  const rules = RULES[format];
  const res = {};
  for (const [pid, p] of Object.entries(players)) {
    let total = 0, sprint = 0, penalty = 0, sprintPenalty = 0, valid = false, sprintValid = false;
    for (const [s, rule] of Object.entries(rules)) {
      if (cancelled.includes(s)) continue;                       // cancelada: cero y sin sanción
      const pred = p.preds[s];
      if (pred) {
        valid = true; if (SPRINT_SECTION.includes(s)) sprintValid = true;
        const pts = results[s] ? scoreSession(rule, pred, results[s]) : 0;
        total += pts; if (SPRINT_SECTION.includes(s)) sprint += pts;
      } else if (p.missed?.includes(s)) {
        const m = missedPenalty(rule); penalty += m;
        if (SPRINT_SECTION.includes(s)) sprintPenalty += m;     // la sanción acompaña a su sesión
      }
    }
    total += p.prPts ?? 0;
    res[pid] = { total: total - penalty, penalty, sprint: sprint - sprintPenalty, valid, sprintValid };
  }
  const gp = rankAward(Object.fromEntries(Object.entries(res).map(([k, v]) => [k, v.valid ? v.total : null])), GP_TABLE);
  const sp = format === 'sprint'
    ? rankAward(Object.fromEntries(Object.entries(res).map(([k, v]) => [k, v.sprintValid ? v.sprint : null])), SPRINT_TABLE) : {};
  return { res, gp, sp };
}

// Recordatorio: 2 h antes del cierre; si cae entre 22:00 y 07:59 locales, a las 21:00 previas a esa franja.
export function reminderLocal(closeLocal /* Date-like {y,m,d,h,min} en hora local como minutos absolutos */) {
  const send = closeLocal - 120;
  const minOfDay = ((send % 1440) + 1440) % 1440;
  if (minOfDay >= 22 * 60) return send - minOfDay + 21 * 60;
  if (minOfDay < 8 * 60) return send - minOfDay - 3 * 60; // 21:00 del día anterior
  return send;
}

// 72 h desde el final de la carrera principal.
export const inWindow = (endMs, publishedMs) => publishedMs - endMs <= 72 * 3600e3;

// Joker idempotente.
export function jokerStore() {
  const uses = new Map(); const refunds = new Set();
  return {
    activate(player, ev) { const k = `${player}:${ev}`; if (!uses.has(k)) uses.set(k, 'active'); },
    refund(player, ev) { const k = `${player}:${ev}`; if (uses.get(k) && !refunds.has(k)) { refunds.add(k); uses.set(k, 'refunded'); } },
    left(player) { return 6 - [...uses].filter(([k, v]) => k.startsWith(player + ':') && v !== 'refunded').length; },
  };
}

// Test diario: el punto se deriva del resultado, no se acumula.
export const testDay = (answers, real) => Object.fromEntries(Object.entries(answers).map(([p, a]) => [p, a === real ? 1 : 0]));


// Ventana posqualy: primero la sustitución (mismo puesto), después el intercambio del joker.
export function applyPostQualy(top10, { subPos = null, subIn = null, swap = null } = {}) {
  const out = top10.slice();
  if (subPos != null && subIn != null) {
    if (out.includes(subIn)) throw new Error('El piloto que entra tiene que venir de afuera del top 10');
    out[subPos] = subIn;
  }
  if (swap) { const [a, b] = swap; [out[a], out[b]] = [out[b], out[a]]; }
  return out;
}
