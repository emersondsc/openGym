import { useEffect, useRef, useState } from 'react'
import { useStore, isValidRest } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { EXDB, EXIDX, BODYPARTS, isCardio, isBodyweightEq, allExercises, equipmentOf, exName, matchesExercise, compareExNames, normText } from './lib/exercises.js'
import { fmtDate, fmtNum, fmtVol, fmtDur, durPart, todayISO, isoOf, uid, exCount, DAYN, MONTHS_LONG, ACCENTS, SKINS } from './lib/format.js'
import { lastEntryFor, bestWeightFor, buildSets, effectiveRoutineId, workoutVolume, setsDone, setsDoneActive, lastBW, supersetUnits, unitOf, setLabel, defaultConfig, cleanupSg, modeOf, effortOf, isBw, isPerSide, sideReps, parseTargetRir, normTargetRir, repsRange, repsLabel, migrateLegacyRepRange, targetSummary } from './lib/history.js'
import { NATIVE_SET_ROLES, ROLE_NAME_KEY, BASE_CLASS_OF_NATIVE, resolveRoleClass, resolveRoleName, goalSignature, normSetTargetsEntry, isValidSetReps, normSetReps } from './lib/set-roles.js'
import { beep, vibrate } from './lib/sound.js'
import { t, instrFor, instrTranslated, getLang } from './lib/i18n.js'
import { nav } from './lib/nav.js'
import { starterRoutines } from './lib/starter.js'
import Media, { Thumb } from './components/Media.jsx'
import Stepper from './components/Stepper.jsx'
import Icon from './components/Icon.jsx'
import { Button, NumberField, Slider, Switch, Segmented, SelectRow, Row, TextField, TextArea } from './components/ui.jsx'
import { glyphOf, GLYPH_GROUPS, DEFAULT_GLYPH } from './lib/glyphs.js'
import BodyMap from './components/BodyMap.jsx'
import StylePreview from './components/StylePreview.jsx'
import { loadOfWorkouts } from './lib/muscles.js'
import { dayIdsOf, encodeDayIds, dayModeOf, rotationItemsOf, advanceRotationOnFinish } from './lib/schedule.js'
import { removeWorkout } from './lib/workout-edit.js'
import { runsOn, runDays } from './lib/activities.js'
import RunRow from './components/RunRow.jsx'
import { NOTE_MAX, NOTE_TYPES, noteLength, notesOf, applyNote, routineExOf, withoutNote } from './lib/notes.js'
import { NOTE_META, NOTE_ORDER, NoteLines } from './components/NoteList.jsx'
import { parseImport, mergeImport } from './lib/import-csv.js'
import { buildPlanBundle, buildRoutineBundle, parsePlan, mergePlan, printPlan } from './lib/plan-share.js'
import { estimate1RM, best1RM, is1RMRecord, REP_CAP } from './lib/onerm.js'
import { MOBILE, shareExport } from './lib/mobile.js'
import { unitOfCfg, unitOfEntry, normUnit } from './lib/units.js'
import UnitChip from './components/UnitChip.jsx'
import {
  normalizeMeso, activateMesoState, removeMesoState, mesoState, todayInMeso, extrasOf, shiftWeeks, buildWeeks,
  addDays, LIMITS, mesoBytes, pickMeso, uniqueMesoId
} from './lib/meso.js'
import {
  parseMesoFile, noteText, mesoToJSON, mesoToCSV, mesoFileName, MAX_FILE_BYTES, MESO_ACCEPT
} from './lib/meso-file.js'

const S = () => useStore.getState().S
const update = (...a) => useStore.getState().update(...a)
const ui = () => useUI.getState()
const toast = m => ui().toast(m)
const snd = () => S().sound

// A unidade de um exercício numa tela centrada NO exercício (BACKLOG-01): vem do template da
// rotina que o usa — a mesma fonte que `Stats` e o editor usam — e só cai para a última
// sessão (e daí para o perfil) quando o exercício não está em rotina nenhuma. Um helper só,
// usado por `ExerciseDetail` e `OneRM`: repetir a busca em cada tela é como as três versões
// divergem. Na tela de fim de treino a fonte é outra (a própria entrada da sessão), porque um
// exercício adicionado no meio do treino não está em rotina nenhuma — ver `FinishSummary`.
const exUnitOf = (st, exId) => {
  const cfg = (st.routines || []).flatMap(r => r.ex || []).find(x => x.id === exId)
  return cfg ? unitOfCfg(cfg, st) : unitOfEntry(lastEntryFor(st, exId) || {}, st)
}

/* ============================ custom confirm dialog ============================ */
function ConfirmDialog({ title, message, confirmText, cancelText, danger, onConfirm, close }) {
  return <div style={{ textAlign: 'center', padding: '4px 0' }}>
    {title && <h3 style={{ marginBottom: 8 }}>{title}</h3>}
    <div className="muted" style={{ marginBottom: 18, lineHeight: 1.5 }}>{message}</div>
    <button className={'btn ' + (danger ? 'danger' : 'primary')} onClick={() => { close(); onConfirm && onConfirm() }}>{confirmText || t('Confirm')}</button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>{cancelText || t('Cancel')}</Button>
  </div>
}
// Themed replacement for window.confirm — callback-based (no blocking).
export function confirmSheet(opts) {
  ui().openSheet(close => <ConfirmDialog {...opts} close={close} />, { kind: 'center' })
}

/* ============================ notes (spec_tipos_de_nota) ============================ */
// One sheet for the three note types. Each type keeps its own text while the sheet is open, and
// switching shows that type's text — except when you typed in one type and the target is still
// empty: the text goes with you ("write first, pick the type after"). Save writes only the type
// on screen; closing any other way discards every draft.
function NoteDialog({ exName, notes, types, initialType, disabled, routineName, onSave, close }) {
  const saved = k => notes[k] || ''
  const [type, setType] = useState(initialType && types.includes(initialType) && !disabled[initialType] ? initialType : types.find(k => !disabled[k]))
  const [drafts, setDrafts] = useState(() => Object.fromEntries(types.map(k => [k, saved(k)])))
  const text = drafts[type] ?? ''
  const len = noteLength(text)
  const single = types.length === 1
  const pick = k => {
    if (k === type || disabled[k]) return
    const dirty = drafts[type] !== saved(type)
    if (dirty && !saved(k) && !drafts[k]) setDrafts(d => ({ ...d, [k]: d[type], [type]: saved(type) }))
    setType(k)
  }
  return <>
    <h3 style={{ marginBottom: 4 }}>{single ? t(NOTE_META[type].name) : t('Note')}</h3>
    {exName && <div className="small dim capitalize" style={{ marginBottom: 12 }}>{exName}</div>}
    {!single && <div className="sect-b notetypes" role="radiogroup" aria-label={t('Note type')} style={{ marginBottom: 12 }}>
      {NOTE_ORDER.filter(k => types.includes(k)).map(k => (
        <button key={k} role="radio" aria-checked={k === type} disabled={!!disabled[k]}
          className={'lrow tap' + (disabled[k] ? ' off' : '')} onClick={() => pick(k)}>
          <span className="lrow-i flat"><Icon name={NOTE_META[k].icon} /></span>
          <span className="lrow-m"><span className="lrow-t">{t(NOTE_META[k].name)}</span>
            <span className="lrow-s">{disabled[k] || (k === 'routine' ? t('Shows every time you log this exercise in {0}.', routineName) : t(NOTE_META[k].desc))}</span></span>
          {k === type && <Icon name="check" className="lrow-k" />}
        </button>
      ))}
    </div>}
    <label htmlFor="ex-note" className="sr-only">{t('Note text')}</label>
    <TextArea id="ex-note" data-nodrag rows={6} autoFocus maxLength={NOTE_MAX} value={text}
      onChange={e => { const v = e.target.value; setDrafts(d => ({ ...d, [type]: v })) }} />
    <div className="row between small dim" style={{ margin: '8px 2px 14px', gap: 12 }}>
      <span>{t('The chat coach reads this note.')}</span>
      <span style={{ fontVariantNumeric: 'tabular-nums', flex: 'none' }}>{len} / {NOTE_MAX}</span>
    </div>
    <Button variant="primary" onClick={() => { close(); onSave(type, text) }}>{t('Save')}</Button>
    <div style={{ height: 8 }} />
    {saved(type) && <><Button variant="danger" onClick={() => { close(); onSave(type, '') }}>{t('Delete note')}</Button>
      <div style={{ height: 8 }} /></>}
    <Button variant="ghost" className="dim" onClick={close}>{t('Cancel')}</Button>
  </>
}

/**
 * Opens the note sheet for one exercise. Pinned notes (exercise, routine) are written to the state
 * right away, like rest and unit; the workout note goes through `saveWorkout`, because the active
 * workout and a finished workout being edited live in different places.
 *  - routineId: the routine the workout came from (null for a freestyle workout)
 *  - entryNote: the current workout note; omit `saveWorkout` to leave that type out
 */
export function openNotes({ exId, exName, routineId, entryNote, saveWorkout, types = NOTE_TYPES, initialType }) {
  const st = S()
  const list = types.filter(k => k !== 'workout' || saveWorkout)
  const r = routineId ? (st.routines || []).find(x => x.id === routineId) : null
  const disabled = {}
  if (list.includes('routine') && !routineExOf(st, routineId, exId)) {
    disabled.routine = r ? t('This exercise is not in {0}.', r.name) : t('This workout is not from a routine.')
  }
  const notes = notesOf(st, { exId, routineId, entry: { note: entryNote } })
  // Freshly opened from the "Note" chip: the workout note, as in the reference app.
  const first = initialType || (list.includes('workout') ? 'workout' : list[0])
  ui().openSheet(close => <NoteDialog exName={exName} notes={notes} types={list} initialType={first}
    disabled={disabled} routineName={r ? r.name : ''} close={close} onSave={(type, text) => {
      if (type === 'workout') { saveWorkout(text); return }
      update(s => { applyNote(s, { exId, routineId }, type, text) })
    }} />)
}
/* ============================ starter plan ============================ */
export function loadStarterPlan() {
  const [push, pull, legs] = starterRoutines()
  update(st => {
    st.routines.push(push, pull, legs)
    st.week[1] = push.id; st.week[3] = pull.id; st.week[5] = legs.id
  })
  toast(t('Starter plan loaded — Mon Push · Wed Pull · Fri Legs'))
}

/* ============================ weight picker (shared: body weight + goal) ============================ */
// Fixed range, not a moving window — a window that resizes itself mid-drag (the previous
// attempt) makes the thumb's position unpredictable: every time it grows, everything already
// placed on it shifts toward one side. A static range never has that problem, at the cost of
// coarser precision per pixel — the +/- buttons cover exact values.
// The ceiling follows the profile's unit: 300 covers a body weight or a working weight in
// kg, but as pounds it cut off at 136 kg — below plenty of people's body weight, and well
// below an everyday squat.
const W_LO = 1
const wHi = unit => (unit === 'lb' ? 660 : 300)
function WeightInput({ value, setValue, unit }) {
  const W_HI = wHi(unit)
  const clamp = x => Math.max(W_LO, Math.min(W_HI, Math.round((x || 0) * 10) / 10))
  const sv = Math.max(W_LO, Math.min(W_HI, value))
  const onSlide = v => setValue(clamp(v))
  return <>
    <div className="bwstep">
      <button className="bw-pm" onClick={() => onSlide(value - 0.1)} aria-label="minus 0.1"><Icon name="minus" /></button>
      <div className="bw-read">{fmtNum(value)}<span className="u"> {unit}</span></div>
      <button className="bw-pm" onClick={() => onSlide(value + 0.1)} aria-label="plus 0.1"><Icon name="plus" /></button>
    </div>
    <div className="chips" style={{ justifyContent: 'center', margin: '8px 0' }}>
      <button className="chip" onClick={() => onSlide(value - 1)}>−1</button>
      <button className="chip" onClick={() => onSlide(value - 0.5)}>−0.5</button>
      <button className="chip" onClick={() => onSlide(value + 0.5)}>+0.5</button>
      <button className="chip" onClick={() => onSlide(value + 1)}>+1</button>
    </div>
    <Slider value={sv} min={W_LO} max={W_HI} step={0.5} onChange={onSlide} />
  </>
}

/* ============================ body weight ============================ */
function BwSheet({ required, onDone, close }) {
  const st = useStore(s => s.S)
  const unit = st.unit
  const bw = lastBW(st)
  const [v, setV] = useState(bw ? bw.w : 70)
  const save = () => {
    const n = Math.round((v || 0) * 10) / 10
    if (!n || n <= 0) { toast(t('Enter a valid weight')); return }
    update(s => {
      const iso = todayISO()
      const ex = s.bodyweight.find(b => b.d === iso)
      if (ex) { ex.w = n; ex.t = Date.now() } else s.bodyweight.push({ d: iso, w: n, t: Date.now() })
      s.bodyweight.sort((a, b) => (a.d < b.d ? -1 : 1))
    })
    close()
    if (onDone) onDone(n); else toast(t('Weight saved'))
  }
  const recent = [...st.bodyweight].reverse().slice(0, 3)
  const delEntry = d => update(s => { s.bodyweight = s.bodyweight.filter(b => b.d !== d) })
  return <>
    <h3>{required ? t('Quick check-in') : t('Log body weight')}</h3>
    <div className="muted small">{required ? t('Slide or tap to set your weight — tracked before every workout so your curve stays honest.') : t('Today') + ', ' + fmtDate(todayISO(), true)}</div>
    <WeightInput value={v} setValue={setV} unit={unit} />
    <div style={{ height: 14 }} />
    <Button variant="primary" onClick={save}>{required ? t('Save & start workout') : t('Save')}</Button>
    {required && <>
      <div style={{ height: 8 }} /><Button variant="ghost" className="dim" onClick={() => { close(); onDone && onDone(null) }}>{t('Start without weighing in')}</Button>
      <div style={{ height: 2 }} /><Button variant="ghost" className="dim" icon="reset" onClick={() => { close(); nav('/workout') }}>{t('Choose a different workout')}</Button>
    </>}
    {!required && recent.length > 0 && <>
      <h4 className="sec">{t('Recent weigh-ins')}</h4>
      <div className="list" style={{ gap: 0 }}>
        {recent.map(b => <div key={b.d} className="row between" style={{ padding: '9px 2px', borderBottom: '1px solid var(--sep)' }}>
          <span className="small muted">{fmtDate(b.d, true)}</span>
          <span className="row" style={{ gap: 12 }}><b>{fmtNum(b.w)} {unit}</b>
            <button className="iconbtn" style={{ width: 32, height: 30, borderRadius: 'var(--r-sm)', fontSize: 15, color: 'var(--red)' }} onClick={() => delEntry(b.d)} aria-label="delete"><Icon name="trash" /></button></span>
        </div>)}
      </div>
    </>}
  </>
}
export function bwSheet(opts = {}) {
  const h = ui().openSheet(close => <BwSheet {...opts} close={close} />, { locked: !!opts.required })
  return h
}

/* ============================ import from another app ============================ */
// Shows what a parsed export would actually do before anything is written. An import is
// the one action where "just try it" is expensive — it's someone's entire training
// history — so the numbers, the unit conversion and the exercises we couldn't recognise
// are all on screen before the confirm button.
function ImportSummary({ parsed, close }) {
  const st = useStore(s => s.S)
  const isBW = parsed.kind === 'bodyweight'
  const have = isBW
    ? parsed.bodyweight.filter(b => st.bodyweight.some(x => x.d === b.d)).length
    : parsed.workouts.filter(w => st.workouts.some(x => x.d === w.d)).length
  const fresh = (isBW ? parsed.bodyweight.length : parsed.workouts.length) - have

  const doImport = () => {
    let res
    update(s => { res = mergeImport(s, parsed) })
    close()
    toast(isBW
      ? t('{0} weigh-ins imported', res.added)
      : t('{0} workouts imported', res.added))
  }

  return <>
    <h3>{parsed.source ? t('Import from {0}', parsed.source) : t('Import history')}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>
      {parsed.from === parsed.to ? fmtDate(parsed.from, true) : fmtDate(parsed.from, true) + ' – ' + fmtDate(parsed.to, true)}
    </div>

    <div className="tiles" style={{ textAlign: 'left' }}>
      {isBW ? <>
        <div className="tile"><div className="l">{t('Weigh-ins')}</div><div className="v" style={{ fontSize: '1.1rem' }}>{parsed.bodyweight.length}</div></div>
        <div className="tile"><div className="l">{t('New')}</div><div className="v" style={{ fontSize: '1.1rem' }}>{fresh}</div></div>
      </> : <>
        <div className="tile"><div className="l">{t('Workouts')}</div><div className="v" style={{ fontSize: '1.1rem' }}>{parsed.workouts.length}</div></div>
        <div className="tile"><div className="l">{t('Sets')}</div><div className="v" style={{ fontSize: '1.1rem' }}>{parsed.sets}</div></div>
        <div className="tile"><div className="l">{t('Exercises matched')}</div><div className="v" style={{ fontSize: '1.1rem' }}>{parsed.matched}</div></div>
        <div className="tile"><div className="l">{t('Added as your own')}</div><div className="v" style={{ fontSize: '1.1rem' }}>{parsed.created}</div></div>
      </>}
    </div>

    {parsed.mixedUnits ? <div className="small" style={{ color: 'var(--yellow)', marginBottom: 10 }}>
      {t('The file mixes kg and lb — each set is converted to {0}.', st.unit)}
    </div> : parsed.converted ? <div className="small" style={{ color: 'var(--yellow)', marginBottom: 10 }}>
      {t('The file is in {0} and your profile is in {1} — weights will be converted.', parsed.fileUnit, st.unit)}
    </div> : null}
    {!isBW && !parsed.fileUnit && !parsed.mixedUnits && <div className="small dim" style={{ marginBottom: 10 }}>
      {t('The file does not say which unit it uses — numbers are imported as they are.')}
    </div>}
    {have > 0 && <div className="small dim" style={{ marginBottom: 10 }}>
      {t('{0} days already have data here and will be left alone.', have)}
    </div>}
    {/* The file rated its sets. Say so: the column is off by default, so the ratings would
        otherwise arrive invisibly and look like they had been dropped. */}
    {!isBW && (parsed.rirSets + parsed.rpeSets) > 0 && <div className="small dim" style={{ marginBottom: 10 }}>
      {t(effortOf(st) === 'none'
        ? '{0} sets bring an {1} with them — switch on Effort per set in Settings to see it.'
        : '{0} sets bring an {1} with them.',
      parsed.rirSets || parsed.rpeSets, parsed.rirSets ? 'RIR' : 'RPE')}
    </div>}
    {!isBW && parsed.unmatchedNames.length > 0 && <>
      <h4 className="sec">{t('Not in the library — added as your own exercises')}</h4>
      <div className="mchips" style={{ marginBottom: 12 }}>
        {parsed.unmatchedNames.slice(0, 12).map(n => <span key={n} className="mchip capitalize">{n}</span>)}
        {parsed.unmatchedNames.length > 12 && <span className="mchip">+{parsed.unmatchedNames.length - 12}</span>}
      </div>
    </>}

    <Button variant="primary" onClick={doImport} disabled={!fresh}>
      {fresh ? t('Import') : t('Nothing new to import')}
    </Button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>{t('Cancel')}</Button>
  </>
}

/** Read a CSV/XML export, then show what it would do. */
export function importFromApp(file, onDone) {
  const rd = new FileReader()
  rd.onload = () => {
    let parsed
    try { parsed = parseImport(String(rd.result), { unit: S().unit }) }
    catch (e) { toast(t('Could not read that file')); return }
    if (parsed.error === 'empty') { toast(t('That file is empty')); return }
    if (parsed.error) { toast(t("That file's columns aren't recognised — see the docs for supported apps.")); return }
    if (parsed.kind === 'bodyweight' ? !parsed.bodyweight.length : !parsed.workouts.length) {
      toast(t('Nothing to import from that file')); return
    }
    ui().openSheet(close => <ImportSummary parsed={parsed} close={close} />)
    onDone && onDone()
  }
  rd.onerror = () => toast(t('Could not read that file'))
  rd.readAsText(file)
}

/* ============================ target weight ============================ */
export function bwDeltaColor(delta, currentW) {
  if (!delta) return 'var(--label-2)'
  if (!S().targetW) return 'var(--label)'
  const up = S().targetW > currentW
  return (delta > 0) === up ? 'var(--acc)' : 'var(--red)'
}
function GoalSheet({ close }) {
  const st = S()
  const bw = lastBW(st)
  const [v, setV] = useState(st.targetW || (bw ? bw.w : 70))
  return <>
    <h3>{t('Target weight')}</h3>
    <div className="muted small">{t('Your goal is drawn as a line through the weight charts, and gains/losses are colored by whether they move toward it.')}</div>
    <WeightInput value={v} setValue={setV} unit={st.unit} />
    <div style={{ height: 14 }} />
    <Button variant="primary" onClick={() => {
      const n = Math.round((v || 0) * 10) / 10
      if (!n || n <= 0) { toast(t('Enter a valid weight')); return }
      update(s => { s.targetW = n }); close()
      const b = lastBW(S()); toast(t('Goal set: {0}', fmtNum(n) + ' ' + st.unit) + (b ? ' (' + t('{0} to go', fmtNum(Math.abs(n - b.w))) + ')' : ''))
    }}>{t('Save goal')}</Button>
    {st.targetW && <><div style={{ height: 8 }} /><Button variant="danger" onClick={() => { update(s => { s.targetW = null }); close(); toast(t('Goal removed')) }}>{t('Remove goal')}</Button></>}
  </>
}
export const goalSheet = () => ui().openSheet(close => <GoalSheet close={close} />)

/* ============================ exercise detail ============================ */
// Estimated 1RM for one exercise (issue #18): what the log already implies, plus a calculator
// for a set you have not done — so the number is reachable before there is any history.
function OneRM({ ex }) {
  const st = useStore(s => s.S)
  const best = best1RM(st, ex.id)
  const exUnit = exUnitOf(st, ex.id)          // BACKLOG-01: e1RM sai de pesos crus (A-4)
  const [w, setW] = useState(best ? best.w : (st.exWeights[ex.id] || {}).w || 20)
  const [r, setR] = useState(best ? best.r : 5)
  const est = estimate1RM(w, r)
  return <>
    <h4 className="sec">{t('Estimated 1RM')}</h4>
    {best && <div className="small" style={{ marginBottom: 8 }}>
      {t('From your log:')} <b className="accent">{fmtNum(best.est)} {exUnit}</b>
      <span className="dim"> · {t('{0} × {1} on {2}', fmtNum(best.w) + ' ' + exUnit, best.r, fmtDate(best.d, true))}</span>
    </div>}
    <div className="row cfgrow" style={{ marginBottom: 10 }}>
      <Stepper label={t('Weight ({0})', exUnit)} value={w} step={2.5} onChange={setW} />
      <Stepper label={t('Reps')} value={r} step={1} decimal={false} onChange={setR} />
    </div>
    <div className="row between" style={{ marginBottom: 4 }}>
      <span className="muted small">{t('Estimate')}</span>
      <b className="accent" style={{ fontSize: 20 }}>{est === null ? '—' : fmtNum(est) + ' ' + exUnit}</b>
    </div>
    <div className="small dim">{est === null
      ? t('Enter a weight and 1–{0} reps — beyond that an estimate is guesswork.', REP_CAP)
      : t('Epley formula — a calculation from one set, not a tested max.')}</div>
  </>
}

// The pinned exercise note (spec_tipos_de_nota): shown and edited here, outside any workout.
function ExerciseNote({ st, ex }) {
  const note = notesOf(st, { exId: ex.id }).exercise
  const open = () => openNotes({ exId: ex.id, exName: exName(ex), types: ['exercise'] })
  return <div style={{ margin: '4px 0 10px' }}>
    <h4 className="sec" style={{ marginTop: 0 }}>{t('Pinned exercise note')}</h4>
    {note ? <NoteLines notes={{ exercise: note }} onOpen={open} lines={6} />
      : <div className="small dim" style={{ marginBottom: 6 }}>{t('No note')}</div>}
    <Button size="sm" icon={note ? 'pencil' : 'plus'} onClick={open}>{note ? t('Edit') : t('Add note')}</Button>
  </div>
}
function ExerciseDetail({ ex, close, session }) {
  const st = useStore(s => s.S)
  const last = lastEntryFor(st, ex.id)
  // Aberto pelo treino: a mesma conta e a mesma unidade do chip que saiu (spec_meta_de_hoje D10).
  const best = session ? session.best : bestWeightFor(st, ex.id)
  const exUnit = session ? session.unit : exUnitOf(st, ex.id)          // BACKLOG-01: `best` é peso cru (A-4)
  return <>
    <h3 className="capitalize">{exName(ex)}</h3>
    <Media ex={ex} />
    <div className="row" style={{ gap: 6, flexWrap: 'wrap', margin: '10px 0' }}>
      <span className="tag acc">{t(ex.bp)}</span>
      {ex.tg && <span className="tag"><Icon name="target" />{t(ex.tg)}</span>}
      <span className="tag"><Icon name="dumbbell" />{t(ex.eq)}</span>
      {(ex.sm || []).slice(0, 3).map((s, i) => <span key={i} className="tag">{t(s)}</span>)}
    </div>
    {ex.desc && <div className="exnote">{ex.desc}</div>}
    <ExerciseNote st={st} ex={ex} />
    {best > 0 && <div className="small row" style={{ marginBottom: 6, gap: 5 }}><Icon name="trophy" style={{ fontSize: 14, color: 'var(--yellow)' }} />{t('Best:')} <b className="accent">{fmtNum(best)} {exUnit}</b>{last ? ` · ${t('last')} ${fmtDate(last.d)}: ${last.sets.map(s => setLabel(ex.id, s, last.target, st)).join(', ')}` : ''}</div>}
    <Button variant="primary" icon="plus" style={{ margin: '10px 0 4px' }} onClick={() => addToRoutineSheet(ex)}>{t('Add to my plan')}</Button>
    {ex.custom && <div className="row" style={{ gap: 8, marginTop: 8 }}>
      <Button icon="pencil" style={{ flex: 1 }} onClick={() => { close(); customExSheet(ex) }}>{t('Edit')}</Button>
      <Button variant="danger" icon="trash" style={{ flex: 1 }} onClick={() => deleteCustomEx(ex, close)}>{t('Delete')}</Button>
    </div>}
    {!isCardio(ex) && <OneRM ex={ex} />}
    {instrFor(ex).length > 0 &&<><h4 className="sec">{t('How to')}{getLang() !== 'en' && !instrTranslated(ex) && <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}> · {t('instructions in English')}</span>}</h4><ol className="steps-list">{instrFor(ex).map((s, i) => <li key={i}>{s}</li>)}</ol></>}
  </>
}
export const exerciseDetailSheet = (ex, session) =>
  ui().openSheet(close => <ExerciseDetail ex={ex} close={close} session={session} />)

/* ============================ add to routine ============================ */
function AddToRoutine({ ex, close }) {
  const st = useStore(s => s.S)
  const pick = rid => {
    close()
    const isNew = rid === '_new'
    exConfigSheet(ex, null, cfg => {
      update(s => {
        let r = isNew ? { id: uid(), name: t('New routine'), emoji: DEFAULT_GLYPH, ex: [] } : s.routines.find(x => x.id === rid)
        if (isNew) s.routines.push(r)
        if (r) r.ex.push({ id: ex.id, ...cfg })
      })
      const r = isNew ? S().routines[S().routines.length - 1] : st.routines.find(x => x.id === rid)
      toast(t('“{0}” added to {1}', exName(ex), r ? r.name : t('routine')))
      if (isNew && r) nav('/plan/r/' + r.id)
    }, null, isNew ? null : st.routines.find(x => x.id === rid), { routineEdit: true })
  }
  return <>
    <h3 className="capitalize">{t('Add “{0}”', exName(ex))}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Pick a routine — sets, reps & weight come next.')}</div>
    <div className="list">
      {st.routines.map(r => <div key={r.id} className="item" onClick={() => pick(r.id)}>
        <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
        <div className="grow"><div className="tt">{r.name}</div><div className="ss">{exCount(r.ex.length)}</div></div>
        {r.ex.some(e => e.id === ex.id) && <span className="tag">{t('already in')}</span>}<Icon name="plus" className="chev" />
      </div>)}
      <div className="item" onClick={() => pick('_new')}><span className="lrow-i flat" style={{ background: 'var(--surface-3)' }}><Icon name="sparkles" /></span>
        <div className="grow"><div className="tt">{t('New routine')}</div><div className="ss">{t('Create one and start with this exercise')}</div></div><Icon name="plus" className="chev" /></div>
    </div>
  </>
}
export const addToRoutineSheet = ex => ui().openSheet(close => <AddToRoutine ex={ex} close={close} />)

/* ============================ custom exercises (issue #11) ============================ */
// Name + body part is all it takes — the exercise then behaves like any built-in one
// (planning, logging, PRs, stats), just without an animation.
function CustomExForm({ existing, prefill, onDone, close }) {
  const [n, setN] = useState(existing ? existing.n : (prefill || ''))
  const [bp, setBp] = useState(existing ? existing.bp : '')
  const [desc, setDesc] = useState(existing ? (existing.desc || '') : '')
  const save = () => {
    const name = n.trim()
    if (!name) { toast(t('Give it a name')); return }
    if (!bp) { toast(t('Pick a body part')); return }
    const qn = normText(name)
    const dup = allExercises(S()).find(e => (normText(e.n) === qn || normText(exName(e)) === qn) && e.id !== (existing || {}).id)
    if (dup) { toast(t('“{0}” already exists', exName(dup))); return }
    const d = desc.trim().slice(0, 1000)
    let id = existing && existing.id
    if (existing) update(s => { const c = (s.customEx || []).find(x => x.id === id); if (c) { c.n = name; c.bp = bp; c.desc = d } })
    else {
      id = 'c' + uid()
      update(s => { (s.customEx = s.customEx || []).push({ id, n: name, bp, desc: d, tg: '', eq: 'custom', custom: true }) })
    }
    close()
    toast(existing ? t('Saved') : t('“{0}” created', name))
    onDone && onDone(EXIDX[id])
  }
  return <>
    <h3>{existing ? t('Edit custom exercise') : t('Create your own exercise')}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Name it and pick a body part — it behaves like any other exercise, just without an animation.')}</div>
    <input className="input" placeholder={t('Exercise name')} value={n} onChange={e => setN(e.target.value)} />
    <div className="chips" style={{ margin: '12px 0' }}>
      {BODYPARTS.map(b => <button key={b} className={'chip' + (bp === b ? ' on' : '')} onClick={() => setBp(b)}>{t(b)}</button>)}
    </div>
    {bp === 'cardio' && <div className="small dim row" style={{ marginBottom: 10, gap: 5 }}><Icon name="figureRun" style={{ fontSize: 13 }} />{t('Cardio exercises log time + speed instead of weight × reps.')}</div>}
    <textarea className="input" rows={4} maxLength={1000} placeholder={t('Description (optional) — setup, cues, anything you want to remember')}
      value={desc} onChange={e => setDesc(e.target.value)} />
    <div style={{ height: 14 }} />
    <Button variant="primary" onClick={save}>{existing ? t('Save') : t('Create exercise')}</Button>
    {existing && <><div style={{ height: 8 }} /><Button variant="danger" icon="trash" onClick={() => { close(); deleteCustomEx(existing) }}>{t('Delete exercise')}</Button></>}
  </>
}
export const customExSheet = (existing, onDone, prefill) => ui().openSheet(close => <CustomExForm existing={existing} prefill={prefill} onDone={onDone} close={close} />)

export function deleteCustomEx(ex, afterDelete) {
  if (S().active?.entries.some(e => e.id === ex.id)) { toast(t('Finish your current workout first')); return }
  confirmSheet({
    title: t('Delete “{0}”?', exName(ex)),
    message: t('It will be removed from your routines. Already-logged workouts keep their sets.'),
    confirmText: t('Delete'), danger: true,
    onConfirm: () => {
      update(s => {
        s.customEx = (s.customEx || []).filter(x => x.id !== ex.id)
        s.routines.forEach(r => { r.ex = r.ex.filter(e => e.id !== ex.id); cleanupSg(r.ex) })
        // stamp the name into history entries so past workouts stay readable
        s.workouts.forEach(w => w.entries.forEach(e => { if (e.id === ex.id) e.n = ex.n }))
        delete s.exWeights[ex.id]
      })
      toast(t('Exercise deleted'))
      afterDelete && afterDelete()
    }
  })
}

/* ============================ exercise picker ============================ */
// Exercises already used in your routines or past workouts (for the "Chosen" filter + a marker).
function usageMap(st) {
  const u = {}
  st.routines.forEach(r => r.ex.forEach(e => { u[e.id] = (u[e.id] || 0) + 1 }))
  st.workouts.forEach(w => w.entries.forEach(e => { u[e.id] = (u[e.id] || 0) + 1 }))
  return u
}
function ExercisePicker({ onPick, close, exclude, title }) {
  const st = useStore(s => s.S)
  const usage = usageMap(st)
  // Ja estao neste treino: id repetido envenena topW/exWeights (a leitura por id pega a primeira
  // entrada) — quem chama passa a lista.
  const skip = new Set(exclude || [])
  const [q, setQ] = useState('')
  const [bp, setBp] = useState('')          // '' = all, '★' = chosen, else a body part
  const [eq, setEq] = useState('')          // '' = any equipment
  const [shown, setShown] = useState(50)
  const all = allExercises(st)
  let base = all.filter(e => !skip.has(e.id) &&
    (bp === '★' ? usage[e.id] : (!bp || e.bp === bp)) &&
    matchesExercise(e, q))
  if (bp === '★') base = [...base].sort((a, b) => (usage[b.id] - usage[a.id]) || compareExNames(a, b))
  const eqOpts = equipmentOf(base)
  // Drop the equipment filter if the search narrowed it away, so you never hit a dead end.
  const eqOn = eqOpts.includes(eq) ? eq : ''
  const f = eqOn ? base.filter(e => e.eq === eqOn) : base
  const chosenCount = Object.keys(usage).length
  return <>
    <h3>{title || t('Add exercise')}</h3>
    <div className="search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
      <input className="input" placeholder={t('Search {0} exercises…', all.length)} value={q} onChange={e => { setQ(e.target.value); setShown(50) }} /></div>
    <div className="chips" style={{ margin: eqOpts.length > 1 ? '10px 0 6px' : '10px 0' }}>
      {chosenCount > 0 && <button className={'chip' + (bp === '★' ? ' on' : '')} onClick={() => { setBp('★'); setEq(''); setShown(50) }}><Icon name="starFill" style={{ fontSize: 12, display: 'inline-block', marginRight: 4, verticalAlign: '-1px' }} />{t('Chosen')} ({chosenCount})</button>}
      <button className={'chip nocap' + (!bp ? ' on' : '')} onClick={() => { setBp(''); setEq(''); setShown(50) }}>{t('All')}</button>
      {BODYPARTS.map(b => <button key={b} className={'chip' + (bp === b ? ' on' : '')} onClick={() => { setBp(b); setEq(''); setShown(50) }}>{t(b)}</button>)}
    </div>
    {eqOpts.length > 1 && <div className="chips" style={{ marginBottom: 10 }}>
      <button className={'chip nocap' + (!eqOn ? ' on' : '')} onClick={() => { setEq(''); setShown(50) }}>{t('Any equipment')}</button>
      {eqOpts.map(x => <button key={x} className={'chip' + (eqOn === x ? ' on' : '')} onClick={() => { setEq(x); setShown(50) }}>{t(x)}</button>)}
    </div>}
    <div className="list">
      {bp !== '★' && <div className="item" onClick={() => customExSheet(null, ex => onPick(ex), q.trim())}>
        <div className="thumb thumb-x"><Icon name="sparkles" /></div>
        <div className="grow"><div className="tt">{t('Create your own exercise')}</div><div className="ss">{t('name + body part, no animation')}</div></div><Icon name="plus" className="chev" />
      </div>}
      {f.slice(0, shown).map(e => <div key={e.id} className="item" onClick={() => onPick(e)}>
        <Thumb ex={e} /><div className="grow"><div className="tt capitalize">{exName(e)}</div><div className="ss capitalize">{t(e.tg || e.bp)} · {t(e.eq)}</div></div>
        {usage[e.id] && <span className="tag acc"><Icon name="starFill" /></span>}<Icon name="plus" className="chev" />
      </div>)}
      {f.length === 0 && bp === '★' && <div className="empty">{t('Nothing chosen yet — add exercises and they’ll show up here.')}</div>}
    </div>
    {f.length > shown && <><div style={{ height: 8 }} /><Button onClick={() => setShown(s => s + 50)}>{t('Show more')}</Button></>}
  </>
}
export const exercisePicker = (onPick, exclude, title) => ui().openSheet(close => <ExercisePicker onPick={onPick} exclude={exclude} title={title} close={close} />)

/* ============================ exercise config ============================ */
export function rolePickerSheet(currentRole, customRoles = [], onPick) {
  const cur = currentRole || 'work'
  const clsSub = cls => cls === 'prep' ? t('Prep · no RIR') : cls === 'intensified' ? t('Intensified work') : t('Standard work')
  const activeCustom = (customRoles || []).filter(r => r && !r.deleted)
  return ui().openSheet(close => <>
    <h3>{t('Set role')}</h3>
    <div className="sect-b">
      {NATIVE_SET_ROLES.map(r => (
        <button key={r} className="lrow tap" onClick={() => { close(); onPick(r) }}>
          <span className="lrow-m">
            <span className="lrow-t">{t(ROLE_NAME_KEY[r])}</span>
            <span className="lrow-s">{clsSub(BASE_CLASS_OF_NATIVE[r])}</span>
          </span>
          {cur === r && <Icon name="check" className="lrow-k" />}
        </button>
      ))}
      {activeCustom.map(r => (
        <button key={r.id} className="lrow tap" onClick={() => { close(); onPick(r.id) }}>
          <span className="lrow-m">
            <span className="lrow-t">{r.name}</span>
            <span className="lrow-s">{clsSub(r.baseClass)}</span>
          </span>
          {cur === r.id && <Icon name="check" className="lrow-k" />}
        </button>
      ))}
    </div>
  </>)
}

// RIR alvo (spec_meta_de_hoje RF-7). '' é "Sem alvo".
const RIR_PRESETS = [0, '0-1', 1, '1-2', 2, '2-3', 3, 4]
const rirText = v => { const p = parseTargetRir(v); return p[0] === p[1] ? fmtNum(p[0]) : `${fmtNum(p[0])}–${fmtNum(p[1])}` }
const targetRirOptions = cur => {
  const n = normTargetRir(cur)
  const vals = [...RIR_PRESETS, ...(n !== undefined && !RIR_PRESETS.includes(n) ? [n] : [])]
  return [{ value: '', label: t('No target') }, ...vals.map(v => ({ value: v, label: rirText(v) }))]
}

function RepsInput({ value, perSide, onChange }) {
  const rg = repsRange(value)
  const [isRange, setIsRange] = useState(!!rg)
  const [minR, setMinR] = useState(rg ? rg[0] : (Number(value) || 8))
  const [maxR, setMaxR] = useState(rg ? rg[1] : Math.min(100, (Number(value) || 8) + 2))

  const toggle = rangeOn => {
    setIsRange(rangeOn)
    if (rangeOn) {
      const a = Math.max(1, Math.min(99, Math.round(Number(value) || minR || 8)))
      const b = Math.max(a + 1, Math.min(100, maxR > a ? maxR : a + 2))
      setMinR(a); setMaxR(b)
      onChange(`${a}-${b}`)
    } else {
      onChange(Math.max(1, Math.round(minR || 10)))
    }
  }

  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div className="row between" style={{ marginBottom: 4 }}>
        <span className="muted small">{t('Reps')}</span>
        <button type="button" className={'tag tap nocap' + (isRange ? ' acc' : '')} style={{ fontSize: 11, padding: '2px 7px' }}
          onClick={() => toggle(!isRange)}>{isRange ? t('Range') : t('Exact')}</button>
      </div>
      {isRange ? (
        <div className="range-pair">
          <div className="stp"><span className="val"><NumberField decimal={false} value={minR} aria-label={t('From')}
            onChange={v => { const a = Math.max(1, Math.min(99, Math.round(v) || 1)); const b = Math.max(a + 1, maxR); setMinR(a); setMaxR(b); onChange(`${a}-${b}`) }} /></span></div>
          <span className="dim">–</span>
          <div className="stp"><span className="val"><NumberField decimal={false} value={maxR} aria-label={t('To')}
            onChange={v => { const b = Math.max(minR + 1, Math.min(100, Math.round(v) || (minR + 1))); setMaxR(b); onChange(`${minR}-${b}`) }} /></span></div>
        </div>
      ) : (
        <Stepper value={Number(value) || 10} step={perSide ? 2 : 1} decimal={false}
          onChange={v => onChange(Math.max(1, Math.round(v) || 1))} />
      )}
    </div>
  )
}

export function ExConfig({ ex, existing, onSave, onDelete, close, routine, routineEdit, saveLabel }) {
  const st = useStore(s => s.S)
  const customRoles = st.customSetRoles || []
  const effKind = effortOf(st)
  const cardio = isCardio(ex.id)
  const [c, setC] = useState(() => {
    const base = existing ? JSON.parse(JSON.stringify(existing)) : defaultConfig(ex.id)
    const mig = migrateLegacyRepRange(base)
    if (mig) base.reps = mig
    return base
  })
  const mode = cardio ? 'cardio' : modeOf({ ...c, id: ex.id })
  const bw = !cardio && isBw({ ...c, id: ex.id })
  const perSide = isPerSide(c)
  const unitSel = normUnit(c.unit != null ? c.unit : st.unit)
  const isRangeTop = mode === 'reps' && !!repsRange(c.reps)

  const withKey = r => ({ ...r, _k: r._k || uid() })
  const [usePerSet, setUsePerSet] = useState(() => mode === 'reps' && Array.isArray(c.setTargets) && c.setTargets.length > 0)
  const [rows, setRows] = useState(() => {
    if (Array.isArray(c.setTargets) && c.setTargets.length) return JSON.parse(JSON.stringify(c.setTargets)).map(withKey)
    const n = Math.max(1, Math.round(c.sets) || 3)
    const baseReps = c.reps ?? 10
    const baseW = c.weight ?? 0
    return Array.from({ length: n }, () => withKey({
      weight: baseW, reps: baseReps, ...(c.targetRir != null ? { targetRir: c.targetRir } : {}), goal: true
    }))
  })

  const setMode = m => {
    setC(x => ({ ...defaultConfig(ex.id, m), ...x, mode: m }))
    if (m !== 'reps') setUsePerSet(false)
  }

  const togglePerSet = on => {
    if (on) {
      const n = Math.max(1, Math.round(c.sets) || 3)
      setRows(Array.from({ length: n }, () => withKey({
        weight: c.weight || 0, reps: c.reps ?? 10, ...(c.targetRir != null ? { targetRir: c.targetRir } : {}), goal: true
      })))
      setUsePerSet(true)
    } else {
      const hasMixed = rows.some(r => (r.role && r.role !== 'work') || goalSignature({ ...r, role: r.role || 'work' }) !== goalSignature({ ...rows[0], role: rows[0]?.role || 'work' }))
      const collapse = () => {
        const g = rows.find(r => r.goal) || rows.find(r => resolveRoleClass(r.role, customRoles) !== 'prep') || rows[0]
        setC(x => ({ ...x, sets: rows.length, weight: g?.weight || 0, reps: g?.reps ?? 10, targetRir: g?.targetRir }))
        setUsePerSet(false)
      }
      if (hasMixed) confirmSheet({
        title: t('Use single target?'),
        message: t('Set roles will collapse to a single target.'),
        confirmText: t('Collapse'), danger: true, onConfirm: collapse
      })
      else collapse()
    }
  }

  const setGoalAt = idx => setRows(prev => {
    const clicked = prev[idx]
    if (!clicked || resolveRoleClass(clicked.role, customRoles) === 'prep') return prev
    const sig = goalSignature(clicked)
    const wasOn = !!clicked.goal
    const activeGoals = prev.filter(r => r.goal)
    if (wasOn && activeGoals.length > 1) {
      // Desmarca só este se houver outros; ou mantém pelo menos 1 no grupo se clicar outra assinatura
      return prev.map((r, i) => (i === idx ? { ...r, goal: false } : r))
    }
    if (wasOn && activeGoals.length === 1) return prev // mantém ao menos 1 principal
    // Marca este e quaisquer irmãos de mesma assinatura; substitui assinaturas diferentes
    return prev.map(r => {
      if (resolveRoleClass(r.role, customRoles) === 'prep') return { ...r, goal: false }
      return { ...r, goal: goalSignature(r) === sig }
    })
  })

  const updateRow = (idx, patch) => setRows(prev => prev.map((r, i) => {
    if (i !== idx) return r
    const next = { ...r, ...patch }
    const cls = resolveRoleClass(next.role, customRoles)
    if (cls === 'prep') { delete next.targetRir; next.goal = false }
    return next
  }))

  const moveRow = (idx, dir) => setRows(prev => {
    const j = idx + dir
    if (j < 0 || j >= prev.length) return prev
    const next = [...prev]
    ;[next[idx], next[j]] = [next[j], next[idx]]
    return next
  })

  const addRoleRow = role => setRows(prev => {
    if (prev.length >= 20) return prev
    const workBase = [...prev].reverse().find(r => resolveRoleClass(r.role, customRoles) !== 'prep') || prev[prev.length - 1]
    const baseW = Number(workBase?.weight) || 0
    const roundW = factor => (baseW > 0 ? Math.round((baseW * factor) / 2.5) * 2.5 : 0)
    if (role === 'warmup') return [...prev, withKey({ role, weight: roundW(0.5), reps: 8 })]
    if (role === 'feeder') return [...prev, withKey({ role, weight: roundW(0.75), reps: 4 })]
    if (role === 'pap') return [...prev, withKey({ role, weight: roundW(1.05), reps: 2 })]
    if (role === 'backoff') return [...prev, withKey({ role, weight: roundW(0.8), reps: workBase?.reps ?? 10 })]
    const last = prev[prev.length - 1] || { weight: 0, reps: 10, goal: true }
    const { _k, ...rest } = last
    return [...prev, withKey(rest)]
  })

  const hasLoad = (routineEdit && usePerSet && mode === 'reps')
    ? rows.some(r => (Number(r.weight) || 0) > 0)
    : (c.weight > 0)

  const save = () => {
    close()
    const flags = {}
    if (bw !== isBodyweightEq(ex.id)) flags.bodyweight = bw
    if (!cardio && !(bw && !hasLoad) && unitSel !== normUnit(st.unit)) flags.unit = unitSel

    if (cardio) {
      const sets = Math.max(1, Math.round(c.sets) || 1)
      onSave({ sets, min: Math.max(1, Math.round(c.min) || 20), speed: Math.max(0, c.speed || 8) })
      return
    }
    if (mode === 'time') {
      const sets = Math.max(1, Math.round(c.sets) || 3)
      onSave({ sets, mode: 'time', sec: Math.max(1, Math.round(c.sec) || 45), weight: Math.max(0, c.weight || 0), ...flags })
      return
    }

    if (routineEdit && usePerSet) {
      const out = {
        sets: rows.length, mode: 'reps', reps: 10, weight: 0, ...flags,
        ...(perSide ? { side: true } : {}),
        setTargets: rows.map(r => ({
          ...(r.role && r.role !== 'work' ? { role: r.role } : {}),
          weight: Math.max(0, Number(r.weight) || 0),
          reps: isValidSetReps(r.reps) ? normSetReps(r.reps) : 10,
          ...(r.targetRir != null ? { targetRir: r.targetRir } : {}),
          ...(r.goal ? { goal: true } : {})
        }))
      }
      normSetTargetsEntry(out, customRoles, { isValidTargetRir: v => targetRirOptions(v).some(o => o.value === normTargetRir(v)) || normTargetRir(v) !== undefined, normTargetRir })
      onSave(out)
      return
    }

    const sets = Math.max(1, Math.round(c.sets) || 3)
    const rg = repsRange(c.reps)
    const finalReps = rg ? `${rg[0]}-${rg[1]}` : (() => {
      const typed = Math.max(1, Math.round(c.reps) || 10)
      return perSide && !rg ? Math.ceil(typed / 2) * 2 : typed
    })()
    const out = {
      sets, mode: 'reps', reps: finalReps, weight: Math.max(0, c.weight || 0),
      ...flags, ...(!rg && perSide ? { side: true } : {})
    }
    const rir = normTargetRir(routineEdit ? c.targetRir : existing?.targetRir)
    if (rir !== undefined) out.targetRir = rir
    if (!routineEdit && Array.isArray(existing?.setTargets) && existing.setTargets.length) {
      out.setTargets = JSON.parse(JSON.stringify(existing.setTargets))
      normSetTargetsEntry(out, customRoles, { isValidTargetRir: v => normTargetRir(v) !== undefined, normTargetRir })
    }
    onSave(out)
  }

  const previewSum = usePerSet
    ? targetSummary({ id: ex.id, target: { id: ex.id, mode: 'reps', sets: rows.length, setTargets: rows } }, unitSel, effKind, customRoles)
    : null

  return <>
    <h3 className="capitalize">{exName(ex)}</h3>
    <Media ex={ex} />
    <div className="row" style={{ gap: 6, flexWrap: 'wrap', margin: '10px 0 14px' }}>
      {cardio && <span className="tag acc"><Icon name="figureRun" />{t('Cardio')}</span>}
      <span className="tag">{t(ex.tg || ex.bp)}</span><span className="tag">{t(ex.eq)}</span>
    </div>
    {ex.desc && <div className="exnote">{ex.desc}</div>}
    {!cardio && <div style={{ marginBottom: 14 }}>
      <Segmented className="seg-range" value={mode} onChange={setMode}
        options={[{ value: 'reps', label: t('Reps') }, { value: 'time', label: t('Time') }]} />
    </div>}

    {routineEdit && mode === 'reps' && <div className="sect-b" style={{ marginBottom: 12 }}>
      <Row icon="list" iconTint="var(--acc)" title={t('Per-set targets')}
        subtitle={t('Assign Warm-up, PAP, Working, or Back-off per set.')}>
        <Switch checked={usePerSet} onChange={togglePerSet} />
      </Row>
    </div>}

    {!(routineEdit && usePerSet && mode === 'reps') ? (
      <div className="row cfgrow" style={{ marginBottom: mode === 'time' ? 8 : 18, alignItems: 'flex-end' }}>
        {cardio ? <>
          <Stepper label={t('Intervals')} value={c.sets} step={1} decimal={false} onChange={v => setC(x => ({ ...x, sets: v }))} />
          <Stepper label={t('Minutes')} value={c.min} step={1} decimal={false} onChange={v => setC(x => ({ ...x, min: v }))} />
          <Stepper label={t('Speed (km/h)')} value={c.speed} step={0.5} onChange={v => setC(x => ({ ...x, speed: v }))} />
        </> : mode === 'time' ? <>
          <Stepper label={t('Sets')} value={c.sets} step={1} decimal={false} onChange={v => setC(x => ({ ...x, sets: v }))} />
          <Stepper label={t('Seconds')} value={c.sec} step={5} decimal={false} onChange={v => setC(x => ({ ...x, sec: v }))} />
          <Stepper label={t('Weight ({0})', unitSel)} value={c.weight} step={2.5} onChange={v => setC(x => ({ ...x, weight: v }))} />
        </> : <>
          <Stepper label={t('Sets')} value={c.sets} step={1} decimal={false} onChange={v => setC(x => ({ ...x, sets: v }))} />
          <RepsInput value={c.reps} perSide={perSide} onChange={v => setC(x => ({ ...x, reps: v, ...(repsRange(v) ? { side: undefined } : {}) }))} />
          {!bw && <Stepper label={t('Weight ({0})', unitSel)} value={c.weight} step={2.5} onChange={v => setC(x => ({ ...x, weight: v }))} />}
        </>}
      </div>
    ) : (
      <div style={{ marginBottom: 14 }}>
        {previewSum && <div className="tgcard compact" style={{ marginBottom: 10 }}>
          <span className="tgcard-ic"><Icon name="target" /></span>
          <div className="tgcard-tx">
            <small>{t("Today's target")}</small>
            <b>{previewSum.parts.map((p, i) => <span key={i}>{i > 0 && <i aria-hidden="true">·</i>}{p}</span>)}{previewSum.eff && <><i aria-hidden="true">·</i><em>{previewSum.eff}</em></>}</b>
          </div>
        </div>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {rows.map((r, i) => {
            const role = r.role || 'work'
            const cls = resolveRoleClass(role, customRoles)
            const isPrep = cls === 'prep'
            return <div key={r._k} className="excfg-setcard">
              <div className="row between" style={{ gap: 6, marginBottom: 8 }}>
                <div className="row" style={{ gap: 6 }}>
                  <span className="dim small" style={{ minWidth: 16 }}>{i + 1}</span>
                  <button type="button" className={'sb-pill tap ' + (isPrep ? 'sb-prep' : cls === 'intensified' ? 'sb-int' : 'sb-std')}
                    onClick={() => rolePickerSheet(role, customRoles, nr => updateRow(i, { role: nr === 'work' ? undefined : nr }))}>
                    {resolveRoleName(role, customRoles, t)} <Icon name="chevronDown" style={{ width: 11, height: 11 }} />
                  </button>
                </div>
                <div className="row" style={{ gap: 4 }}>
                  {!isPrep && <button type="button" className={'excfg-goal-btn' + (r.goal ? ' on' : '')}
                    onClick={() => setGoalAt(i)}>
                    <Icon name={r.goal ? 'starFill' : 'star'} />{t('Goal')}
                  </button>}
                  {rows.length > 1 && <>
                    <button type="button" className="iconbtn mini" disabled={i === 0} aria-label={t('Move up')}
                      onClick={() => moveRow(i, -1)}><Icon name="chevronUp" /></button>
                    <button type="button" className="iconbtn mini" disabled={i === rows.length - 1} aria-label={t('Move down')}
                      onClick={() => moveRow(i, 1)}><Icon name="chevronDown" /></button>
                  </>}
                  <button type="button" className="iconbtn mini" disabled={rows.length <= 1} aria-label={t('Remove this set')}
                    onClick={() => setRows(p => p.length > 1 ? p.filter((_, k) => k !== i) : p)}><Icon name="xmark" /></button>
                </div>
              </div>
              <div className="excfg-setgrid">
                <div>
                  <span className="muted small" style={{ display: 'block', marginBottom: 2 }}>{bw ? t('Added ({0})', unitSel) : t('Weight ({0})', unitSel)}</span>
                  <div className="stp"><span className="val"><NumberField decimal value={r.weight ?? 0}
                    onChange={v => updateRow(i, { weight: Math.max(0, v || 0) })} /></span></div>
                </div>
                <RepsInput value={r.reps ?? 10} perSide={perSide} onChange={v => updateRow(i, { reps: v })} />
                <div>
                  <span className="muted small" style={{ display: 'block', marginBottom: 2 }}>{t('Target RIR')}</span>
                  {isPrep ? (
                    <div className="stp effcell prep-off" style={{ width: '100%' }}>—</div>
                  ) : (
                    <button type="button" className={'stp effcell' + (r.targetRir == null ? ' empty' : '')} style={{ width: '100%' }}
                      onClick={() => ui().openSheet(closeR => <>
                        <h3>{t('Target RIR')}</h3>
                        <div className="sect-b">
                          {targetRirOptions(r.targetRir).map(opt => (
                            <button key={String(opt.value)} className="lrow tap" onClick={() => { closeR(); updateRow(i, { targetRir: opt.value === '' ? undefined : opt.value }) }}>
                              <span className="lrow-t">{opt.label}</span>
                              {(normTargetRir(r.targetRir) ?? '') === opt.value && <Icon name="check" className="lrow-k" />}
                            </button>
                          ))}
                        </div>
                      </>)}>
                      <span>{r.targetRir != null ? rirText(r.targetRir) : t('No target')}</span>
                      <Icon name="chevronDown" style={{ width: 11, height: 11, opacity: 0.65, flex: 'none' }} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          })}
        </div>
        <div style={{ height: 8 }} />
        <div className="excfg-quick-roles">
          <Button size="sm" icon="plus" disabled={rows.length >= 20} onClick={() => addRoleRow()}>{t('Add set')}</Button>
          {['warmup', 'feeder', 'pap', 'backoff'].map(role => (
            <button key={role} type="button" className="chip nocap" disabled={rows.length >= 20}
              onClick={() => addRoleRow(role)}>
              + {t(ROLE_NAME_KEY[role])}
            </button>
          ))}
        </div>
      </div>
    )}

    {mode === 'time' && !bw && <div className="small dim" style={{ marginBottom: 18 }}>
      {t('A timer runs while you hold the set. Leave the weight at 0 for bodyweight holds.')}
    </div>}
    {!cardio && <div className="sect-b" style={{ marginBottom: 8 }}>
      <Row icon="figureStrength" iconTint="var(--acc)" title={t('Bodyweight')}
        subtitle={bw ? t('No weight to enter — just log the reps.') : t('Ask for a weight on every set.')}>
        <Switch checked={bw} onChange={v => setC(x => ({ ...x, bodyweight: v, weight: v ? 0 : x.weight }))} />
      </Row>
      {mode === 'reps' && (usePerSet || !isRangeTop) && (() => {
        const sampleReps = usePerSet
          ? (rows.find(r => r.goal)?.reps ?? rows.find(r => resolveRoleClass(r.role, customRoles) !== 'prep')?.reps ?? rows[0]?.reps)
          : c.reps
        const exactSample = !repsRange(sampleReps) && Number(sampleReps) > 0 ? Number(sampleReps) : null
        return <Row icon="shuffle" iconTint="var(--blue)" title={t('Reps per side')}
          subtitle={perSide && exactSample
            ? t('You still log the total: {0} is {1} per side.', exactSample, fmtNum(sideReps(exactSample)))
            : t('For lunges, single-arm rows and the like.')}>
          <Switch checked={perSide} onChange={v => {
            setC(x => ({ ...x, side: v || undefined, reps: v && !repsRange(x.reps) ? Math.ceil((x.reps || 0) / 2) * 2 : x.reps }))
            if (v && usePerSet) {
              setRows(prev => prev.map(r => (!repsRange(r.reps) && Number.isFinite(Number(r.reps))
                ? { ...r, reps: Math.ceil(Number(r.reps) / 2) * 2 }
                : r)))
            }
          }} />
        </Row>
      })()}
      {routineEdit && mode === 'reps' && (!usePerSet || rows.some(r => resolveRoleClass(r.role, customRoles) !== 'prep')) && (() => {
        if (!usePerSet) {
          return <SelectRow icon="target" iconTint="var(--acc)" title={t('Target RIR')}
            sheetTitle={t('Target RIR')} value={normTargetRir(c.targetRir) ?? ''}
            options={targetRirOptions(c.targetRir)}
            onChange={v => setC(x => ({ ...x, targetRir: v === '' ? undefined : v }))} />
        }
        const nonPrepRirs = rows
          .filter(r => resolveRoleClass(r.role, customRoles) !== 'prep')
          .map(r => normTargetRir(r.targetRir) ?? '')
        const uniform = nonPrepRirs.length && nonPrepRirs.every(v => v === nonPrepRirs[0]) ? nonPrepRirs[0] : null
        const mixedText = nonPrepRirs.filter(v => v !== '').map(rirText).join(', ')
        return <SelectRow icon="target" iconTint="var(--acc)" title={t('Target RIR')}
          sheetTitle={t('Target RIR')}
          value={uniform !== null ? uniform : mixedText}
          options={targetRirOptions(uniform ?? '')}
          onChange={v => {
            const nextRir = v === '' ? undefined : v
            setRows(prev => prev.map(r => (resolveRoleClass(r.role, customRoles) === 'prep' ? r : { ...r, targetRir: nextRir })))
          }} />
      })()}
    </div>}
    {!cardio && !(bw && !hasLoad) && <div className="sect-b" style={{ marginBottom: 8 }}>
      <Row icon="scale" iconTint="var(--teal)" title={t('Weight unit')}
        subtitle={unitSel === normUnit(st.unit)
          ? t('Same as your profile ({0})', normUnit(st.unit))
          : t('This exercise is measured in {0}', unitSel)}>
        <Segmented value={unitSel} onChange={v => setC(x => ({ ...x, unit: v }))}
          options={[{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }]} />
      </Row>
    </div>}
    {bw && !(routineEdit && usePerSet && mode === 'reps') && <div className="row cfgrow" style={{ marginBottom: 14 }}>
      <Stepper label={t('Added ({0})', unitSel)} value={c.weight || 0} step={2.5}
        onChange={v => setC(x => ({ ...x, weight: v }))} />
    </div>}
    <Button variant="primary" onClick={save}>{existing ? t('Save') : (saveLabel || t('Add to routine'))}</Button>
    {ex.custom && <><div style={{ height: 8 }} /><Button icon="pencil" onClick={() => { close(); customExSheet(ex) }}>{t('Edit or delete this exercise')}</Button></>}
    {onDelete && <><div style={{ height: 8 }} /><Button variant="danger" onClick={() => { close(); onDelete() }}>{t('Remove from routine')}</Button></>}
  </>
}
// opts.routineEdit: habilita edição de RIR alvo e setTargets (Warm-up, PAP, Feeder, Working, Back-off, custom).
export const exConfigSheet = (ex, existing, onSave, onDelete, routine, opts = {}) =>
  ui().openSheet(close => <ExConfig ex={ex} existing={existing} onSave={onSave} onDelete={onDelete}
    routine={routine} routineEdit={!!opts.routineEdit} saveLabel={opts.saveLabel} close={close} />)

/* ============================ glyph picker ============================ */
// Grouped by what the glyph means for a training day, so picking one is a scan
// of four short rows rather than a hunt through twenty loose icons.
export const glyphPicker = (current, onPick) => {
  const cur = glyphOf(current)
  return ui().openSheet(close => <>
    <h3>{t('Pick an icon')}</h3>
    {GLYPH_GROUPS.map(g => (
      <div key={g.key} style={{ marginBottom: 14 }}>
        <div className="sect-t" style={{ padding: '0 2px 7px' }}>{t(g.key)}</div>
        <div className="glyph-grid">
          {g.items.map(n => (
            <button key={n} className={'glyph-cell' + (n === cur ? ' on' : '')}
              onClick={() => { close(); onPick(n) }} aria-label={n}>
              <Icon name={n} />
            </button>
          ))}
        </div>
      </div>
    ))}
    <div style={{ height: 4 }} />
  </>)
}

export const ARCHIVE_FOLDER = '__archive__'

function FolderPicker({ current, folders, onPick, close }) {
  const [name, setName] = useState(current && current !== ARCHIVE_FOLDER ? current : '')
  const pick = v => { close(); onPick(v || null) }
  const customFolders = [...new Set((folders || []).filter(f => f && f !== ARCHIVE_FOLDER))]
  return <>
    <h3>{t('Folder')}</h3>
    <div className="muted small" style={{ marginBottom: 14 }}>{t('Group routines by block or by goal. Put old ones in Archive, it stays folded.')}</div>
    <TextField
      value={name}
      onChange={e => setName(e.target.value)}
      placeholder={t('Folder name')}
      maxLength={40}
      onKeyDown={e => { if (e.key === 'Enter' && name.trim()) pick(name.trim()) }}
    />
    <div className="chips" style={{ margin: '12px 0 14px' }}>
      {current && <button type="button" className="chip" onClick={() => pick(null)}>{t('None')}</button>}
      <button type="button" className={'chip' + (current === ARCHIVE_FOLDER ? ' on' : '')} onClick={() => pick(ARCHIVE_FOLDER)}>{t('Archive')}</button>
      {customFolders.map(f => (
        <button key={f} type="button" className={'chip' + (current === f ? ' on' : '')} onClick={() => pick(f)}>{f}</button>
      ))}
    </div>
    <Button variant="primary" disabled={!name.trim()} onClick={() => pick(name.trim())}>{t('Save')}</Button>
  </>
}
export const folderPickerSheet = (current, folders, onPick) =>
  ui().openSheet(close => <FolderPicker current={current} folders={folders} onPick={onPick} close={close} />)

export async function shareRoutine(routine) {
  const st = S()
  const bundle = buildRoutineBundle(st, routine)
  const json = JSON.stringify(bundle, null, 2)
  const slug = (routine?.name || 'routine').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'routine'
  const fileName = `opengym-${slug}-${todayISO()}.json`
  if (MOBILE) { try { await shareExport(json, fileName) } catch { /* dismissed */ } return }
  const blob = new Blob([json], { type: 'application/json' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fileName; a.click(); URL.revokeObjectURL(a.href)
  toast(t('Routine file saved — send it to a friend'))
}

/* ============================ share / print / import a plan ============================ */
export const planToolsSheet = () => ui().openSheet(close => <PlanTools close={close} />)

function PlanTools({ close }) {
  const st = useStore(s => s.S)
  const user = useStore(s => s.user)
  const fileRef = useRef(null)
  const hasRoutines = (st.routines || []).some(r => r.ex && r.ex.length)
  // O mesociclo do Plan Tools: o ativo e, sem ativo, o primeiro da biblioteca — a mesma escolha
  // que a visão crua faz (`pickMeso`). Sem isto, um perfil com mesociclos e `activeMeso` nulo não
  // teria seção nenhuma nesta folha.
  const activeMeso = pickMeso(st.mesos, null, st.activeMeso)

  const exportFile = async () => {
    const bundle = buildPlanBundle(st, user?.name ? t('{0}’s plan', user.name) : '')
    const json = JSON.stringify(bundle, null, 2)
    const name = 'opengym-plan-' + todayISO() + '.json'
    if (MOBILE) { try { await shareExport(json, name) } catch (e) { /* dismissed */ } close(); return }
    const blob = new Blob([json], { type: 'application/json' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href)
    close(); toast(t('Plan file saved — send it to a friend'))
  }
  const pickFile = ev => {
    const f = ev.target.files[0]; ev.target.value = ''; if (!f) return
    const rd = new FileReader()
    rd.onload = () => {
      try { const bundle = parsePlan(rd.result); close(); planImportSheet(bundle) }
      catch (e) { toast(t('Import failed: {0}', e.message)) }
    }
    rd.readAsText(f)
  }

  return <>
    <h3>{t('Share your plan')}</h3>
    <div className="muted small" style={{ marginBottom: 16 }}>{t('Send your routines to a friend, or put your week on paper.')}</div>
    <Button variant="primary" icon="upload" onClick={exportFile} disabled={!hasRoutines}>{t('Export plan file')}</Button>
    <div className="dim small" style={{ margin: '7px 2px 0', lineHeight: 1.4 }}>{t('A small file a friend imports into their own openGym — routines only, none of your workouts or weigh-ins.')}</div>
    {!MOBILE && <>
      <div style={{ height: 12 }} />
      <Button variant="tinted" icon="download" onClick={() => { close(); printPlan(st, user?.name || '') }} disabled={!hasRoutines}>{t('Print / Save as PDF')}</Button>
      <div className="dim small" style={{ margin: '7px 2px 0', lineHeight: 1.4 }}>{t('A clean one-page-per-plan printout — no exercise ever splits across a page.')}</div>
    </>}
    {!hasRoutines && <div className="dim small" style={{ margin: '12px 2px 0' }}>{t('Add an exercise to a routine first — an empty plan has nothing to share.')}</div>}
    {activeMeso && <>
      <h4 className="sec">{t('Mesocycle')}</h4>
      <Button variant="ghost" icon="upload" onClick={() => exportMeso(activeMeso, 'json')}>{t('Export mesocycle (JSON)')}</Button>
      <div style={{ height: 8 }} />
      <Button variant="ghost" icon="upload" onClick={() => exportMeso(activeMeso, 'csv')}>{t('Export mesocycle (CSV)')}</Button>
      <div style={{ height: 8 }} />
      <Button variant="ghost" icon="code" onClick={() => { close(); nav('/plan/raw?id=' + activeMeso.id) }}>{t('View JSON')}</Button>
      <div style={{ height: 8 }} />
      <Button variant="ghost" icon="pencil" onClick={() => { close(); nav('/plan/meso/' + activeMeso.id) }}>{t('Open the mesocycle')}</Button>
    </>}
    <h4 className="sec">{t('Got a plan from a friend?')}</h4>
    <Button variant="ghost" icon="folder" onClick={() => fileRef.current?.click()}>{t('Import a plan file')}</Button>
    <input ref={fileRef} type="file" accept="application/json,.json" onChange={pickFile} hidden />
  </>
}

export const planImportSheet = bundle => ui().openSheet(close => <PlanImport bundle={bundle} close={close} />)

function PlanImport({ bundle, close }) {
  const [schedule, setSchedule] = useState(false)
  const apply = () => {
    update(s => mergePlan(s, bundle, { schedule }))
    close()
    toast(t('Added {0} routines to your plan', bundle.routineCount))
    nav('/plan')
  }
  return <>
    <h3>{bundle.name ? t('Import “{0}”', bundle.name) : t('Import this plan')}</h3>
    <div className="muted small" style={{ marginBottom: 14 }}>
      {t(bundle.routineCount === 1 ? '{0} routine' : '{0} routines', bundle.routineCount)}
      {' · ' + exCount(bundle.exerciseCount)}
      {bundle.scheduledDays > 0
        ? ' · ' + t(bundle.scheduledDays === 1 ? 'scheduled on {0} day' : 'scheduled on {0} days', bundle.scheduledDays)
        : ''}
    </div>
    <div className="dim small" style={{ marginBottom: 14, lineHeight: 1.4 }}>{t('These are added as new routines — nothing you already have is changed.')}</div>
    {bundle.dropped > 0 && <div className="small" style={{ color: 'var(--yellow)', marginBottom: 14, lineHeight: 1.4 }}>
      {t(bundle.dropped === 1
        ? '{0} exercise in the file isn’t in your library and was left out.'
        : '{0} exercises in the file aren’t in your library and were left out.', bundle.dropped)}
    </div>}
    {bundle.scheduledDays > 0 && <div className="row between" style={{ padding: '10px 2px', borderTop: '1px solid var(--sep)', borderBottom: '1px solid var(--sep)', marginBottom: 16, gap: 12 }}>
      <div><div className="tt" style={{ fontSize: 15 }}>{t('Use this weekly schedule')}</div><div className="small dim">{t('Replaces your current Mon–Sun assignments.')}</div></div>
      <Switch checked={schedule} onChange={setSchedule} />
    </div>}
    <Button variant="primary" onClick={apply}>{t('Add to my plan')}</Button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>{t('Cancel')}</Button>
  </>
}

/* ============================ day override / assign ============================ */
function DayOverride({ iso, close }) {
  const st = useStore(s => s.S)
  const wd = new Date(iso + 'T12:00:00').getDay()
  const weeklyName = dayIdsOf(st.week[wd]).map(id => st.routines.find(r => r.id === id)?.name).filter(Boolean).join(' + ')
  const hasOvr = st.dayPlan[iso] !== undefined
  const effId = effectiveRoutineId(st, iso)
  const set = v => {
    update(s => { if (!v) delete s.dayPlan[iso]; else s.dayPlan[iso] = v })
    close()
    toast(v === '' ? t('Back to weekly plan') : v === 'rest' ? t('{0} set to rest', fmtDate(iso)) : t('{0} planned for {1}', (st.routines.find(r => r.id === v) || {}).name, fmtDate(iso)))
  }
  return <>
    <h3>{fmtDate(iso, true)}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Weekly plan:')} {weeklyName || t('Rest')}{hasOvr && <span style={{ color: 'var(--orange)' }}> · {t('changed for this day')}</span>}<br />{t('Sick, missed a day or want a different session? Pick what to train instead.')}</div>
    <div className="list">
      {st.routines.map(r => <div key={r.id} className="item" onClick={() => set(r.id)}>
        <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
        <div className="grow"><div className="tt">{r.name}</div><div className="ss">{exCount(r.ex.length)}</div></div>
        {effId === r.id && <Icon name="check" className="accent" />}</div>)}
      <div className="item" onClick={() => set('rest')}><span className="lrow-i flat" style={{ background: 'var(--surface-3)' }}><Icon name="moon" /></span><div className="grow"><div className="tt">{t('Rest / skip this day')}</div></div>{effId === null && <Icon name="check" className="accent" />}</div>
      {iso <= todayISO() && <div className="item" onClick={() => { close(); runSheet(null, iso) }}><span className="lrow-i flat"><Icon name="figureRun" /></span><div className="grow"><div className="tt">{t('Log a run on this day')}</div></div></div>}
      {hasOvr && <div className="item" onClick={() => set('')}><span className="lrow-i flat" style={{ background: 'var(--surface-3)' }}><Icon name="reset" /></span><div className="grow"><div className="tt">{t('Back to weekly plan')}</div></div></div>}
    </div>
  </>
}
export const dayOverrideSheet = iso => ui().openSheet(close => <DayOverride iso={iso} close={close} />)

function DayAssign({ day, close }) {
  const st = useStore(s => s.S)
  const [sel, setSel] = useState(() => dayIdsOf(st.week?.[day]).filter(id => st.routines.some(r => r.id === id)))
  const [mode, setMode] = useState(() => dayModeOf(st, day))
  const toggle = rid => setSel(cur => (cur.includes(rid) ? cur.filter(x => x !== rid) : [...cur, rid]))
  const commit = () => {
    update(s => {
      const encoded = encodeDayIds(sel)
      if (encoded === undefined) {
        delete s.week[day]
        if (s.weekMode) delete s.weekMode[day]
      } else {
        s.week[day] = encoded
        if (Array.isArray(encoded)) {
          s.weekMode = s.weekMode || {}
          s.weekMode[day] = mode
        } else if (s.weekMode) {
          delete s.weekMode[day]
        }
      }
    })
    close()
  }
  return <>
    <h3>{t(DAYN[day])}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Pick one routine, or more to train them together.')}</div>
    <div className="list">
      <button type="button" className="item" aria-pressed={!sel.length} onClick={() => setSel([])}>
        <span className="plan-ico rest"><Icon name="moon" /></span>
        <div className="grow"><div className="tt">{t('Rest day')}</div></div>
        {!sel.length && <Icon name="check" className="accent" />}
      </button>
      {st.routines.map(r => {
        const on = sel.includes(r.id)
        return <button type="button" key={r.id} className="item" aria-pressed={on} onClick={() => toggle(r.id)}>
          <span className={'plan-ico' + (on ? ' acc' : ' dim')}><Icon name={glyphOf(r.emoji)} /></span>
          <div className="grow"><div className="tt">{r.name}</div><div className="ss">{exCount(r.ex.length)}</div></div>
          {on && <Icon name="check" className="accent" />}
        </button>
      })}
    </div>
    {sel.length >= 2 && <div style={{ marginTop: 14 }}>
      <div className="row between" style={{ gap: 10 }}>
        <span className="small muted">{t('Train them')}</span>
        <Segmented className="seg-inline" options={[{ value: 'together', label: t('Together') }, { value: 'separate', label: t('Separately') }]} value={mode} onChange={setMode} />
      </div>
      <div className="dim small" style={{ marginTop: 6 }}>
        {mode === 'together' ? t('One workout, one after the other.') : t('Pick which one to start from Home.')}
      </div>
    </div>}
    <div style={{ height: 14 }} />
    <Button variant="primary" onClick={commit}>{t('Done')}</Button>
  </>
}
export const dayAssignSheet = day => ui().openSheet(close => <DayAssign day={day} close={close} />)

function RotationAdd({ close }) {
  const st = useStore(s => s.S)
  const inLoop = new Set(rotationItemsOf(st).map(x => x.rid))
  const add = rid => {
    update(s => {
      s.rotation = Array.isArray(s.rotation) ? s.rotation : []
      s.rotation.push({ id: uid(), rid, done: false })
    })
    close()
  }
  return <>
    <h3>{t('Add to the rotation')}</h3>
    <div className="list" style={{ marginTop: 10 }}>
      <button type="button" className="item" onClick={() => add('rest')}>
        <span className="plan-ico rest"><Icon name="moon" /></span>
        <div className="grow">
          <div className="tt">{t('Rest day')}</div>
          <div className="ss">{t('A day off before the next one')}</div>
        </div>
      </button>
      {st.routines.map(r => <button type="button" key={r.id} className="item" onClick={() => add(r.id)}>
        <span className="plan-ico dim"><Icon name={glyphOf(r.emoji)} /></span>
        <div className="grow">
          <div className="tt">{r.name}</div>
          <div className="ss">{inLoop.has(r.id) ? t('Already in the loop: adds it again') : exCount(r.ex.length)}</div>
        </div>
      </button>)}
    </div>
  </>
}
export const rotationAddSheet = () => ui().openSheet(close => <RotationAdd close={close} />)

/* ============================ workout detail ============================ */
function WorkoutDetail({ w, close }) {
  const st = useStore(s => s.S)
  return <>
    <h3>{w.name}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{[fmtDate(w.d, true), ...durPart(w.end - w.start), fmtVol(w.vol, st.unit), ...(w.bw ? [fmtNum(w.bw) + ' ' + st.unit] : [])].join(' · ')}</div>
    {w.entries.map((e, i) => {
      const ex = EXIDX[e.id]
      return <div key={i} className="row" style={{ marginBottom: 12, alignItems: 'flex-start' }}>
        {ex && <Thumb ex={ex} />}
        <div className="grow"><div className="tt capitalize" style={{ fontWeight: 600 }}>{ex ? exName(ex) : (e.n || e.id)} {w.prs && w.prs.includes(e.id) && <span className="pr"><Icon name="trophy" />PR</span>}</div>
          <div className="ss">{e.sets.filter(s => s.done).map(s => setLabel(e.id, s, e.target, st)).join('  ·  ') || t('no sets')}</div></div>
      </div>
    })}
    <Button variant="tinted" icon="pencil" onClick={() => { close(); nav('/history/w/' + w.id) }}>{t('Edit workout')}</Button>
    <div style={{ height: 8 }} />
    <Button variant="danger" onClick={() => confirmSheet({ title: t('Delete workout?'), message: t('This removes it from your history for good.'), confirmText: t('Delete'), danger: true, onConfirm: () => {
      // Apagar mexe no melhor peso dos exercicios do treino: deixar a chave como esta apontaria
      // para um treino que nao existe mais, e aquele exercicio nunca mais teria o melhor peso
      // corrigido para baixo (lib/workout-edit.js, removeWorkout).
      update(s => {
        const res = removeWorkout(s, w.id)
        if (!res) return
        s.workouts = res.workouts
        s.exWeights = res.exWeights
      })
      close(); toast(t('Workout deleted'))
    } })}>{t('Delete workout')}</Button>
  </>
}
export const workoutDetailSheet = w => ui().openSheet(close => <WorkoutDetail w={w} close={close} />)

/* ============================ edicao de um treino finalizado ============================ */
/* Seletor do dia do treino. Calendario do proprio app, e nao `<input type="date">`: o app nao
   declara `color-scheme`, entao o controle nativo apareceria com o visual claro do sistema no
   meio de uma tela escura. Dias futuros ficam desabilitados — um treino que ainda nao aconteceu
   entraria no mapa de calor e na semana corrente. */
function WorkoutDate({ iso, onPick, close }) {
  const [cur, setCur] = useState(() => { const d = new Date(iso + 'T12:00:00'); d.setDate(1); return d })
  const [sel, setSel] = useState(iso)
  const y = cur.getFullYear(), mo = cur.getMonth()
  const today = todayISO()
  const startOffset = (new Date(y, mo, 1).getDay() + 6) % 7
  const daysIn = new Date(y, mo + 1, 0).getDate()
  const cells = []
  for (let i = 0; i < startOffset; i++) cells.push(<div key={'e' + i} />)
  for (let d = 1; d <= daysIn; d++) {
    const dayIso = y + '-' + String(mo + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0')
    const future = dayIso > today
    cells.push(<button key={d} disabled={future}
      className={'cal-d' + (dayIso === sel ? ' has' : '') + (dayIso === today ? ' today' : '')}
      style={future ? { opacity: .3 } : null}
      onClick={() => setSel(dayIso)}><span>{d}</span><i /></button>)
  }
  const ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return isoOf(d) }
  return <>
    <h3>{t('Workout date')}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Pick the day this workout happened — today or earlier.')}</div>
    <div className="chips" style={{ marginBottom: 12 }}>
      <button className={'chip' + (sel === today ? ' on' : '')} onClick={() => setSel(today)}>{t('Today')}</button>
      <button className={'chip' + (sel === ago(1) ? ' on' : '')} onClick={() => setSel(ago(1))}>{t('Yesterday')}</button>
      <button className={'chip' + (sel === ago(2) ? ' on' : '')} onClick={() => setSel(ago(2))}>{t('{0} days ago', 2)}</button>
    </div>
    <div className="row between" style={{ marginBottom: 2 }}>
      <button className="iconbtn" onClick={() => setCur(new Date(y, mo - 1, 1))} aria-label="Previous month"><Icon name="chevronLeft" /></button>
      <h3 style={{ margin: 0 }}>{t(MONTHS_LONG[mo])} {y}</h3>
      <button className="iconbtn" onClick={() => setCur(new Date(y, mo + 1, 1))} aria-label="Next month"><Icon name="chevronRight" /></button>
    </div>
    <div className="cal-grid">{['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(l => <div key={l} className="cal-h">{t(l)}</div>)}{cells}</div>
    <div style={{ height: 14 }} />
    <Button variant="primary" onClick={() => { close(); onPick(sel) }}>{t('Save date')}</Button>
  </>
}
export const workoutDateSheet = (iso, onPick) => ui().openSheet(close => <WorkoutDate iso={iso} onPick={onPick} close={close} />)

/* ============================ corrida (views/RunEdit.jsx) ============================ */
// A criação e edição de corrida vivem em tela própria (`/run/new` e `/run/:id`). Este atalho
// fecha as folhas abertas (Calendar / DayOverride) e navega para lá.
export const runSheet = (id = null, day = null) => {
  ui().closeAll()
  nav(id ? '/run/' + id : day ? '/run/new?day=' + day : '/run/new')
}

/* A folha de unidade do treino grava em `S.active` E na rotina de origem; aqui o alvo e o rascunho
   de um treino JA finalizado, e a rotina nao pode ser tocada. O numero nao e convertido: `200`
   continua `200` — a regra da BACKLOG-01. */
function WorkoutUnit({ value, onPick, close }) {
  const [v, setV] = useState(value)
  return <>
    <h3>{t('Weight unit')}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Changes how these numbers are read. The numbers themselves stay as they are.')}</div>
    <Segmented value={v || ''} onChange={setV}
      options={[{ value: '', label: t('Profile default') }, { value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }]} />
    <div style={{ height: 14 }} />
    <Button variant="primary" onClick={() => { close(); onPick(v || null) }}>{t('Save')}</Button>
  </>
}
export const workoutUnitSheet = (value, onPick) => ui().openSheet(close => <WorkoutUnit value={value} onPick={onPick} close={close} />)

/* ============================ calendar ============================ */
// Lista do dia: a folha que o Calendar já abria para vários treinos, agora com as corridas depois.
function DayList({ iso, ws, close }) {
  const st = useStore(s => s.S)
  const runs = runsOn(st, iso)
  return <><h3>{fmtDate(iso, true)}</h3><div className="list">
    {ws.map(w => <WorkoutRow key={w.id} w={w} onClick={() => { close(); workoutDetailSheet(w) }} />)}
    {runs.map(x => <RunRow key={x.id} run={x} showDate={false} onClick={() => { close(); runSheet(x.id) }} />)}
    {iso <= todayISO() && <div className="item" onClick={() => { close(); runSheet(null, iso) }}><span className="lrow-i flat"><Icon name="figureRun" /></span><div className="grow"><div className="tt">{t('Log a run on this day')}</div></div></div>}
  </div></>
}
export const dayListSheet = (iso, ws = []) => ui().openSheet(close => <DayList iso={iso} ws={ws} close={close} />)
function Calendar({ start, close }) {
  const st = useStore(s => s.S)
  const [cur, setCur] = useState(() => { const d = start ? new Date(start) : new Date(); d.setDate(1); return d })
  const y = cur.getFullYear(), mo = cur.getMonth()
  const byDay = {}
  st.workouts.forEach(w => (byDay[w.d] = byDay[w.d] || []).push(w))
  const rDays = runDays(st)
  const startOffset = (new Date(y, mo, 1).getDay() + 6) % 7
  const daysIn = new Date(y, mo + 1, 0).getDate()
  const monthWs = st.workouts.filter(w => w.d.startsWith(y + '-' + String(mo + 1).padStart(2, '0')))
  const monthVol = monthWs.reduce((a, w) => a + (w.vol || 0), 0)
  const monthMs = monthWs.reduce((a, w) => a + Math.max(0, (w.end || w.start) - w.start), 0)
  const cells = []
  for (let i = 0; i < startOffset; i++) cells.push(<div key={'e' + i} />)
  for (let d = 1; d <= daysIn; d++) {
    const iso = y + '-' + String(mo + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0')
    const ws = byDay[iso], effId = effectiveRoutineId(st, iso), ovr = st.dayPlan[iso] !== undefined
    const dotCls = ws ? 'done' : ovr && effId ? 'ovr' : effId ? 'plan' : ''
    const ran = rDays.has(iso)
    cells.push(<button key={d} className={'cal-d' + (ws ? ' has' : '') + (iso === todayISO() ? ' today' : '')} onClick={() => {
      if (!ws && !ran) { close(); dayOverrideSheet(iso); return }
      if (ws && ws.length === 1 && !ran) { close(); workoutDetailSheet(ws[0]); return }
      close(); ui().openSheet(c2 => <DayList iso={iso} ws={ws || []} close={c2} />)
    }}><span>{d}</span><span className="cal-dots"><i className={dotCls} />{ran && <i className="run" />}</span></button>)
  }
  return <>
    <div className="row between" style={{ marginBottom: 2 }}>
      <button className="iconbtn" onClick={() => setCur(new Date(y, mo - 1, 1))} aria-label="Previous month"><Icon name="chevronLeft" /></button>
      <h3 style={{ margin: 0 }}>{t(MONTHS_LONG[mo])} {y}</h3>
      <button className="iconbtn" onClick={() => setCur(new Date(y, mo + 1, 1))} aria-label="Next month"><Icon name="chevronRight" /></button>
    </div>
    <div className="small muted" style={{ textAlign: 'center' }}>{monthWs.length ? `${t(monthWs.length === 1 ? '{0} workout' : '{0} workouts', monthWs.length)} · ${fmtDur(monthMs)} · ${fmtVol(monthVol, st.unit)}` : t('No workouts this month')}</div>
    <div className="cal-grid">{['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(l => <div key={l} className="cal-h">{t(l)}</div>)}{cells}</div>
    <div className="cal-legend">
      <span><i style={{ background: 'var(--acc)' }} />{t('Trained')}</span>
      <span><i style={{ background: 'var(--label-3)' }} />{t('Planned')}</span>
      <span><i style={{ background: 'var(--orange)' }} />{t('Rescheduled')}</span>
      <span><i style={{ background: 'var(--blue)' }} />{t('Run')}</span>
    </div>
    <div className="small dim" style={{ textAlign: 'center', marginTop: 10 }}>{t('Tap a trained day for details · tap any other day to plan a session')}</div>
  </>
}
export const calendarSheet = start => ui().openSheet(close => <Calendar start={start} close={close} />)

/* shared small workout row (used in lists) */
export function WorkoutRow({ w, onClick }) {
  const st = useStore(s => s.S)
  const glyph = glyphOf((st.routines.find(r => r.id === w.routineId) || {}).emoji)
  return <div className="item" onClick={onClick}>
    <span className="lrow-i" style={{ width: 34, height: 34, borderRadius: 'var(--r-sm)', fontSize: 19 }}><Icon name={glyph} /></span>
    <div className="grow"><div className="tt">{w.name}</div>
      <div className="ss">{[fmtDate(w.d, true), ...durPart(w.end - w.start), t('{0} sets', setsDone(w)), fmtVol(w.vol, st.unit)].join(' · ')}</div></div>
    {w.prs && w.prs.length > 0 && <span className="pr"><Icon name="trophy" />{w.prs.length} PR</span>}
    <Icon name="chevronRight" className="chev" />
  </div>
}

/* ============================ workout lifecycle ============================ */
export function startFlow(routineId) {
  // Quick check-in removed by product decision (spec: spec_remover_quick_checkin.md) —
  // tapping a workout starts it immediately. beginWorkout already tolerates a missing bw.
  beginWorkout(routineId)
}
export function startDayFlow(routines, mode = 'together') {
  if (!routines || !routines.length) { startFlow(null); return }
  if (routines.length === 1) { startFlow(routines[0].id); return }
  if (mode === 'separate') {
    ui().openSheet(close => <>
      <h3>{t('Which workout today?')}</h3>
      <div className="list" style={{ marginTop: 10 }}>
        {routines.map(r => <button type="button" key={r.id} className="item" onClick={() => { close(); startFlow(r.id) }}>
          <span className="plan-ico acc"><Icon name={glyphOf(r.emoji)} /></span>
          <div className="grow"><div className="tt">{r.name}</div><div className="ss">{exCount(r.ex.length)}</div></div>
          <Icon name="chevronRight" className="chev" />
        </button>)}
      </div>
    </>)
    return
  }
  beginCombinedWorkout(routines.map(r => r.id))
}
export function beginCombinedWorkout(routineIds, bw) {
  const st = S()
  const rs = (routineIds || []).map(id => st.routines.find(x => x.id === id)).filter(Boolean)
  if (!rs.length) { beginWorkout(null, bw); return }
  if (rs.length === 1) { beginWorkout(rs[0].id, bw); return }
  const entries = rs.flatMap(r => (r.ex || []).map(cfg => {
    const entry = { id: cfg.id, sg: cfg.sg, target: withoutNote(cfg), setsTagged: true, sets: buildSets(st, cfg) }
    if (isValidRest(cfg.restSec)) entry.restSec = cfg.restSec
    return entry
  }))
  update(s => {
    s.active = {
      id: uid(), d: todayISO(), start: Date.now(),
      routineId: rs[0].id, routineIds: rs.map(r => r.id),
      name: rs.map(r => r.name).join(' + '), bw: bw || null, cur: 0, entries
    }
  })
  useUI.getState().stopRest()
  nav('/workout')
}
export function beginWorkout(routineId, bw) {
  const st = S()
  const r = routineId ? st.routines.find(x => x.id === routineId) : null
  // The prescription is applied as the session is built, so you walk up to the bar with the
  // right weight already on the screen instead of being told about it afterwards. `plan` is
  // kept on the entry purely so the workout can explain the number it chose.
  const entries = (r ? r.ex : []).map(cfg => {
    const entry = { id: cfg.id, sg: cfg.sg, target: withoutNote(cfg), setsTagged: true, sets: buildSets(st, cfg) }
    if(isValidRest(cfg.restSec)) entry.restSec = cfg.restSec
    return entry
  })
  update(s => {
    s.active = { id: uid(), d: todayISO(), start: Date.now(), routineId, name: r ? r.name : t('Freestyle'), bw: bw || null, cur: 0, entries }
  })
  useUI.getState().stopRest()
  nav('/workout')
}
function TopWeight({ entryIdx, close }) {
  const st = useStore(s => s.S)
  const A = st.active
  // The workout can end underneath this sheet: finishing from the last exercise clears
  // `active`, and this re-renders before the sheet is torn down. Everything below is
  // read defensively and the sheet dismisses itself — reading A.entries straight took
  // the whole app down with it. Hooks still run unconditionally, so the bail-out has
  // to sit after every one of them.
  const entry = A ? A.entries[entryIdx] : null
  const ex = entry && EXIDX[entry.id]
  const maxSet = entry ? Math.max(0, ...entry.sets.filter(s => s.done).map(s => s.w || 0)) : 0
  const prevBest = entry ? Math.max((st.exWeights[entry.id] || {}).w || 0, bestWeightFor(st, entry.id)) : 0
  const [v, setV] = useState(entry ? (Math.max(maxSet, prevBest) || entry.target.weight || 0) : 0)
  useEffect(() => { if (!entry) close() }, [!entry])

  const units = supersetUnits(A ? A.entries : [])
  // Rename do BACKLOG-01: o array de superset era `unit`, e `unit` passa a ser a unidade.
  // Sem isso o nome fica sombreado, `supDone` lê a string e `supUnit.length > 1` vira sempre
  // verdadeiro ('lb'.length === 2).
  const supUnit = entry ? unitOf(units, entryIdx) : []
  const supDone = !!entry && supUnit.every(i => A.entries[i].sets.every(s => s.done))
  const supIdx = units.findIndex(u => u === supUnit)
  const isLastUnit = supIdx === units.length - 1
  const unit = entry ? unitOfEntry(entry, st) : normUnit(st.unit)          // BACKLOG-01
  if (!entry || !ex) return null

  const commit = advance => {
    const n = Math.round((v || 0) * 10) / 10
    if (!isFinite(n) || n < 0) { toast(t('Enter a valid weight')); return }
    update(s => {
      s.active.entries[entryIdx].topW = n
      const cur = s.exWeights[entry.id]
      s.exWeights[entry.id] = { w: Math.max(n, cur ? cur.w : 0), d: todayISO() }
    })
    close()
    if (advance && supDone) {
      if (isLastUnit) workoutCompleteSheet()               // whole workout done → finish/continue prompt
      else update(s => { s.active.cur = units[supIdx + 1][0] })
    } else toast(t('Tracked for this exercise: {0}', fmtNum(S().exWeights[entry.id].w) + ' ' + unit))
  }
  return <>
    <h3 className="capitalize row" style={{ gap: 8 }}><Icon name="checkCircle" style={{ color: 'var(--acc)' }} />{t('{0} done', exName(ex))}</h3>
    <div className="muted small">{t('Confirm the weight you worked with — it is saved for this exercise and used when a routine prescribes no load.')}{!supDone && supUnit.length > 1 ? ' ' + t('Then finish the superset partner.') : ''}</div>
    <WeightInput value={v} setValue={setV} unit={unit} />
    <div style={{ height: 10 }} />
    {prevBest > 0 ? <div className="small dim" style={{ textAlign: 'center', marginBottom: 12 }}>{t('Previous best:')} {fmtNum(prevBest)} {unit}{maxSet > prevBest && <span style={{ color: 'var(--yellow)' }}> — {t('new record!')}</span>}</div> : <div style={{ height: 4 }} />}
    {supDone ? <>
      <Button variant="primary" trailingIcon={isLastUnit ? null : 'chevronRight'} onClick={() => commit(true)}>{isLastUnit ? t('Save') : t('Save & next exercise')}</Button>
      <div style={{ height: 8 }} /><Button variant="ghost" className="dim" onClick={() => commit(false)}>{t('Just close')}</Button>
    </> : <Button variant="primary" onClick={() => commit(false)}>{t('Save weight')}</Button>}
  </>
}
export const topWeightSheet = entryIdx => ui().openSheet(close => <TopWeight entryIdx={entryIdx} close={close} />)

// Shown when the last exercise's last set is checked — finish, or keep going.
function WorkoutComplete({ close }) {
  return <div style={{ textAlign: 'center', padding: '8px 0' }}>
    <div style={{ fontSize: 44, display: 'flex', justifyContent: 'center', color: 'var(--acc)' }}><Icon name="checkCircle" /></div>
    <h3 style={{ margin: '8px 0' }}>{t("That's the whole workout!")}</h3>
    <div className="muted small" style={{ marginBottom: 16 }}>{t('Every exercise done — great work. Finish up, or keep going and add another exercise.')}</div>
    <Button variant="primary" icon="flag" onClick={() => { close(); finishWorkout() }}>{t('Finish workout')}</Button>
    <div style={{ height: 8 }} />
    <Button onClick={() => { close(); useUI.getState().toast(t('Keep going — tap “+ Add exercise” below')) }}>{t('Continue workout')}</Button>
  </div>
}
export const workoutCompleteSheet = () => ui().openSheet(close => <WorkoutComplete close={close} />, { kind: 'center' })

function FinishSummary({ w, prs, e1prs = [], close }) {
  const st = useStore(s => s.S)
  return <div style={{ textAlign: 'center', padding: '8px 0' }}>
    <div style={{ fontSize: 44, display: 'flex', justifyContent: 'center', color: 'var(--acc)' }}><Icon name="trophy" /></div>
    <h3 style={{ margin: '8px 0' }}>{t('Workout complete!')}</h3>
    <div className="tiles" style={{ textAlign: 'left' }}>
      <div className="tile"><div className="l">{t('Duration')}</div><div className="v" style={{ fontSize: '1.1rem' }}>{fmtDur(w.end - w.start)}</div></div>
      <div className="tile"><div className="l">{t('Volume')}</div><div className="v" style={{ fontSize: '1.1rem' }}>{fmtVol(w.vol, st.unit)}</div></div>
      <div className="tile"><div className="l">{t('Sets')}</div><div className="v" style={{ fontSize: '1.1rem' }}>{setsDone(w)}</div></div>
      <div className="tile"><div className="l">{t('PRs')}</div><div className="v" style={{ fontSize: 20 }}>{prs.length || '—'}</div></div>
    </div>
    {(prs.length > 0 || e1prs.length > 0) && <div style={{ textAlign: 'left', marginBottom: 12 }}>
      {prs.map(id => <div key={id} className="small accent capitalize row" style={{ gap: 5 }}><Icon name="trophy" style={{ fontSize: 13 }} />{t('New PR:')} {EXIDX[id] ? exName(EXIDX[id]) : id}</div>)}
      {e1prs.map(p => <div key={p.id} className="small accent capitalize row" style={{ gap: 5 }}><Icon name="chartLine" style={{ fontSize: 13 }} />{t('Best estimated 1RM:')} {EXIDX[p.id] ? exName(EXIDX[p.id]) : p.id} · {fmtNum(p.est)} {unitOfEntry((st.active?.entries || []).find(e => e.id === p.id) || {}, st)}</div>)}
    </div>}
    <h4 className="sec" style={{ textAlign: 'left' }}>{t('What you just trained')}</h4>
    <BodyMap load={loadOfWorkouts([w])} body={st.body} />
    <div style={{ height: 14 }} />
    <Button variant="primary" onClick={() => { close(); nav('/home') }}>{t('Nice!')}</Button>
  </div>
}
export function finishWorkout() {
  const A = S().active
  if (!A) return
  const done = setsDoneActive(A)
  const total = A.entries.reduce((n, e) => n + e.sets.length, 0)
  if (!done) { confirmSheet({ title: t('Nothing logged yet'), message: t('You haven’t checked off any sets. Finish the workout anyway?'), confirmText: t('Finish anyway'), onConfirm: doFinishWorkout }); return }
  if (done < total) { confirmSheet({ title: t('Finish early?'), message: t(total - done === 1 ? '{0} set still unchecked. Finish the workout now?' : '{0} sets still unchecked. Finish the workout now?', total - done), confirmText: t('Finish workout'), onConfirm: doFinishWorkout }); return }
  doFinishWorkout()
}
function doFinishWorkout() {
  const st = S()
  const A = st.active
  if (!A) return
  const prs = []
  const e1prs = []
  A.entries.forEach(e => {
    const mx = Math.max(0, ...e.sets.filter(s => s.done && resolveRoleClass(s.role, st.customSetRoles) !== 'prep').map(s => s.w))
    if (mx > 0 && mx > bestWeightFor(st, e.id)) prs.push(e.id)
    // A heavier estimate without a heavier top set is its own kind of progress —
    // same weight for more reps. Reported separately so it can't be read as a load PR.
    const rec = is1RMRecord(st, e.id, e)
    if (rec && !prs.includes(e.id)) e1prs.push({ id: e.id, ...rec })
  })
  const w = {
    id: A.id, d: A.d, start: A.start, end: Date.now(), routineId: A.routineId, name: A.name, bw: A.bw,
    // `target` (what the session prescribed) is kept alongside the sets: without it a
    // finished workout cannot say whether it hit its reps, and a timed session reads back
    // as "0 reps". It is what the progression engine works from.
    entries: A.entries.map(e => ({ id: e.id, sets: e.sets, topW: e.topW || null, target: e.target || null, ...(e.note ? { note: e.note } : {}) })).filter(e => e.sets.some(s => s.done)),
    prs
  }
  w.vol = workoutVolume(w, st)
  update(s => {
    w.entries.forEach(e => {
      const mx = Math.max(0, ...e.sets.filter(x => x.done && resolveRoleClass(x.role, st.customSetRoles) !== 'prep').map(x => x.w || 0), e.topW || 0)
      if (mx > 0) { const cur = s.exWeights[e.id]; if (!cur || mx > cur.w) s.exWeights[e.id] = { w: mx, d: w.d } }
    })
    s.workouts.push(w)
    advanceRotationOnFinish(s, A.routineIds || A.routineId)
    s.active = null
  })
  useUI.getState().stopRest()
  beep(snd(), 880, 0.15); beep(snd(), 1100, 0.15, 0.18); beep(snd(), 1320, 0.3, 0.36)
  ui().openSheet(close => <FinishSummary w={w} prs={prs} e1prs={e1prs} close={close} />, { kind: 'center', locked: true })
}

/* ============================ mesocycles ============================ */
// O mesociclo no app: biblioteca (S.mesos) + um ativo (S.activeMeso). O app escreve pelo caminho
// normal do estado; as rotas /api/plan/meso são do assistente. Nada é apagado: trocar de ativo só
// move o ponteiro, e o "voltar ao anterior" é o mesmo helper de ativação.

/** Export do mesociclo — o mesmo caminho do `exportFile` do PlanTools. */
export async function exportMeso(meso, ext) {
  const text = ext === 'csv' ? mesoToCSV(meso) : mesoToJSON(meso)
  const name = mesoFileName(meso, ext)
  if (MOBILE) { try { await shareExport(text, name) } catch { /* dismissed */ } return }
  const blob = new Blob([text], { type: ext === 'csv' ? 'text/csv' : 'application/json' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click()
  URL.revokeObjectURL(a.href)
}

/** Ativação, com o aviso. Usada pelo painel, pela lista, pela tela e pelo import. */
export function activateMeso(id) {
  update(s => {
    if (!activateMesoState(s, id, 'user')) return
    // UM aviso só: o toast guarda uma mensagem e a segunda substitui a primeira na hora — dois
    // `toast()` seguidos faziam o usuário nunca ver qual mesociclo passou a valer. A nota da
    // semana publicada virou linha fixa (na folha e na tela), que é onde ela é lida.
    toast(t('{0} is now your mesocycle', (s.mesos.find(m => m.id === id) || {}).name))
  })
}

/** A nota que era o segundo toast, agora fixa onde a ativação acontece. */
const WEEK_NOTE = 'Your published week stays as it is until the next publication.'

/**
 * Apagar um mesociclo. O caminho é o do app — `update()` e o push normal do estado —, o mesmo da
 * criação e da edição; a rota `DELETE /api/plan/meso/:id` existe para o assistente. O aviso muda
 * quando o mesociclo apagado era o ativo, porque aí o efeito é outro: fica sem nenhum em uso.
 * Um toast só (dois seguidos, o segundo substitui o primeiro e o usuário não lê nenhum).
 */
export function deleteMeso(meso) {
  const active = S().activeMeso === meso.id
  confirmSheet({
    title: t('Delete “{0}”?', meso.name),
    message: active
      ? t('This is your active mesocycle. Nothing is active after this, and it cannot be undone.')
      : t('It leaves your library, here and on your other devices. This cannot be undone.'),
    confirmText: t('Delete'), danger: true,
    onConfirm: () => {
      if (!(S().mesos || []).some(m => m.id === meso.id)) return
      update(s => { removeMesoState(s, meso.id) })
      toast(active ? t('{0} deleted. No active mesocycle.', meso.name) : t('{0} deleted', meso.name))
    }
  })
}

export const mesoListSheet = () => ui().openSheet(close => <MesoList close={close} />)

function MesoList({ close }) {
  const st = useStore(s => s.S)
  const today = todayInMeso()
  const fileRef = useRef(null)
  // Ativo no topo, o resto por data de início decrescente.
  const list = [...(st.mesos || [])].sort((a, b) =>
    a.id === st.activeMeso ? -1 : b.id === st.activeMeso ? 1 : (b.start || '').localeCompare(a.start || ''))
  // Um toque ATIVA; o `>` (alvo próprio, com stopPropagation) abre a tela; a lixeira apaga, com
  // confirmação. O aviso vermelho fica discreto — apagar mesociclo é raro, não é a ação da linha.
  const open = id => { close(); nav('/plan/meso/' + id) }
  return <>
    <h3>{t('Mesocycles')}</h3>
    {list.length ? <div className="list">
      {list.map(m => {
        const s = mesoState(m, today)
        return <div key={m.id} className="item" onClick={() => activateMeso(m.id)}>
          <div className="grow">
            <div className="tt">{m.name}</div>
            <div className="ss">{fmtDate(m.start)} – {fmtDate(m.end)} · {t(s === 'ended' ? 'ended' : s === 'future' ? 'starts soon' : 'in progress')}</div>
          </div>
          {m.id === st.activeMeso && <Icon name="check" className="accent" />}
          <button className="iconbtn" style={{ width: 32, height: 30, borderRadius: 'var(--r-sm)', color: 'var(--red)' }}
            onClick={e => { e.stopPropagation(); deleteMeso(m) }}
            aria-label={t('Delete')}>
            <Icon name="trash" /></button>
          <button className="iconbtn" onClick={e => { e.stopPropagation(); open(m.id) }} aria-label={t('Open')}>
            <Icon name="chevronRight" /></button>
        </div>
      })}
    </div> : <div className="muted small" style={{ marginBottom: 14 }}>{t('No mesocycle yet')}</div>}
    <div style={{ height: 12 }} />
    <Button variant="primary" icon="plus" onClick={() => { close(); mesoFormSheet({}) }}>{t('New mesocycle')}</Button>
    <div style={{ height: 8 }} />
    <Button variant="tinted" icon="folder" onClick={() => fileRef.current?.click()}>{t('Import a mesocycle file')}</Button>
    <input ref={fileRef} type="file" accept={MESO_ACCEPT} hidden
      onChange={ev => { const f = ev.target.files[0]; ev.target.value = ''; if (f) { close(); importMesoFile(f) } }} />
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>{t('Cancel')}</Button>
    <div className="dim small" style={{ margin: '12px 2px 0', lineHeight: 1.45 }}>{t(WEEK_NOTE)}</div>
  </>
}

/** Lê o arquivo e abre o resumo — mesmo caminho do `importFromApp`. */
export function importMesoFile(file) {
  if (file.size > MAX_FILE_BYTES) { toast(t('That file is too large')); return }
  const rd = new FileReader()
  rd.onload = () => {
    let parsed
    try { parsed = parseMesoFile(String(rd.result), file.name) }
    catch { toast(t('Could not read that file')); return }
    if (parsed.errors.includes('empty')) { toast(t('That file is empty')); return }
    if (parsed.errors.includes('json') || parsed.errors.includes('csv')) { toast(t('Could not read that file')); return }
    if (!parsed.mesos.length) { toast(t('That file has no mesocycle in it')); return }
    ui().openSheet(close => <MesoImport parsed={parsed} close={close} />)
  }
  rd.onerror = () => toast(t('Could not read that file'))
  rd.readAsText(file)
}

function MesoImport({ parsed, close }) {
  const st = useStore(s => s.S)
  const clashes = parsed.mesos.filter(m => (st.mesos || []).some(x => x.id === m.id))
  // Teto da biblioteca conferido aqui também: o arquivo pode ter até 2 MB e nada impede 60
  // mesociclos nele. Os que não couberem são recusados PELO NOME, não engolidos.
  const room = Math.max(0, LIMITS.library - ((st.mesos || []).length - clashes.length))
  const fits = parsed.mesos.slice(0, room)
  const overflow = parsed.mesos.slice(room)
  const first = fits[0]

  const doImport = () => {
    update(s => {
      for (const m of fits) {
        const i = s.mesos.findIndex(x => x.id === m.id)
        if (i >= 0) s.mesos[i] = m; else s.mesos.push(m)
      }
    })
    close()
    toast(t(fits.length === 1 ? '{0} imported' : '{0} mesocycles imported', fits.length))
    if (first) confirmSheet({
      title: t('Activate it now?'), message: first.name, confirmText: t('Activate'),
      onConfirm: () => activateMeso(first.id)
    })
  }

  const extras = first ? extrasOf(first).length : 0
  return <>
    <h3>{t('Import mesocycle')}</h3>
    <div className="muted small" style={{ marginBottom: 14 }}>
      {t('{0} mesocycles imported', fits.length)}
      {first ? ' · ' + fmtDate(first.start) + ' → ' + fmtDate(first.end) : ''}
    </div>
    <div className="tiles" style={{ textAlign: 'left' }}>
      <div className="tile"><div className="l">{t('Mesocycles')}</div><div className="v" style={{ fontSize: '1.1rem' }}>{fits.length}</div></div>
      <div className="tile"><div className="l">{t('Weeks')}</div><div className="v" style={{ fontSize: '1.1rem' }}>{first ? first.weeks.length : 0}</div></div>
      <div className="tile"><div className="l">{t('Rules')}</div><div className="v" style={{ fontSize: '1.1rem' }}>{first ? Object.keys(first.rules || {}).length : 0}</div></div>
      <div className="tile"><div className="l">{t('Extras')}</div><div className="v" style={{ fontSize: '1.1rem' }}>{extras}</div></div>
    </div>
    {parsed.notes.map((n, i) => <div key={i} className="small dim" style={{ marginBottom: 6, lineHeight: 1.4 }}>ℹ {noteText(n, t)}</div>)}
    {parsed.refused.length > 0 && <div className="small" style={{ color: 'var(--yellow)', marginBottom: 10, lineHeight: 1.4 }}>
      {t('{0} item(s) without a name or a date were left out: {1}',
        parsed.refused.length, parsed.refused.map(r => '#' + r.index).join(', '))}
    </div>}
    {overflow.length > 0 && <div className="small" style={{ color: 'var(--yellow)', marginBottom: 10, lineHeight: 1.4 }}>
      {t('{0} mesocycles do not fit in the library (limit of 40): {1}',
        overflow.length, overflow.map(m => m.name).join(', '))}
    </div>}
    {clashes.length > 0 && <div className="small" style={{ color: 'var(--yellow)', marginBottom: 10, lineHeight: 1.4 }}>
      {clashes.map(m => t('{0} already exists', m.name)).join(' · ')}
    </div>}
    <Button variant="primary" disabled={!fits.length} onClick={doImport}>
      {clashes.length ? t('Replace') : t('Import')}
    </Button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>{t('Cancel')}</Button>
  </>
}

/** Menu do mesociclo (⋯): vale para o ativo e para qualquer um da lista. */
export const mesoActionsSheet = meso => ui().openSheet(close => <MesoActions meso={meso} close={close} />)

function MesoActions({ meso, close }) {
  const st = useStore(s => s.S)
  const active = st.activeMeso === meso.id
  return <>
    <h3>{meso.name}</h3>
    <div className="muted small" style={{ marginBottom: 14 }}>
      {fmtDate(meso.start)} – {fmtDate(meso.end)} · {t('{0} weeks', meso.weeks.length)}
    </div>
    {!active && <>
      <Button variant="primary" icon="check" onClick={() => { close(); activateMeso(meso.id) }}>{t('Activate this mesocycle')}</Button>
      <div className="dim small" style={{ margin: '7px 2px 0', lineHeight: 1.45 }}>{t(WEEK_NOTE)}</div>
      <div style={{ height: 12 }} />
    </>}
    <Button variant="tinted" icon="pencil" onClick={() => { close(); mesoFormSheet({ meso }) }}>{t('Edit')}</Button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" icon="upload" onClick={() => { close(); exportMeso(meso, 'json') }}>{t('Export mesocycle (JSON)')}</Button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" icon="upload" onClick={() => { close(); exportMeso(meso, 'csv') }}>{t('Export mesocycle (CSV)')}</Button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" icon="code" onClick={() => { close(); nav('/plan/raw?id=' + meso.id) }}>{t('View JSON')}</Button>
  </>
}

/** Criar (sem `meso`) ou editar (com `meso`). Molde: o `CustomExForm`. */
export const mesoFormSheet = (opts = {}) =>
  ui().openSheet(close => <MesoForm meso={opts.meso || null} close={close} />)

function MesoForm({ meso, close }) {
  const base = meso
  const [name, setName] = useState(base?.name || '')
  const [start, setStart] = useState(base?.start || todayISO())
  const [count, setCount] = useState(base ? base.weeks.length : 4)     // só a criação usa
  const [goal, setGoal] = useState(base?.goal || '')
  const [focusL, setFocusL] = useState(base?.priorities?.lower || '')
  const [focusU, setFocusU] = useState(base?.priorities?.upper || '')
  const [reps, setReps] = useState(base?.rules?.['Reps alvo'] || '')
  const [phases, setPhases] = useState(() => Object.fromEntries((base?.weeks || []).map(w => [w.n, w.phase])))
  // Só o campo que o usuário mexeu é gravado; o resto do objeto passa byte a byte. Sem isto,
  // editar o nome apagaria as nove regras e as prioridades que o coach escreveu.
  const dirty = useRef(new Set())
  const touch = (k, setter) => v => { dirty.current.add(k); setter(v) }

  const badStart = !/^\d{4}-\d{2}-\d{2}$/.test(start)

  const save = () => {
    if (badStart || !name.trim()) { toast(t('Fill the name and the date (AAAA-MM-DD)')); return }
    const notes = []
    let criado = null                       // nome do mesociclo criado, para os avisos pós-gravação
    update(s => {
      const before = (s.mesos || []).find(m => m.id === base?.id) || null
      // Id de mesociclo NOVO: derivado da data, e com sufixo quando aquele dia já tem um. Sem
      // isto, criar o segundo mesociclo começando hoje SUBSTITUÍA o primeiro (o id é a chave da
      // biblioteca) e o usuário perdia o que tinha escrito.
      let next = before ? { ...before } : { id: uniqueMesoId(s.mesos, start), origin: 'user', weeks: [] }
      if (!before || dirty.current.has('name')) next.name = name.trim()
      if (!before || dirty.current.has('goal')) next.goal = goal.trim() || undefined
      if (!before) {
        next.start = start
        next.weeks = buildWeeks(start, count)
        next.end = next.weeks[next.weeks.length - 1].end
      } else if (dirty.current.has('start') && start !== before.start) {
        // As semanas ANDAM junto com a data nova, preservando fase, planejado, registrado e
        // extras: re-derivar do zero perderia o que o coach escreveu.
        const delta = Math.round((new Date(start + 'T12:00:00Z') - new Date(before.start + 'T12:00:00Z')) / 86400000)
        next.start = start
        next.end = addDays(before.end, delta)
        next.weeks = shiftWeeks(before.weeks, delta)
      }
      if (!before || dirty.current.has('focusL') || dirty.current.has('focusU')) {
        const p = { ...(focusL.trim() ? { lower: focusL.trim() } : {}), ...(focusU.trim() ? { upper: focusU.trim() } : {}) }
        if (Object.keys(p).length) next.priorities = p; else delete next.priorities
      }
      if (!before || dirty.current.has('reps')) {
        next.rules = { ...(next.rules || {}) }
        if (reps.trim()) next.rules['Reps alvo'] = reps.trim(); else delete next.rules['Reps alvo']
        if (!Object.keys(next.rules).length) delete next.rules
      }
      if (dirty.current.has('phases')) next.weeks = next.weeks.map(w => ({ ...w, phase: (phases[w.n] ?? w.phase) || w.phase }))
      next = normalizeMeso(next, notes) || next      // a mesma régua do import
      next.updatedAt = new Date().toISOString()
      const i = (s.mesos || []).findIndex(m => m.id === next.id)
      if (i >= 0) s.mesos[i] = next; else s.mesos.push(next)
      // Criar já ativa. Sem isto o mesociclo novo entrava na biblioteca e a TELA não mudava nada
      // (o painel mostra o ativo), o que parecia que ele não tinha sido salvo.
      if (!before && activateMesoState(s, next.id, 'user')) criado = next.name
    })
    close()
    toast(base ? t('Mesocycle updated') : t('Mesocycle created'))
    if (criado) toast(t('{0} is now your mesocycle', criado))
  }

  return <>
    <h3>{base ? t('Edit mesocycle') : t('New mesocycle')}</h3>
    <div className="muted small" style={{ marginBottom: 14 }}>
      {t('Four fields are enough. Everything else can come later, and nothing here rewrites what the coach wrote.')}
    </div>
    <div className="list">
      <div className="item" style={{ cursor: 'default' }}>
        <div className="grow"><div className="ss">{t('Name')}</div>
          <TextField value={name} onChange={e => touch('name', setName)(e.target.value)} placeholder={t('Mesocycle 3')} /></div>
      </div>
      <div className="item" style={{ cursor: 'default' }}>
        <div className="grow"><div className="ss">{t('Starts on')}</div>
          <TextField value={start} inputMode="numeric" onChange={e => touch('start', setStart)(e.target.value)} placeholder="2026-09-15" /></div>
      </div>
      {!base && <div className="item" style={{ cursor: 'default' }}>
        <div className="grow"><div className="ss">{t('Weeks')}</div>
          <Segmented options={[4, 6, 8].map(n => ({ value: n, label: String(n) }))} value={count} onChange={setCount} /></div>
      </div>}
      <div className="item" style={{ cursor: 'default', alignItems: 'flex-start' }}>
        <div className="grow"><div className="ss">{t('Objective')}</div>
          <TextArea rows={2} value={goal} onChange={e => touch('goal', setGoal)(e.target.value)} placeholder={t('One line: what this block is for')} /></div>
      </div>
      <div className="item" style={{ cursor: 'default' }}>
        <div className="grow"><div className="ss">{t('Focus lower')}</div>
          <TextField value={focusL} onChange={e => touch('focusL', setFocusL)(e.target.value)} placeholder="glúteos" /></div>
      </div>
      <div className="item" style={{ cursor: 'default' }}>
        <div className="grow"><div className="ss">{t('Focus upper')}</div>
          <TextField value={focusU} onChange={e => touch('focusU', setFocusU)(e.target.value)} placeholder="deltoide lateral" /></div>
      </div>
      <div className="item" style={{ cursor: 'default' }}>
        <div className="grow"><div className="ss">{t('Target reps')}</div>
          <TextField value={reps} onChange={e => touch('reps', setReps)(e.target.value)} placeholder="6-8" /></div>
      </div>
      {base && <div className="item" style={{ cursor: 'default', alignItems: 'flex-start' }}>
        <div className="grow"><div className="ss" style={{ marginBottom: 6 }}>{t('Phase of each week')}</div>
          <div className="list">
            {(base.weeks || []).map(w => <div key={w.n} className="row" style={{ gap: 8 }}>
              <b className="small dim" style={{ minWidth: 28 }}>S{w.n}</b>
              <TextField value={phases[w.n] ?? w.phase} onChange={e => touch('phases', setPhases)({ ...phases, [w.n]: e.target.value })} />
            </div>)}
          </div>
        </div>
      </div>}
    </div>
    <div style={{ height: 12 }} />
    <Button variant="primary" onClick={save}>{base ? t('Save') : t('Create mesocycle')}</Button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>{t('Cancel')}</Button>
  </>
}

// A vitrine dos estilos, mostrada uma vez por perfil (App.jsx dispara na abertura). Cada cartao
// traz uma miniatura e, ao toque, aplica o estilo na hora: a propria folha repinta junto, entao
// a escolha se explica sozinha - nao ha "salvar" nem confirmacao, so a coisa acontecendo.
export function styleIntroSheet() {
  // Travada e sem puxador de proposito: a vitrine nao se fecha por arrasto nem por toque no
  // fundo - quem sai dela e o botao. Escolher um estilo tambem fecha.
  ui().openSheet(close => <StyleIntro close={close} />, { locked: true, handle: false })
}

function StyleIntro({ close }) {
  const skin = useStore(s => s.S.skin)
  const cur = SKINS[skin] ? skin : 'classic'
  const pick = k => { update(s => { s.skin = k; s.skinIntro = true }); close() }
  const track = useRef(null)
  const drag = useRef(null)
  const lock = useRef(0)

  // UM GESTO = UMA OPCAO. O trilho rola nativamente (o dedo acompanha a tela), mas quem decide
  // onde ele para e este par de handlers: no fim do toque o destino e recalculado a partir de
  // onde o gesto COMECOU, entao uma deslizada forte nao atravessa tres telas - anda uma, sempre.
  // O `scroll-snap-stop: always` do CSS cobre o mesmo caso pelo caminho nativo; isto e a
  // garantia, e vale tambem para o trackpad (roda horizontal), que nao passa por touch.
  const stepOf = () => {
    const c = track.current
    return c && c.children[1] ? c.children[1].offsetLeft - c.children[0].offsetLeft : 0
  }
  const goTo = i => {
    const c = track.current, st = stepOf()
    if (!c || !st) return
    c.scrollTo({ left: Math.max(0, Math.min(c.children.length - 1, i)) * st, behavior: 'smooth' })
  }
  const onTouchStart = e => { drag.current = { x: e.touches[0].clientX, left: track.current.scrollLeft } }
  const onTouchEnd = e => {
    const d = drag.current
    drag.current = null
    if (!d) return
    const dx = e.changedTouches[0].clientX - d.x
    if (Math.abs(dx) < 20) return                       // foi um toque, nao um arrasto
    const st = stepOf()
    if (!st) return
    goTo(Math.round(d.left / st) + (dx < 0 ? 1 : -1))   // uma casa a partir de onde comecou
  }
  useEffect(() => {
    const c = track.current
    if (!c) return
    const onWheel = e => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return   // roda vertical e da folha, nao do trilho
      e.preventDefault()
      const now = Date.now()
      if (now - lock.current < 400) return                   // um gesto de trackpad vira UM passo
      lock.current = now
      const st = stepOf()
      if (st) goTo(Math.round(c.scrollLeft / st) + (e.deltaX > 0 ? 1 : -1))
    }
    c.addEventListener('wheel', onWheel, { passive: false })
    return () => c.removeEventListener('wheel', onWheel)
  }, [])

  return <>
    <h3>{t('Choose your style')}</h3>
    <div className="muted small" style={{ lineHeight: 1.5 }}>
      {t('Four new looks for the same app. Tap one and the whole app changes right away — you can switch back anytime in Settings.')}
    </div>
    <div className="pv-bleed">
    <div className="pv-track" ref={track} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {Object.entries(SKINS).map(([k, sk]) => (
        <button key={k} className={'pv-card-btn' + (k === cur ? ' on' : '')} onClick={() => pick(k)}>
          <StylePreview skin={k} />
          <span className="pv-name">{sk.label}{k === cur && <Icon name="check" />}</span>
          <span className="pv-desc">{t(sk.subtitle)}</span>
        </button>
      ))}
    </div>
    </div>
    <div className="pv-hint">{t('Swipe to see the others')} →</div>
    <Button variant="plain" style={{ marginTop: 12 }} onClick={() => { update(s => { s.skinIntro = true }); close() }}>
      {t('Not now')}
    </Button>
  </>
}
