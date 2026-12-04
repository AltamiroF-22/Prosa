import { test } from '@japa/runner'
import type { Step } from '@prosa/shared'
import { checkExercise, type ExerciseInput } from '#services/ai/exercise_generation'
import {
  blankOut,
  fallbackExercise,
  findTerm,
  planExercise,
  type ExerciseCard,
} from '#services/study/exercise_plan'

function card(step: Step, extra: Partial<ExerciseCard> = {}): ExerciseCard {
  return {
    step,
    reps: 0,
    language: 'en',
    term: 'reluctant',
    lexemeKind: 'word',
    sentence: 'The team was reluctant to change the process.',
    ...extra,
  }
}

const kindOf = (plan: ReturnType<typeof planExercise>) =>
  'ai' in plan ? `ia:${plan.ai}` : plan.exercise.kind

test.group('Plano de exercícios', () => {
  test('cada degrau pede o seu exercício', ({ assert }) => {
    assert.deepEqual(
      ([1, 2, 3, 4, 5, 6] as Step[]).map((step) => kindOf(planExercise(card(step)))),
      ['reconhecer', 'ia:traducao', 'ia:transformacao', 'ia:lacuna', 'livre', 'livre']
    )
  })

  test('no mandarim, o degrau 2 alterna tradução e ditado da frase de origem', ({ assert }) => {
    const zh = { language: 'zh' as const, term: '开会', sentence: '上午在公司开会。' }

    assert.equal(kindOf(planExercise(card(2, { ...zh, reps: 2 }))), 'ia:traducao')
    const plan = planExercise(card(2, { ...zh, reps: 3 }))
    assert.equal(kindOf(plan), 'ditado')
    assert.include('exercise' in plan ? plan.exercise : {}, {
      audio: '上午在公司开会。',
      reference: '上午在公司开会。',
      hideTerm: true,
    })
    // o inglês não tem ditado
    assert.equal(kindOf(planExercise(card(2, { reps: 3 }))), 'ia:traducao')
  })

  test('a produção livre fala de palavra ou de trecho e não tem gabarito', ({ assert }) => {
    const word = planExercise(card(5))
    const chunk = planExercise(card(5, { lexemeKind: 'phrase', term: 'push back on' }))

    assert.equal(
      'exercise' in word && word.exercise.instruction,
      'Escreva uma frase sua com a palavra'
    )
    assert.equal(
      'exercise' in chunk && chunk.exercise.instruction,
      'Escreva uma frase sua com o trecho'
    )
    assert.isNull('exercise' in word ? word.exercise.reference : 'x')
  })

  test('sem IA, o exercício vira lacuna na frase de origem (ou ditado, ou livre)', ({ assert }) => {
    const lacuna = fallbackExercise(card(3, { sentence: 'Reluctant at first, she agreed.' }))
    assert.include(lacuna, {
      kind: 'lacuna',
      source: 'origem',
      prompt: '______ at first, she agreed.',
      reference: 'Reluctant',
      hideTerm: true,
    })

    const zh = fallbackExercise(
      card(2, { language: 'zh', term: '开会', sentence: '上午在公司开会。' })
    )
    assert.equal(zh.kind, 'ditado')

    assert.equal(fallbackExercise(card(4, { sentence: null })).kind, 'livre')
    assert.equal(fallbackExercise(card(4, { sentence: 'Nothing here.' })).kind, 'livre')
  })

  test('acha o termo sem contar maiúsculas nem o apóstrofo curvo', ({ assert }) => {
    assert.deepEqual(findTerm('I’d push back on that.', "I'd push"), { start: 0, end: 8 })
    assert.deepEqual(findTerm('喝了一杯咖啡。', '喝'), { start: 0, end: 1 })
    assert.isNull(findTerm('Nothing here.', 'reluctant'))
    assert.deepEqual(blankOut('中午和同事一起吃饭。', '一起'), {
      prompt: '中午和同事______吃饭。',
      answer: '一起',
    })
  })
})

test.group('Exercícios da IA: conferência do servidor', () => {
  const input = (kind: ExerciseInput['kind']): ExerciseInput => ({
    itemId: 'c1',
    kind,
    term: 'reluctant',
    senseEn: 'unwilling',
    sensePt: 'relutante',
    sentence: 'The team was reluctant to change the process.',
  })
  const result = {
    item_id: 'c1',
    sentence: 'He was reluctant to leave early.',
    translation_pt: 'Ele estava relutante em sair cedo.',
    transformation: null,
    transformed: null,
  }

  test('a tradução pede para escrever no idioma a frase em português', ({ assert }) => {
    const checked = checkExercise(result, input('traducao'), 'en')
    assert.deepEqual(checked, {
      ok: true,
      exercise: {
        kind: 'traducao',
        instruction: 'Escreva em inglês',
        prompt: 'Ele estava relutante em sair cedo.',
        reference: 'He was reluctant to leave early.',
      },
    })
  })

  test('a lacuna esconde o termo na frase nova', ({ assert }) => {
    const checked = checkExercise(result, input('lacuna'), 'en')
    assert.isTrue(checked.ok)
    assert.include(checked.ok ? checked.exercise : {}, {
      prompt: 'He was ______ to leave early.',
      reference: 'reluctant',
    })
  })

  test('a transformação diz qual é e precisa mudar a frase', ({ assert }) => {
    const ok = checkExercise(
      {
        ...result,
        transformation: 'negativo',
        transformed: 'He was not reluctant to leave early.',
      },
      input('transformacao'),
      'en'
    )
    assert.include(ok.ok ? ok.exercise : {}, { instruction: 'Reescreva no NEGATIVO' })

    const same = checkExercise(
      { ...result, transformation: 'passado', transformed: 'He was reluctant to leave early!' },
      input('transformacao'),
      'en'
    )
    assert.deepEqual(same, { ok: false, reason: 'frase reescrita igual à original' })
    assert.isFalse(checkExercise(result, input('transformacao'), 'en').ok)
  })

  test('recusa frase sem o termo ou igual à de origem', ({ assert }) => {
    assert.deepEqual(
      checkExercise({ ...result, sentence: 'He left early.' }, input('lacuna'), 'en'),
      {
        ok: false,
        reason: 'frase sem o termo',
      }
    )
    assert.deepEqual(
      checkExercise(
        { ...result, sentence: 'The team was reluctant to change the process' },
        input('traducao'),
        'en'
      ),
      { ok: false, reason: 'frase igual à de origem' }
    )
  })
})
