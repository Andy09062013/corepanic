import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/barlow-condensed/latin-800.css'
import '@fontsource/barlow-condensed/latin-900.css'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import '@fontsource/ibm-plex-mono/latin-600.css'
import './style.css'
import * as THREE from 'three'
import { TAU, coolingWaypoint, drawMap, locate, wrapAngle } from './layout.js'
import { DEFAULT_DURATION, formatTime, newRound, restorePump, tickRound, tripPump } from './reactor.js'
import { ReactorSound } from './sound.js'
import { aimStation, buildHero, buildStation, freshPlayer, movePlayer } from './world.js'

const $ = id => document.getElementById(id)
const settingsKey = 'core-panic-settings'
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const durations = [60, 120, 210, DEFAULT_DURATION, 480, 600]

function readSettings() {
  let saved = {}
  try { saved = JSON.parse(localStorage.getItem(settingsKey) || '{}') || {} } catch { /* Storage is optional. */ }
  return {
    duration: durations.includes(saved.duration) ? saved.duration : DEFAULT_DURATION,
    alarm: validVolume(saved.alarm, .48),
    effects: validVolume(saved.effects, .62),
    mobileControls: typeof saved.mobileControls === 'boolean' ? saved.mobileControls : matchMedia('(any-pointer: coarse)').matches,
    reduced: typeof saved.reduced === 'boolean' ? saved.reduced : motion.matches,
  }
}

function validVolume(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback
}

const settings = readSettings()
function saveSettings() {
  try { localStorage.setItem(settingsKey, JSON.stringify(settings)) } catch { /* Storage is optional. */ }
}

const menu = $('menu')
const game = $('game')
const modal = $('modal')
const content = $('dialog-content')
const stationView = $('station-view')
const heroView = $('hero-view')
const map = $('map')
const mapContext = map.getContext('2d')
const keyboard = new Set()
const stick = $('thumbstick')
const stickInput = { id: null, x: 0, z: 0 }

function resetStick() {
  const id = stickInput.id
  stickInput.id = null
  stickInput.x = stickInput.z = 0
  stick.style.removeProperty('--stick-x')
  stick.style.removeProperty('--stick-y')
  if (id !== null && stick.hasPointerCapture(id)) stick.releasePointerCapture(id)
}

function syncTouchControls() {
  $('touch-controls').hidden = !settings.mobileControls
  if (!settings.mobileControls) resetStick()
}
const movement = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])
const directions = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖']
const sound = new ReactorSound()
let renderer
let hero
let world
let playing = false
let dialog = null
let priorFocus
let target = null
let state = newRound()
let player = freshPlayer()
let displayTime = 0
let toastUntil = 0
let stepAt = 0
let drawnAt = -1
let boardSignature = ''
let hadLock = false
let drag = null
let lastFrame
let boardArt

const gaugeDefs = [
  { key: 'heat', name: 'Heat', color: '#ec9d6c' },
  { key: 'power', name: 'Power', color: '#76dfd5' },
  { key: 'pressure', name: 'Pressure', color: '#99b8ee' },
]
$('bars').innerHTML = gaugeDefs.map(({ key, name, color }) => `
  <div class="gauge" role="meter" aria-label="${name}" aria-valuemin="0" aria-valuemax="100" id="gauge-${key}" style="--gauge-color:${color}">
    <div><span>${name.toUpperCase()}</span><b></b></div><div class="gauge-track"><i></i></div>
  </div>`).join('')
const gauges = gaugeDefs.map(gauge => {
  const element = $('gauge-' + gauge.key)
  return { ...gauge, element, number: element.querySelector('b'), previous: -1 }
})

function texture(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const image = new THREE.CanvasTexture(canvas)
  image.colorSpace = THREE.SRGBColorSpace
  image.anisotropy = 4
  return image
}

function createBoards() {
  const art = { main: texture(1024, 368), pump: texture(768, 231), map: texture(720, 540) }
  drawMap(art.map.image.getContext('2d'), 720, 540, { wall: true })
  art.map.needsUpdate = true
  return art
}

function boardBase(ctx, w, h, color) {
  ctx.fillStyle = '#0f2029'
  ctx.fillRect(0, 0, w, h)
  ctx.strokeStyle = '#46606a'
  ctx.lineWidth = 6
  ctx.strokeRect(11, 11, w - 22, h - 22)
  ctx.fillStyle = color
  ctx.fillRect(11, 11, 10, h - 22)
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
}

function refreshBoards() {
  const dropping = state.pump && state.elapsed >= state.nextFault
  const text = state.result === 'crew' ? 'ROUND COMPLETE'
    : state.result === 'meltdown' ? 'MELTDOWN'
    : !state.pump ? 'COOLING OFFLINE → COOLING'
    : state.phase === 'stable' ? 'REACTOR STABLE' : dropping ? 'POWER FEED DROPPING' : 'PUMP ONLINE / STABILIZING'
  const signature = [text, ...gaugeDefs.map(({ key }) => Math.round(state[key] / 4)), Math.ceil(state.emergency ?? -1)].join('/')
  if (signature === boardSignature) return
  boardSignature = signature
  const stable = state.phase === 'stable'
  const color = stable ? '#86e7df' : state.phase === 'critical' ? '#ff9b82' : '#ffbe73'
  const { main, pump } = boardArt
  const ctx = main.image.getContext('2d')
  boardBase(ctx, 1024, 368, color)
  ctx.font = '600 27px "IBM Plex Mono", monospace'
  ctx.fillText('STATION 07 // MAIN STATUS BOARD', 39, 55)
  ctx.fillStyle = '#eeeee0'
  ctx.font = '800 89px "Barlow Condensed", sans-serif'
  ctx.fillText(text, 35, 142, 954)
  gaugeDefs.forEach(({ key, name, color: bar }, i) => {
    const x = 40 + i * 322
    ctx.fillStyle = '#a5bcc4'
    ctx.font = '600 27px "IBM Plex Mono", monospace'
    ctx.fillText(name.toUpperCase(), x, 220)
    ctx.fillStyle = '#314651'
    ctx.fillRect(x, 238, 273, 15)
    ctx.fillStyle = bar
    ctx.fillRect(x, 238, 273 * state[key] / 100, 15)
    ctx.fillText(String(Math.round(state[key])) + '%', x, 291)
  })
  ctx.fillStyle = color
  ctx.font = '600 28px "IBM Plex Mono", monospace'
  const footer = state.emergency === null ? 'GROUND RING / FOUR SECTORS' : 'MELTDOWN IN ' + formatTime(state.emergency)
  ctx.fillText(footer, 39, 331)
  main.needsUpdate = true

  const pumpCtx = pump.image.getContext('2d')
  const pumpColor = state.pump ? '#86e7df' : '#ffc073'
  boardBase(pumpCtx, 768, 231, pumpColor)
  pumpCtx.font = '600 23px "IBM Plex Mono", monospace'
  pumpCtx.fillText('COOLING / LOOP A', 35, 52)
  pumpCtx.fillStyle = '#f0f0e0'
  pumpCtx.font = '800 87px "Barlow Condensed", sans-serif'
  pumpCtx.fillText(state.pump ? 'PUMP ONLINE' : 'PUMP OFFLINE', 32, 136)
  pumpCtx.fillStyle = pumpColor
  pumpCtx.font = '600 25px "IBM Plex Mono", monospace'
  pumpCtx.fillText(state.pump ? 'FLOW NOMINAL' : 'RESET VIA BREAKER CONSOLE', 35, 186)
  pump.needsUpdate = true
}

function setText(node, text) {
  if (node.textContent !== text) node.textContent = text
}

function showToast(message, seconds = 3.4) {
  setText($('toast'), message)
  $('toast').hidden = false
  toastUntil = state.elapsed + seconds
}

function updateHUD() {
  const critical = state.phase === 'critical'
  setText($('time'), formatTime(state.remaining))
  const phase = $('phase')
  if (phase.dataset.phase !== state.phase) {
    phase.dataset.phase = state.phase
    phase.innerHTML = '<i></i> ' + state.phase.toUpperCase()
  }
  for (const gauge of gauges) {
    const value = Math.round(state[gauge.key])
    if (gauge.previous === value) continue
    gauge.previous = value
    setText(gauge.number, value + '%')
    gauge.element.setAttribute('aria-valuenow', value)
    gauge.element.style.setProperty('--gauge-value', value + '%')
  }
  const area = locate(player.x, player.z)
  setText($('location'), area.toUpperCase())
  $('incident').hidden = state.phase === 'stable' || Boolean(state.result)
  $('incident').dataset.critical = critical
  $('emergency').hidden = state.emergency === null
  setText($('emergency-time'), state.emergency === null ? '' : formatTime(state.emergency))
  if (dialog === 'repair') {
    $('repair-clock').hidden = state.emergency === null
    setText($('repair-time'), $('emergency-time').textContent)
  }
  if (!state.pump) {
    setText($('incident-title'), 'COOLING OFFLINE → COOLING')
    setText($('incident-line'), state.outage === 'load' ? 'Power dipped. Reset the pump breakers.' : 'Reset the pump at the Cooling console.')
  } else if (state.phase === 'warning') {
    const dropping = state.elapsed >= state.nextFault
    setText($('incident-title'), dropping ? 'POWER DROP' : 'PUMP ONLINE')
    setText($('incident-line'), dropping ? 'Cooling is losing its power feed.' : 'Reactor stabilizing.')
  }
  const waypoint = $('waypoint')
  waypoint.hidden = state.pump || Boolean(state.result) || dialog === 'repair'
  if (!waypoint.hidden) {
    const next = coolingWaypoint(player.x, player.z)
    const direction = Math.atan2(player.x - next.x, player.z - next.z)
    const bearing = Math.round(-wrapAngle(direction - player.yaw) / (TAU / 8) + 8) % 8
    const theta = Math.abs(wrapAngle(Math.PI / 2 - Math.atan2(player.x, player.z)))
    const distance = theta < .22 ? Math.hypot(23.55 - player.x, player.z) : theta * 14.6 + 8.8
    setText($('bearing'), directions[bearing])
    setText($('distance'), Math.max(1, Math.round(distance)) + ' m')
  }
  target = dialog ? null : aimStation(player, world.stations)
  const prompt = $('interact')
  prompt.hidden = !target || Boolean(state.result)
  if (target) setText(prompt.querySelector('span'), target.label.toUpperCase())
  if (state.elapsed >= toastUntil || state.result) $('toast').hidden = true

  if (displayTime - drawnAt > .075 || drawnAt < 0) {
    drawMap(mapContext, map.width, map.height, { player, fault: !state.pump })
    drawnAt = displayTime
  }
  refreshBoards()
  if (dialog === 'board') {
    if (!state.pump) {
      setText($('dialog-title'), 'Cooling offline')
      setText($('board-report'), 'Go to Cooling and reset the pump breakers before the emergency clock expires.')
      if ($('trip')) $('trip').disabled = true
    }
    for (const gauge of gauges) setText($('board-' + gauge.key), gauge.previous + '%')
  }
}

function resize() {
  if (!renderer || !hero) return
  const view = playing ? stationView : heroView
  const width = Math.max(1, view.clientWidth)
  const height = Math.max(1, view.clientHeight)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.55))
  renderer.setSize(width, height, false)
  if (playing) world.resize(width, height)
  else hero.resize(width, height)
}

function attemptLock() {
  if (!playing || dialog || settings.mobileControls || matchMedia('(pointer: coarse)').matches) return
  const canvas = renderer.domElement
  if (document.pointerLockElement || !canvas.requestPointerLock) return
  try { canvas.requestPointerLock()?.catch(() => {}) } catch { /* Drag and keyboard aiming remain available. */ }
}

function unlock() {
  hadLock = false
  if (document.pointerLockElement) document.exitPointerLock?.()
}

function openDialog(id, kicker, title, html, dismissible = true) {
  if (!dialog) priorFocus = document.activeElement
  dialog = id
  keyboard.clear()
  resetStick()
  drag = null
  unlock()
  menu.inert = true
  game.inert = true
  setText($('dialog-kicker'), kicker)
  setText($('dialog-title'), title)
  content.innerHTML = html
  $('close-dialog').hidden = !dismissible
  modal.hidden = false
  content.querySelector('button, select, input')?.focus()
}

function closeDialog(capture = true) {
  dialog = null
  modal.hidden = true
  menu.inert = false
  game.inert = false
  lastFrame = performance.now()
  if (playing) {
    renderer.domElement.focus({ preventScroll: true })
    if (capture) attemptLock()
  } else priorFocus?.focus()
}

function action(id, label, type = 'secondary') {
  return '<button type="button" class="' + type + '" id="' + id + '">' + label + '</button>'
}

function startRound() {
  if (!renderer) return
  if (!world) world = buildStation(boardArt)
  state = newRound(settings.duration)
  player = freshPlayer()
  keyboard.clear()
  target = null
  stepAt = .56
  drawnAt = -1
  playing = true
  menu.hidden = true
  game.hidden = false
  stationView.append(renderer.domElement)
  syncTouchControls()
  closeDialog()
  resize()
  updateHUD()
  sound.wake()
  showToast('Survive to 0:00. Follow the alert if Cooling trips.', 5)
}

function returnToMenu() {
  playing = false
  unlock()
  keyboard.clear()
  dialog = null
  modal.hidden = true
  game.inert = false
  menu.inert = false
  game.hidden = true
  menu.hidden = false
  heroView.append(renderer.domElement)
  resize()
  $('start').focus()
}

function pauseRound() {
  if (!playing || dialog) return
  openDialog('pause', 'STATION 07 / PAUSED', 'Round paused', `
    <p>The reactor and round clock are paused.</p>
    <div class="modal-actions">${action('resume', 'RESUME', 'primary')}${action('restart', 'RESTART ROUND')}${action('pause-settings', 'SETTINGS')}${action('exit', 'MAIN MENU')}</div>`)
  $('resume').onclick = () => closeDialog()
  $('restart').onclick = startRound
  $('pause-settings').onclick = showSettings
  $('exit').onclick = returnToMenu
}

function showSettings() {
  openDialog('settings', 'STATION 07 / PREFERENCES', 'Settings', `
    <label class="field" for="duration"><span>Round length</span><select id="duration">
      ${durations.map(duration => '<option value="' + duration + '">' + formatTime(duration) + '</option>').join('')}
    </select></label>
    <label class="field" for="effects"><span>Effects volume</span><span><input id="effects" type="range" min="0" max="100"><output id="effects-value"></output></span></label>
    <label class="field" for="alarm"><span>Alarm volume</span><span><input id="alarm" type="range" min="0" max="100"><output id="alarm-value"></output></span></label>
    <label class="field" for="mobile-controls"><span>Mobile controls</span><input id="mobile-controls" type="checkbox"></label>
    <label class="field" for="reduced"><span>Reduced flashing</span><input id="reduced" type="checkbox"></label>
    ${playing ? '<p>Round length applies on the next start or restart.</p>' : ''}
    <div class="modal-actions">${action('done', 'DONE', 'primary')}</div>`)
  $('duration').value = settings.duration
  $('duration').onchange = event => {
    settings.duration = Number(event.target.value)
    saveSettings()
  }
  for (const key of ['effects', 'alarm']) {
    const input = $(key)
    const value = $(key + '-value')
    const refresh = () => setText(value, input.value + '%')
    input.value = Math.round(settings[key] * 100)
    refresh()
    input.oninput = () => {
      settings[key] = Number(input.value) / 100
      refresh()
      saveSettings()
    }
  }
  $('mobile-controls').checked = settings.mobileControls
  $('mobile-controls').onchange = event => {
    settings.mobileControls = event.target.checked
    syncTouchControls()
    saveSettings()
  }
  $('reduced').checked = settings.reduced
  $('reduced').onchange = event => {
    settings.reduced = event.target.checked
    saveSettings()
  }
  $('done').onclick = dismiss
}

function showBriefing() {
  openDialog('briefing', 'STATION 07 / FIELD MANUAL', 'Keep it running', `
    <ol>
      <li>Survive until the round clock hits <strong>0:00</strong>. Low power trips Cooling. Heat climbs, then pressure follows.</li>
      <li>When the board reports <strong>COOLING OFFLINE</strong>, follow the arrow and map to Cooling. Face the pump console and press <kbd>E</kbd>.</li>
      <li>Match the three breaker positions shown on the panel and press <strong>Reset pump</strong>. Restore it before the emergency clock runs out.</li>
    </ol>
    <p>Move with <kbd>W A S D</kbd> and sprint with <kbd>Shift</kbd>. Look with the mouse, drag, or use the arrow keys. <kbd>Esc</kbd> pauses. On touch, use the left thumbstick to move, drag the right side to look, and tap <strong>Use</strong> to interact.</p>
    <div class="modal-actions">${action('close-brief', 'GOT IT', 'primary')}</div>`)
  $('close-brief').onclick = () => closeDialog(false)
}

function showBoard() {
  const offline = !state.pump
  openDialog('board', 'CONTROL / STATUS BOARD', offline ? 'Cooling offline' : 'Reactor status', `
    <p id="board-report">${offline ? 'Go to Cooling and reset the pump breakers before the emergency clock expires.' : 'Monitor station readings here. A fault drill trips the pump and starts a live emergency.'}</p>
    <div class="dialog-board">${gaugeDefs.map(gauge => '<span>' + gauge.name.toUpperCase() + '<strong id="board-' + gauge.key + '">' + Math.round(state[gauge.key]) + '%</strong></span>').join('')}</div>
    <div class="modal-actions">${offline ? '' : action('trip', 'RUN FAULT DRILL', 'primary')}${action('close-board', 'BACK')}</div>`)
  if (!offline) $('trip').onclick = () => {
    if (tripPump(state)) sound.cue('error')
    closeDialog()
  }
  $('close-board').onclick = () => closeDialog()
}

function showMap() {
  openDialog('map', 'CONTROL / GROUND LEVEL', 'Station map', '<div id="wall-map"></div><div class="modal-actions">' + action('close-map', 'BACK', 'primary') + '</div>')
  const canvas = document.createElement('canvas')
  canvas.width = 720
  canvas.height = 540
  canvas.style.cssText = 'display:block;width:100%;height:auto'
  canvas.setAttribute('aria-label', 'Ground floor loop with Control north, Cooling east, Power south and Pressure west.')
  drawMap(canvas.getContext('2d'), 720, 540, { wall: true, fault: !state.pump })
  $('wall-map').append(canvas)
  $('close-map').onclick = () => closeDialog()
}

function showRepair() {
  const switches = [false, false, false]
  openDialog('repair', 'COOLING / PUMP CONSOLE', 'Reset the pump', `
    <p>Match the target positions and reset the pump. The reactor clock keeps running.</p>
    <div id="repair-clock" class="sequence repair-clock" ${state.emergency === null ? 'hidden' : ''}><span>MELTDOWN IN</span><strong id="repair-time">${state.emergency === null ? '' : formatTime(state.emergency)}</strong></div>
    <div class="sequence"><span>TARGET A / B / C</span><strong id="repair-target">${state.target.map(on => on ? 'ON' : 'OFF').join(' · ')}</strong></div>
    <div class="breakers">${['A', 'B', 'C'].map((name, index) =>
      '<button type="button" class="breaker" data-breaker="' + index + '" aria-label="Breaker ' + name + '" aria-pressed="false"><span>BREAKER ' + name + '</span><i aria-hidden="true"></i><b>OFF</b></button>').join('')}</div>
    <div id="repair-feedback" role="status"></div>
    <div class="modal-actions">${action('reset-pump', 'RESET PUMP', 'primary')}${action('leave-pump', 'BACK')}</div>`)
  const breakers = [...content.querySelectorAll('.breaker')]
  breakers.forEach((breaker, index) => {
    breaker.onclick = () => {
      switches[index] = !switches[index]
      breaker.setAttribute('aria-pressed', switches[index])
      setText(breaker.querySelector('b'), switches[index] ? 'ON' : 'OFF')
      setText($('repair-feedback'), '')
      sound.cue('click')
    }
  })
  $('reset-pump').onclick = () => {
    if (!restorePump(state, switches)) {
      setText($('repair-feedback'), 'Mismatch. Check the target breaker positions.')
      sound.cue('error')
      return
    }
    sound.cue('repair')
    showToast('Pump restored. Heat and pressure falling.')
    closeDialog()
  }
  $('leave-pump').onclick = () => closeDialog()
}

function interact() {
  if (!playing || dialog || state.result || !target) return
  sound.cue('click')
  if (target.id === 'board') showBoard()
  else if (target.id === 'pump' && !state.pump) showRepair()
  else if (target.id === 'map') showMap()
  else {
    const messages = {
      meeting: 'Meeting button: solo operation.',
      power: 'Breakers buzzing. Reset a tripped pump in Cooling.',
      pressure: 'Pressure bank connected to the reactor.',
      pump: 'Pump online. Flow nominal.',
    }
    showToast(messages[target.id])
  }
}

function ending() {
  const win = state.result === 'crew'
  sound.cue(win ? 'crew' : 'meltdown')
  openDialog('ending', win ? 'ROUND COMPLETE / CREW WIN' : 'ROUND COMPLETE / MELTDOWN', win ? 'Reactor survived' : 'Core meltdown', `
    <p>${win ? 'The clock hit zero and Station 07 is still standing. Please stop patting the reactor.' : 'The emergency clock ran out before Cooling came back online. Station 07 has become a very expensive night-light.'}</p>
    <div class="modal-actions">${action('again', 'PLAY AGAIN', 'primary')}${action('ending-menu', 'MAIN MENU')}</div>`, false)
  $('again').onclick = startRound
  $('ending-menu').onclick = returnToMenu
}

function dismiss() {
  if (dialog === 'ending') return
  if (dialog === 'settings' && playing) {
    dialog = null
    pauseRound()
  } else closeDialog()
}

function aimBy(dx, dy) {
  player.yaw = wrapAngle(player.yaw - dx)
  player.pitch = Math.max(-1.47, Math.min(1.47, player.pitch - dy))
}

function keyboardAim(dt) {
  const yaw = Number(keyboard.has('ArrowRight')) - Number(keyboard.has('ArrowLeft'))
  const pitch = Number(keyboard.has('ArrowDown')) - Number(keyboard.has('ArrowUp'))
  aimBy(yaw * dt * 2.34, pitch * dt * 1.9)
}

window.addEventListener('keydown', event => {
  const { code } = event
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (dialog) {
    if (code === 'Escape') {
      event.preventDefault()
      dismiss()
    } else if (code === 'Tab') {
      const elements = [...modal.querySelectorAll('button, select, input')].filter(element => !element.hidden)
      const first = elements[0]
      const last = elements.at(-1)
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    return
  }
  if (!playing) return
  if (movement.has(code)) {
    event.preventDefault()
    keyboard.add(code)
  } else if (code === 'Escape') {
    event.preventDefault()
    if (!event.repeat) pauseRound()
  } else if (code === 'KeyE' && !event.repeat) interact()
})

window.addEventListener('keyup', event => keyboard.delete(event.code))
window.addEventListener('blur', () => { keyboard.clear(); resetStick(); drag = null })
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    keyboard.clear()
    if (playing && !dialog) pauseRound()
  }
  lastFrame = performance.now()
})
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === renderer?.domElement) hadLock = true
  else if (hadLock) {
    hadLock = false
    pauseRound()
  }
})
document.addEventListener('mousemove', event => {
  if (playing && !dialog && document.pointerLockElement === renderer?.domElement) aimBy(event.movementX * .00225, event.movementY * .00225)
})
stationView.addEventListener('pointerdown', event => {
  if (!playing || dialog || drag || document.pointerLockElement || event.button !== 0 ||
      (settings.mobileControls && event.pointerType === 'touch' && event.clientX < game.clientWidth / 2)) return
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
  stationView.setPointerCapture(event.pointerId)
})
stationView.addEventListener('pointermove', event => {
  if (!drag || dialog || drag.id !== event.pointerId) return
  const dx = event.clientX - drag.x
  const dy = event.clientY - drag.y
  if (dx || dy) drag.moved = true
  aimBy(dx * .005, dy * .005)
  drag.x = event.clientX
  drag.y = event.clientY
})
stationView.addEventListener('pointerup', event => {
  if (drag?.id !== event.pointerId) return
  if (!drag.moved && event.pointerType === 'mouse') attemptLock()
  drag = null
})
for (const type of ['pointercancel', 'lostpointercapture']) {
  stationView.addEventListener(type, event => {
    if (drag?.id === event.pointerId) drag = null
  })
}
function updateStick(event) {
  if (event.pointerId !== stickInput.id) return
  const bounds = stick.getBoundingClientRect()
  const radius = bounds.width * .32
  const dx = event.clientX - bounds.left - bounds.width / 2
  const dz = event.clientY - bounds.top - bounds.height / 2
  const distance = Math.hypot(dx, dz)
  const limit = Math.max(radius, distance)
  const strength = Math.max(0, (Math.min(1, distance / radius) - .12) / .88)
  stickInput.x = distance ? dx / distance * strength : 0
  stickInput.z = distance ? dz / distance * strength : 0
  stick.style.setProperty('--stick-x', dx / limit * radius + 'px')
  stick.style.setProperty('--stick-y', dz / limit * radius + 'px')
}

stick.addEventListener('pointerdown', event => {
  if (dialog || !settings.mobileControls || stickInput.id !== null || event.button !== 0) return
  event.preventDefault()
  stickInput.id = event.pointerId
  stick.setPointerCapture(event.pointerId)
  updateStick(event)
})
stick.addEventListener('pointermove', updateStick)
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  stick.addEventListener(type, event => {
    if (event.pointerId === stickInput.id) resetStick()
  })
}
$('touch-interact').onclick = interact
$('start').onclick = startRound
$('settings').onclick = showSettings
$('briefing').onclick = showBriefing
$('close-dialog').onclick = dismiss
$('pause').onclick = pauseRound

function advanceRound(seconds) {
  for (let left = seconds; left > .000001 && !state.result; left -= .1) tickRound(state, Math.min(.1, left))
}

function frame(now) {
  requestAnimationFrame(frame)
  const dt = lastFrame === undefined ? 0 : Math.max(0, (now - lastFrame) / 1000)
  lastFrame = now
  const motionDelta = Math.min(.12, dt)
  displayTime += motionDelta
  if (!playing) {
    hero.update(displayTime, motionDelta, settings.reduced)
    renderer.render(hero.scene, hero.camera)
    sound.update('stable', displayTime, settings, false)
    return
  }

  const live = !state.result && dialog !== 'pause' && dialog !== 'settings'
  if (live && !document.hidden) {
    advanceRound(dt)
    if (state.result) ending()
  }
  if (!dialog) {
    let moved = 0
    for (let left = motionDelta; left > .000001; left -= .025) {
      const step = Math.min(left, .025)
      keyboardAim(step)
      moved += movePlayer(player, keyboard, step, world.solids, settings.reduced, stickInput)
    }
    if (moved && player.stride >= stepAt) {
      sound.cue('step')
      stepAt = player.stride + .83
    }
  }
  const glow = world.update(displayTime, motionDelta, player, state, settings.reduced)
  game.style.setProperty('--alarm-opacity', glow * .55)
  updateHUD()
  sound.update(state.phase, displayTime, settings, live && !state.result, locate(player.x, player.z))
  renderer.render(world.scene, world.camera)
}

async function initialize() {
  try {
    renderer = new THREE.WebGLRenderer({
      alpha: false, antialias: true, powerPreference: 'high-performance',
    })
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.17
    renderer.domElement.tabIndex = -1
    renderer.domElement.setAttribute('aria-label', 'First-person station view')
    await Promise.allSettled([
      document.fonts.load('800 24px "Barlow Condensed"'),
      document.fonts.load('600 18px "IBM Plex Mono"'),
    ])
    boardArt = createBoards()
    hero = buildHero()
    heroView.append(renderer.domElement)
    resize()
    new ResizeObserver(resize).observe(heroView)
    window.addEventListener('resize', resize)
    $('start').disabled = false
    requestAnimationFrame(frame)
  } catch (error) {
    console.error(error)
    renderer = null
    $('start').disabled = true
    const message = document.createElement('p')
    message.className = 'webgl-error'
    message.textContent = 'This station needs WebGL 2. Enable browser hardware acceleration and reload.'
    $('menu').querySelector('.hero').append(message)
  }
}

initialize()
