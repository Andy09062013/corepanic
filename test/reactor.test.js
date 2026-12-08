import test from 'node:test'
import assert from 'node:assert/strict'
import { CRITICAL_WINDOW, formatTime, newRound, restorePump, tickRound, tripPump } from '../src/reactor.js'

function advance(round, seconds) {
  for (let t = 0; t < seconds * 20; t += 1) tickRound(round, .05)
}

test('a fresh or restarted round starts stable at the selected duration', () => {
  const original = newRound()
  assert.equal(formatTime(original.remaining), '05:30')
  tripPump(original)
  advance(original, 26)
  assert.equal(original.phase, 'critical')
  const next = newRound(120)
  assert.equal(formatTime(next.remaining), '02:00')
  assert.equal(next.phase, 'stable')
  assert.equal(next.pump, true)
  assert.equal(next.emergency, null)
  assert.equal(next.faults, 0)
})

test('a scheduled load drop cuts pump power, then heat raises pressure', () => {
  const round = newRound()
  advance(round, 23)
  assert.deepEqual([round.pump, round.power, round.heat, round.pressure], [true, 86, 32, 24])
  advance(round, 5)
  assert.equal(round.pump, false)
  assert.equal(round.outage, 'load')
  assert.ok(round.power < 30)
  assert.ok(round.heat > 32)
  const earlyPressure = round.pressure
  advance(round, 20)
  assert.equal(round.phase, 'critical')
  assert.ok(round.pressure > earlyPressure + 20)
  assert.ok(round.emergency > 0 && round.emergency <= CRITICAL_WINDOW)
})

test('wrong breakers preserve the critical clock and the right ones recover the station', () => {
  const round = newRound()
  assert.equal(tripPump(round), true)
  assert.equal(round.phase, 'warning')
  assert.equal(tripPump(round), false)
  advance(round, 24)
  assert.equal(round.phase, 'critical')
  const time = round.emergency
  const [a, b, c] = round.target
  assert.equal(restorePump(round, [!a, b, c]), false)
  assert.equal(round.emergency, time)
  assert.equal(restorePump(round, [a, b, c]), true)
  assert.equal(round.emergency, null)
  assert.equal(round.phase, 'warning')
  advance(round, 7)
  assert.equal(round.phase, 'stable')
  assert.deepEqual([round.heat, round.power, round.pressure], [32, 86, 24])
  assert.equal(tripPump(round), true)
  assert.notDeepEqual(round.target, [a, b, c])
})

test('an unattended critical reactor melts down before the round ends', () => {
  const round = newRound()
  advance(round, 85)
  assert.equal(round.result, 'meltdown')
  assert.equal(round.emergency, 0)
  assert.ok(round.remaining > 0)
  assert.equal(restorePump(round, round.target), false)
  const remaining = round.remaining
  advance(round, 10)
  assert.equal(round.remaining, remaining)
})

test('the crew wins if time expires first, including a simultaneous deadline', () => {
  const round = newRound(60)
  advance(round, 40)
  assert.equal(restorePump(round, round.target), true)
  advance(round, 21)
  assert.equal(round.result, 'crew')
  assert.equal(round.remaining, 0)
  const tie = newRound()
  tripPump(tie)
  advance(tie, 23)
  tie.remaining = tie.emergency
  tickRound(tie, CRITICAL_WINDOW)
  assert.equal(tie.result, 'crew')
})
