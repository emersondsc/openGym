import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

let mockS = {}
const opened = []
const useStoreMock = Object.assign(sel => sel({ S: mockS, user: null, update: () => {} }), {
  getState: () => ({ S: mockS, user: null, update: () => {} }),
})
vi.mock('./store/useStore.js', () => ({
  useStore: useStoreMock,
  isValidRest: () => true,
}))
vi.mock('./store/useUI.js', () => ({
  useUI: Object.assign(sel => sel({ toast: () => {}, openSheet: r => opened.push(r) }), {
    getState: () => ({ toast: () => {}, openSheet: r => opened.push(r) }),
  }),
}))

const { setLang } = await import('./lib/i18n.js')
const { bindUI } = await import('./components/ui.jsx')
const { useUI } = await import('./store/useUI.js')
bindUI(useUI)
const { ExConfig, addToRoutineSheet } = await import('./sheets.jsx')
const { exOr } = await import('./lib/exercises.js')

afterAll(async () => {
  await setLang('en')
})

describe('ExConfig e AddToRoutine com setTargets (PAP, Aquecimento, etc.)', () => {
  beforeEach(async () => {
    opened.length = 0
    await setLang('pt')
    mockS = {
      unit: 'kg',
      effort: 'rir',
      customSetRoles: [],
      routines: [{ id: 'r1', name: 'Push', emoji: 'chest', ex: [] }],
      workouts: [],
    }
  })

  it('ExConfig renderiza metas por série, botões rápidos de PAP/Aquecimento, reordenação e unidade de peso', () => {
    const ex = exOr('0043')
    const existing = {
      id: '0043',
      sets: 3,
      mode: 'reps',
      weight: 100,
      reps: 8,
      setTargets: [
        { role: 'warmup', weight: 50, reps: 8 },
        { role: 'pap', weight: 110, reps: 2 },
        { weight: 100, reps: 8, targetRir: 2, goal: true },
      ],
    }
    const html = renderToStaticMarkup(
      <ExConfig ex={ex} existing={existing} routineEdit close={() => {}} onSave={() => {}} />
    )
    expect(html).toContain('Metas por série')
    expect(html).toContain('Aquecimento')
    expect(html).toContain('PAP')
    expect(html).toContain('+ Aquecimento')
    expect(html).toContain('+ Feeder')
    expect(html).toContain('+ PAP')
    expect(html).toContain('+ Back-off')
    expect(html).toContain('Mover para cima')
    expect(html).toContain('Mover para baixo')
    expect(html).toContain('Reps por lado')
    expect(html).toContain('RIR alvo')
    expect(html).toContain('Unidade de peso')
  })

  it('ExConfig respeita saveLabel personalizado ao adicionar exercício no treino', () => {
    const ex = exOr('0043')
    const html = renderToStaticMarkup(
      <ExConfig ex={ex} routineEdit saveLabel="Adicionar exercício" close={() => {}} onSave={() => {}} />
    )
    expect(html).toContain('Metas por série')
    expect(html).toContain('Adicionar exercício')
  })

  it('AddToRoutine (da biblioteca) abre ExConfig com routineEdit=true para permitir PAP e Aquecimento', () => {
    const ex = exOr('0043')
    addToRoutineSheet(ex)
    expect(opened.length).toBe(1)
    const addToRoutineEl = opened[0](() => {})
    const tree = addToRoutineEl.type(addToRoutineEl.props)
    // Encontra o item da rotina r1 na árvore JSX e simula o clique
    const findRoutineItem = node => {
      if (!node || typeof node !== 'object') return null
      if (Array.isArray(node)) {
        for (const c of node) { const f = findRoutineItem(c); if (f) return f }
        return null
      }
      if (node.props?.className === 'item' && typeof node.props?.onClick === 'function') return node
      return findRoutineItem(node.props?.children)
    }
    const rItem = findRoutineItem(tree)
    expect(rItem).toBeTruthy()
    rItem.props.onClick()
    expect(opened.length).toBe(2)
    const exConfigEl = opened[1](() => {})
    const html = renderToStaticMarkup(exConfigEl)
    expect(html).toContain('Metas por série')
    expect(html).toContain('Defina Aquecimento, PAP, Trabalho ou Back-off por série.')
  })
})
