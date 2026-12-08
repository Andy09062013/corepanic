export class ReactorSound {
  async wake() {
    const Audio = window.AudioContext || window.webkitAudioContext
    if (!Audio) return
    if (!this.context) {
      this.context = new Audio()
      this.humGain = this.context.createGain()
      this.alarmGain = this.context.createGain()
      this.effectsGain = this.context.createGain()
      this.humGain.gain.value = 0
      this.alarmGain.gain.value = 0
      this.humGain.connect(this.context.destination)
      this.alarmGain.connect(this.context.destination)
      this.effectsGain.connect(this.context.destination)
      this.hum = this.oscillator(52, 'sine', this.humGain)
      this.overtone = this.oscillator(104, 'triangle', this.humGain)
      this.alarm = this.oscillator(465, 'triangle', this.alarmGain)
    }
    if (this.context.state === 'suspended') await this.context.resume().catch(() => {})
  }

  oscillator(frequency, type, destination) {
    const oscillator = this.context.createOscillator()
    oscillator.type = type
    oscillator.frequency.value = frequency
    oscillator.connect(destination)
    oscillator.start()
    return oscillator
  }

  update(phase, time, settings, active, location) {
    if (!this.context) return
    const now = this.context.currentTime
    const warning = phase === 'warning'
    const critical = phase === 'critical'
    const instability = warning || critical ? Math.sin(time * 6.9) * Math.sin(time * 2.1) : 0
    const powerRoom = location === 'Power'
    this.hum.frequency.setTargetAtTime(52 + instability * 6, now, .075)
    this.overtone.frequency.setTargetAtTime((powerRoom ? 120 : 104) + instability * 9, now, .1)
    this.humGain.gain.setTargetAtTime(active ? settings.effects * (powerRoom ? .052 : .037) * (1 + instability * .4) : 0, now, .075)
    const sweep = .5 - .5 * Math.cos(time * 5)
    this.alarm.frequency.setTargetAtTime(405 + 245 * sweep, now, .065)
    this.alarmGain.gain.setTargetAtTime(active && critical ? settings.alarm * (.026 + .063 * sweep) : 0, now, .065)
    this.effectsGain.gain.setTargetAtTime(settings.effects, now, .06)
  }

  cue(kind) {
    if (!this.context) return
    const sounds = {
      click: [230, 115, .075, .12],
      error: [190, 100, .27, .18],
      repair: [330, 660, .34, .24],
      step: [67, 36, .095, .13],
      crew: [300, 745, .7, .3],
      meltdown: [82, 26, 1.2, .43],
    }
    const [from, to, length, level] = sounds[kind]
    const now = this.context.currentTime
    const envelope = this.context.createGain()
    envelope.gain.setValueAtTime(level, now)
    envelope.gain.exponentialRampToValueAtTime(.001, now + length)
    envelope.connect(this.effectsGain)
    const oscillator = this.oscillator(from, kind === 'meltdown' ? 'sawtooth' : 'triangle', envelope)
    oscillator.frequency.exponentialRampToValueAtTime(to, now + length * .75)
    oscillator.stop(now + length)
    oscillator.onended = () => {
      oscillator.disconnect()
      envelope.disconnect()
    }
  }
}
