export const TAU = Math.PI * 2
export const HALL_RADIUS = 14.6
export const INNER_RADIUS = 10.65
export const OUTER_RADIUS = 18.6
export const EYE_HEIGHT = 1.72

export const sectors = [
  { name: 'Control', angle: 0, color: '#80d7d2', width: 11.6, end: 26.0, console: 23.6 },
  { name: 'Cooling', angle: Math.PI / 2, color: '#6ed5fd', width: 10.6, end: 25.9, console: 23.5 },
  { name: 'Power', angle: Math.PI, color: '#ffc37a', width: 10.2, end: 24.6, console: 22.4 },
  { name: 'Pressure', angle: Math.PI * 1.5, color: '#e4a9ec', width: 12.2, end: 25.2, console: 23.3 },
]

export function polar(angle, radius) {
  return { x: Math.sin(angle) * radius, z: Math.cos(angle) * radius }
}

export function roomPoint(sector, x, radial) {
  const { angle } = sector
  return {
    x: Math.cos(angle) * x + Math.sin(angle) * radial,
    z: -Math.sin(angle) * x + Math.cos(angle) * radial,
  }
}

export function wrapAngle(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle))
}

export function locate(x, z) {
  const angle = Math.atan2(x, z)
  const index = (Math.round(angle / (Math.PI / 2)) + 4) % 4
  const sector = sectors[index]
  const radial = Math.sin(sector.angle) * x + Math.cos(sector.angle) * z
  return radial > OUTER_RADIUS + .35 ? sector.name : sector.name + ' Hall'
}

export function coolingWaypoint(x, z) {
  const angle = Math.atan2(x, z)
  const delta = wrapAngle(sectors[1].angle - angle)
  if (Math.abs(delta) < .22 || locate(x, z) === 'Cooling') return roomPoint(sectors[1], 0, sectors[1].console)
  const nextAngle = angle + Math.sign(delta) * Math.min(Math.abs(delta), .42)
  return polar(nextAngle, HALL_RADIUS)
}

export function drawMap(ctx, width, height, options = {}) {
  const { player, fault = false, wall = false } = options
  const cx = width / 2
  const cy = height * (wall ? .55 : .51)
  const scale = Math.min(width / 83, height / 67)
  const font = '"IBM Plex Mono", monospace'
  const project = (x, z) => [cx + x * scale, cy - z * scale]

  ctx.clearRect(0, 0, width, height)
  if (wall) {
    ctx.fillStyle = '#10212b'
    ctx.fillRect(0, 0, width, height)
    ctx.strokeStyle = '#43656f'
    ctx.lineWidth = 4
    ctx.strokeRect(14, 14, width - 28, height - 28)
    ctx.textAlign = 'left'
    ctx.fillStyle = '#f2f0da'
    ctx.font = 'bold 31px ' + font
    ctx.fillText('STATION 07 // GROUND LEVEL', 31, 57)
  }
  ctx.beginPath()
  ctx.arc(cx, cy, HALL_RADIUS * scale, 0, TAU)
  ctx.strokeStyle = '#354952'
  ctx.lineWidth = 7.5 * scale
  ctx.stroke()
  ctx.strokeStyle = '#789096'
  ctx.lineWidth = Math.max(2, scale * .32)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(cx, cy, 7.8 * scale, 0, TAU)
  ctx.fillStyle = '#17333b'
  ctx.fill()
  ctx.strokeStyle = '#417982'
  ctx.stroke()
  ctx.font = '600 ' + scale * 2.7 + 'px ' + font
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#8ebdc1'
  ctx.fillText('CORE', cx, cy + .3 * scale)

  sectors.forEach((sector, index) => {
    const active = fault && index === 1
    const room = roomPoint(sector, 0, 21.8)
    const [x, y] = project(room.x, room.z)
    ctx.fillStyle = active ? '#ffb45d' : '#243942'
    ctx.strokeStyle = active ? '#ffe3a5' : sector.color
    ctx.lineWidth = Math.max(2, scale * .3)
    const size = 7 * scale
    ctx.fillRect(x - size / 2, y - size / 2, size, size)
    ctx.strokeRect(x - size / 2, y - size / 2, size, size)
    if (active) {
      ctx.fillStyle = '#24190e'
      ctx.font = 'bold ' + scale * 4 + 'px ' + font
      ctx.fillText('!', x, y)
    }
    const loc = roomPoint(sector, 0, index % 2 ? 30 : 29)
    const [labelX, labelY] = project(loc.x, loc.z)
    ctx.fillStyle = active ? '#ffbd71' : '#bed3d4'
    ctx.font = '600 ' + scale * (wall ? 2.35 : 2.55) + 'px ' + font
    ctx.fillText(sector.name.toUpperCase(), labelX, labelY)
  })

  if (wall || player) {
    const [x, y] = player ? project(player.x, player.z) : project(0, 23.3)
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(player ? player.yaw + Math.PI : Math.PI)
    ctx.beginPath()
    ctx.moveTo(0, -3 * scale)
    ctx.lineTo(1.75 * scale, 1.75 * scale)
    ctx.lineTo(0, .9 * scale)
    ctx.lineTo(-1.75 * scale, 1.75 * scale)
    ctx.closePath()
    ctx.fillStyle = '#faf4db'
    ctx.strokeStyle = '#121d23'
    ctx.lineWidth = 2.4
    ctx.stroke()
    ctx.fill()
    ctx.restore()
  }
  if (wall) {
    ctx.fillStyle = '#a6bcc2'
    ctx.font = '600 23px ' + font
    ctx.fillText('▲  YOU ARE IN CONTROL', cx, height - 37)
  }
}
