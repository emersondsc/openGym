import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from './proposals.js';
import { validateMesoBody } from './meso.js';
import { validateMethod, validateProfile, resolveRange, nextLoad, evaluate, constraintErrors } from './method.js';

const double = (o = {}) => ({ v: 1, name: 'Dupla progressão', progression: { type: 'double',
  trigger: { sets: 'all', sessions: 1, require_rir: true, ...o }, increase_pct: [2, 5] },
  rep_ranges: { default: '8-12', by_exercise: { '8847': '10-15', '1454': '6-10' } }, effort: { target_rir: '1-2' } });
const linear = { v: 1, name: 'Linear', progression: { type: 'linear',
  trigger: { sets: 'all', sessions: 1, require_rir: true }, increase_pct: [2, 5] } };
const S = (date, w, reps, rir, unit = 'kg') => ({ date, session_id: date, unit, prescribed_sets: reps.length,
  sets: reps.map((r, i) => ({ w, r, rir: rir[i], done: true })) });
const hack = { ex: { id: '0741', unit: 'kg', reps: 8, targetRir: '2-3' }, sessions: [S('2026-12-29', 40, [10, 12, 10], [2, 2, 2])] };
const leg = { ex: { id: '0739', unit: 'kg', reps: 9, targetRir: 2 }, sessions: [S('2026-12-29', 160, [12, 12], [0.5, 0.5])] };
const eqLeg = { v: 1, constraints: [], equipment: [{ exercise_id: '0739', unit: 'kg', loads: [140, 160, 180, 200] }] };

test('mesmos fatos, dois métodos: só a recomendação muda', () => {
  const a = evaluate({ ...hack, method: double() }), b = evaluate({ ...hack, method: linear });
  assert.deepEqual(a.sessions, b.sessions);
  assert.equal(a.recommendation.action, 'hold');
  assert.deepEqual(a.recommendation.reasons, ['BELOW_REP_GOAL']);
  assert.equal(b.recommendation.action, 'increase');
  assert.deepEqual(b.recommendation.window, [40.8, 42]);
  assert.equal(b.recommendation.note, 'STEP_UNKNOWN');
});
test('sem método ou custom: fatos sem recomendação', () => {
  assert.equal(evaluate(hack).no_recommendation, 'NO_METHOD');
  const c = evaluate({ ...hack, method: { v: 1, name: 'x', progression: { type: 'custom' } } });
  assert.equal(c.recommendation, null); assert.equal(c.no_recommendation, 'CUSTOM_METHOD');
  assert.equal(c.sessions.length, 1);
});
test('leg press 12/12: RIR segura; sem exigir RIR sobe ao degrau real', () => {
  assert.deepEqual(evaluate({ ...leg, method: double() }).recommendation.reasons, ['RIR_BELOW_TARGET']);
  const r = evaluate({ ...leg, method: double({ require_rir: false }), profile: eqLeg }).recommendation;
  assert.equal(r.to, 180); assert.equal(r.note, 'STEP_ABOVE_PCT');
});
test('limite do aluno vence o método', () => {
  const profile = { v: 1, equipment: [], constraints: [{ id: 'limite-a', type: 'freeze_load', label: 'x', exercise_ids: ['8847'], weight: 20, unit: 'kg', since: '2026-12-27' }] };
  const a = { ex: { id: '8847', unit: 'kg', reps: 15, targetRir: '1-2' }, sessions: [S('2026-12-28', 20, [15, 15], [1, 1])], method: double() };
  assert.equal(evaluate(a).recommendation.action, 'increase');
  const r = evaluate({ ...a, profile }).recommendation;
  assert.equal(r.action, 'hold'); assert.equal(r.blocked_by, 'limite-a');
  assert.equal(constraintErrors(profile, { id: '8847', weight: 25, unit: 'kg' }, 'x')[0].code, 'CONSTRAINT_VIOLATION');
  assert.equal(constraintErrors(profile, { id: '8847', weight: 20, unit: 'kg' }, 'x').length, 0);
});
test('ordem da faixa', () => {
  assert.equal(resolveRange({ id: '8847', repRange: '12-20', reps: 15 }, double()).source, 'exercise.repRange');
  assert.equal(resolveRange({ id: '8847', reps: '8-12' }, double()).source, 'method.by_exercise');
  assert.equal(resolveRange({ id: 'zz', reps: '6-9' }, double()).source, 'exercise.reps');
  assert.equal(resolveRange({ id: 'zz', reps: 9 }, double()).source, 'method.default');
  assert.equal(resolveRange({ id: 'zz', reps: 9 }, null).range, null);
});
test('RIR ausente, sessão incompleta, duas sessões, recuo', () => {
  const g = (sessions, m = double()) => evaluate({ ex: { id: '0739', reps: 12, targetRir: 1 }, sessions, method: m }).recommendation;
  assert.deepEqual(g([S('1', 160, [12, 12], [1, null])]).reasons, ['RIR_MISSING']);
  assert.deepEqual(g([{ ...S('1', 160, [12], [1]), prescribed_sets: 2 }]).reasons, ['INCOMPLETE_SESSION']);
  const two = double({ sessions: 2 });
  assert.deepEqual(g([S('1', 160, [12, 12], [1, 1])], two).reasons, ['NOT_ENOUGH_SESSIONS']);
  assert.equal(g([S('1', 160, [12, 12], [1, 1]), S('2', 160, [12, 12], [1, 1])], two).action, 'increase');
  const st = { ...double(), stall: { sessions: 2, action: 'decrease' } };
  assert.equal(g([S('1', 160, [11, 10], [1, 1]), S('2', 160, [10, 9], [1, 1]), S('3', 160, [9, 8], [1, 1])], st).action, 'decrease');
  assert.equal(g([S('1', 180, [11, 10], [1, 1]), S('2', 160, [10, 9], [1, 1]), S('3', 160, [9, 8], [1, 1])], st).action, 'hold');
});
test('próxima carga', () => {
  assert.equal(nextLoad(100, 'kg', [2, 5], { unit: 'kg', step: 2.5 }).weight, 105);
  assert.equal(nextLoad(7, 'kg', [2, 5], { unit: 'kg', step: 1 }).note, 'STEP_ABOVE_PCT');
  assert.equal(nextLoad(200, 'kg', [2, 5], { unit: 'kg', loads: [180, 200] }).note, 'NO_HIGHER_LOAD');
  assert.equal(nextLoad(100, 'lb', [2, 5], { unit: 'kg', step: 5 }).note, 'STEP_UNKNOWN');
});
test('aquecimento, feeder e back-off não contam', () => {
  const s = S('1', 160, [12, 12], [2, 2]);
  s.sets.unshift({ w: 80, r: 10, role: 'warmup', done: true }, { w: 160, r: 2, role: 'feeder', done: true });
  s.sets.push({ w: 120, r: 15, rir: 1, role: 'backoff', done: true });
  assert.deepEqual(evaluate({ ...leg, sessions: [s] }).sessions[0].reps, [12, 12]);
});
test('forma do método e do perfil', () => {
  assert.equal(validateMethod(undefined), null); assert.equal(validateMethod(double()), null); assert.equal(validateMethod(linear), null);
  assert.equal(validateMethod({ ...double(), rep_ranges: undefined }).field, 'method.rep_ranges.default');
  assert.equal(validateMethod({ ...double(), zzz: 1 }).field, 'method.zzz');
  assert.equal(validateProfile(eqLeg), null);
  assert.equal(validateProfile({ v: 1, equipment: [], constraints: [{ id: 'a', type: 'freeze_load', label: 'x', exercise_ids: ['1'], since: '2026-01-01' }] }).code, 'BAD_PROFILE');
});

/* ---- integração com a proposta ---- */
const cat = new Map([['0739', { id: '0739', n: 'leg', eq: 'sled machine' }], ['8847', { id: '8847', n: 'lat', eq: 'leverage machine' }]]);
const estado = (over = {}) => ({ rev: 1, unit: 'kg', customEx: [], activeMeso: 'meso-2027-01-04', week: {}, dayPlan: {},
  routines: [{ id: 'r1', name: 'L', emoji: 'x', prog: 'off', ex: [{ id: '0739', sets: 2, reps: 9, repRange: '8-12', weight: 160, mode: 'reps', targetRir: 2 }] }],
  mesos: [{ id: 'meso-2027-01-04', name: 'M', start: '2027-01-04', weeks: [{ n: 1 }], rules: {}, method: double() }],
  workouts: [{ id: 'w1', d: '2026-12-29', entries: [{ id: '0739', target: { sets: 2, reps: 9, weight: 160, unit: 'kg', targetRir: 2 },
    sets: [{ w: 160, r: 12, rir: 0.5, done: true }, { w: 160, r: 12, rir: 0.5, done: true }] }] }], ...over });
const week = ex => ({ meso_id: 'meso-2027-01-04', semana: 1, routines: [{ id: 'r1', name: 'L', emoji: 'x', ex: [{ id: '0739', sets: 2, mode: 'reps', ...ex }] }] });
const codes = (S, ex) => P.avisos(S, 'week', week(ex)).map(a => a.code);

test('desvio do método é aviso, não erro, e não muda o modo', () => {
  const S = estado(), ex = { reps: 9, weight: 180, targetRir: 2 };
  assert.deepEqual(codes(S, ex), ['LOAD_UP_WITHOUT_TRIGGER']);
  assert.equal(P.validarPlano(S, 'week', week(ex), cat), null);
  assert.deepEqual(P.modoDe(S, { kind: 'week', plan: week(ex) }), { modo: 'auto' });
  assert.deepEqual(codes(S, { reps: '5-7', weight: 160 }), ['REPS_OUTSIDE_RANGE']);
  assert.deepEqual(codes(S, { reps: 9, weight: 160, progression: 'double' }), ['UNKNOWN_FIELD']);
  S.mesos[0].method = double({ require_rir: false });
  assert.deepEqual(codes(S, { reps: 9, weight: 160 }), ['TRIGGER_MET_NO_INCREASE']);
  delete S.mesos[0].method;
  assert.deepEqual(codes(S, { reps: 9, weight: 180 }), []);
});
test('limite do aluno é erro na semana e no patch, mesmo quando a carga vem da rotina atual', () => {
  const S = estado({ coachProfile: { v: 1, equipment: [], constraints: [{ id: 'limite-b', type: 'max_weight', label: 'Teto B', exercise_ids: ['0739'], weight: 150, unit: 'kg', since: '2026-09-27' }] } });
  assert.equal(P.validarPlano(S, 'week', week({ reps: 9, weight: 160 }), cat).code, 'CONSTRAINT_VIOLATION');
  assert.equal(P.validarPlano(S, 'week', week({ reps: 9, weight: 150 }), cat), null);
  assert.equal(P.validarPlano(S, 'routine_patch', { routine_id: 'r1', patch: { ex: { '0739': { reps: 10 } } } }, cat).code, 'CONSTRAINT_VIOLATION');
});
test('repRange sobrevive à normalização, à publicação sem o campo e sai com null', () => {
  const S = estado(), pub = ex => P.simular(S, { kind: 'week', plan: week(ex), created_at: '2027-01-04T00:00:00Z' }, cat);
  const alvo = { weight: 160, setTargets: [{ reps: 9, targetRir: 2 }, { reps: 9, targetRir: 2 }] };
  const caminhos = r => r.changes.map(c => c.path);
  assert.ok(!caminhos(pub(alvo)).some(p => p.endsWith('repRange')));
  assert.ok(caminhos(pub({ ...alvo, repRange: null })).some(p => p.endsWith('repRange')));
  assert.equal(P.validarPlano(S, 'week', week({ ...alvo, repRange: '12-8' }), cat).code, 'BAD_REP_RANGE');
});
test('mesociclo: método ausente avisa, perdido avisa, inválido é erro', () => {
  const S = estado(), meso = { id: 'meso-2027-02-08', name: 'N', start: '2027-02-08', weeks: [{ n: 1 }] };
  const av = m => P.avisos(S, 'mesocycle', { meso: m, activate: 'none' }).map(a => a.code);
  assert.deepEqual(av(meso), ['METHOD_MISSING']);
  assert.deepEqual(av({ ...meso, method: linear }), []);
  assert.deepEqual(av({ ...S.mesos[0], method: undefined }), ['MESO_OVERWRITE', 'METHOD_DROPPED']);
  assert.equal(validateMesoBody({ ...meso, method: { v: 2 } }).code, 'BAD_METHOD');
});
test('perfil do aluno: sempre com passkey e projetado para o hash', () => {
  const S = estado(), plan = { profile: eqLeg };
  assert.equal(P.validarPlano(S, 'athlete_profile', plan, cat), null);
  assert.equal(P.validarPlano(S, 'athlete_profile', {}, cat).code, 'BAD_PROFILE');
  assert.equal(P.modoDe(S, { kind: 'athlete_profile', plan }).motivo, 'KIND_NEEDS_PASSKEY');
  const antes = P.hashBase(S, 'athlete_profile', plan);
  const sim = P.simular(S, { kind: 'athlete_profile', plan, created_at: '2027-01-04T00:00:00Z' }, cat);
  assert.ok(sim.changes.length > 0);
  S.coachProfile = eqLeg;
  assert.notEqual(P.hashBase(S, 'athlete_profile', plan), antes);
});
