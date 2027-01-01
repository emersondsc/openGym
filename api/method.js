// api/method.js — método de treino do mesociclo e limites do aluno. Puro: sem fs, sem HTTP, sem
// relógio. Copiado para /opt/opengym-mcp/app-api/, então API e MCP avaliam com o mesmo código.
import { isValidSetReps, normSetReps, resolveRoleClass } from './set-roles.js';

export const METHOD_VERSION = 1;
export const METHOD_TYPES = ['double', 'linear', 'custom'];
export const TRIGGER_SETS = ['all', 'first', 'any'];
export const CONSTRAINT_TYPES = ['exclude', 'max_weight', 'freeze_load', 'min_rir', 'note'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const num = v => typeof v === 'number' && Number.isFinite(v);
const obj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const int = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;

export const parseRange = v => {
  if (!isValidSetReps(v)) return null;
  const n = normSetReps(v);
  return typeof n === 'number' ? [n, n] : n.split('-').map(Number);
};
const isSpan = v => typeof v === 'string' && !!parseRange(v) && parseRange(v)[0] < parseRange(v)[1];
const rirBounds = v => (num(v) ? [v, v] : typeof v === 'string' ? v.split('-').map(Number) : null);
const rirOk = v => {
  const b = rirBounds(v);
  return !!b && b.length <= 2 && b.every(n => num(n) && n >= 0 && n <= 4 && Number.isInteger(n * 2))
    && (b.length === 1 || b[0] <= b[1]);
};

/** null quando passa, senão {error, code, field}. Ausente é válido: mesociclo sem método. */
export function validateMethod(m) {
  if (m === undefined || m === null) return null;
  const bad = (field, error) => ({ error, code: 'BAD_METHOD', field: `method.${field}` });
  if (!obj(m)) return { error: 'method must be an object', code: 'BAD_METHOD', field: 'method' };
  const known = ['v', 'name', 'source', 'progression', 'rep_ranges', 'effort', 'stall', 'notes'];
  const extra = Object.keys(m).find(k => !known.includes(k));
  if (extra) return bad(extra, `unknown field; use one of ${known.join('|')}`);
  if (m.v !== METHOD_VERSION) return bad('v', `v must be ${METHOD_VERSION}`);
  if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 80) return bad('name', 'name must be 1..80 chars');
  for (const k of ['source', 'notes']) {
    if (m[k] !== undefined && (typeof m[k] !== 'string' || m[k].length > 600)) return bad(k, `${k} must be <= 600 chars`);
  }
  const p = m.progression;
  if (!obj(p) || !METHOD_TYPES.includes(p.type)) return bad('progression.type', `type must be ${METHOD_TYPES.join('|')}`);
  if (p.type !== 'custom') {
    const t = p.trigger;
    if (!obj(t) || !TRIGGER_SETS.includes(t.sets)) return bad('progression.trigger.sets', `sets must be ${TRIGGER_SETS.join('|')}`);
    if (!int(t.sessions, 1, 6)) return bad('progression.trigger.sessions', 'sessions must be 1..6');
    if (typeof t.require_rir !== 'boolean') return bad('progression.trigger.require_rir', 'require_rir must be a boolean');
    const i = p.increase_pct;
    if (!Array.isArray(i) || i.length !== 2 || !i.every(num) || !(i[0] > 0 && i[0] <= i[1] && i[1] <= 20)) {
      return bad('progression.increase_pct', 'increase_pct must be [min, max], 0 < min <= max <= 20');
    }
  }
  const r = m.rep_ranges;
  if (p.type === 'double' && !(obj(r) && isSpan(r.default))) return bad('rep_ranges.default', 'double needs a default range "A-B" with A<B');
  if (r !== undefined) {
    if (!obj(r) || (r.default !== undefined && !isSpan(r.default))) return bad('rep_ranges.default', 'default must be "A-B" with A<B');
    if (r.by_exercise !== undefined) {
      if (!obj(r.by_exercise)) return bad('rep_ranges.by_exercise', 'by_exercise must be a map');
      for (const [id, v] of Object.entries(r.by_exercise)) if (!isSpan(v)) return bad(`rep_ranges.by_exercise.${id}`, 'range must be "A-B" with A<B');
    }
  }
  if (m.effort !== undefined && (!obj(m.effort) || !rirOk(m.effort.target_rir))) return bad('effort.target_rir', 'target_rir must be 0..4 or "A-B"');
  if (m.stall !== undefined && (!obj(m.stall) || !int(m.stall.sessions, 2, 6) || !['hold', 'decrease'].includes(m.stall.action))) {
    return bad('stall', 'stall must be {sessions: 2..6, action: hold|decrease}');
  }
  return null;
}

/** Perfil do aluno: {v:1, constraints:[], equipment:[]}. Ausente é válido. */
export function validateProfile(p) {
  if (p === undefined || p === null) return null;
  const bad = (field, error) => ({ error, code: 'BAD_PROFILE', field: `profile.${field}` });
  if (!obj(p) || p.v !== 1 || !Array.isArray(p.constraints) || !Array.isArray(p.equipment)) return bad('', 'profile must be {v:1, constraints:[], equipment:[]}');
  if (p.constraints.length > 40 || p.equipment.length > 200) return bad('', 'profile too large');
  const ids = new Set();
  for (const [i, c] of p.constraints.entries()) {
    const f = `constraints[${i}]`;
    if (!obj(c) || typeof c.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(c.id) || ids.has(c.id)) return bad(`${f}.id`, 'id must be unique, [a-z0-9-]{1,40}');
    ids.add(c.id);
    if (!CONSTRAINT_TYPES.includes(c.type)) return bad(`${f}.type`, `type must be ${CONSTRAINT_TYPES.join('|')}`);
    if (typeof c.label !== 'string' || !c.label.trim() || c.label.length > 300) return bad(`${f}.label`, 'label must be 1..300 chars');
    if (!Array.isArray(c.exercise_ids) || !c.exercise_ids.every(x => typeof x === 'string' && x)) return bad(`${f}.exercise_ids`, 'exercise_ids must be a list');
    if (c.type !== 'note' && !c.exercise_ids.length) return bad(`${f}.exercise_ids`, 'this type needs at least one exercise');
    if (['max_weight', 'freeze_load'].includes(c.type) && !(num(c.weight) && c.weight > 0 && ['kg', 'lb'].includes(c.unit))) return bad(`${f}.weight`, 'weight and unit (kg|lb) required');
    if (c.type === 'min_rir' && !(num(c.rir) && rirOk(c.rir))) return bad(`${f}.rir`, 'rir must be 0..4');
    if (!ISO.test(String(c.since || ''))) return bad(`${f}.since`, 'since must be YYYY-MM-DD');
    if (c.review_at != null && !ISO.test(String(c.review_at))) return bad(`${f}.review_at`, 'review_at must be YYYY-MM-DD');
  }
  const seen = new Set();
  for (const [i, e] of p.equipment.entries()) {
    const f = `equipment[${i}]`;
    if (!obj(e) || typeof e.exercise_id !== 'string' || !e.exercise_id || seen.has(e.exercise_id)) return bad(`${f}.exercise_id`, 'exercise_id required and unique');
    seen.add(e.exercise_id);
    if (!['kg', 'lb'].includes(e.unit)) return bad(`${f}.unit`, 'unit must be kg|lb');
    const okLoads = Array.isArray(e.loads) && e.loads.length > 0 && e.loads.length <= 100 && e.loads.every((x, j) => num(x) && x >= 0 && (!j || x > e.loads[j - 1]));
    const okStep = num(e.step) && e.step > 0;
    if (e.loads !== undefined ? !okLoads : !okStep) return bad(`${f}.loads`, 'use ascending loads[] or step > 0');
  }
  return null;
}

/** Faixa em vigor e de onde ela saiu. A ordem é a regra: exercício, método por exercício, método. */
export function resolveRange(ex, method) {
  const by = method?.rep_ranges?.by_exercise?.[ex.id];
  const tries = [['exercise.repRange', ex.repRange], ['method.by_exercise', by],
    ['exercise.reps', isSpan(ex.reps) ? ex.reps : null], ['method.default', method?.rep_ranges?.default]];
  for (const [source, v] of tries) if (isSpan(v)) return { range: parseRange(v), source };
  return { range: null, source: null };
}

/** Próxima carga: a maior que cabe na janela; sem nenhuma, a menor acima da atual. */
export function nextLoad(w, unit, pct, eq) {
  const r2 = x => Math.round(x * 100) / 100;
  const window = [r2(w * (1 + pct[0] / 100)), r2(w * (1 + pct[1] / 100))];
  if (!eq || eq.unit !== unit) return { weight: null, window, note: 'STEP_UNKNOWN' };
  const ups = eq.loads ? eq.loads.filter(x => x > w) : Array.from({ length: 40 }, (_, i) => r2(w + eq.step * (i + 1)));
  if (!ups.length) return { weight: null, window, note: 'NO_HIGHER_LOAD' };
  const fit = ups.filter(x => x >= window[0] && x <= window[1]);
  if (fit.length) return { weight: fit[fit.length - 1], window, note: null };
  return { weight: ups[0], window, note: ups[0] > window[1] ? 'STEP_ABOVE_PCT' : 'STEP_BELOW_PCT' };
}

const isWork = (s, roles) => s.done && resolveRoleClass(s.role, roles) === 'standard' && s.role !== 'backoff';

/** Fatos de uma sessão. Sem opinião: carga de trabalho = a mais usada; empate, a maior. */
export function sessionFacts(s, roles = []) {
  const sets = (s.sets || []).filter(x => isWork(x, roles) && num(x.w) && num(x.r));
  if (!sets.length) return null;
  const n = new Map();
  for (const x of sets) n.set(x.w, (n.get(x.w) || 0) + 1);
  const load = [...n].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  return { date: s.date, session_id: s.session_id, unit: s.unit, load, prescribed_sets: s.prescribed_sets ?? null,
    prescribed_reps: s.prescribed_reps ?? null, target_rir: s.target_rir ?? null,
    weights: sets.map(x => x.w), reps: sets.map(x => x.r), rir: sets.map(x => x.rir ?? null) };
}

/**
 * ex: {id, unit, reps, repRange, targetRir}; sessions: a saída de `sessionsOf`, em ordem de data.
 * Devolve fatos sempre e `recommendation` só com método avaliável. `rule` diz de qual campo do
 * método saiu a decisão. Cada sessão é julgada pelo RIR e pelas reps prescritos NAQUELE dia.
 */
export function evaluate({ ex, method, profile, sessions, roles = [] }) {
  const facts = (sessions || []).map(s => sessionFacts(s, roles)).filter(Boolean);
  const { range, source } = resolveRange(ex, method);
  const out = { exercise_id: ex.id, method: method?.name ?? null, rep_range: range, range_source: source, sessions: facts, recommendation: null };
  const p = method?.progression;
  if (!p || p.type === 'custom') return { ...out, no_recommendation: p ? 'CUSTOM_METHOD' : 'NO_METHOD' };
  const last = facts[facts.length - 1];
  if (!last) return { ...out, no_recommendation: 'NO_SESSIONS' };
  const goalOf = (f, i) => (p.type === 'double' ? range?.[1]
    : parseRange(f.prescribed_reps?.[i])?.[0] ?? parseRange(ex.reps)?.[0]) ?? null;
  const goal = goalOf(last, 0);
  if (!goal) return { ...out, no_recommendation: 'NO_REP_GOAL' };

  const check = f => {
    const need = f.prescribed_sets ?? f.reps.length;
    const rirMin = rirBounds(f.target_rir ?? ex.targetRir ?? method.effort?.target_rir)?.[0] ?? null;
    const idx = [...Array(Math.min(need, f.reps.length)).keys()];
    const pick = p.trigger.sets === 'first' ? idx.slice(0, 1) : idx;
    const hit = i => f.weights[i] >= last.load && f.reps[i] >= goalOf(f, i);
    if (p.trigger.sets === 'all' && f.reps.length < need) return 'INCOMPLETE_SESSION';
    const ok = p.trigger.sets === 'any' ? pick.filter(hit) : pick;
    if (!ok.length || !ok.every(hit)) return 'BELOW_REP_GOAL';
    if (p.trigger.require_rir && rirMin !== null) {
      if (ok.some(i => f.rir[i] === null)) return 'RIR_MISSING';
      if (ok.some(i => f.rir[i] < rirMin)) return 'RIR_BELOW_TARGET';
    }
    return null;
  };
  const recent = facts.slice(-p.trigger.sessions);
  const same = recent.every(f => f.unit === last.unit && f.load === last.load);
  const reasons = [...new Set(recent.map(check).filter(Boolean))];
  if (recent.length < p.trigger.sessions || !same) reasons.push('NOT_ENOUGH_SESSIONS');
  const rec = { action: 'hold', from: last.load, to: null, unit: last.unit, rep_goal: goal, reasons,
    rule: 'method.progression.trigger', blocked_by: null };

  if (!reasons.length) {
    const eq = (profile?.equipment || []).find(e => e.exercise_id === ex.id);
    const n = nextLoad(last.load, last.unit, p.increase_pct, eq);
    Object.assign(rec, { action: 'increase', to: n.weight, window: n.window, note: n.note, rule: 'method.progression.increase_pct' });
    const c = constraintFor(profile, ex.id).find(x => ['exclude', 'freeze_load'].includes(x.type)
      || (x.type === 'max_weight' && x.unit === last.unit && (n.weight ?? n.window[0]) > x.weight));
    if (c) Object.assign(rec, { action: 'hold', to: null, reasons: ['ATHLETE_CONSTRAINT'], blocked_by: c.id });
  } else if (method.stall) {
    const tail = facts.slice(-(method.stall.sessions + 1));
    const sum = f => f.reps.reduce((a, b) => a + b, 0);
    const falling = tail.length === method.stall.sessions + 1
      && tail.every(f => f.load === last.load && f.unit === last.unit && f.reps.length === last.reps.length)
      && tail.every((f, i) => !i || sum(f) < sum(tail[i - 1]));
    if (falling) Object.assign(rec, { action: method.stall.action, reasons: ['REPS_FALLING'], rule: 'method.stall' });
  }
  return { ...out, recommendation: rec };
}

/** Limites do aluno que valem para o exercício. Vencido continua valendo: segurança não expira sozinha. */
export const constraintFor = (profile, exId) => (profile?.constraints || []).filter(c => c.exercise_ids.includes(exId));

/** Violações da prescrição contra o perfil: viram ERRO no validador. */
export function constraintErrors(profile, ex, where) {
  const unit = ex.unit || 'kg', items = ex.setTargets?.length ? ex.setTargets : [{}], out = [];
  const ws = [ex.weight, ...items.map(s => s.weight)].filter(num);
  for (const c of constraintFor(profile, ex.id)) {
    const fail = message => out.push({ code: 'CONSTRAINT_VIOLATION', field: where, constraint_id: c.id, label: c.label, message });
    if (c.type === 'exclude') fail('exercise is excluded for this athlete');
    if (['max_weight', 'freeze_load'].includes(c.type) && ws.length) {
      if (c.unit !== unit) fail(`constraint is in ${c.unit}, prescription in ${unit}`);
      else if (Math.max(...ws) > c.weight) fail(`weight ${Math.max(...ws)} above ${c.weight} ${c.unit}`);
    }
    if (c.type === 'min_rir') {
      const work = items.filter(s => !['warmup', 'feeder', 'pap'].includes(s.role));
      if (work.some(s => { const b = rirBounds(s.targetRir ?? ex.targetRir); return !b || b[0] < c.rir; })) fail(`target RIR must be at least ${c.rir}`);
    }
  }
  return out;
}

/** Sessões de um exercício no estado, com o que estava prescrito em cada uma. `d` = data local. */
export function sessionsOf(S, exId) {
  const roles = S.customSetRoles || [], out = [];
  for (const w of S.workouts || []) {
    for (const e of w.entries || []) {
      if (e.id !== exId) continue;
      const tg = e.target || {};
      const work = Array.isArray(tg.setTargets)
        ? tg.setTargets.filter(t => resolveRoleClass(t.role, roles) === 'standard' && t.role !== 'backoff') : null;
      out.push({ date: w.d, session_id: w.id, unit: tg.unit || S.unit || 'kg',
        prescribed_sets: work ? work.length : tg.sets ?? null,
        prescribed_reps: work ? work.map(t => t.reps ?? tg.reps) : tg.reps != null && tg.sets ? Array(tg.sets).fill(tg.reps) : null,
        target_rir: work?.[0]?.targetRir ?? tg.targetRir ?? null,
        sets: (e.sets || []).map(s => ({ ...s, rir: s.rir ?? (num(s.rpe) ? 10 - s.rpe : null) })) });
    }
  }
  return out.sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

/** Desvios do método na prescrição: sempre AVISO, nunca erro, e nunca pedem passkey por si. */
export function methodWarnings(S, method, ex, where) {
  if (!method || method.progression?.type === 'custom') return [];
  const out = [], ev = evaluate({ ex, method, profile: S.coachProfile, sessions: sessionsOf(S, ex.id), roles: S.customSetRoles || [] });
  const r = ev.recommendation, base = { field: where, method: method.name };
  if (r && num(ex.weight) && ex.weight > 0 && (ex.unit || S.unit || 'kg') === r.unit) {
    if (ex.weight > r.from && r.action !== 'increase') out.push({ code: 'LOAD_UP_WITHOUT_TRIGGER', ...base, rule: r.rule, from: r.from, to: ex.weight, reasons: r.reasons });
    if (ex.weight <= r.from && r.action === 'increase') out.push({ code: 'TRIGGER_MET_NO_INCREASE', ...base, rule: r.rule, from: r.from, suggested: r.to });
  }
  if (ev.rep_range && method.progression.type === 'double') {
    const items = ex.setTargets?.length ? ex.setTargets.filter(t => !t.role || t.role === 'work') : [ex];
    const off = items.map(t => parseRange(t.reps ?? ex.reps)).filter(Boolean).some(([a, b]) => a < ev.rep_range[0] || b > ev.rep_range[1]);
    if (off) out.push({ code: 'REPS_OUTSIDE_RANGE', ...base, rule: `range from ${ev.range_source}`, range: ev.rep_range });
  }
  return out;
}
