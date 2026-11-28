import { create } from 'zustand'
import { api } from '../lib/api.js'
import { syncPush } from '../lib/push.js'
import { localTZ, SKINS } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { adoptServerRoutines, rememberBase, readBase, ifMatchFor, planChanged } from '../lib/plan-merge.js'
import { normalizeMeso, mergeMesos, fixMesoPointers } from '../lib/meso.js'
import { registerCustom } from '../lib/exercises.js'
import { pinUnits } from '../lib/unit-migration.js'
import { DEMO, DEMO_SEEDED } from '../lib/demo.js'
import { MOBILE, nativeLoad, nativeSave, syncReminder } from '../lib/mobile.js'
import { mergeWorkouts, mergeExWeights, mergeCustomSetRoles, freshMark, sigOf } from '../lib/workout-edit.js'
import { mergeActivities } from '../lib/activities.js'
import { migrateLegacyRepRange } from '../lib/history.js'
import { defaultHiddenCards } from '../lib/cards.js'

const KEY = 'gym_state_v1'
export const DEF = {
  unit: 'kg', restSec: 90, globalRestSec: 90, sound: true, keepAwake: true, lang: 'pt',
  // Default changed en -> pt (2026-11). langChosen is written ONLY by an explicit language pick:
  // a profile saved before this change carries `lang: 'en'` from the old default, so only
  // langChosen: true keeps English after the migration.
  langChosen: false,
  // Padrão do app (2026-11): estilo Takt em modo escuro. Perfil que já gravou skin/theme mantém o seu.
  theme: 'dark', accent: 'teal', skin: 'takt', body: 'male', targetW: null,
  // Accent default changed lime -> teal (2026-10, matches the app icon). accentChosen is
  // written ONLY by the swatch picker: a profile saved before this change carries accent
  // 'lime' from the old default, and pullState adopts that state wholesale - so the flag,
  // not the value, is what proves the user had a say.
  accentChosen: false,
  // Marca de que a vitrine de estilos ja foi mostrada a este perfil (uma vez, e so).
  // Estado antigo nao tem a chave: o Object.assign com o DEF devolve `false` e a folha
  // aparece na proxima abertura, que e exatamente o que se quer para quem ja usa o app.
  skinIntro: false,
  bodyweight: [], routines: [], week: {}, weekMode: {}, scheduleMode: 'fixed', rotation: [], dayPlan: {},
  exWeights: {}, exNotes: {}, workouts: [], active: null, customEx: [], gifSize: 'mini',
  // GIF starts minimized (2026-07). gifSizeChosen is written ONLY by the Minimize/Expand button:
  // a state saved before this change carries gifSize 'full' from the old default, and pullState
  // adopts that state wholesale - so the flag, not the value, is what proves the user had a say.
  gifSizeChosen: false,
  confirmTopWeight: false,
  reminder: { on: false, time: '08:00', tz: null }, effort: null,
  mesos: [], activeMeso: null, mesoPrev: null, customSetRoles: [],
  // Cards ocultos em Home e Stats: { home: { [id]: true }, stats: { [id]: true } }.
  // Padrão (2026-11): na Home só Bem-vindo; em Stats só Atividade e Treinos recentes.
  // cardsChosen é gravado apenas quando o usuário altera algum card manualmente.
  hiddenCards: defaultHiddenCards(),
  cardsChosen: false,
  // Corridas (docs/specs/spec_corrida.md): mapa por id, juntado por mergeActivities nos dois merges.
  activities: {}
}
const clone = o => JSON.parse(JSON.stringify(o))
// Um aviso por MUDANÇA: a chave guarda a revisão em que o aviso já apareceu. A chave antiga
// (a de "aviso já mostrado", da BACKLOG-07) era gravada e nunca removida em lugar nenhum do
// código — o aviso saía no máximo uma vez na vida do aparelho.
const NOTICE_REV_KEY = 'gym_coach_notice_rev'
// No máximo uma releitura a cada 20 s quando o app volta para a frente (RF-1).
const FOCUS_PULL_MS = 20000

export const isValidRest = n => typeof n === 'number' && Number.isInteger(n) && n>=30 && n<=300

function loadState() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw){
      const parsed = JSON.parse(raw)
      const state = Object.assign(clone(DEF), parsed)
      // Migração S.restSec -> S.globalRestSec (1x)
      if(state.globalRestSec == null && isValidRest(state.restSec)){
        state.globalRestSec = state.restSec
      }
      if('restSec' in state && state.globalRestSec !== undefined){
        state.restSec = state.globalRestSec
      }
      if(!isValidRest(state.globalRestSec)) state.globalRestSec = 90
      // Estilo que nao existe (backup de versao futura, JSON editado a mao) cai no
      // Classic - mas o valor cru NAO e apagado daqui: quem resolve e `skinOf` na tela e
      // `resolveSkin` no <html>, e sobrescrever aqui faria uma aba velha apagar a escolha
      // de uma versao mais nova.
      if(state.skin != null && !SKINS[state.skin]) console.warn('[skin] desconhecido, usando classic:', state.skin)
      // Limpeza por-rotina
      ;(state.routines||[]).forEach(r=>{
        ;(r.ex||[]).forEach(ex=>{
          if('restSec' in ex && !isValidRest(ex.restSec)){
            console.warn('[restSec] limpeza: removido invalido', r.id, ex.id, ex.restSec)
            delete ex.restSec
          }
          const migReps = migrateLegacyRepRange(ex)
          if (migReps) { ex.reps = migReps; delete ex.repsMin; delete ex.repsMax }
        })
      })
      // Limpeza active se houver
      if(state.active?.entries){
        state.active.entries.forEach(e=>{
          if('restSec' in e && !isValidRest(e.restSec)) delete e.restSec
        })
      }
      // BACKLOG-01 (U1): marca em libras os dois aparelhos de perna que estão em libras.
      // Só a prescrição; `workouts[]` nunca. Ver lib/unit-migration.js (testado à parte).
      pinUnits(state, localStorage, KEY)
      // Mesociclos: normaliza UMA vez, na entrada. Objeto sem núcleo (sem nome, sem data de
      // início ou sem semana derivável) é descartado aqui — nunca na tela. Normalizar aqui é o
      // que garante que o que este aparelho grava é o que a API aceita: um 400 no PUT /api/data
      // deixaria a escrita pendente para sempre, e com ela treino, rotina e peso.
      state.mesos = (Array.isArray(state.mesos) ? state.mesos : []).map(m => normalizeMeso(m)).filter(Boolean)
      fixMesoPointers(state)
      return state
    }
  } catch (e) { /* ignore */ }
  return clone(DEF)
}

const hasData = st => !!((st.workouts || []).length || (st.routines || []).length || (st.bodyweight || []).length)

// Envio do estado com o token de concorrência: o servidor compara a base por IGUALDADE
// (spec_api_rotinas RF-5). Sem `rev` (primeiro sync de um perfil nunca escrito pela versão
// nova) não se manda header — o servidor usa o guard por relógio de sempre.
const sendState = (state, base) => api('/api/data', {
  method: 'PUT',
  headers: base == null ? undefined : { 'If-Match': String(base) },
  body: JSON.stringify({ state })
})

export const useStore = create((set, get) => {
  let pushTm = null
  let saveTm = null
  let lastPull = 0        // última releitura por volta ao app (RF-1)
  let refusedAt = 0       // último aviso de escrita recusada (400)

  // Um treino editado tem o MESMO id de um que ja esta no servidor, e a mescla por id deixa a
  // copia do servidor vencer (e o que preserva o que o assistente escreveu). Para uma edicao
  // recem-feita isso descartaria o trabalho em silencio. A marca vive no ARMAZENAMENTO LOCAL, nao
  // so em memoria: o push sai 1,5 s depois de salvar, e um recarregar no meio (o caminho normal no
  // celular) apagaria a marca antes de ela servir para alguma coisa. Ela expira sozinha.
  const LOCAL_WIN_KEY = 'gym_local_win'
  const readLocalWin = () => {
    try { return JSON.parse(localStorage.getItem(LOCAL_WIN_KEY) || 'null') } catch { return null }
  }
  const localWinNow = () => freshMark(get().localWin || readLocalWin())

  const nativePersist = () => {
    clearTimeout(saveTm)
    saveTm = setTimeout(() => { saveTm = null; nativeSave(get().S); syncReminder(get().S) }, 800)
  }

  const persist = (S, push = true) => {
    S._ts = Date.now()
    registerCustom(S.customEx)
    localStorage.setItem(KEY, JSON.stringify(S))
    set({ S })
    if (MOBILE) nativePersist()
    if (push && get().user) {
      clearTimeout(pushTm)
      pushTm = setTimeout(() => get().pushState(), 1500)
    }
  }

  // RF-3: grava a revisão que o servidor confirmou. Sincronizar não é editar, então não carimba
  // `_ts` e não dispara push — só deixa a PRÓXIMA escrita mandar a base certa em vez de levar 409.
  // `nativePersist()` no Android é obrigatório: o boot do app nativo lê o armazenamento nativo
  // (nativeLoad) e sem isso o aparelho voltaria a mandar base velha.
  const adoptRev = rev => {
    if (!Number.isInteger(rev)) return
    const S = clone(get().S)
    if (S.rev === rev) return
    S.rev = rev
    localStorage.setItem(KEY, JSON.stringify(S))
    set({ S })
    if (MOBILE) nativePersist()
  }

  // RF-2 / U3: um aviso por mudança de plano, sem separar quem escreveu. `srvRoutines` é SEMPRE a
  // lista do SERVIDOR (não o resultado da mescla, que incluiria rotina criada só aqui e daria
  // aviso falso); `prevBase` é a base lida ANTES de qualquer adoção. A revisão guardada é validada:
  // lixo no localStorage não pode transformar "uma vez por revisão" em "toda releitura".
  const noticeIfChanged = (srvRoutines, prevBase, rev) => {
    if (!planChanged(srvRoutines, prevBase)) return
    const parsed = Number.parseInt(localStorage.getItem(NOTICE_REV_KEY) ?? '-1', 10)
    const shown = Number.isInteger(parsed) ? parsed : -1        // parseInt de lixo = NaN
    if (Number.isInteger(rev) && rev <= shown) return
    if (Number.isInteger(rev)) localStorage.setItem(NOTICE_REV_KEY, String(rev))
    import('./useUI.js')
      .then(({ useUI }) => useUI.getState().toast(t('Plan updated — your own edits were kept.')))
      .catch(() => { /* sem UI montada não é erro */ })
  }

  // Voltar para o app é o momento de descobrir o que foi escrito enquanto ele estava aberto.
  // Relê; nunca empurra (empurrar aqui é o que a BACKLOG-09 tirou do boot). Só a visibilidade
  // entra: `window.focus` dispararia também em diálogo de passkey e seletor de arquivo.
  const pullOnReturn = async () => {
    if (!get().user) return
    if (pushTm) return                       // push agendado: ele resolve pelo 409, sem corrida
    const now = Date.now()
    if (now - lastPull < FOCUS_PULL_MS) return
    lastPull = now
    const ok = await get().pullState(true)
    if (!ok) lastPull = 0                    // offline não consome a janela: a próxima volta tenta
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { pullOnReturn(); return }
    if (document.visibilityState !== 'hidden') return
    if (MOBILE && saveTm) {
      clearTimeout(saveTm)
      saveTm = null
      nativeSave(get().S)
    }
    if (pushTm) {
      clearTimeout(pushTm)
      pushTm = null
      try { localStorage.setItem('gym_dirty', '1') } catch { /* */ }
      get().pushState()
    }
  })

  const clearLocalSession = () => {
    get().setUser(null)
    localStorage.removeItem('gym_guest')
    localStorage.removeItem('gym_dirty')
    localStorage.removeItem(LOCAL_WIN_KEY)     // a marca nao sobrevive a sair da conta nem a reset
    localStorage.removeItem(KEY)
    persist(clone(DEF), false)
    set({ localWin: null })                    // `persist` nao mexe nela, e `localWinNow` prefere a memoria
  }

  return {
    S: (() => { const s = loadState(); registerCustom(s.customEx); return s })(),
    user: (() => { try { return JSON.parse(localStorage.getItem('gym_user')) || null } catch { return null } })(),
    ready: false,
    localWin: null,          // { id, at, sig, ex, moved, deleted } — treino editado agora

    // Chamada pela tela de edicao DEPOIS de escrever o estado (o carimbo `sig` sai do conteudo
    // que acabou de ser gravado).
    markLocalWin(id, extra = {}) {
      const w = get().S.workouts.find(x => x.id === id)
      const mark = {
        id, at: Date.now(), ex: extra.ex || [], moved: !!extra.moved,
        deleted: !!extra.deleted, sig: w ? sigOf(w) : null
      }
      try { localStorage.setItem(LOCAL_WIN_KEY, JSON.stringify(mark)) } catch { /* modo privado: vale so nesta sessao */ }
      set({ localWin: mark })
    },

    update(mut, push = true) {
      const S = clone(get().S)
      mut(S)
      persist(S, push)
    },
    replaceState(S, push = false) { persist(clone(S), push) },

    isGuest: () => localStorage.getItem('gym_guest') === '1',
    setGuest(v) { if (v) localStorage.setItem('gym_guest', '1'); else localStorage.removeItem('gym_guest'); set({}) },

    setUser(u) {
      if (u) { localStorage.setItem('gym_user', JSON.stringify(u)); localStorage.removeItem('gym_guest') }
      else localStorage.removeItem('gym_user')
      set({ user: u })
    },

    // Devolve {ok, rev}: a aprovação de proposta precisa saber se o que está aqui já chegou ao
    // servidor. Quem só agenda o envio continua ignorando o retorno.
    async pushState() {
      if (!get().user) return { ok: false }
      clearTimeout(pushTm)
      pushTm = null
      const sanitized = JSON.parse(JSON.stringify(get().S))
      sanitized.routines?.forEach(r=> r.ex?.forEach(ex=>{ if('restSec' in ex && !isValidRest(ex.restSec)) delete ex.restSec }))
      if(sanitized.active?.entries) sanitized.active.entries.forEach(e=>{ if('restSec' in e && !isValidRest(e.restSec)) delete e.restSec })
      if(!isValidRest(sanitized.globalRestSec)) sanitized.globalRestSec = 90
      const send = (base = ifMatchFor(sanitized)) => sendState(sanitized, base)
      try {
        const res = await send()
        adoptRev(res && res.rev)                     // RF-3: o próximo PUT já manda a base certa
        localStorage.removeItem('gym_dirty')
        try { const { clearCoachCache } = await import('../lib/coach.js'); clearCoachCache() } catch { /* */ }
        return { ok: true, rev: res && res.rev }
      }
      catch (e) {
        localStorage.setItem('gym_dirty', '1')
        if (e && e.status === 401) { get().setUser(null); return { ok: false } }
        // 400 não se resolve sozinho: reenviar o mesmo estado dá o mesmo 400, e sem aviso a pessoa
        // segue treinando achando que está salvo. Uma vez a cada 10 min, não a cada edição.
        if (e && e.status === 400) {
          console.error('[sync] PUT /api/data refused:', e.message)
          if (Date.now() - refusedAt > 600000) {
            refusedAt = Date.now()
            import('./useUI.js')
              .then(({ useUI }) => useUI.getState().toast(t('Could not save to the server. Your changes are kept on this device.')))
              .catch(() => { /* sem UI montada não é erro */ })
          }
        }
        if (e && e.status === 409) {
          try {
            const prevBase = readBase()              // ANTES do rememberBase: é o que liga o aviso
            const { state: srv } = await api('/api/data')
            if (srv) {
              if(srv.routines) srv.routines.forEach(r=> r.ex?.forEach(ex=>{ if('restSec' in ex && !isValidRest(ex.restSec)) delete ex.restSec }))
              if(!isValidRest(srv.globalRestSec) && srv.globalRestSec!=null) delete srv.globalRestSec
              const S = get().S
              const merged = Object.assign(clone(DEF), srv)      // routines/week/dayPlan do SERVIDOR
              merged.workouts = mergeWorkouts(srv.workouts, S.workouts, localWinNow())
              merged.exWeights = mergeExWeights(srv.exWeights, S.exWeights, localWinNow())
              merged.exNotes = { ...(srv.exNotes || {}), ...(S.exNotes || {}) }
              merged.mesos = mergeMesos(srv.mesos, S.mesos)
              merged.customSetRoles = mergeCustomSetRoles(srv.customSetRoles, S.customSetRoles)      // nada criado aqui se perde
              merged.activities = mergeActivities(srv.activities, S.activities)               // corrida salva offline não se perde no 409
              // Ponteiro do mesociclo: o do SERVIDOR manda (a API é overwrite total e quem
              // coordena é o assistente, lendo antes de escrever). Id que sumiu vira null.
              fixMesoPointers(merged)
              if (S.active) merged.active = S.active
              const adopted = adoptServerRoutines(srv.routines || [], S.routines || [], prevBase)
              merged.routines = adopted.routines
              merged._ts = Math.max(Date.now(), srv._ts || 0) + 1
              merged.rev = Number.isInteger(srv.rev) ? srv.rev : merged.rev
              // RF-4: o aviso deste caminho sai daqui, do plano do SERVIDOR contra a base.
              noticeIfChanged(srv.routines || [], prevBase, Number.isInteger(srv.rev) ? srv.rev : null)
              persist(merged, false)
              rememberBase(adopted.routines)
              try{ const {clearCoachCache}=await import('../lib/coach.js'); clearCoachCache(); }catch{}
              // Reenvia o MERGED (não o `sanitized` do topo, que é o estado velho) com a base
              // que acabou de ser lida.
              const res2 = await sendState(merged, merged.rev)
              adoptRev(res2 && res2.rev)             // RF-3: o reenvio também confirma revisão
              localStorage.removeItem('gym_dirty')
              try{ const {clearCoachCache}=await import('../lib/coach.js'); clearCoachCache(); }catch{}
              return { ok: true, rev: res2 && res2.rev }
            }
          } catch { /* stays dirty, heals on next boot */ }
        }
        return { ok: false }
      }
    },

    // Antes de aprovar uma proposta, o que está pendente neste aparelho tem de chegar ao servidor:
    // é contra aquele estado que a aprovação vale.
    async flushBeforeApproval() {
      if (!pushTm && localStorage.getItem('gym_dirty') !== '1') return true
      const r = await get().pushState()
      return !!(r && r.ok)
    },
    async pullState(notify = false) {
      try {
        const { state } = await api('/api/data')
        const base = readBase()                 // a base ANTES de adotar (é o que liga o aviso)
        const S = get().S
        const dirty = localStorage.getItem('gym_dirty') === '1'
        if (state) {
          if(state.routines) state.routines.forEach(r=> r.ex?.forEach(ex=>{ if('restSec' in ex && !isValidRest(ex.restSec)) delete ex.restSec }))
          if(!isValidRest(state.globalRestSec) && state.globalRestSec!=null) delete state.globalRestSec
          if(state.active?.entries) state.active.entries.forEach(e=>{ if('restSec' in e && !isValidRest(e.restSec)) delete e.restSec })
        }
        // O servidor ANDOU? Comparação por TOKEN, não por relógio. `rev` só cresce (é o contador do
        // servidor) e o GET injeta 0 quando o arquivo nunca foi escrito pela versão nova.
        const serverRev = Number.isInteger(state?.rev) ? state.rev : null
        const myRev = Number.isInteger(S.rev) ? S.rev : -1
        const serverMoved = serverRev !== null && serverRev > myRev
        // Com uma edicao recente na mao, adotar o estado inteiro apagaria exatamente o que o
        // usuario acabou de salvar — entao este ramo cede lugar a mescla.
        if (state && !localWinNow() && (!hasData(S) || (serverMoved && !dirty))) {
          // Nada pendente (`dirty` falso): o que este aparelho tinha já está confirmado no
          // servidor, então adotar o estado inteiro não descarta edição nenhuma. `active` é local.
          const active = S.active
          const next = Object.assign(clone(DEF), state)
          next.mesos = (next.mesos || []).map(m => normalizeMeso(m)).filter(Boolean)
          fixMesoPointers(next)
          if (active) next.active = active
          if (notify) noticeIfChanged(state.routines || [], base, serverRev)
          persist(next, false)
          rememberBase(next.routines)
          try{ const {clearCoachCache}=await import('../lib/coach.js'); clearCoachCache(); }catch{}
        } else if (hasData(S) && serverMoved) {
          // Tem coisa local (ou edição pendente): MESCLA em vez de sobrescrever — e a mescla de
          // rotina passa pelo mesmo adotador do caminho de 409, senão a releitura ao voltar
          // descartaria a edição que o usuário acabou de fazer.
          const merged = Object.assign(clone(DEF), state)
          merged.workouts = mergeWorkouts(state.workouts, S.workouts, localWinNow())
          merged.exWeights = mergeExWeights(state.exWeights, S.exWeights, localWinNow())
          merged.exNotes = { ...(state.exNotes || {}), ...(S.exNotes || {}) }
          merged.mesos = mergeMesos(state.mesos, S.mesos)
          merged.customSetRoles = mergeCustomSetRoles(state.customSetRoles, S.customSetRoles)
          merged.activities = mergeActivities(state.activities, S.activities)
          fixMesoPointers(merged)
          if (S.active) merged.active = S.active
          merged.routines = adoptServerRoutines(state.routines || [], S.routines || [], base).routines
          merged._ts = Math.max(Date.now(), state._ts || 0) + 1     // igual ao caminho de 409
          if (notify) noticeIfChanged(state.routines || [], base, serverRev)
          persist(merged, false)
          rememberBase(merged.routines)
          try{ const {clearCoachCache}=await import('../lib/coach.js'); clearCoachCache(); }catch{}
        }
        // Sem push aqui de propósito: abrir o app NÃO é uma edição — regra que a BACKLOG-09 fixou.
        // E sem `serverMoved`, nada é adotado, então nenhum aviso.
        return true
      } catch (e) { /* offline — keep local */ }
      return false
    },

    async signOut() {
      try { await get().pushState(); await api('/api/logout', { method: 'POST', body: '{}' }) } catch (e) { /* */ }
      clearLocalSession()
    },

    async signOutAll() {
      await get().pushState()
      await api('/api/logout/all', { method: 'POST', body: '{}' })
      clearLocalSession()
    },

    async resetDemo() {
      const { buildDemoState } = await import('../lib/demoSeed.js')
      const cur = get().S
      localStorage.removeItem('gym_dirty')
      persist(Object.assign(clone(DEF), buildDemoState(), cur.langChosen ? { lang: cur.lang, langChosen: true } : {}), false)
    },

    async boot() {
      if (MOBILE) {
        const saved = await nativeLoad()
        const S = get().S
        if (saved && (!hasData(S) || (saved._ts || 0) >= (S._ts || 0))) {
          persist(Object.assign(clone(DEF), saved), false)
        } else if (hasData(S)) {
          nativeSave(S)
        }
        get().setGuest(true)
        syncReminder(get().S)
        set({ ready: true })
        return
      }
      if (DEMO) {
        if (!localStorage.getItem(DEMO_SEEDED)) {
          localStorage.setItem(DEMO_SEEDED, '1')
          await get().resetDemo()
        }
        get().setGuest(true)
        set({ ready: true })
        return
      }
      try {
        const me = await api('/api/me')
        get().setUser(me.user)
        await get().pullState()
        syncPush().catch(() => { /* a chave em Ajustes continua sendo o caminho manual */ })
        const tz = localTZ()
        if (get().S.reminder?.on && get().S.reminder.tz !== tz) {
          get().update(s => { s.reminder = { ...s.reminder, tz } })
        }
      } catch (e) {
        if (e.status === 401) get().setUser(null)
      }
      set({ ready: true })
    }
  }
})

export { hasData }
// Reexportados para quem já importava do store (e para o teste): a implementação vive em
// ../lib/plan-merge.js, que não depende de DOM.
export { adoptServerRoutines, rememberBase, readBase, ifMatchFor }
