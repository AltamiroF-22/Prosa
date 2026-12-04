import { test } from '@japa/runner'
import type { Step } from '@prosa/shared'
import {
  checkExercise,
  type ExerciseInput,
  type ExerciseResult,
} from '#services/ai/exercise_generation'
import {
  fallbackExercise,
  findTerm,
  planExercise,
  transformationInstruction,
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
  test('todo degrau pede produção escrita', ({ assert }) => {
    assert.deepEqual(
      ([1, 2, 3, 4, 5, 6] as Step[]).map((step) => kindOf(planExercise(card(step)))),
      ['ia:traducao_origem', 'ia:traducao', 'ia:transformacao', 'ia:reescrita', 'livre', 'livre']
    )
    // sem frase de origem, o degrau 1 traduz uma frase nova
    assert.equal(kindOf(planExercise(card(1, { sentence: null }))), 'ia:traducao')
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

  test('sem IA, reescreve a frase de origem com mudanças (ou ditado, ou livre)', ({ assert }) => {
    assert.include(fallbackExercise(card(1)), {
      kind: 'transformacao',
      source: 'origem',
      instruction: 'Reescreva a frase no PASSADO',
      prompt: 'The team was reluctant to change the process.',
      reference: null,
    })
    // a mudança gira com as repetições, e o degrau 4 pede duas
    assert.equal(
      fallbackExercise(card(3, { reps: 1 })).instruction,
      'Reescreva a frase no NEGATIVO'
    )
    assert.equal(
      fallbackExercise(card(4, { reps: 0 })).instruction,
      'Reescreva a frase no PASSADO e como PERGUNTA'
    )

    const zh = fallbackExercise(
      card(2, { language: 'zh', term: '开会', sentence: '上午在公司开会。' })
    )
    assert.equal(zh.kind, 'ditado')
    assert.equal(fallbackExercise(card(4, { sentence: null })).kind, 'livre')
  })

  test('acha o termo sem contar maiúsculas nem o apóstrofo curvo', ({ assert }) => {
    assert.deepEqual(findTerm('I’d push back on that.', "I'd push"), { start: 0, end: 8 })
    assert.deepEqual(findTerm('喝了一杯咖啡。', '喝'), { start: 0, end: 1 })
    assert.isNull(findTerm('Nothing here.', 'reluctant'))
  })

  test('monta o pedido de cada mudança em português', ({ assert }) => {
    assert.equal(transformationInstruction(['futuro']), 'Reescreva no FUTURO')
    assert.equal(
      transformationInstruction(['outro_sujeito', 'pergunta']),
      'Reescreva com OUTRO SUJEITO e como PERGUNTA'
    )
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
  const result: ExerciseResult = {
    item_id: 'c1',
    sentence: 'He was reluctant to leave early.',
    translation_pt: 'Ele estava relutante em sair cedo.',
    transformations: [],
    transformed: null,
  }

  test('o degrau 1 traduz de volta a frase de origem', ({ assert }) => {
    const checked = checkExercise(
      { ...result, translation_pt: 'A equipe relutava em mudar o processo.' },
      input('traducao_origem'),
      'en'
    )
    assert.deepEqual(checked, {
      ok: true,
      exercise: {
        kind: 'traducao',
        instruction: 'Escreva em inglês',
        prompt: 'A equipe relutava em mudar o processo.',
        reference: 'The team was reluctant to change the process.',
      },
    })
  })

  test('a tradução de frase nova pede para escrever no idioma', ({ assert }) => {
    assert.deepEqual(checkExercise(result, input('traducao'), 'zh'), {
      ok: true,
      exercise: {
        kind: 'traducao',
        instruction: 'Escreva em chinês',
        prompt: 'Ele estava relutante em sair cedo.',
        reference: 'He was reluctant to leave early.',
      },
    })
  })

  test('a transformação pede uma mudança e a reescrita, duas que combinam', ({ assert }) => {
    const one = checkExercise(
      {
        ...result,
        transformations: ['negativo'],
        transformed: 'He was not reluctant to leave early.',
      },
      input('transformacao'),
      'en'
    )
    assert.include(one.ok ? one.exercise : {}, {
      kind: 'transformacao',
      instruction: 'Reescreva no NEGATIVO',
      reference: 'He was not reluctant to leave early.',
    })

    const two = checkExercise(
      {
        ...result,
        transformations: ['futuro', 'pergunta'],
        transformed: 'Will he be reluctant to leave early?',
      },
      input('reescrita'),
      'en'
    )
    assert.include(two.ok ? two.exercise : {}, {
      instruction: 'Reescreva no FUTURO e como PERGUNTA',
    })

    const wrongCount = checkExercise(
      { ...result, transformations: ['negativo'], transformed: 'He was not reluctant to leave.' },
      input('reescrita'),
      'en'
    )
    assert.deepEqual(wrongCount, { ok: false, reason: 'número de mudanças errado' })

    const clash = checkExercise(
      {
        ...result,
        transformations: ['passado', 'futuro'],
        transformed: 'He will be reluctant to leave.',
      },
      input('reescrita'),
      'en'
    )
    assert.deepEqual(clash, { ok: false, reason: 'mudanças que brigam entre si' })

    const same = checkExercise(
      { ...result, transformations: ['passado'], transformed: 'He was reluctant to leave early!' },
      input('transformacao'),
      'en'
    )
    assert.deepEqual(same, { ok: false, reason: 'frase reescrita igual à original' })
  })

  test('recusa frase nova sem o termo ou igual à de origem', ({ assert }) => {
    assert.deepEqual(
      checkExercise({ ...result, sentence: 'He left early.' }, input('traducao'), 'en'),
      { ok: false, reason: 'frase sem o termo' }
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
