import { describe, it, expect } from 'vitest'
import {
  HOME_CARDS, STATS_CARDS, DEFAULT_HIDDEN_CARDS, defaultHiddenCards, effectiveHiddenCards,
  isCardHidden, withCardHidden, clearHiddenCards, visibleCardsFor, countHidden,
} from './cards.js'

describe('cards preferences', () => {
  it('aplica padrão enxuto quando cardsChosen é falso e hiddenCards está vazio ou ausente', () => {
    expect(defaultHiddenCards()).toEqual(DEFAULT_HIDDEN_CARDS)

    // Home padrão: apenas welcome (e proposals p/ coachOwner) visíveis; streak/volume/exercise ocultos
    expect(isCardHidden(null, 'home', 'welcome')).toBe(false)
    expect(isCardHidden({}, 'home', 'proposals')).toBe(false)
    expect(isCardHidden({}, 'home', 'streak')).toBe(true)
    expect(isCardHidden({}, 'home', 'volume')).toBe(true)
    expect(isCardHidden({}, 'home', 'exercise')).toBe(true)

    // Estado antigo salvo antes da mudança ({ home: {}, stats: {} } sem cardsChosen) migra pro novo padrão
    const legacy = { hiddenCards: { home: {}, stats: {} } }
    expect(isCardHidden(legacy, 'home', 'streak')).toBe(true)
    expect(isCardHidden(legacy, 'stats', 'heatmap')).toBe(false)
    expect(isCardHidden(legacy, 'stats', 'recent')).toBe(false)
    expect(isCardHidden(legacy, 'stats', 'coach')).toBe(true)
    expect(isCardHidden(legacy, 'stats', 'muscles')).toBe(true)
    expect(isCardHidden(legacy, 'stats', 'effort')).toBe(true)
    expect(isCardHidden(legacy, 'stats', 'weight')).toBe(true)
    expect(isCardHidden(legacy, 'stats', 'exercise')).toBe(true)
  })

  it('isCardHidden respeita cardsChosen: true e escolhas explícitas legadas', () => {
    const allShown = { cardsChosen: true, hiddenCards: { home: {}, stats: {} } }
    expect(isCardHidden(allShown, 'home', 'streak')).toBe(false)
    expect(isCardHidden(allShown, 'stats', 'weight')).toBe(false)

    // Perfil legado que já havia ocultado manualmente um card preserva seu mapa
    expect(isCardHidden({ hiddenCards: { home: { streak: true } } }, 'home', 'streak')).toBe(true)
    expect(isCardHidden({ hiddenCards: { home: { streak: true } } }, 'home', 'volume')).toBe(false)
    expect(isCardHidden({ hiddenCards: { home: { exercise: true } } }, 'stats', 'exercise')).toBe(false)
  })

  it('effectiveHiddenCards retorna cópia independente', () => {
    const eff = effectiveHiddenCards({})
    expect(eff).toEqual(DEFAULT_HIDDEN_CARDS)
    eff.home.welcome = true
    expect(DEFAULT_HIDDEN_CARDS.home.welcome).toBeUndefined()
  })

  it('withCardHidden alterna por tela de forma imutável e ignora id inválido', () => {
    const a = withCardHidden(undefined, 'home', 'streak', true)
    expect(a).toEqual({ home: { streak: true }, stats: {} })

    const b = withCardHidden(a, 'stats', 'weight', true)
    expect(b).toEqual({ home: { streak: true }, stats: { weight: true } })
    expect(a.stats).toEqual({})

    const c = withCardHidden(b, 'home', 'streak', false)
    expect(c).toEqual({ home: {}, stats: { weight: true } })

    expect(withCardHidden(c, 'home', 'unknown', true)).toEqual(c)
    expect(withCardHidden(c, 'other', 'streak', true)).toEqual(c)
  })

  it('clearHiddenCards limpa uma tela ou todas', () => {
    const start = { home: { streak: true, volume: true }, stats: { weight: true } }
    expect(clearHiddenCards(start, 'home')).toEqual({ home: {}, stats: { weight: true } })
    expect(clearHiddenCards(start)).toEqual({ home: {}, stats: {} })
  })

  it('visibleCardsFor inclui cards condicionais quando aplicáveis ou quando já ocultos', () => {
    const base = { routines: [{ id: 'r1' }], cardsChosen: true, hiddenCards: { home: {}, stats: {} } }
    expect(visibleCardsFor(base, null, 'home', false).map(c => c.id)).toEqual(['streak', 'volume', 'exercise'])
    expect(visibleCardsFor({ routines: [], cardsChosen: true, hiddenCards: {} }, { coachOwner: true }, 'home', false).map(c => c.id))
      .toEqual(['welcome', 'streak', 'volume', 'proposals', 'exercise'])

    const withHidden = { routines: [{ id: 'r1' }], hiddenCards: { home: { welcome: true }, stats: { effort: true } } }
    expect(visibleCardsFor(withHidden, null, 'home', false).map(c => c.id)).toContain('welcome')
    expect(visibleCardsFor(withHidden, null, 'stats', false).map(c => c.id)).toContain('effort')
    expect(visibleCardsFor(base, null, 'stats', false).map(c => c.id)).not.toContain('effort')
    expect(visibleCardsFor(base, null, 'stats', true).map(c => c.id)).toEqual(STATS_CARDS.map(c => c.id))
    expect(HOME_CARDS.some(c => c.id === 'week')).toBe(false)
  })

  it('countHidden conta apenas os cards na lista visível', () => {
    const S = { cardsChosen: true, hiddenCards: { stats: { heatmap: true, weight: true } } }
    expect(countHidden(S, 'stats')).toBe(2)
    expect(countHidden(S, 'home')).toBe(0)
  })
})
