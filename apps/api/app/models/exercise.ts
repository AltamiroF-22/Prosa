import { ExerciseSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import type { ExerciseKind, LanguageCode, Step } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'

/** Um exercício gerado pela IA para um card num degrau. Ver ExerciseService. */
export default class Exercise extends compose(ExerciseSchema, ownedByUser) {
  declare language: LanguageCode
  declare step: Step
  declare kind: Exclude<ExerciseKind, 'reconhecer' | 'ditado' | 'livre'>
}
