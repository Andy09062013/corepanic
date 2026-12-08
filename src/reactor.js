export const DEFAULT_DURATION = 330
export const CRITICAL_WINDOW = 20

const firstFault = 24
const patterns = [[true, false, true], [false, true, true], [true, true, false], [false, true, false]]
const clampGauge = value => Math.max(0, Math.min(100, value))

export function newRound(duration = DEFAULT_DURATION) {
  return {
    remaining: duration,
    elapsed: 0,
    heat: 32,
    power: 86,
    pressure: 24,
    pump: true,
    outage: null,
    phase: 'stable',
    emergency: null,
    result: null,
    faults: 0,
    target: null,
    nextFault: firstFault,
  }
}

export function tripPump(state, cause = 'drill') {
  if (state.result || !state.pump) return false
  state.pump = false
  state.phase = 'warning'
  state.outage = cause
  state.target = patterns[state.faults % patterns.length]
  state.faults += 1
  state.power = cause === 'load' ? 27 : Math.min(state.power, 55)
  return true
}

export function restorePump(state, switches) {
  if (state.result || state.pump || switches.length !== state.target.length ||
      !state.target.every((value, index) => switches[index] === value)) return false
  state.pump = true
  state.outage = null
  state.target = null
  state.emergency = null
  state.phase = 'warning'
  state.nextFault = state.elapsed + 53 + (state.faults % 3) * 7
  return true
}

export function tickRound(state, delta) {
  if (state.result || delta <= 0) return
  const untilMeltdown = state.emergency ?? Infinity
  const step = Math.min(delta, state.remaining, untilMeltdown)
  state.remaining = Math.max(0, state.remaining - step)
  state.elapsed += step

  if (state.pump && state.elapsed >= state.nextFault) {
    state.power = Math.max(27, state.power - step * 20)
    if (state.power < 30) tripPump(state, 'load')
  } else if (state.pump) {
    state.heat = Math.max(32, state.heat - step * (state.heat > 62 ? 15 : 7))
    state.pressure = Math.max(24, state.pressure - step * 12)
    state.power = Math.min(86, state.power + step * 14)
  }

  if (!state.pump) {
    state.heat = clampGauge(state.heat + step * 2.15)
    state.pressure = clampGauge(state.pressure + step * (state.heat > 58 ? 2.9 : .55))
    state.power = Math.max(18, state.power - step * .33)
  }

  if (!state.pump && (state.heat >= 77 || state.pressure >= 79)) {
    state.phase = 'critical'
    state.emergency = state.emergency === null ? CRITICAL_WINDOW : Math.max(0, state.emergency - step)
  } else {
    state.phase = !state.pump || state.heat > 48 || state.pressure > 45 || state.power < 72 ? 'warning' : 'stable'
  }

  if (state.remaining <= 0) state.result = 'crew'
  else if (state.emergency === 0) state.result = 'meltdown'
}

export function formatTime(seconds) {
  const whole = Math.max(0, Math.ceil(seconds))
  return String(Math.floor(whole / 60)).padStart(2, '0') + ':' + String(whole % 60).padStart(2, '0')
}
