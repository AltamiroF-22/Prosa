import { DateTime } from 'luxon'

/**
 * Fuso do dia de estudo. É fixo (horário de Brasília) para todos os
 * usuários: o "dia" da fila e do limite de novas vira à meia-noite daqui.
 */
export const STUDY_TIMEZONE = 'America/Sao_Paulo'

/**
 * A única fonte de "agora" do sistema. Serviços recebem o Clock pelo
 * container e nunca chamam new Date() direto; os testes trocam por um
 * relógio fixo com app.container.swap(Clock, ...).
 */
export default class Clock {
  now(): Date {
    return new Date()
  }

  /** Início (inclusive) e fim (exclusivo) do dia de estudo que contém `at`. */
  studyDay(at: Date = this.now()): { start: Date; end: Date } {
    const start = DateTime.fromJSDate(at, { zone: STUDY_TIMEZONE }).startOf('day')
    return { start: start.toJSDate(), end: start.plus({ days: 1 }).toJSDate() }
  }

  /** Início (inclusive) e fim (exclusivo) do mês, no mesmo fuso do dia de estudo. */
  studyMonth(at: Date = this.now()): { start: Date; end: Date } {
    const start = DateTime.fromJSDate(at, { zone: STUDY_TIMEZONE }).startOf('month')
    return { start: start.toJSDate(), end: start.plus({ months: 1 }).toJSDate() }
  }
}

/** Relógio parado em um instante, para testes. */
export class FixedClock extends Clock {
  constructor(private current: Date) {
    super()
  }

  now(): Date {
    return new Date(this.current)
  }

  set(at: Date) {
    this.current = new Date(at)
  }

  advance(ms: number) {
    this.current = new Date(this.current.getTime() + ms)
  }
}
