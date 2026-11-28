import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore, DEF, hasData } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { ACCENTS, SKINS, skinOf, effAccent, todayISO, localTZ, fmtDate, uid } from '../lib/format.js'
import { NATIVE_SET_ROLES, ROLE_NAME_KEY, BASE_CLASS_OF_NATIVE, MAX_ACTIVE_CUSTOM_ROLES, MAX_ROLE_NAME } from '../lib/set-roles.js'
import { effortOf } from '../lib/history.js'
import { hasEffort } from '../lib/effort.js'
import { visibleCardsFor, isCardHidden, withCardHidden, clearHiddenCards, countHidden, effectiveHiddenCards } from '../lib/cards.js'
import { api, webauthnOK, passkeyLogin, passkeyRegister, IS_ANDROID, deviceName, listPasskeys, passkeyAddStart, passkeyAddFinish, passkeyRemove } from '../lib/api.js'
import { pushSupported, enablePush, disablePush, sendTestPush } from '../lib/push.js'
import { wakeLockSupported } from '../lib/wakelock.js'
import { t, LANGS, INSTR_LANGS, effLang } from '../lib/i18n.js'
import { DEMO, REPO } from '../lib/demo.js'
import { MOBILE, shareExport, syncReminder } from '../lib/mobile.js'
import { loadStarterPlan, confirmSheet, importFromApp } from '../sheets.jsx'
import Icon from '../components/Icon.jsx'
import { Section, Row, SelectRow, Switch, Segmented, Button, TextField } from '../components/ui.jsx'

export default function Settings() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const { update, replaceState, setUser, pullState, pushState, signOut, signOutAll, resetDemo } = useStore()
  const toast = useUI(s => s.toast)
  const fileRef = useRef(null)
  const importRef = useRef(null)
  const wakeOK = wakeLockSupported()
  // O estilo ativo decide o que a secao Appearance mostra. `skinOf` nunca devolve undefined -
  // um valor estranho vira o Classic, que e o que o applyPrefs tambem pinta.
  const skin = skinOf(S.skin)
  const skinNote = skin.note ? t(skin.note) : null
  // O rodape da secao ja dizia uma coisa (a sincronia com o perfil); a nota do estilo entra na
  // frente dela, na mesma linha, em vez de virar uma segunda linha cinza embaixo da lista.
  const appFooter = [skinNote, (DEMO || MOBILE) ? null : t('synced with your profile')].filter(Boolean).join(' ')

  const doExport = async () => {
    const json = JSON.stringify(S, null, 2)
    const name = 'opengym-backup-' + todayISO() + '.json'
    // WKWebView can't download blob URLs — the native build hands the file to the share sheet.
    if (MOBILE) {
      try { await shareExport(json, name); toast(t('Backup exported')) } catch (e) { /* share sheet dismissed */ }
      return
    }
    const blob = new Blob([json], { type: 'application/json' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href)
    toast(t('Backup exported'))
  }
  const doImport = ev => {
    const f = ev.target.files[0]; if (!f) return
    const rd = new FileReader()
    rd.onload = () => {
      try {
        const data = JSON.parse(rd.result)
        if (!data.workouts || !data.routines) throw new Error('not an openGym backup')
        confirmSheet({ title: t('Import backup?'), message: t('This replaces all current data with the backup file.'), confirmText: t('Import'), danger: true, onConfirm: () => { replaceState(Object.assign(JSON.parse(JSON.stringify(DEF)), data), true); toast(t('Backup imported')) } })
      } catch (e) { toast(t('Import failed: {0}', e.message)) }
    }
    rd.readAsText(f)
  }
  const signInHere = async () => {
    try { const u = await passkeyLogin(); setUser(u); await pullState(); toast(t('Welcome back, {0}', u.name)) }
    catch (e) { if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') toast(e.message || t('Sign-in failed')) }
  }
  const registerHere = () => useUI.getState().openSheet(close => <RegisterInline close={close} setUser={setUser} pushState={pushState} pullState={pullState} toast={toast} />)
  // Ends the profile's sessions on every device — this one included, so on success it lands in
  // the same place as the plain sign-out above (home, local data cleared). On failure nothing
  // local is touched: still signed in here, and say so rather than leaving a half-signed-out app.
  const signOutEverywhere = () => confirmSheet({
    title: t('Sign out everywhere?'),
    message: t('Signs this profile out on every device, including this one. Your passkeys keep working — sign in with them again anytime.'),
    confirmText: t('Sign out everywhere'), danger: true,
    onConfirm: async () => {
      try { await signOutAll(); nav('/home'); toast(t('Signed out on all devices')) }
      catch (e) { toast(t('Could not sign out everywhere — you are still signed in.')) }
    },
  })

  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" onClick={() => nav('/home')} aria-label={t('Home')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginLeft: 10 }}><h1>{t('Settings')}</h1></div>
    </div>

    {/* ---------- account (demo and mobile builds have nothing to sign in to) ---------- */}
    <Section title={MOBILE ? t('Your data') : DEMO ? t('Demo') : t('Account')}>
      {MOBILE ? <>
        <Row icon="lock" iconTint="var(--acc)" title={t('All data stays on this phone')} subtitle={t('No account, no cloud — back it up anytime with Export below.')} />
        <Row icon="rocket" iconTint="var(--indigo)" title={t('Self-host openGym')} subtitle={t('Passkey sign-in, sync across your devices, your own data.')} accessory="chevron"
          onClick={() => window.open(REPO, '_blank', 'noopener')} />
      </> : DEMO ? <>
        <Row icon="sparkles" iconTint="var(--acc)" title={t('You’re in the demo')} subtitle={t('Example data, stored only in this browser — change anything you like.')} />
        <Row icon="reset" iconTint="var(--blue)" title={t('Reset demo data')} accessory="chevron"
          onClick={() => confirmSheet({ title: t('Reset demo data?'), message: t('Puts the example plan, workouts and weigh-ins back the way they started.'), confirmText: t('Reset'), onConfirm: () => { resetDemo(); nav('/home'); toast(t('Demo data reset')) } })} />
        <Row icon="rocket" iconTint="var(--indigo)" title={t('Self-host openGym')} subtitle={t('Passkey sign-in, sync across your devices, your own data.')} accessory="chevron"
          onClick={() => window.open(REPO, '_blank', 'noopener')} />
      </> : user ? <>
        <Row icon="personCircle" iconTint="var(--grey)" title={user.name} subtitle={t('Signed in with passkey — data syncs to this profile.')} />
        {user.coachOwner && <Row icon="sparkles" iconTint="var(--acc)" title={t('Coach proposals')} accessory="chevron" onClick={() => nav('/proposals')} />}
        <Row icon="sparkles" iconTint="var(--indigo)" title={t('Coach in chat')} subtitle={t('Connect Claude to your data')} accessory="chevron" onClick={() => nav('/coach-link')} />
        {user.admin && <Row icon="wrench" iconTint="var(--indigo)" title={t('Admin dashboard')} accessory="chevron" onClick={() => nav('/admin')} />}
        <Row icon="signOut" iconTint="var(--red)" title={t('Sign out')} danger onClick={() => confirmSheet({ title: t('Sign out?'), message: t('Your data is synced to your profile first, then cleared from this device.'), confirmText: t('Sign out'), danger: true, onConfirm: () => { signOut(); nav('/home') } })} />
        <Row icon="shield" iconTint="var(--red)" title={t('Sign out everywhere')} subtitle={t('Ends this profile’s sessions on all your devices.')} danger onClick={signOutEverywhere} />
      </> : webauthnOK() ? <>
        <Row icon="sparkles" iconTint="var(--acc)" title={t('Create passkey profile')} subtitle={t('Keeps your data safe and separate per person.')} accessory="chevron" onClick={registerHere} />
        <Row icon="person" iconTint="var(--blue)" title={t('Sign in with passkey')} accessory="chevron" onClick={signInHere} />
      </> : (
        <Row icon="lock" iconTint="var(--grey)" title={t('Passkeys not supported in this browser.')} />
      )}
    </Section>
    {user && !DEMO && !MOBILE && webauthnOK() && <PasskeysCard toast={toast} />}
    {!user && !DEMO && !MOBILE && <p className="sect-f" style={{ marginTop: -18, marginBottom: 22 }}>{t('Guest mode — data lives only in this browser.')}</p>}

    {/* ---------- general ---------- */}
    <Section title={t('General')} footer={t('Note: switching units only changes the label — logged numbers are not converted.')}>
      <SelectRow
        icon="globe" iconTint="var(--blue)" title={t('Language')}
        value={effLang(S)} onChange={v => update(s => { s.lang = v; s.langChosen = true })}
        options={Object.entries(LANGS).map(([k, name]) => ({
          value: k, label: name,
          subtitle: INSTR_LANGS.includes(k) ? null : t("Exercise instructions aren't available in this language yet — they stay in English."),
        }))}
      />
      <Row icon="scale" iconTint="var(--teal)" title={t('Weight unit')}>
        <Segmented className="seg-inline"
          options={[{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }]}
          value={S.unit} onChange={v => update(s => { s.unit = v })} />
      </Row>
    </Section>

    {/* ---------- during a workout ---------- */}
    <Section title={t('During a workout')} footer={wakeOK ? t('The screen stays on while a workout is running, so you don’t have to unlock your phone between sets.') : null}>
      <SelectRow icon="timer" iconTint="var(--orange)" title={t('Rest timer')}
        value={S.restSec} onChange={v => update(s => { s.restSec = v })}
        options={[60, 90, 120, 150, 180].map(v => ({ value: v, label: v + 's' }))} />
      {(wakeOK || !MOBILE) && (
        <Row icon="sun" iconTint="var(--yellow)" title={t('Keep screen awake')}
          subtitle={wakeOK ? null : t('Not supported in this browser.')}>
          <Switch checked={wakeOK && S.keepAwake !== false} disabled={!wakeOK}
            onChange={v => update(s => { s.keepAwake = v })} />
        </Row>
      )}
      <Row icon="bell" iconTint="var(--pink)" title={t('Sounds')}>
        <Switch checked={!!S.sound} onChange={v => update(s => { s.sound = v })} />
      </Row>
      {/* Two names for the same judgement, so the column asks in the scale you already think in.
          The (i) sits before the control — you read it on the way to the choice, not after it. */}
      <Row icon="target" iconTint="var(--purple)" title={t('Effort per set')}>
        <button className="helpbtn" aria-label={t('What are RIR and RPE?')} onClick={effortHelpSheet}><Icon name="info" /></button>
        <Segmented className="seg-inline"
          options={[{ value: 'none', label: t('Off') }, { value: 'rir', label: t('RIR') }, { value: 'rpe', label: t('RPE') }]}
          value={effortOf(S)} onChange={v => update(s => { s.effort = v; delete s.showRir })} />
      </Row>
      <Row icon="scale" iconTint="var(--teal)" title={t('Confirm top weight')} subtitle={t('Ask to confirm the heaviest weight after each exercise')}>
        <Switch checked={!!S.confirmTopWeight} onChange={v => update(s => { s.confirmTopWeight = v })} />
      </Row>
    </Section>

    <SetRolesSection S={S} update={update} toast={toast} />

    {(user || MOBILE) && <NotificationsCard S={S} update={update} toast={toast} />}

    {/* ---------- appearance ---------- */}
    <Section title={t('Appearance')} footer={appFooter || undefined}>
      {/* O estilo vem primeiro porque e a escolha que pode engolir as duas de baixo: um estilo
          que fixa o modo (Paper e claro) ou que traz a propria cor esconde o controle
          correspondente. Esconder e de proposito - um controle que nao pinta nada faz o
          usuario concluir que o app quebrou. */}
      <SelectRow icon="palette" iconTint="var(--purple)" title={t('Style')}
        value={SKINS[S.skin] ? S.skin : 'classic'} sheetTitle={t('Style')}
        onChange={v => update(s => { s.skin = v })}
        options={Object.entries(SKINS).map(([k, sk]) => ({ value: k, label: sk.label, subtitle: t(sk.subtitle) }))} />
      {!skin.mode && <Row icon="moon" iconTint="var(--indigo)" title={t('Theme')}>
        <Segmented
          className="seg-inline"
          options={[{ value: 'dark', icon: 'moon', label: t('Dark') }, { value: 'light', icon: 'sun', label: t('Light') }]}
          value={S.theme === 'light' ? 'light' : 'dark'}
          onChange={v => update(s => { s.theme = v })}
        />
      </Row>}
      {/* Purely how the muscle map is drawn — nothing else in the app reads this. */}
      <Row icon="figureStrength" iconTint="var(--teal)" title={t('Body diagram')}>
        <Segmented
          className="seg-inline"
          options={[{ value: 'male', label: t('Male') }, { value: 'female', label: t('Female') }]}
          value={S.body === 'female' ? 'female' : 'male'}
          onChange={v => update(s => { s.body = v })}
        />
      </Row>
      {!skin.ownAccent && <div className="lrow" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12, paddingTop: 13, paddingBottom: 14 }}>
        <span className="lrow-t">{t('Accent color')}</span>
        <div className="swatches">
          {Object.entries(ACCENTS).map(([k, c]) => (
            <button key={k} className={'swatch' + (effAccent(S) === k ? ' on' : '')}
              style={{ background: c }} onClick={() => update(s => { s.accent = k; s.accentChosen = true })} aria-label={k} />
          ))}
        </div>
      </div>}
    </Section>

    <CardsSection S={S} user={user} update={update} toast={toast} />

    {/* ---------- data: fill it, bring things over, back it up, wipe it ---------- */}
    <Section title={t('Data')}>
      <Row icon="sparkles" iconTint="var(--acc)" title={t('Load starter plan (PPL)')} accessory="chevron" onClick={loadStarterPlan} />
      <Row icon="shuffle" iconTint="var(--teal)" title={t('Import from another app')}
        subtitle={t('FitNotes, Strong, Hevy — or body weight from Apple Health')}
        accessory="chevron" onClick={() => importRef.current.click()} />
      <Row icon="upload" iconTint="var(--blue)" title={t('Import backup')} accessory="chevron" onClick={() => fileRef.current.click()} />
      <Row icon="download" iconTint="var(--blue)" title={t('Export backup (JSON)')} accessory="chevron" onClick={doExport} />
      <Row icon="trash" iconTint="var(--red)" title={t('Reset everything')} danger onClick={() => confirmSheet({ title: t('Reset everything?'), message: t('Deletes your plan, workouts and body weight on this device. This cannot be undone.'), confirmText: t('Delete everything'), danger: true, onConfirm: () => { replaceState(JSON.parse(JSON.stringify(DEF)), true); nav('/home'); toast(t('All data reset')) } })} />
    </Section>
    <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={doImport} />
    {/* Reset after reading so picking the same file twice still fires onChange. */}
    <input ref={importRef} type="file" accept=".csv,.xml,text/csv,text/xml" style={{ display: 'none' }}
      onChange={ev => { const f = ev.target.files[0]; if (f) importFromApp(f); ev.target.value = '' }} />

    {/* "Add to Home screen" makes no sense inside the native app */}
    {!MOBILE && <Section title={t('Tip')}>
      <Row icon="lightbulb" iconTint="var(--yellow)"
        title={IS_ANDROID ? t('In Chrome: ⋮ menu → Add to Home screen') : t('In Safari: Share → Add to Home Screen')}
        subtitle={t('to install openGym as a full-screen app.') + ' ' + (user ? t('Your data syncs with your profile — sign in anywhere to see it.') : t('Guest data stays on this device — export a backup now and then!'))} />
    </Section>}

    <div className="dim small" style={{ textAlign: 'center', marginTop: 4, lineHeight: 1.6 }}>
      openGym · {t('free & open source (AGPL v3)')}<br />
      <a href="https://github.com/DuarteSantos8/openGym" target="_blank" rel="noopener">source code</a> · exercise data: ExerciseDB &amp; openGym catalogue · media: Gym visual
    </div>
  </div>
}

// The whole point is that the two scales are one judgement counted from opposite ends, and a
// paragraph is a bad way to say that — the conversion table shows it in one look. Reading down
// a column is the answer to "what do I put here", so the numbers get their own aligned columns.
const EFFORT_ROWS = [
  ['0', '10', 'Nothing left — went to failure'],
  ['1', '9', 'One more rep in the tank'],
  ['2', '8', 'Two more reps'],
  ['3', '7', 'Three more reps'],
  ['4+', '≤6', 'Easy — warm-up territory'],
]
// RIR 2 / RPE 8: the row a working set usually lands on — the anchor the others are read
// against. Not where the stepper starts; + walks up from the bottom of the scale.
const EFFORT_TYPICAL = 2

function effortHelpSheet() {
  useUI.getState().openSheet(close => <>
    <h3>{t('Effort per set')}</h3>
    <div className="muted small" style={{ lineHeight: 1.5 }}>
      {t('How hard a set was, logged next to weight and reps. Two scales for the same judgement, counted from opposite ends.')}
    </div>
    <div className="efftbl">
      <div className="r hd"><span className="n">{t('RIR')}</span><span className="n">{t('RPE')}</span><span className="f">{t('How it felt')}</span></div>
      {EFFORT_ROWS.map(([rir, rpe, feel], i) => (
        <div key={rir} className={'r' + (i === EFFORT_TYPICAL ? ' on' : '')}>
          <span className="n">{rir}</span><span className="n">{rpe}</span><span className="f">{t(feel)}</span>
        </div>
      ))}
    </div>
    <div className="dim small" style={{ lineHeight: 1.5, display: 'grid', gap: 8 }}>
      <div>{t('RIR counts the reps you left; RPE reads the same effort off a 10-point scale — so RPE ≈ 10 − RIR. Pick the one you already think in.')}</div>
      <div>{t('The highlighted row is where most working sets land. Sets you have already logged keep their own scale, and nothing else reads the value — estimated 1RM is unaffected.')}</div>
    </div>
    <div style={{ height: 8 }} />
  </>)
}

function NotificationsCard({ S, update, toast }) {
  if (MOBILE) return <MobileReminderCard S={S} update={update} toast={toast} />
  return <PushCard S={S} update={update} toast={toast} />
}

// Mobile build: the reminder is a native local notification scheduled on planned weekdays —
// no push server involved. The schedule itself is (re)synced by the store on every persist;
// this card only owns the OS permission prompt when the switch turns on.
function MobileReminderCard({ S, update, toast }) {
  const setReminder = patch => update(s => { s.reminder = { ...(s.reminder || DEF.reminder), ...patch, tz: localTZ() } })
  const toggle = async () => {
    const on = !S.reminder?.on
    if (on) {
      const ok = await syncReminder({ ...S, reminder: { ...(S.reminder || DEF.reminder), on: true } }, true)
      if (!ok) { toast(t('Could not change notification settings')); return }
    }
    setReminder({ on })
  }
  return (
    <Section title={t('Notifications')}
      footer={S.reminder?.on ? t('Reminds you at this time on days that have a routine planned.') : null}>
      <Row icon="calendar" iconTint="var(--orange)" title={t('Workout day reminder')}>
        <Switch checked={!!S.reminder?.on} onChange={toggle} />
      </Row>
      {S.reminder?.on && (
        <Row icon="clock" iconTint="var(--purple)" title={t('Reminder time')}>
          <input type="time" className="timef" value={S.reminder?.time || DEF.reminder.time}
            onChange={e => setReminder({ time: e.target.value })} />
        </Row>
      )}
    </Section>
  )
}

function PasskeysCard({ toast }) {
  const [keys, setKeys] = useState(null)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(null)        // prova aceita, esperando o toque que cria a passkey
  const [removing, setRemoving] = useState(null)
  const load = () => listPasskeys().then(setKeys).catch(() => {})
  useEffect(() => { load() }, [])

  const attempt = async fn => {
    setBusy(true)
    try { await fn() }
    catch (e) {
      // NotAllowedError é a pessoa cancelando a janela do sistema: não é erro para mostrar.
      if (e.name === 'InvalidStateError') toast(t('This device already has a passkey for this profile.'))
      else if (e.name !== 'NotAllowedError') toast(e.message || t('Could not change passkeys'))
    }
    setBusy(false)
  }
  const start = () => attempt(async () => { setRemoving(null); setReady(await passkeyAddStart()) })
  // Aqui o sistema não dá como separar "fechou a janela" de "este browser não salva passkey": os dois
  // são NotAllowedError. Sem aviso, a linha só voltaria ao que era, como se nada tivesse acontecido.
  const finish = async () => {
    setBusy(true)
    try {
      await passkeyAddFinish(ready, deviceName())
      setReady(null)
      await load()
      toast(t('Passkey added'))
    } catch (e) {
      if (e.status) setReady(null)                // o servidor recusou: a etapa precisa recomeçar
      if (e.name === 'InvalidStateError') { setReady(null); toast(t('This device already has a passkey for this profile.')) }
      else if (e.name === 'NotAllowedError') toast(t('The passkey was not created. The window was closed, or this browser cannot save passkeys here.'))
      else toast(e.message || t('Could not change passkeys'))
    }
    setBusy(false)
  }
  const remove = () => attempt(async () => {
    await passkeyRemove(removing.id)
    setRemoving(null)
    await load()
    toast(t('Passkey removed'))
  })
  if (!keys) return null
  const label = k => k.name || t('Passkey')

  return <Section title={t('Passkeys')} footer={t('Add one on each device you use. If you lose all of them, this profile cannot be recovered.')}>
    {keys.map(k => <Row key={k.id} icon="lock" iconTint="var(--acc)" title={label(k)}
      subtitle={k.created ? t('Added {0}', fmtDate(k.created.slice(0, 10))) : null}
      accessory={keys.length > 1 ? 'chevron' : 'none'}
      onClick={keys.length > 1 && !busy ? () => { setReady(null); setRemoving(removing?.id === k.id ? null : k) } : undefined} />)}
    {removing && <Row icon="shield" iconTint="var(--red)" danger title={t('Remove {0}', label(removing))}
      subtitle={t('Confirm with one of your passkeys.')} onClick={busy ? undefined : remove} />}
    {ready
      ? <Row icon="sparkles" iconTint="var(--acc)" title={t('Create the passkey on this device')} accessory="chevron" onClick={busy ? undefined : finish} />
      : <Row icon="sparkles" iconTint="var(--acc)" title={t('Add passkey on this device')} subtitle={t('Confirm with one of your passkeys.')}
          accessory="chevron" onClick={busy ? undefined : start} />}
  </Section>
}

function PushCard({ S, update, toast }) {
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const supported = pushSupported()

  useEffect(() => {
    if (!supported) return
    navigator.serviceWorker.ready.then(reg => reg.pushManager.getSubscription()).then(sub => setOn(!!sub)).catch(() => {})
  }, [supported])

  const toggle = async v => {
    setBusy(true)
    try {
      if (!v) { await disablePush(); setOn(false); toast(t('Notifications off')) }
      else { await enablePush(); setOn(true); toast(t('Notifications on')) }
    } catch (e) { toast(e.message || t('Could not change notification settings')) }
    setBusy(false)
  }
  const test = async () => {
    try { await sendTestPush(); toast(t('Test sent — should arrive any second')) }
    catch (e) { toast(e.message || t('Test failed')) }
  }

  if (!supported) return (
    <Section title={t('Notifications')}>
      <Row icon="bellSlash" iconTint="var(--grey)" title={t('Not supported in this browser.')} />
    </Section>
  )

  return <>
    <Section
      title={t('Notifications')}
      footer={on && S.reminder?.on
        ? t("Only sent on days you have a routine planned and haven't logged a workout yet.") +
          (S.reminder?.tz ? ' ' + t('Timezone: {0} (auto-detected, updates if you travel).', S.reminder.tz) : '')
        : null}
    >
      <Row icon="bell" iconTint="var(--red)" title={t('Push notifications')} subtitle={t('Rest-timer alerts, even if openGym is closed.')}>
        <Switch checked={on} disabled={busy} onChange={toggle} />
      </Row>
      {on && (
        <Row icon="calendar" iconTint="var(--orange)" title={t('Workout day reminder')}>
          <Switch checked={!!S.reminder?.on} onChange={() => update(s => { s.reminder = { ...(s.reminder || DEF.reminder), on: !s.reminder?.on, tz: localTZ() } })} />
        </Row>
      )}
      {on && S.reminder?.on && (
        <Row icon="clock" iconTint="var(--purple)" title={t('Reminder time')}>
          <input type="time" className="timef" value={S.reminder?.time || DEF.reminder.time}
            onChange={e => update(s => { s.reminder = { ...(s.reminder || DEF.reminder), time: e.target.value, tz: localTZ() } })} />
        </Row>
      )}
    </Section>
    {on && <div style={{ marginTop: -12, marginBottom: 22 }}><Button size="sm" icon="bell" onClick={test}>{t('Send test notification')}</Button></div>}
  </>
}

// The same registration as the sign-in screen's, reached from Settings instead. It asks for
// the invite code on the same terms: an invite-only instance rejects a registration without
// one, so a form that cannot collect it is a form that cannot succeed.
function RegisterInline({ close, setUser, pushState, pullState, toast }) {
  const nameRef = useRef(null)
  const [code, setCode] = useState('')
  const [inviteOnly, setInviteOnly] = useState(false)
  useEffect(() => { api('/api/config').then(c => setInviteOnly(!!c.invite_only)).catch(() => {}) }, [])
  const go = async () => {
    const n = (nameRef.current.value || '').trim()
    if (!n) { toast(t('Enter a name')); return }
    if (inviteOnly && !code.trim()) { toast(t('An invite code is required')); return }
    try {
      const u = await passkeyRegister(n, code.trim()); setUser(u); close()
      if (hasData(useStore.getState().S)) { await pushState(); toast(t('Profile created — data moved into it')) }
      else { await pullState(); toast(t('Welcome, {0}', u.name)) }
    } catch (e) { if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') toast(e.message || t('Registration failed')) }
  }
  return <>
    <h3>{t('Create your profile')}</h3>
    <div className="muted small" style={{ marginBottom: 14 }}>{t('Pick a name, then confirm with your device.')}</div>
    <TextField ref={nameRef} placeholder={t('Your name')} maxLength={40} />
    {inviteOnly && <>
      <div style={{ height: 10 }} />
      <input className="input" placeholder={t('Invite code')} maxLength={40} value={code}
        onChange={e => setCode(e.target.value.toUpperCase())} style={{ letterSpacing: '.14em', fontWeight: 600, textAlign: 'center' }} />
      <div className="dim small" style={{ marginTop: 6 }}>{t('This app is invite-only — enter the code you were given.')}</div>
    </>}
    <div style={{ height: 12 }} /><Button variant="primary" onClick={go}>{t('Create passkey')}</Button>
  </>
}


const CLASS_LABEL = {
  prep: 'Prep',
  standard: 'Standard work',
  intensified: 'Intensified work'
}
const CLASS_DESC = {
  prep: 'Excluded from volume, RIR adherence, e1RM, and PRs. RIR input stays off.',
  standard: 'Counts 1.0 toward volume (if RIR <= 3), adherence, e1RM, and PRs.',
  intensified: 'Counts 1.0 toward volume (if RIR <= 3) and RIR adherence; excluded from e1RM.'
}

function SetRoleSheet({ existing, S, update, toast, close }) {
  const [name, setName] = useState(existing?.name || '')
  const [baseClass, setBaseClass] = useState(existing?.baseClass || 'standard')
  const isNew = !existing

  const save = () => {
    const clean = name.trim().slice(0, MAX_ROLE_NAME)
    if (!clean) { toast(t('Enter a role name')); return }
    const active = (S.customSetRoles || []).filter(r => !r.deleted)
    if (isNew && active.length >= MAX_ACTIVE_CUSTOM_ROLES) {
      toast(t('Maximum of {0} custom roles reached', MAX_ACTIVE_CUSTOM_ROLES)); return
    }
    update(s => {
      s.customSetRoles = s.customSetRoles || []
      if (isNew) {
        s.customSetRoles.push({ id: 'cr_' + uid(), name: clean, baseClass })
      } else {
        const item = s.customSetRoles.find(x => x.id === existing.id)
        if (item) item.name = clean
      }
    })
    close()
  }

  const remove = () => {
    const usedRoutines = (S.routines || []).filter(r => (r.ex || []).some(e => Array.isArray(e.setTargets) && e.setTargets.some(st => st.role === existing.id)))
    const doDelete = () => {
      update(s => {
        for (const r of s.routines || []) {
          for (const e of r.ex || []) {
            if (!Array.isArray(e.setTargets)) continue
            for (const st of e.setTargets) if (st.role === existing.id) delete st.role
          }
        }
        const item = (s.customSetRoles || []).find(x => x.id === existing.id)
        if (item) item.deleted = true
      })
      close()
    }
    if (usedRoutines.length) {
      close()
      confirmSheet({
        title: t('Delete role?'),
        message: t('This role is used in {0} routine(s) and will become Working.', usedRoutines.length),
        confirmText: t('Delete'), danger: true, onConfirm: doDelete
      })
    } else doDelete()
  }

  return <>
    <h3>{isNew ? t('Add role') : t('Edit role')}</h3>
    <div style={{ marginBottom: 14 }}>
      <div className="muted small" style={{ marginBottom: 6 }}>{t('Role name')}</div>
      <TextField maxLength={MAX_ROLE_NAME} value={name} onChange={e => setName(e.target.value)} placeholder={t('e.g. Drop-set, Top Set')} autoFocus />
    </div>
    <div style={{ marginBottom: 16 }}>
      <div className="muted small" style={{ marginBottom: 6 }}>{t('Accounting class')}{!isNew ? ` · ${t('locked after creation')}` : ''}</div>
      <div className="sect-b">
        {['prep', 'standard', 'intensified'].map(cls => {
          const on = baseClass === cls
          return <button key={cls} type="button" className="lrow tap" disabled={!isNew && !on}
            style={{ opacity: !isNew && !on ? .45 : 1 }}
            onClick={() => isNew && setBaseClass(cls)}>
            <span className="lrow-m">
              <span className="lrow-t">{t(CLASS_LABEL[cls])}</span>
              <span className="lrow-s">{t(CLASS_DESC[cls])}</span>
            </span>
            {on && <Icon name="check" className="lrow-k" />}
          </button>
        })}
      </div>
    </div>
    <Button variant="primary" onClick={save}>{t('Save')}</Button>
    {!isNew && <><div style={{ height: 8 }} /><Button variant="danger" onClick={remove}>{t('Delete role')}</Button></>}
  </>
}

function SetRolesSection({ S, update, toast }) {
  const custom = (S.customSetRoles || []).filter(r => !r.deleted)
  const openRole = existing => useUI.getState().openSheet(close => <SetRoleSheet existing={existing} S={S} update={update} toast={toast} close={close} />)
  return (
    <Section title={t('Set roles')} footer={t('Native roles stay fixed; custom roles map to an accounting class for volume, RIR, and e1RM.')}>
      {NATIVE_SET_ROLES.map(r => (
        <Row key={r} icon="tag" iconTint={BASE_CLASS_OF_NATIVE[r] === 'prep' ? 'var(--yellow)' : 'var(--acc)'}
          title={t(ROLE_NAME_KEY[r])} value={t(CLASS_LABEL[BASE_CLASS_OF_NATIVE[r]])} />
      ))}
      {custom.map(r => (
        <Row key={r.id} icon="sparkles" iconTint={r.baseClass === 'prep' ? 'var(--yellow)' : r.baseClass === 'intensified' ? 'var(--purple)' : 'var(--acc)'}
          title={r.name} value={t(CLASS_LABEL[r.baseClass])} accessory="chevron" onClick={() => openRole(r)} />
      ))}
      <Row icon="plus" iconTint="var(--blue)" title={t('Add role')} accessory="chevron" onClick={() => openRole(null)} />
    </Section>
  )
}

function CardsSheet({ screen, close }) {
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const update = useStore(s => s.update)
  const cards = visibleCardsFor(S, user, screen, hasEffort(S))
  const hiddenN = countHidden(S, screen, cards)
  return <>
    <h3>{screen === 'home' ? t('Home cards') : t('Stats cards')}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>
      {t('Choose which cards appear on {0}.', t(screen === 'home' ? 'Home' : 'Stats'))}
    </div>
    <div className="sect-b">
      {cards.map(c => {
        const shown = !isCardHidden(S, screen, c.id)
        return (
          <Row key={c.id} title={t(c.label)}>
            <Switch checked={shown} onChange={v => update(s => {
              s.hiddenCards = withCardHidden(effectiveHiddenCards(s), screen, c.id, !v)
              s.cardsChosen = true
            })} />
          </Row>
        )
      })}
    </div>
    {hiddenN > 0 && <>
      <div style={{ height: 12 }} />
      <Button onClick={() => update(s => {
        s.hiddenCards = clearHiddenCards(effectiveHiddenCards(s), screen)
        s.cardsChosen = true
      })}>
        {t('Show all')}
      </Button>
    </>}
    <div style={{ height: 8 }} />
    <Button variant="primary" onClick={close}>{t('Done')}</Button>
  </>
}

function CardsSection({ S, user, update, toast }) {
  const eff = hasEffort(S)
  const homeCards = visibleCardsFor(S, user, 'home', eff)
  const statsCards = visibleCardsFor(S, user, 'stats', eff)
  const homeHidden = countHidden(S, 'home', homeCards)
  const statsHidden = countHidden(S, 'stats', statsCards)
  const anyHidden = homeHidden + statsHidden > 0
  const status = n => (n === 0 ? t('All visible') : n === 1 ? t('1 hidden') : t('{0} hidden', n))
  const openCards = screen => useUI.getState().openSheet(close => <CardsSheet screen={screen} close={close} />)
  return (
    <Section title={t('Cards')} footer={t('Hide any card from its corner icon and bring it back here anytime.')}>
      <Row icon="house" iconTint="var(--acc)" title={t('Home')} value={status(homeHidden)} accessory="chevron" onClick={() => openCards('home')} />
      <Row icon="chart" iconTint="var(--blue)" title={t('Stats')} value={status(statsHidden)} accessory="chevron" onClick={() => openCards('stats')} />
      {anyHidden && (
        <Row icon="eye" iconTint="var(--teal)" title={t('Show all cards')} accessory="chevron"
          onClick={() => {
            update(s => {
              s.hiddenCards = clearHiddenCards(effectiveHiddenCards(s))
              s.cardsChosen = true
            })
            toast(t('All cards visible'))
          }} />
      )}
    </Section>
  )
}
