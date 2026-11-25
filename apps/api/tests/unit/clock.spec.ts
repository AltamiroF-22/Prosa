import { test } from '@japa/runner'
import Clock, { FixedClock } from '#services/clock'

test.group('Relógio e dia de estudo', () => {
  test('o dia vira à meia-noite de Brasília, não à meia-noite UTC', ({ assert }) => {
    const clock = new Clock()

    // 23h30 do dia 9 em Brasília = 02h30 UTC do dia 10
    const lateNight = clock.studyDay(new Date('2026-03-10T02:30:00Z'))
    assert.equal(lateNight.start.toISOString(), '2026-03-09T03:00:00.000Z')
    assert.equal(lateNight.end.toISOString(), '2026-03-10T03:00:00.000Z')

    // 00h30 do dia 10 em Brasília já é o dia seguinte
    const afterMidnight = clock.studyDay(new Date('2026-03-10T03:30:00Z'))
    assert.equal(afterMidnight.start.toISOString(), '2026-03-10T03:00:00.000Z')
  })

  test('o relógio fixo só anda quando mandam', ({ assert }) => {
    const clock = new FixedClock(new Date('2026-03-10T12:00:00Z'))

    assert.equal(clock.now().toISOString(), '2026-03-10T12:00:00.000Z')
    clock.advance(60_000)
    assert.equal(clock.now().toISOString(), '2026-03-10T12:01:00.000Z')
    clock.set(new Date('2026-04-01T00:00:00Z'))
    assert.equal(clock.now().toISOString(), '2026-04-01T00:00:00.000Z')
  })
})
