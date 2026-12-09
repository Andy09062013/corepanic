import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const url = process.env.TEST_URL || 'http://127.0.0.1:3000/'
const captures = 'test-results'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
await mkdir(captures, { recursive: true })

async function prepare(options) {
  const page = await browser.newPage(options)
  const errors = []
  page.on('pageerror', error => errors.push(error))
  await page.addInitScript(() => {
    let time = 0
    let queue = []
    Object.defineProperty(performance, 'now', { value: () => time })
    window.requestAnimationFrame = callback => queue.push(callback)
    window.advanceTestFrame = milliseconds => {
      time += milliseconds
      const callbacks = queue
      queue = []
      for (const callback of callbacks) callback(time)
    }
    // Use real drag events so the test works on runners that do not grant pointer lock.
    HTMLCanvasElement.prototype.requestPointerLock = undefined
  })
  await page.goto(url)
  await page.locator('#hero-view canvas').waitFor()
  await page.evaluate(() => window.advanceTestFrame(16))
  return { page, errors }
}

try {
  const { page, errors } = await prepare({ viewport: { width: 864, height: 600 }, deviceScaleFactor: .7 })
  const $ = selector => page.locator(selector)
  const click = name => page.getByRole('button', { name, exact: true }).click()
  const press = key => page.keyboard.press(key)
  const frame = (duration = 16) => page.evaluate(ms => window.advanceTestFrame(ms), duration)
  const text = selector => $(selector).textContent()
  const expectText = async (selector, expected) => assert.match(await text(selector), expected)
  await click('HOW TO PLAY')
  await expectText('#dialog-title', /Keep it running/i)
  await click('GOT IT')
  await click('SETTINGS')
  assert.equal(await $('#duration').inputValue(), '330')
  await $('#reduced').check()
  await $('#alarm').fill('23')
  await $('#effects').fill('67')
  await click('DONE')
  await click('START ROUND')
  await frame()
  await expectText('#time', /^05:30$/)
  await expectText('#phase', /STABLE/)
  await expectText('#location', /^CONTROL$/)

  let yaw = 0
  const TAU = 2 * Math.PI
  const wrap = value => Math.atan2(Math.sin(value), Math.cos(value))
  async function lookAt(angle) {
    let pixels = Math.round(wrap(yaw - angle) / .005)
    while (pixels) {
      const amount = Math.max(-310, Math.min(310, pixels))
      const start = amount < 0 ? 625 : 240
      await page.mouse.move(start, 281)
      await page.mouse.down()
      await page.mouse.move(start + amount, 281)
      await page.mouse.up()
      pixels -= amount
      yaw = wrap(yaw - amount * .005)
    }
    await frame()
  }

  async function forward(seconds, sprint = false) {
    if (sprint) await page.keyboard.down('ShiftLeft')
    await page.keyboard.down('w')
    const milliseconds = Math.round(seconds * 1_000)
    for (let remaining = milliseconds; remaining > 0; remaining -= 120) await frame(Math.min(120, remaining))
    await page.keyboard.up('w')
    if (sprint) await page.keyboard.up('ShiftLeft')
  }

  await lookAt(Math.PI)
  await expectText('#interact', /STATUS BOARD/)
  await press('e')
  await click('RUN FAULT DRILL')
  await frame()
  await expectText('#phase', /WARNING/)
  await expectText('#incident-title', /COOLING OFFLINE → COOLING/)
  assert.equal(await $('#waypoint').isVisible(), true)

  const arrows = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖']
  let steps = 0
  while (!(await $('#interact').isVisible() && /PUMP CONSOLE/.test(await text('#interact'))) && steps < 26) {
    const cue = arrows.indexOf(await text('#bearing'))
    assert.ok(cue >= 0)
    await lookAt(yaw - cue * TAU / 8)
    await forward(.27, true)
    steps += 1
  }
  await expectText('#location', /^COOLING$/)
  await expectText('#interact', /PUMP CONSOLE/)
  console.log('Followed the warning’s on-screen bearing from Control to the Cooling console.')

  await frame(23_000)
  await expectText('#phase', /CRITICAL/)
  assert.equal(await $('#emergency').isVisible(), true)
  await press('e')
  await expectText('#dialog-title', /Reset the pump/)
  await click('RESET PUMP')
  await expectText('#repair-feedback', /Mismatch/)
  const emergencyBefore = await text('#emergency-time')
  assert.equal(await text('#repair-time'), emergencyBefore)
  await frame(2_100)
  assert.notEqual(await text('#emergency-time'), emergencyBefore)
  assert.equal(await text('#repair-time'), await text('#emergency-time'))
  await page.screenshot({ path: captures + '/critical-repair.png' })
  const pattern = (await text('#repair-target')).split(' · ')
  for (const [index, toggle] of pattern.entries()) {
    if (toggle === 'ON') await click('Breaker ' + String.fromCharCode(65 + index))
  }
  await click('RESET PUMP')
  await frame()
  assert.equal(await $('#emergency').isVisible(), false)
  await expectText('#toast', /Pump restored/)
  await frame(7_000)
  await expectText('#phase', /STABLE/)

  await lookAt(Math.PI / 2)
  await page.screenshot({ path: captures + '/cooling-to-core.png' })
  await click('Pause')
  const pausedAt = await text('#time')
  await frame(60_000)
  assert.equal(await text('#time'), pausedAt)
  await click('RESTART ROUND')
  yaw = 0
  await frame()
  await expectText('#time', /^05:30$/)
  await expectText('#phase', /STABLE/)

  async function readMapPosition() {
    // Read the ivory player marker on the same minimap shown to the player.
    return page.evaluate(() => {
      const canvas = document.getElementById('map')
      const { width, height } = canvas
      const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data
      let hits = 0
      let x = 0
      let y = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] !== 250 || pixels[i + 1] !== 244 || pixels[i + 2] !== 219 || pixels[i + 3] !== 255) continue
        hits += 1
        x += (i / 4) % width
        y += Math.floor(i / 4 / width)
      }
      if (!hits) throw new Error('The map did not show the player marker.')
      const scale = Math.min(width / 83, height / 67)
      return { x: (x / hits - width / 2) / scale, z: (height * .51 - y / hits) / scale }
    })
  }

  async function walkTo(x, z) {
    const current = await readMapPosition()
    await lookAt(Math.atan2(current.x - x, current.z - z))
    await forward(Math.hypot(x - current.x, z - current.z) / 8.65, true)
    const arrived = await readMapPosition()
    assert.ok(Math.hypot(arrived.x - x, arrived.z - z) < 1.15, 'Blocked on the ring: ' + JSON.stringify({ x, z, arrived }))
  }

  await walkTo(0, 14.6)
  for (const sign of [1, -1]) {
    const sectors = sign === 1 ? ['COOLING', 'POWER', 'PRESSURE', 'CONTROL'] : ['PRESSURE', 'POWER', 'COOLING', 'CONTROL']
    for (let index = 1; index <= 12; index += 1) {
      const angle = sign * index * TAU / 12
      await walkTo(Math.sin(angle) * 14.6, Math.cos(angle) * 14.6)
      if (index % 3 === 0) await expectText('#location', new RegExp('^' + sectors[index / 3 - 1] + ' HALL$'))
    }
  }
  console.log('Walked a full lap in each direction through all four hall sectors.')

  await click('Pause')
  await click('SETTINGS')
  await $('#duration').selectOption('60')
  await click('DONE')
  await click('RESTART ROUND')
  yaw = 0
  await frame()
  await expectText('#time', /^01:00$/)
  await frame(28_000)
  await expectText('#incident-line', /Power dipped/)
  // Follow the same alert from a freshly started, naturally faulted round.
  for (let tries = 0; tries < 26; tries += 1) {
    if (await $('#interact').isVisible() && /PUMP CONSOLE/.test(await text('#interact'))) break
    const cue = arrows.indexOf(await text('#bearing'))
    assert.ok(cue >= 0)
    await lookAt(yaw - cue * TAU / 8)
    await forward(.27, true)
  }
  await press('e')
  await expectText('#dialog-title', /Reset the pump/)
  const target = (await text('#repair-target')).split(' · ')
  for (const [index, toggle] of target.entries()) {
    if (toggle === 'ON') await click('Breaker ' + String.fromCharCode(65 + index))
  }
  await click('RESET PUMP')
  await frame(59_000)
  await expectText('#dialog-title', /Reactor survived/)
  await expectText('#time', /^00:00$/)
  await click('MAIN MENU')
  await click('SETTINGS')
  assert.equal(await $('#reduced').isChecked(), true)
  assert.equal(await $('#alarm').inputValue(), '23')
  assert.equal(await $('#effects').inputValue(), '67')
  await $('#duration').selectOption('120')
  await $('#reduced').uncheck()
  await click('DONE')
  await click('START ROUND')
  await frame(51_000)
  await expectText('#phase', /CRITICAL/)
  assert.equal(await $('#emergency').isVisible(), true)
  await page.screenshot({ path: captures + '/critical-station.png' })
  await frame(30_000)
  await expectText('#dialog-title', /Core meltdown/)
  assert.notEqual(await text('#time'), '00:00')
  await click('PLAY AGAIN')
  await frame()
  await expectText('#time', /^02:00$/)
  await expectText('#phase', /STABLE/)
  assert.deepEqual(errors, [])
  console.log('Verified pause, restart, critical recovery, crew win, meltdown, and saved settings.')
  await page.close()

  const mobile = await prepare({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  assert.equal(await mobile.page.evaluate(() => document.documentElement.scrollWidth), 390)
  await mobile.page.setViewportSize({ width: 320, height: 700 })
  const hero = await mobile.page.locator('.hero').boundingBox()
  const help = await mobile.page.getByRole('button', { name: 'HOW TO PLAY' }).boundingBox()
  assert.ok(help.x + help.width < hero.x + hero.width)
  await mobile.page.setViewportSize({ width: 390, height: 844 })
  await mobile.page.screenshot({ path: captures + '/mobile-menu.png' })
  await mobile.page.getByRole('button', { name: 'START ROUND' }).tap()
  await mobile.page.evaluate(() => window.advanceTestFrame(16))
  const phone = mobile.page
  const stick = phone.getByRole('group', { name: 'Movement thumbstick' })
  const use = phone.getByRole('button', { name: 'Interact' })
  assert.equal(await stick.isVisible(), true)
  assert.equal(await use.isVisible(), true)

  const bounds = await stick.boundingBox()
  const left = { id: 1, x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
  const right = { id: 2, x: 275, y: 470 }
  const session = await phone.context().newCDPSession(phone)
  const touch = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
  const advance = () => phone.evaluate(() => window.advanceTestFrame(120))
  await touch('touchStart', [left])
  await touch('touchStart', [left, right])
  const initialMap = await phone.locator('#map').evaluate(canvas => canvas.toDataURL())
  await touch('touchMove', [{ ...left, y: left.y - 36 }, { ...right, x: right.x + 65 }])
  await advance()
  assert.notEqual(await phone.locator('#map').evaluate(canvas => canvas.toDataURL()), initialMap)
  assert.ok(parseFloat(await stick.evaluate(node => node.style.getPropertyValue('--stick-y'))) < -20)
  await touch('touchEnd', [])
  await advance()
  assert.equal(await stick.evaluate(node => node.style.getPropertyValue('--stick-y')), '')
  const stoppedMap = await phone.locator('#map').evaluate(canvas => canvas.toDataURL())
  await advance()
  assert.equal(await phone.locator('#map').evaluate(canvas => canvas.toDataURL()), stoppedMap)

  await phone.getByRole('button', { name: 'Pause' }).tap()
  await phone.getByRole('button', { name: 'SETTINGS', exact: true }).tap()
  await phone.getByLabel('Mobile controls').uncheck()
  await phone.getByRole('button', { name: 'DONE' }).tap()
  await phone.getByRole('button', { name: 'RESUME' }).tap()
  assert.equal(await stick.isVisible(), false)
  assert.equal(await use.isVisible(), false)
  await phone.reload()
  await phone.getByRole('button', { name: 'SETTINGS', exact: true }).tap()
  assert.equal(await phone.getByLabel('Mobile controls').isChecked(), false)
  await phone.getByLabel('Mobile controls').check()
  await phone.getByRole('button', { name: 'DONE' }).tap()
  await phone.getByRole('button', { name: 'START ROUND' }).tap()
  assert.equal(await stick.isVisible(), true)
  assert.deepEqual(mobile.errors, [])
  console.log('Checked the mobile menu and available touch controls in Chromium.')
} finally {
  await browser.close()
}
