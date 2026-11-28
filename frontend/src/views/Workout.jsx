import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore, isValidRest } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { exOr, exName } from '../lib/exercises.js'
import { effectiveRoutines, lastEntryFor, bestWeightFor, buildSets, setsDoneActive, supersetUnits, unitOf, setLabel, modeOf, defaultConfig, isBw, isPerSide, sideReps, repStep, EFFORT, effortOf, fmtSec, targetSummary, targetEffortLabel, repsLabel } from '../lib/history.js'
import { dayModeOf } from '../lib/schedule.js'
import { resolveRoleClass, resolveRoleName } from '../lib/set-roles.js'
import { fmtNum, todayISO, exCount, DAYN } from '../lib/format.js'
import { beep, vibrate } from '../lib/sound.js'
import { t } from '../lib/i18n.js'
import { api } from '../lib/api.js'
import Media from '../components/Media.jsx'
import { startFlow, startDayFlow, exercisePicker, exConfigSheet, exerciseDetailSheet, topWeightSheet, finishWorkout, workoutCompleteSheet, confirmSheet, openNotes } from '../sheets.jsx'
import { notesOf, applyNote } from '../lib/notes.js'
import { NoteChip, NoteLines } from '../components/NoteList.jsx'
import Icon from '../components/Icon.jsx'
import { Button, Check, NumberField } from '../components/ui.jsx'
import { unitOfEntry } from '../lib/units.js'
import { glyphOf } from '../lib/glyphs.js'
import UnitChip from '../components/UnitChip.jsx'
import EffortSheet from '../components/EffortSheet.jsx'

/* ---------- start chooser (no active workout) ---------- */
function StartChooser() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const todayRs = effectiveRoutines(S, todayISO())
  const todayR = todayRs[0] || null
  const todayName = todayRs.map(r => r.name).join(' + ')
  const todayTotalEx = todayRs.reduce((n, r) => n + r.ex.length, 0)
  const todayOvr = S.dayPlan[todayISO()] !== undefined
  const todaySet = new Set(todayRs.map(r => r.id))
  const others = S.routines.filter(r => !todaySet.has(r.id))
  return <div className="narrow">
    <div className="hdr"><div><h1>{t('Start workout')}</h1><div className="sub">{t(DAYN[new Date().getDay()])} — {todayR ? t('today is {0}', todayName) : t('rest day, but no one’s stopping you')}</div></div></div>
    {todayR && <div className="card" style={{ borderColor: 'var(--acc)' }}>
      <h2 className="accent">{t("Today's plan")}{todayOvr ? ' · ' + t('rescheduled') : ''}</h2>
      <div className="row between" style={{ marginBottom: 12 }}>
        <div><div className="big">{todayName}</div><div className="muted small">{exCount(todayTotalEx)}</div></div>
        <span className="lrow-i" style={{ width: 38, height: 38, borderRadius: 'var(--r-sm)', fontSize: 22 }}><Icon name={glyphOf(todayR.emoji)} /></span>
      </div>
      <Button variant="primary" icon="play" onClick={() => startDayFlow(todayRs, dayModeOf(S, new Date().getDay()))}>{t('Start {0}', todayName)}</Button>
    </div>}
    {others.length > 0 && <><h4 className="sec">{t('Other routines')}</h4>
      <div className="list">{others.map(r => <div key={r.id} className="item" onClick={() => startFlow(r.id)}>
        <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
        <div className="grow"><div className="tt">{r.name}</div><div className="ss">{exCount(r.ex.length)}</div></div>
        <span className="tag acc">{t('Start')}</span></div>)}</div></>}
    <div style={{ height: 14 }} />
    <Button icon="shuffle" onClick={() => startFlow(null)}>{t('Freestyle workout (pick as you go)')}</Button>
    {!S.routines.length && <><div style={{ height: 10 }} /><Button variant="primary" onClick={() => nav('/plan')}>{t('Build a plan first')}</Button></>}
  </div>
}

/* ---------- elapsed clock (isolated so the workout tree doesn't re-render every second) ---------- */
function Elapsed({ start }) {
  const [t, setT] = useState('0:00')
  useEffect(() => {
    const tick = () => { const s = Math.floor((Date.now() - start) / 1000); setT(Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')) }
    tick(); const iv = setInterval(tick, 1000); return () => clearInterval(iv)
  }, [start])
  return <span>{t}</span>
}

/* ---------- one exercise block (reps: weight×reps · time: a held duration · cardio: duration+speed) ---------- */

// Rest-time chip (spec: timer de descanso por exercício). Shows the entry's own override,
// or the global default when none is set — the highlight colour marks an override. Tapping
// opens the preset sheet; choosing "Default" clears the override so the global applies again.
const REST_PRESETS = [60, 90, 120, 150, 180]
function RestChip({ entry, onChange }) {
  const S = useStore(s => s.S)
  const cfgRest = S.routines.find(r=>r.id===S.active?.routineId)?.ex.find(x=>x.id===entry.id)?.restSec
  const effective = entry.restSec ?? cfgRest ?? S.globalRestSec ?? 90
  const custom = entry.restSec!=null || cfgRest!=null
  const sec = effective
  const openSheet = useUI(s => s.openSheet)
  const open = () => {
    openSheet(close => (
      <>
        <h3>{t('Rest time')}</h3>
        <div className="sect-b">
          {REST_PRESETS.map(v => (
            <button key={v} className="lrow tap" onClick={() => { if(!isValidRest(v)) return; close(); onChange(v) }}>
              <span className="lrow-m"><span className="lrow-t">{fmtSec(v)}</span></span>
              {effective===v && <Icon name="check" className="lrow-k" />}
            </button>
          ))}
          <button className="lrow tap" onClick={() => { close(); onChange(null) }}>
            <span className="lrow-m">
              <span className="lrow-t">{t('Default')} ({fmtSec(S.globalRestSec ?? 90)})</span>
              <span className="lrow-s">{t('Use the routine rest setting')}</span>
            </span>
            {(entry.restSec==null && cfgRest==null) && <Icon name="check" className="lrow-k" />}
          </button>
        </div>
        <div style={{ height: 8 }} />
      </>
    ))
  }
  return (
    <button className={'tag tap nocap' + (custom ? ' acc' : '')} onClick={open}
      aria-label={t('Rest time')}>
      <Icon name="timer" />{fmtSec(sec)}
    </button>
  )
}

// spec_meta_de_hoje RF-5: a prescrição de hoje numa linha, como se lê na academia:
// "3 × 8–12 · 180 kg · RIR 2". Só em exercício de reps que está na rotina de origem (D8).
// Só aparece quando diz algo que as linhas de série não dizem: uma faixa de reps ou um RIR
// alvo. Sem isso ("3 séries de 10") ele repetiria as linhas, então fica de fora.
function TargetCard({ entry, exUnit, effKind, inRoutine, compact, customSetRoles }) {
  const sum = inRoutine ? targetSummary(entry, exUnit, effKind, customSetRoles) : null
  if (!sum) return null
  const sep = <i aria-hidden="true">·</i>
  return <div className={'tgcard' + (compact ? ' compact' : '')} aria-label={t("Today's target")}>
    <span className="tgcard-ic"><Icon name="target" /></span>
    <div className="tgcard-tx">
      {!compact && <small>{t("Today's target")}</small>}
      <b>
        {sum.parts.map((p, i) => <span key={i}>{i > 0 && sep}{p}</span>)}
        {sum.eff && <>{sum.parts.length > 0 && sep}<em>{sum.eff}</em></>}
      </b>
    </div>
  </div>
}

function ExerciseBlock({ entryIdx, compact, onToggle, onField, onSetRole, onNote, onAddSet, onRemoveSet, onStartTimed }) {
  const S = useStore(s => s.S)
  const working = useUI(s => s.work)
  const entry = S.active.entries[entryIdx]
  const ex = exOr(entry.id)
  const mode = modeOf({ ...(entry.target || {}), id: entry.id })
  const cardio = mode === 'cardio'
  const timed = mode === 'time'
  const last = lastEntryFor(S, entry.id)
  // What the progression policy decided for this session, and why (issue #17). Computed when
  // the session was built so the reason matches the numbers already in the rows.
  // A bodyweight set has no weight to type, so the column is not there (issue #32) — one
  // stepper instead of two, which is the whole point of the flag. Adding a belt weight in the
  // config brings it back, now labelled as the addition it is.
  const cfg = { ...(entry.target || {}), id: entry.id }
  // `exUnit`, e não `wUnit`: `wUnit` é o nome do campo POR SÉRIE do modelo. E `unit` já é o
  // array de superset logo abaixo (`unitOf(units, cur)`), então a unidade precisa de outro nome.
  const exUnit = unitOfEntry(entry, S)         // BACKLOG-01
  const bw = !cardio && isBw(cfg)
  const added = bw && entry.sets.some(s => s.w > 0)
  const loadCol = { f: 'w', step: 2.5, dec: true, hd: bw ? t('Added ({0})', exUnit) : t('Weight ({0})', exUnit) }
  // The reps column is the total in every mode, unilateral included — the stepper walks in
  // twos there so the number you land on is one you can actually split evenly.
  const repCol = { f: 'r', step: repStep(cfg), dec: false, hd: t('Reps') }
  const col1 = cardio ? { f: 'min', step: 1, dec: false, hd: t('Duration (min)') }
    : timed ? { f: 'sec', step: 5, dec: false, hd: t('Seconds') }
      : (bw && !added) ? repCol : loadCol
  const col2 = cardio ? { f: 'speed', step: 0.5, dec: true, hd: t('Speed (km/h)') }
    : timed ? ((bw && !added) ? null : loadCol)
      : (bw && !added) ? null : repCol
  // Effort (RIR or RPE, whichever the profile logs) only makes sense for weighted rep sets,
  // not cardio/timed holds, and is opt-in since it adds a third stepper to every row. `opt`
  // because an unlogged effort is not the same as 0 — RIR 0 says the set went to failure.
  const kind = effortOf(S)
  const eff = EFFORT[kind]
  const col3 = mode === 'reps' && eff ? { ...eff, eff: kind, dec: true, opt: true, hd: t(eff.hd) } : null
  // The set row keeps the stepper's box but has no −/+ (spec_nota_por_serie): every value is
  // typed — the field selects itself and scrolls into view.
  const rowCls = (col3 ? ' eff3' : '') + (last ? ' pv' : '')
  // A série de mesmo número no último treino. O esforço vem do próprio rótulo, "12×8 (RIR 0)",
  // e desce para a segunda linha porque a coluna é estreita.
  const prevCell = i => {
    const p = last.sets[i]
    if (!p) return <div className="prev">—</div>
    const [main, extra] = setLabel(entry.id, p, last.target, S).split(' (')
    return <div className="prev">{main}{extra && <i>{extra.replace(/\)$/, '')}</i>}</div>
  }
  const customRoles = S.customSetRoles || []
  const effRoleAt = i => entry.sets[i]?.role ?? entry.target?.setTargets?.[i]?.role ?? 'work'
  const isPrepAt = i => resolveRoleClass(effRoleAt(i), customRoles) === 'prep'
  const hasMixedRoles = !cardio && !timed && (entry.sets.some(s => s.role && s.role !== 'work') || Boolean(entry.target?.setTargets?.length))
  const bandMetaAt = i => {
    const st = entry.target?.setTargets?.[i]
    if (!st) return null
    const parts = []
    if (st.weight > 0) parts.push(`${bw ? '+' : ''}${fmtNum(st.weight)} ${exUnit}`)
    const rl = repsLabel({ reps: st.reps ?? entry.target?.reps })
    if (rl) parts.push(`× ${rl}`)
    const ef = targetEffortLabel(st.targetRir, kind)
    if (ef) parts.push(ef)
    return parts.length ? parts.join(' ').replace(' × ', ' × ') : null
  }
  const bandSigAt = i => `${effRoleAt(i)}|${bandMetaAt(i) || ''}`
  const showBandAt = i => hasMixedRoles && (i === 0 || bandSigAt(i) !== bandSigAt(i - 1))
  const pickRoleFor = i => rolePickerSheet(effRoleAt(i), customRoles, r => onSetRole(i, r))

  const openEffort = (s, i, col) => useUI.getState().openSheet(close => <EffortSheet kind={col.eff} value={s[col.f]}
    start={entry.sets[i - 1]?.[col.f]} onSave={v => onField(i, col.f, v)} close={close} />)
  const cell = (s, i, col, cls) => col.eff ? (
    isPrepAt(i)
      ? <div className={'stp effcell prep-off ' + cls} aria-disabled="true">—</div>
      : <button className={'stp effcell ' + cls + (s[col.f] == null ? ' empty' : '')} onClick={() => openEffort(s, i, col)}>
          {s[col.f] == null ? col.hd : fmtNum(s[col.f])}
        </button>
  ) : (
    <div className={'stp ' + cls}>
      <span className="val"><NumberField decimal={col.dec} nullable={col.opt} value={s[col.f] ?? ''} scrollOnFocus
        aria-label={col.hd} onChange={v => onField(i, col.f, v)} /></span>
    </div>
  )
  // Notes belong to the exercise (spec_tipos_de_nota): pinned to the exercise, pinned to this
  // exercise in the routine the workout came from, and this workout's own.
  const routineId = S.active.routineId || null
  const notes = notesOf(S, { exId: entry.id, routineId, entry })
  const openNote = type => openNotes({ exId: entry.id, exName: exName(ex), routineId, entryNote: entry.note,
    saveWorkout: onNote, initialType: type })
  return <>
    <Media ex={ex} key={entry.id} compact={compact} minimizable />
    <div className="row between" style={{ marginBottom: 6 }}>
      <div className="capitalize" style={{ fontSize: compact ? 17 : 20, fontWeight: 600, letterSpacing: '-.02em', lineHeight: 1.2 }}>{exName(ex)}</div>
      <button className="iconbtn" aria-label={t('Details')} onClick={() => exerciseDetailSheet(ex, {
        // spec_meta_de_hoje D10: o "Melhor" saiu dos chips e mora aqui, com a mesma conta de
        // antes (série mais pesada ou peso de trabalho confirmado) e a unidade desta sessão.
        best: cardio ? 0 : Math.max(bestWeightFor(S, entry.id), (S.exWeights[entry.id] || {}).w || 0),
        unit: exUnit,
      })}><Icon name="info" /></button>
    </div>
    <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
      {cardio && <span className="tag acc"><Icon name="figureRun" />{t('Cardio')}</span>}
      {/* You log the total; this is the split, so the set in front of you is unambiguous
          without the rep count having to mean two different things (issue #31). */}
      {!cardio && !timed && isPerSide(cfg) && <span className="tag acc nocap"><Icon name="shuffle" />{t('{0} per side', fmtNum(sideReps(entry.sets.find(s => !s.done)?.r ?? entry.sets[0]?.r)))}</span>}
      {(ex.tg || ex.bp) && <span className="tag">{t(ex.tg || ex.bp)}</span>}
      {ex.eq && <span className="tag">{t(ex.eq)}</span>}
      <UnitChip value={entry.target?.unit ?? null} base={S.unit} onChange={v => {
        // Mesma semântica do RestChip: a descoberta "essa máquina é em libras" vale para a
        // próxima vez também, então grava na sessão e na rotina DE ORIGEM da sessão
        // (`S.active.routineId`) — não em todas as rotinas que usam o exercício. É o que
        // resolve o caso de `0585` estar em Legs 1 e Legs 2 com unidades diferentes: quem
        // manda é a rotina que você está treinando.
        const routineId = useStore.getState().S.active?.routineId
        const routineName = useStore.getState().S.routines.find(r => r.id === routineId)?.name || ''
        useStore.getState().update(s => {
          const e = s.active.entries[entryIdx]
          // Revalida a identidade: o sheet de unidade fica aberto enquanto a sessão pode
          // avançar de exercício, e escrever pelo índice sem conferir acertaria o vizinho.
          // `e.target` pode ser null numa sessão restaurada de versão anterior — `exUnit` lê
          // com `?.` justamente por isso, e aqui a guarda impede a escrita de quebrar.
          if (!e || e.id !== entry.id || !e.target) return
          if (v == null) delete e.target.unit; else e.target.unit = v
          if (routineId) {
            const cfg2 = s.routines.find(r => r.id === routineId)?.ex.find(x => x.id === entry.id)
            if (cfg2) { if (v == null) delete cfg2.unit; else cfg2.unit = v }
          }
        })
        // Treino avulso não tem nome de rotina: a mensagem não pode sair "Unit saved for  — lb".
        useUI.getState().toast(v == null
          ? t('Unit reset to the profile default')
          : routineName
            ? t('Unit saved for {0} — {1}', routineName, v)
            : t('Unit saved for this session — {0}', v))
      }} />
      {!cardio && !timed && <button className="tag tap nocap" onClick={() => pickRoleFor(0)}><Icon name="tag" />{t('Roles')}</button>}
      <NoteChip onClick={() => openNote()} />
      <RestChip entry={entry} onChange={v=>{
  if(v!=null && !isValidRest(v)){
    useUI.getState().toast(t('Rest must be between 30 and 300s')); return
  }
  const routineId = useStore.getState().S.active?.routineId
  const routineName = useStore.getState().S.routines.find(r=>r.id===routineId)?.name || ''
  useStore.getState().update(s=>{
    const e = s.active.entries[entryIdx]
    if(v==null) delete e.restSec; else e.restSec=v
    if(routineId){
      const cfg = s.routines.find(r=>r.id===routineId)?.ex.find(x=>x.id===entry.id)
      if(cfg){
        if(v==null) delete cfg.restSec; else cfg.restSec=v
      }
    }
  })
  const now=Date.now()
  if(!window.__restToastAt || now - window.__restToastAt > 900){
    window.__restToastAt=now
    if(v==null) useUI.getState().toast(t('Rest reset to default'))
    else useUI.getState().toast(t('Rest saved for {0} — {1}s', routineName, v))
  }
}} />
    </div>
    <NoteLines notes={notes} onOpen={openNote} />
    <TargetCard entry={entry} exUnit={exUnit} effKind={kind} compact={compact}
      inRoutine={!!routineId && !entry.adhoc} customSetRoles={customRoles} />
    <div className="card" style={{ marginTop: 10, marginBottom: 0 }}>
      {/* the header carries the same eff3 sizing as the rows, or the labels drift off their columns */}
      <div className={'sethead' + rowCls}><span className="n-sp" />{last && <span className="p-sp">{t('Previous')}</span>}<span className="w-sp">{col1.hd}</span>{col2 && <span className="r-sp">{col2.hd}</span>}{col3 && <span className="eff-sp">{col3.hd}</span>}{timed && <span className="ck-sp" />}<span className="ck-sp" /></div>
      {entry.sets.map((s, i) => {
        const role = effRoleAt(i)
        const cls = resolveRoleClass(role, customRoles)
        const meta = bandMetaAt(i)
        return <div key={i}>
          {showBandAt(i) && <div className="setband">
            <button type="button" className={'sb-pill tap ' + (cls === 'prep' ? 'sb-prep' : cls === 'intensified' ? 'sb-int' : 'sb-std')}
              onClick={() => pickRoleFor(i)}>
              {resolveRoleName(role, customRoles, t)} <Icon name="chevronDown" style={{ width: 10, height: 10 }} />
            </button>
            {meta && <span className="sb-meta">{t('meta')}: {meta}</span>}
          </div>}
          <div className={'setrow' + (s.done ? ' done' : '') + rowCls}>
            <button type="button" className="n tap-role" aria-label={t('Set role')} onClick={() => !cardio && !timed && pickRoleFor(i)}>{i + 1}</button>
        {last && prevCell(i)}
        {cell(s, i, col1, 'w')}
        {col2 && cell(s, i, col2, 'r')}
        {col3 && cell(s, i, col3, 'eff')}
        {/* A timed set is started, not typed: the timer counts the hold down and checks the
            set off itself. The checkbox stays for anyone who timed it on their own watch. */}
        {timed && <button className="setgo" aria-label={t('Start set')} disabled={s.done || !!working}
          onClick={() => onStartTimed(i)}><Icon name="play" /></button>}
        <Check checked={s.done} onChange={() => onToggle(i)} />
      </div></div>
      })}
      <div style={{ height: 8 }} />
      <div className="row">
        <Button size="sm" icon="minus" disabled={entry.sets.length <= 1} onClick={onRemoveSet}>{t('Remove set')}</Button>
        <Button size="sm" icon="plus" onClick={onAddSet}>{t('Add set')}</Button>
      </div>
    </div>
  </>
}

/* ---------- active workout ---------- */
function ActiveWorkout() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const { startRest, stopRest } = useUI()
  const A = S.active
  const units = supersetUnits(A.entries)
  const cur = Math.min(A.cur, Math.max(0, A.entries.length - 1))
  const unit = A.entries.length ? unitOf(units, cur) : []
  const unitIdx = units.findIndex(u => u === unit)
  const isSuperset = unit.length > 1

  const total = A.entries.reduce((n, e) => n + e.sets.length, 0)
  const done = setsDoneActive(A)

  const mutEntry = (idx, fn) => update(s => { fn(s.active.entries[idx]) }, true)
  // Same clearing semantics as setField: an absent key instead of null, so the session
  // only carries what was actually chosen (spec §3.1).
  const mutEntryFromBlock = mutEntry
  // Clearing an optional field drops the key rather than storing null, so a set only carries
  // what was actually logged — in the session, in history and in a backup.
  const setField = (idx, i, field, v) => mutEntry(idx, e => {
    if (v == null) delete e.sets[i][field]; else e.sets[i][field] = v
  })
  const setRole = (idx, i, role) => mutEntry(idx, e => {
    e.setsTagged = true
    const prescribedRole = e.target?.setTargets?.[i]?.role ?? 'work'
    if (role === 'work' && prescribedRole === 'work') delete e.sets[i].role
    else e.sets[i].role = role
  })
  // The workout note goes the same path as setField; applyNote trims, caps at NOTE_MAX and drops
  // the key when empty.
  const setNote = (idx, text) => mutEntry(idx, e => { applyNote(null, { entry: e }, 'workout', text) })
  const modeAt = idx => modeOf({ ...(A.entries[idx].target || {}), id: A.entries[idx].id })
  const addSet = idx => mutEntry(idx, e => {
    const l = e.sets[e.sets.length - 1]
    const m = modeOf({ ...(e.target || {}), id: e.id })
    if (m === 'cardio') e.sets.push({ min: l ? l.min : (e.target.min || 20), speed: l ? l.speed : (e.target.speed || 8), done: false })
    else if (m === 'time') e.sets.push({ sec: l ? l.sec : (e.target.sec || 45), w: l ? (l.w || 0) : (e.target.weight || 0), done: false })
    else e.sets.push({ w: l ? l.w : 0, r: l ? l.r : (e.target.reps || 10), done: false, ...(l?.role ? { role: l.role } : {}) })
  })
  const removeSet = idx => mutEntry(idx, e => { if (e.sets.length > 1) e.sets.pop() })

  // Trocar um exercicio vale SO para esta sessao: a entrada da sessao e reescrita no lugar,
  // e a rotina de origem (`S.routines`) nao e tocada — na proxima vez o treino volta com o
  // exercicio original. A entrada nova mantem a posicao e o grupo de superset (`sg`) da
  // antiga; do alvo leva so o formato (series, reps, segundos...) e so quando o tipo de serie
  // e o mesmo. O peso nao vem junto: e outro exercicio, entao a prescricao parte do
  // historico dele, como se ele estivesse na rotina.
  const swapEntry = idx => {
    const old = A.entries[idx]
    if (!old) return
    const oldId = old.id
    const doSwap = () => {
      const h = exercisePicker(ex => {
        h.close()
        update(s => {
          const e = s.active?.entries[idx]
          // A sessao pode ter mudado com o picker aberto: so troca se ainda for a mesma entrada.
          if (!e || e.id !== oldId) return
          const newMode = modeOf({ id: ex.id })
          const sameKind = modeOf({ ...(e.target || {}), id: e.id }) === newMode
          const keep = sameKind ? ['mode', 'sets', 'reps', 'sec', 'min', 'speed', 'targetRir'] : []
          const carried = Object.fromEntries(keep.filter(k => (e.target || {})[k] != null).map(k => [k, e.target[k]]))
          const def = defaultConfig(ex.id)
          const target = { ...def, sets: e.sets.length, ...carried }
          if (sameKind) {
            target.weight = 0
            if (newMode === 'reps' && Array.isArray(e.target?.setTargets)) {
              target.setTargets = e.target.setTargets.map(st => ({ ...st, weight: 0 }))
              target.sets = target.setTargets.length
            }
          }
          const full = { ...target, id: ex.id }
          const next = { id: ex.id, target, setsTagged: true, sets: buildSets(s, full) }
          if (e.sg) next.sg = e.sg
          // Um avulso trocado continua avulso: não ganha o card "Meta de hoje" (spec_meta_de_hoje D8).
          if (e.adhoc) next.adhoc = true
          s.active.entries[idx] = next
        })
        useUI.getState().toast(t('Exercise swapped for this session only'))
      }, A.entries.filter((_, j) => j !== idx).map(e => e.id), t('Swap exercise'))
    }
    // Series ja marcadas deste exercicio somem com a troca — pergunta antes.
    if (old.sets.some(x => x.done) || old.note) confirmSheet({
      title: t('Swap exercise?'), message: t('The sets and notes you logged for this exercise will be discarded.'),
      confirmText: t('Swap exercise'), danger: true, onConfirm: doSwap
    })
    else doSwap()
  }
  // Num superset a linha de baixo nao sabe qual dos exercicios trocar: pergunta.
  const swapCurrent = () => {
    if (unit.length <= 1) return swapEntry(cur)
    useUI.getState().openSheet(close => <>
      <h3>{t('Swap which exercise?')}</h3>
      <div className="list">
        {unit.map(i => <div key={i} className="item" onClick={() => { close(); swapEntry(i) }}>
          <div className="grow"><div className="tt capitalize">{exName(exOr(A.entries[i].id))}</div></div><Icon name="shuffle" className="chev" />
        </div>)}
      </div>
    </>)
  }

  // A timed set is held, not typed. The work timer records what was actually held — an early
  // finish logs 0:38 of a 0:45 target rather than crediting the full prescription — and then
  // checks the set off through the normal path, so rest, supersets and the finish prompt all
  // behave exactly as they do for a reps set.
  const startTimed = (idx, i) => {
    const e = A.entries[idx]
    useUI.getState().startWork(e.sets[i].sec || 45, exName(exOr(e.id)), elapsed => {
      mutEntry(idx, en => { en.sets[i].sec = elapsed })
      if (!useStore.getState().S.active.entries[idx].sets[i].done) toggle(idx, i)
    })
  }

  const toggle = (idx, i) => {
    const m = modeAt(idx)
    const cardioEntry = m === 'cardio'
    const isLastUnit = unitIdx >= units.length - 1
    let askTop = false, exJustDone = false, workoutDone = false
    const shouldAskTop = !!S.confirmTopWeight
    update(s => {
      const e = s.active.entries[idx]
      e.sets[i].done = !e.sets[i].done
      if (e.sets[i].done) {
        beep(S.sound, 1040, 0.12); vibrate(30)
        const isLastExInUnit = idx === unit[unit.length - 1]
        const unitDone = unit.every(ui => (ui === idx ? e : s.active.entries[ui]).sets.every(x => x.done))
        const cfgRest2 = useStore.getState().S.routines.find(r=>r.id===useStore.getState().S.active?.routineId)?.ex.find(x=>x.id===e.id)?.restSec
        const secToStart = e.restSec ?? cfgRest2 ?? useStore.getState().S.globalRestSec ?? 90
        if (isLastExInUnit && !unitDone) startRest(secToStart)
        else if (unitDone) stopRest()
        if (unitDone && isLastUnit) workoutDone = true      // last exercise's last set → done
        // Only loaded reps training has a "working weight" worth confirming — a bodyweight
        // plank has nothing to put in that slider, and neither does a set of push-ups
        // (issue #32: the fewest taps that still record what happened).
        const loaded = m === 'reps' && !(isBw({ ...(e.target || {}), id: e.id }) && !e.sets.some(x => x.w > 0))
        if (e.sets.every(x => x.done)) {
          exJustDone = true
          if (loaded && !e.asked) {
            e.asked = true
            if (shouldAskTop) {
              askTop = true
            } else {
              // B: auto-save silencioso sem modal — o maior peso do dia vira default da próxima vez
              const maxSet = Math.max(0, ...e.sets.filter(x => x.done && resolveRoleClass(x.role, s.customSetRoles) !== 'prep').map(x => x.w || 0))
              if (maxSet > 0) {
                // `src` diz de qual treino veio o melhor peso: sem ele, uma edicao posterior nao
                // consegue saber se o valor guardado veio do treino que esta sendo corrigido.
                const cur = s.exWeights[e.id]
                if (!cur || maxSet > cur.w) s.exWeights[e.id] = { w: maxSet, d: todayISO(), src: s.active.id }
              }
            }
          }
        }
      }
    })
    // reps: topWeight first (it chains into the finish/continue prompt on the last unit).
    // cardio/timed or already-confirmed: go straight to the prompt.
    if (askTop) topWeightSheet(idx)
    else if (workoutDone) workoutCompleteSheet()
    else if (exJustDone && cardioEntry) useUI.getState().toast(t('Cardio logged'))
    else if (exJustDone && m === 'time') useUI.getState().toast(t('Hold logged'))
  }

  // Live-presence heartbeat so the admin dashboard can show who's training now. Signed-in only —
  // guests have no server session. Reads fresh state each tick so progress stays current.
  useEffect(() => {
    if (!useStore.getState().user) return
    let stopped = false
    const ping = active => {
      const A2 = useStore.getState().S.active
      if (!A2) return
      const u = supersetUnits(A2.entries)
      const c = Math.min(A2.cur, Math.max(0, A2.entries.length - 1))
      const ui = u.findIndex(x => x.includes(c))
      const tot = A2.entries.reduce((n, e) => n + e.sets.length, 0)
      api('/api/activity', { method: 'POST', body: JSON.stringify({
        active, name: A2.name, exIdx: ui + 1, exTotal: u.length,
        setsDone: setsDoneActive(A2), setsTotal: tot, startedAt: A2.start, routineId: A2.routineId ?? null
      }) }).catch(() => {})
    }
    ping(true)
    const iv = setInterval(() => { if (!stopped) ping(true) }, 20000)
    return () => {
      stopped = true; clearInterval(iv)
      // best-effort "left" signal: sendBeacon survives a tab close, fetch covers in-app nav
      try { navigator.sendBeacon?.('/api/activity', new Blob([JSON.stringify({ active: false })], { type: 'application/json' })) } catch { /* */ }
      api('/api/activity', { method: 'POST', body: JSON.stringify({ active: false }) }).catch(() => {})
    }
  }, [])

  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" aria-label={t('Discard')} onClick={() => confirmSheet({ title: t('Discard workout?'), message: t('The sets you logged in this session will be lost.'), confirmText: t('Discard'), danger: true, onConfirm: () => { update(s => { s.active = null }); stopRest(); nav('/home') } })}><Icon name="xmark" /></button>
      <div style={{ textAlign: 'center' }}><div style={{ fontWeight: 600 }}>{A.name}</div><div className="sub"><Elapsed start={A.start} /> · {t('{0} sets', done + '/' + total)}</div></div>
      <button className="iconbtn" style={{ color: 'var(--acc)' }} aria-label={t('Finish')} onClick={finishWorkout}><Icon name="check" /></button>
    </div>
    <div className="wprog"><i style={{ width: (total ? done / total * 100 : 0) + '%' }} /></div>

    {A.entries.length ? <>
      <div className="muted small" style={{ marginBottom: 6 }}>{isSuperset ? t('Superset {0} / {1}', unitIdx + 1, units.length) : t('Exercise {0} / {1}', unitIdx + 1, units.length)}</div>
      {isSuperset ? (
        <div className="ss-card">
          <div className="ss-hd"><Icon name="link" />{t('Superset · do these back-to-back, rest after both')}</div>
          {unit.map((idx, k) => <div key={idx} className="ss-ex">
            {k > 0 && <div className="ss-amp">+</div>}
            <ExerciseBlock entryIdx={idx} compact
              onToggle={i => toggle(idx, i)} onField={(i, f, v) => setField(idx, i, f, v)} onSetRole={(i, r) => setRole(idx, i, r)} onNote={text => setNote(idx, text)} onAddSet={() => addSet(idx)} onRemoveSet={() => removeSet(idx)} onStartTimed={i => startTimed(idx, i)} />
          </div>)}
        </div>
      ) : (
        <ExerciseBlock entryIdx={cur} onToggle={i => toggle(cur, i)} onField={(i, f, v) => setField(cur, i, f, v)} onSetRole={(i, r) => setRole(cur, i, r)} onNote={text => setNote(cur, text)} onAddSet={() => addSet(cur)} onRemoveSet={() => removeSet(cur)} onStartTimed={i => startTimed(cur, i)} />
      )}
    </> : <div className="empty"><div className="ico"><Icon name="shuffle" /></div>{t('Freestyle workout — add your first exercise.')}</div>}

    <div style={{ height: 12 }} />
    <div className="row wnav">
      <Button icon="chevronLeft" disabled={unitIdx <= 0} onClick={() => update(s => { s.active.cur = units[unitIdx - 1][0] })}>{t('Prev')}</Button>
      <Button onClick={() => {
        const h = exercisePicker(ex => exConfigSheet(ex, null, cfg => {
          h.close()
          update(s => {
            const full = { ...cfg, id: ex.id }
            s.active.entries.push({ id: ex.id, adhoc: true, target: { ...cfg }, setsTagged: true, sets: buildSets(s, full) })
            s.active.cur = s.active.entries.length - 1
          })
        }, null, S.routines.find(r => r.id === A.routineId), { routineEdit: true, saveLabel: t('Add exercise') }), S.active.entries.map(e => e.id))
      }} icon="plus" className="mid">{t('Add exercise')}</Button>
      {A.entries.length > 0 && <Button onClick={swapCurrent} icon="shuffle" className="mid">{t('Swap exercise')}</Button>}
      <Button trailingIcon="chevronRight" disabled={unitIdx < 0 || unitIdx >= units.length - 1} onClick={() => update(s => { s.active.cur = units[unitIdx + 1][0] })}>{t('Next')}</Button>
    </div>
    <div style={{ height: 10 }} />
    {(() => {
      const exDone = A.entries.filter(e => e.sets.length && e.sets.every(s => s.done)).length
      const allDone = A.entries.length > 0 && exDone === A.entries.length
      return allDone && <button className="btn primary" onClick={finishWorkout}>{t('Finish workout')}</button>
    })()}
    <div style={{ height: 40 }} />
  </div>
}

export default function Workout() {
  const active = useStore(s => s.S.active)
  return active ? <ActiveWorkout /> : <StartChooser />
}
