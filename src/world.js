import * as THREE from 'three'
import { TAU, INNER_RADIUS, OUTER_RADIUS, EYE_HEIGHT, sectors, polar, roomPoint } from './layout.js'

const metal = (color, metalness = .38, roughness = .65) => new THREE.MeshStandardMaterial({ color, metalness, roughness })
const lit = (color, intensity = 1) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: .48 })

const shell = metal(0x344d58)
const frame = metal(0x192a33, .62)
const panel = metal(0x49616a)
const trim = metal(0x829498, .48)
const dark = metal(0x0d1b22)
const track = metal(0x192c34)
const grating = metal(0x15262c)
const line = metal(0xa18a55)
const whiteTube = lit(0x9bd8da, 1.75)
const dimTube = lit(0x578487, .5)
const yellow = metal(0xd69b48, .35)
const bolt = metal(0x9aafb0, .72)
const rootBox = new THREE.BoxGeometry()
const rootPipe = new THREE.CylinderGeometry(1, 1, 1, 20)
const matrix = new THREE.Matrix4()
const dummy = new THREE.Object3D()

function meshes(scene) {
  const boxes = new Map()
  const solids = []
  const add = (geometry, material, x, y, z, parent = scene) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    return mesh
  }
  const box = (material, x, y, z, width, height, depth, rotation = 0, solid = false) => {
    if (!boxes.has(material)) boxes.set(material, [])
    boxes.get(material).push({ x, y, z, width, height, depth, rotation })
    if (solid) solids.push({ x, z, width, depth, cos: Math.cos(rotation), sin: Math.sin(rotation) })
  }
  const flush = () => {
    for (const [material, items] of boxes) {
      const instances = new THREE.InstancedMesh(rootBox, material, items.length)
      items.forEach(({ x, y, z, width, height, depth, rotation }, index) => {
        dummy.position.set(x, y, z)
        dummy.rotation.set(0, rotation, 0)
        dummy.scale.set(width, height, depth)
        matrix.compose(dummy.position, dummy.quaternion, dummy.scale)
        instances.setMatrixAt(index, matrix)
      })
      scene.add(instances)
    }
  }
  return { add, box, flush, solids }
}

function cylinder(add, mat, x, y, z, radius, length, rotation = 0, axis = 'z') {
  const mesh = add(rootPipe, mat, x, y, z)
  mesh.scale.set(radius, length, radius)
  mesh.rotation[axis] = rotation
  return mesh
}

function annulus(add, mat, inner, outer, y) {
  const floor = add(new THREE.RingGeometry(inner, outer, 96), mat, 0, y, 0)
  floor.rotation.x = -Math.PI / 2
  return floor
}

function torus(add, mat, radius, thickness, x, y, z, horizontal = true) {
  const ring = add(new THREE.TorusGeometry(radius, thickness, 8, 96), mat, x, y, z)
  if (horizontal) ring.rotation.x = Math.PI / 2
  return ring
}

function radialBox(box, mat, a, r, y, w, h, d, solid = false) {
  const { x, z } = polar(a, r)
  box(mat, x, y, z, w, h, d, a, solid)
}

function canvasTexture(canvas) {
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

export function signTexture(title, subtitle = '', color = '#9fdee1', options = {}) {
  const { width = 768, height = 192, mainSize = 108, align = 'center' } = options
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#111f28'
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = '#4c6870'
  ctx.lineWidth = 4
  ctx.strokeRect(8, 8, width - 16, height - 16)
  ctx.fillStyle = color
  ctx.fillRect(8, 8, 7, height - 16)
  ctx.fillRect(width - 15, 8, 7, height - 16)
  ctx.textBaseline = 'middle'
  ctx.textAlign = align
  const x = align === 'left' ? 33 : width / 2
  ctx.font = '800 ' + mainSize + 'px "Barlow Condensed", "Arial Narrow", sans-serif'
  ctx.fillStyle = '#f2f2e4'
  ctx.fillText(title, x, subtitle ? height * .40 : height * .49, width - 57)
  if (subtitle) {
    ctx.font = '600 ' + Math.round(height * .145) + 'px "IBM Plex Mono", monospace'
    ctx.fillStyle = color
    ctx.fillText(subtitle, x, height * .77, width - 60)
  }
  return canvasTexture(canvas)
}

function placard(add, texture, w, h, x, y, z, rotation = 0, side = THREE.DoubleSide) {
  const mat = new THREE.MeshBasicMaterial({ map: texture, side })
  const sign = add(new THREE.PlaneGeometry(w, h), mat, x, y, z)
  sign.rotation.y = rotation
  return sign
}

function buildCore(add, scene, hero) {
  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color('#3dd4ff') },
    uDeep: { value: new THREE.Color('#075b91') },
    uBright: { value: 1 },
  }
  const surface = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      varying vec3 surface;
      varying vec3 normalV;
      varying vec3 eye;
      uniform float uTime;
      void main() {
        surface = normalize(position);
        vec3 offset = position + normal * sin(surface.y * 9. + surface.x * 7. + uTime) * .035;
        vec4 point = modelViewMatrix * vec4(offset, 1.);
        normalV = normalize(normalMatrix * normal);
        eye = -point.xyz;
        gl_Position = projectionMatrix * point;
      }`,
    fragmentShader: `
      varying vec3 surface;
      varying vec3 normalV;
      varying vec3 eye;
      uniform vec3 uColor;
      uniform vec3 uDeep;
      uniform float uTime;
      uniform float uBright;
      float hash(vec3 p) {
        return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
      }
      float noise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f*f*(3.0-2.0*f);
        return mix(
          mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
          mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y), f.z);
      }
      float field(vec3 p) {
        return noise(p)*.55 + noise(p*2.05)*.27 + noise(p*4.13)*.12 + noise(p*8.4)*.06;
      }
      void main() {
        vec3 p = normalize(surface);
        vec3 shift = vec3(uTime*.12, -uTime*.18, uTime*.1);
        float cloud = field(p*4.6+shift);
        float curl = field(p*5.4 + vec3(cloud*2.9, -cloud*2.2, cloud*3.7)-shift);
        float seam = exp(-19.0 * abs(curl-.52));
        float fibers = exp(-31.0 * abs(field(p*9.0 + curl*2.5 + shift)-.5));
        float edge = pow(1.-max(0.,dot(normalize(normalV),normalize(eye))),2.4);
        vec3 color = mix(uDeep*.54, uColor*1.1, smoothstep(.27,.75,cloud));
        color += uColor*(seam*.54 + fibers*.17 + edge*1.2);
        color += vec3(.66,.85,.85)*(seam*seam*.36 + edge*.24);
        gl_FragColor = vec4(color*uBright,1.);
        #include <colorspace_fragment>
      }`,
  })
  const center = 5.1
  const orb = add(new THREE.SphereGeometry(3.85, 64, 48), surface, 0, center, 0)
  const aura = add(new THREE.SphereGeometry(4.13, 48, 32), new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec3 n;
      varying vec3 eye;
      void main() {
        vec4 point = modelViewMatrix * vec4(position,1.);
        n = normalMatrix * normal;
        eye = -point.xyz;
        gl_Position = projectionMatrix * point;
      }`,
    fragmentShader: `
      varying vec3 n;
      varying vec3 eye;
      uniform vec3 uColor;
      uniform float uBright;
      void main() {
        float rim = pow(1.-max(0.,dot(normalize(n),normalize(eye))),3.5);
        gl_FragColor = vec4(uColor, rim*.56*uBright);
        #include <colorspace_fragment>
      }`,
  }), 0, center, 0)

  const glowCanvas = document.createElement('canvas')
  glowCanvas.width = glowCanvas.height = 96
  const paint = glowCanvas.getContext('2d')
  const glow = paint.createRadialGradient(48, 48, 10, 48, 48, 48)
  glow.addColorStop(0, 'rgba(255,255,255,1)')
  glow.addColorStop(.4, 'rgba(255,255,255,.27)')
  glow.addColorStop(1, 'rgba(255,255,255,0)')
  paint.fillStyle = glow
  paint.fillRect(0, 0, 96, 96)
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: canvasTexture(glowCanvas), color: '#43cbff', opacity: hero ? .6 : .36,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }))
  halo.position.set(0, center, 0)
  halo.scale.set(17, 17, 1)
  scene.add(halo)

  const sparkCount = hero ? 560 : 285
  const positions = new Float32Array(sparkCount * 3)
  const sparkColors = new Float32Array(sparkCount * 3)
  const blue = new THREE.Color('#8defff')
  const amber = new THREE.Color('#ffc885')
  const rand = seeded(1031)
  const motes = Array.from({ length: sparkCount }, (_, i) => {
    const color = i % 13 === 0 ? amber : blue
    sparkColors.set([color.r, color.g, color.b].map(v => v * (.4 + rand() * .6)), i * 3)
    return [rand() * TAU, 3.1 + Math.pow(rand(), 1.4) * 7.3, .7 + rand() * 10.1, .035 + rand() * .28]
  })
  const sparkGeometry = new THREE.BufferGeometry()
  sparkGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  sparkGeometry.setAttribute('color', new THREE.BufferAttribute(sparkColors, 3))
  const sparkMat = new THREE.PointsMaterial({
    map: canvasTexture(glowCanvas), color: 0xffffff, vertexColors: true, size: hero ? .13 : .092,
    transparent: true, opacity: .94, depthWrite: false, blending: THREE.AdditiveBlending,
  })
  const sparks = new THREE.Points(sparkGeometry, sparkMat)
  sparks.frustumCulled = false
  scene.add(sparks)

  const coreLight = new THREE.PointLight(0x45dcff, 165, 25, 1.62)
  coreLight.position.set(0, 3.8, 0)
  scene.add(coreLight)
  const phases = {
    stable: { light: '#53d9ff', deep: '#095c91', speed: 1.45, amplitude: .025 },
    warning: { light: '#ffc367', deep: '#a74619', speed: 4.2, amplitude: .05 },
    critical: { light: '#ff684c', deep: '#a62149', speed: 4.9, amplitude: .105 },
  }
  let clock = 0
  return {
    update(time, dt, phase, reduced, result) {
      const config = phases[phase]
      clock += dt * config.speed
      const pulse = (Math.sin(clock) + 1) / 2
      const amplitude = reduced ? .012 : config.amplitude
      const scale = result === 'meltdown' ? .7 : 1 + amplitude * pulse
      const deep = uniforms.uDeep.value
      deep.lerp(colorOf(config.deep), Math.min(dt * 6, 1))
      const cyan = uniforms.uColor.value
      cyan.lerp(colorOf(config.light), Math.min(dt * 6, 1))
      uniforms.uTime.value = time
      uniforms.uBright.value = result === 'meltdown' ? .41 : .94 + pulse * (reduced ? .045 : amplitude * 2)
      orb.scale.setScalar(scale)
      aura.scale.setScalar(scale)
      halo.material.color.copy(cyan)
      halo.material.opacity = (hero ? .61 : .36) * (result === 'meltdown' ? .35 : uniforms.uBright.value)
      coreLight.color.copy(cyan)
      coreLight.intensity = (185 + pulse * (reduced ? 4 : phase === 'critical' ? 65 : 18)) * (result === 'meltdown' ? .27 : 1)
      for (let i = 0; i < motes.length; i += 1) {
        const [base, radius, height, speed] = motes[i]
        const a = base + time * speed
        positions[i * 3] = Math.cos(a) * radius
        positions[i * 3 + 1] = (height + time * speed * 1.2) % 10.8 + .25
        positions[i * 3 + 2] = Math.sin(a) * radius
      }
      sparkGeometry.attributes.position.needsUpdate = true
    },
  }
}

const colors = new Map()
function colorOf(value) {
  if (!colors.has(value)) colors.set(value, new THREE.Color(value))
  return colors.get(value)
}

function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function chamber(scene, world, hero) {
  const { add, box } = world
  const chamberTeal = lit(0x40a9b7, 1.25)
  const chamberAmber = lit(0xffac5c, 1.5)
  const rob = metal(0x284653, .55)
  const platform = metal(0x253d49, .58)
  cylinder(add, dark, 0, -.45, 0, 11, 1.15)
  cylinder(add, platform, 0, -.05, 0, 8.65, .5)
  cylinder(add, dark, 0, .29, 0, 5.8, .58)
  cylinder(add, platform, 0, .58, 0, 5.22, .47)
  cylinder(add, rob, 0, .89, 0, 3.95, .39)
  annulus(add, chamberTeal, 3.3, 3.56, 1.095)
  torus(add, rob, 6.42, .19, 0, .28, 0)
  torus(add, chamberTeal, 6.29, .025, 0, .35, 0)
  torus(add, rob, 8.55, .15, 0, .22, 0)
  torus(add, rob, 6.1, .3, 0, 9.45, 0)
  torus(add, chamberTeal, 5.9, .044, 0, 9.35, 0)
  torus(add, rob, 8.65, .27, 0, 10.55, 0)
  torus(add, trim, 8.42, .05, 0, 10.4, 0)
  cylinder(add, platform, 0, 10.94, 0, 6.5, .5)
  cylinder(add, rob, 0, 10.29, 0, 3.5, 1.15)
  cylinder(add, shell, 0, 9.65, 0, 2.06, .72)

  if (hero) {
    torus(add, rob, 11.6, .18, 0, .62, 0)
    torus(add, dimTube, 11.22, .045, 0, .67, 0)
    torus(add, rob, 12.7, .32, 0, 11.6, 0)
    torus(add, rob, 16.15, .34, 0, .12, 0)
    annulus(add, track, 9.1, 28, -.02)
    for (let i = 0; i < 36; i += 1) {
      const a = i * TAU / 36
      radialBox(box, panel, a, 12.7, .29, 1.68, .32, 2.62)
      radialBox(box, i % 3 ? dimTube : chamberAmber, a, 12.99, .48, .97, .037, .075)
      radialBox(box, shell, a, 19, 5.45, 3.26, 10.9, .48)
      radialBox(box, frame, a, 18.6, 5.1, .38, 10.7, .8)
      radialBox(box, dimTube, a, 18.12, 7.5, .14, 2.4, .12)
      if (i % 3 === 1) {
        radialBox(box, rob, a, 15, 10.6, 2.7, 1.05, 8.8)
        radialBox(box, chamberTeal, a, 12.08, 9.97, 1.48, .08, .16)
      }
    }
  }

  for (let i = 0; i < 24; i += 1) {
    const a = i * TAU / 24 + (hero ? 0 : .155)
    radialBox(box, i % 2 ? track : shell, a, 7.5, .28, 1.8, .2, 1.7)
    radialBox(box, i % 3 ? chamberTeal : chamberAmber, a, 7.65, .405, .66, .03, .085)
    radialBox(box, dark, a, 5.25, 1.03, .36, .34, .85)
    if (i % 3 === 0 && (!hero || (i !== 0 && i !== 3))) {
      radialBox(box, frame, a, 8.9, 6.7, .38, 7.75, .42)
      radialBox(box, trim, a, 8.64, 7.6, .1, 5.95, .13)
      radialBox(box, shell, a, 7.65, 9.48, .67, .43, 2.11)
      radialBox(box, chamberTeal, a, 8.52, 7.52, .064, 2.6, .11)
      radialBox(box, chamberAmber, a, 8.66, 1.4, .145, .53, .12)
    }
  }
  return buildCore(add, scene, hero)
}

export function buildHero() {
  const scene = new THREE.Scene()
  scene.background = colorOf('#0e1b24')
  scene.fog = new THREE.FogExp2(0x101d2a, .039)
  scene.add(new THREE.HemisphereLight(0x9dc4d0, 0x18212b, 2.15))
  const key = new THREE.DirectionalLight(0x9cdafa, 2.2)
  key.position.set(-7, 14, 9)
  scene.add(key)
  const amber = new THREE.PointLight(0xff7734, 235, 22, 1.5)
  amber.position.set(7, 3, 12)
  scene.add(amber)
  const world = meshes(scene)
  const core = chamber(scene, world, true)
  world.flush()
  const camera = new THREE.PerspectiveCamera(45, 1, .2, 90)

  return {
    scene,
    camera,
    resize(width, height) {
      camera.aspect = width / height
      camera.fov = width < 751 ? 55 : 43
      const mobile = width < 751
      camera.setViewOffset(width, height, Math.round(width * (mobile ? -.05 : -.23)),
        Math.round(height * (mobile ? .19 : .012)), width, height)
      camera.updateProjectionMatrix()
    },
    update(time, delta, reduced) {
      const turn = .22 + (reduced ? 0 : Math.sin(time * .17) * .09)
      camera.position.set(Math.sin(turn) * 16.4, 5.4, Math.cos(turn) * 16.4)
      camera.lookAt(0, 5.0, 0)
      core.update(time, delta, 'stable', reduced)
    },
  }
}

function floorTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')
  const rand = seeded(310)
  ctx.fillStyle = '#b1bec1'
  ctx.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 2900; i += 1) {
    const value = 125 + Math.floor(rand() * 90)
    ctx.fillStyle = 'rgba(' + value + ',' + value + ',' + value + ',.25)'
    ctx.fillRect(rand() * 256, rand() * 256, rand() * 4 + 1, rand() * 2 + 1)
  }
  ctx.fillStyle = '#6f7d85'
  ctx.fillRect(0, 0, 256, 2)
  ctx.fillRect(0, 0, 2, 256)
  const texture = canvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(22, 22)
  return texture
}

function buildHall(world, faultGlow, alarmGlow) {
  const { add, box } = world
  const floor = metal(0x44565c, .42, .86)
  floor.map = floorTexture()
  annulus(add, track, 10.1, 18.82, 0)
  annulus(add, floor, 11.25, 17.55, .02)
  annulus(add, line, 11.69, 11.76, .033)
  annulus(add, line, 17.08, 17.14, .033)
  annulus(add, grating, 11, 11.22, .022)
  annulus(add, dark, 10.22, 19.07, 4.94).material = new THREE.MeshStandardMaterial({
    color: 0x253841, side: THREE.DoubleSide, metalness: .31, roughness: .8,
  })
  const glass = new THREE.MeshBasicMaterial({
    color: 0x55b4c8, transparent: true, opacity: .045, depthWrite: false,
  })
  const regionMats = sectors.map(sector => metal(sector.color, .39))
  const count = 48
  const seg = TAU / count
  for (let i = 0; i < count; i += 1) {
    const a = i * seg
    const within = (i + 6) % 12 - 6
    const index = (Math.round(i / 12) + 4) % 4
    const inDoor = Math.abs(within) <= 1
    const inside = 10.46 * Math.tan(seg / 2) * 2 + .03
    const outside = OUTER_RADIUS * Math.tan(seg / 2) * 2 + .05
    const postAngle = a + seg / 2
    radialBox(box, shell, a, 10.46, .36, inside, .73, .43)
    radialBox(box, trim, a, 10.54, .74, inside, .09, .41)
    radialBox(box, glass, a, 10.44, 2.62, inside, 3.67, .048)
    radialBox(box, frame, a, 10.51, 4.61, inside, .34, .62)
    radialBox(box, frame, postAngle, 10.5, 2.53, i % 3 ? .13 : .22, 3.85, .3)
    if (!inDoor) {
      radialBox(box, shell, a, OUTER_RADIUS, 2.23, outside, 4.46, .42, true)
      radialBox(box, panel, a, 18.34, 2.25, outside - .13, 2.03, .14)
      radialBox(box, frame, a, 18.22, .28, outside, .51, .27)
      radialBox(box, track, a, 18.31, 4.26, outside, .28, .19)
      radialBox(box, regionMats[index], a, 18.247, .89, outside - .2, .12, .045)
      radialBox(box, trim, a, 18.231, 3.27, outside - .3, .05, .04)
      if (i % 3 === 0) radialBox(box, panel, postAngle, 18.37, 2.46, .25, 4.52, .2)
    }
    radialBox(box, shell, a, OUTER_RADIUS, 4.71, outside, .48, .45)
    radialBox(box, grating, a, 10.97, .031, 1.2, .021, .105)
    radialBox(box, frame, a, 14.55, 4.79, 1.33, .21, 6.9)

    if (i % 2 === 0) {
      radialBox(box, dimTube, a, 11.08, .69, .8, .045, .078)
      radialBox(box, panel, a, 14.5, 4.62, .27, .12, 3.7)
      radialBox(box, whiteTube, a, 14.5, 4.54, .13, .065, 3.1)
    }
    if (i % 3 === 0) {
      radialBox(box, dark, a, 17.94, 4.32, .53, .26, .28)
      radialBox(box, alarmGlow, a, 17.74, 4.32, .37, .16, .12)
    }
    if (Math.abs(within) === 2 || Math.abs(within) === 3) {
      radialBox(box, regionMats[index], a, 17.62, .031, .88, .031, .115)
      radialBox(box, regionMats[index], a, 18.19, 3.74, outside - .54, .064, .06)
      if (index === 1 || index === 2) {
        radialBox(box, regionMats[index], a, 18.04, 3.49, outside, .15, .16)
        radialBox(box, frame, a, 18.02, 3.49, .16, .25, .27)
      } else if (index === 3) {
        for (let slat = 0; slat < 5; slat += 1) radialBox(box, frame, a, 18.12, 1.45 + slat * .182, 1.12, .09, .08)
      }
    }
    if (Math.abs(within) === 4) {
      const destination = within < 0 ? (index + 3) % 4 : (index + 1) % 4
      const heading = a + (within < 0 ? Math.PI / 2 : -Math.PI / 2)
      const p = polar(a, 15.2)
      const other = sectors[destination]
      placard(add, signTexture(other.name.toUpperCase() + '  ↑', '', other.color), 2.5, .51, p.x, 4.01, p.z, heading, THREE.FrontSide)
    }
  }
  const cooling = sectors[1]
  for (const offset of [-1, 1]) {
    const point = roomPoint(cooling, offset * 3.55, 17.96)
    box(faultGlow, point.x, 2.62, point.z, .12, 1.52, .18, cooling.angle)
  }
}

function roomShell(world, sector) {
  const { add, box } = world
  const a = sector.angle
  const floorStart = 17.65
  const depth = sector.end - floorStart
  const middle = (floorStart + sector.end) / 2
  const accent = metal(sector.color, .39)
  const accentLit = lit(sector.color, .7)
  const local = (mat, x, y, radius, w, h, d, solid = false, twist = 0) => {
    const point = roomPoint(sector, x, radius)
    box(mat, point.x, y, point.z, w, h, d, a + twist, solid)
  }
  const sign = (texture, w, h, x, y, radius, rotation = Math.PI) => {
    const point = roomPoint(sector, x, radius)
    return placard(add, texture, w, h, point.x, y, point.z, a + rotation)
  }
  local(track, 0, -.106, middle, sector.width, .2, depth)
  local(panel, 0, -.01, middle + .48, sector.width - .94, .042, depth - .94)
  local(shell, 0, 4.85, middle, sector.width + .3, .45, depth + .29)
  local(shell, 0, 2.38, sector.end, sector.width + .35, 4.8, .39, true)
  local(frame, 0, .37, sector.end - .24, sector.width, .69, .33)
  local(accent, 0, .8, sector.end - .444, sector.width - .1, .105, .07)
  for (const side of [-1, 1]) {
    const edge = side * sector.width / 2
    local(shell, edge, 2.37, middle, .4, 4.72, depth, true)
    local(frame, edge - side * .18, .39, middle, .23, .78, depth)
    local(accent, edge - side * .29, .82, middle, .07, .105, depth)
    local(trim, side * 3.63, 2.08, 18.54, .39, 4.16, .78, true)
    local(frame, side * 3.45, 2.13, 18.44, .19, 4.18, .68)
    local(accentLit, side * 3.435, 2.75, 17.96, .12, 1.39, .12)
    local(dimTube, side * (sector.width / 2 - .48), 4.5, middle + .72, .14, .08, depth - 2.3)
    for (let row = 0; row < Math.floor(depth / 1.05); row += 1) {
      local(dark, edge - side * .8, .019, floorStart + 1.22 + row * 1.05, .82, .033, .18)
    }
  }
  local(frame, 0, 4.2, 18.59, 7.67, .45, .69)
  local(whiteTube, 0, 3.61, 18.55, 6.9, .08, .33)
  const subtitle = { Control: 'STATUS & OPERATIONS', Cooling: 'PUMP SYSTEMS', Power: 'ELECTRICAL DISTRIBUTION', Pressure: 'REGULATION & TANKS' }[sector.name]
  sign(signTexture(sector.name.toUpperCase(), subtitle, sector.color), 5.79, 1.04, 0, 4.19, 18.17)
  sign(signTexture('OBSERVATION RING', '', sector.color, { mainSize: 83 }), 4.06, .51, 0, 4.12, 18.97, 0)
  return { local, sign, accent, accentLit }
}

function roomProps(scene, world, boards, faultGlow) {
  const { add } = world
  const stations = []
  for (const sector of sectors) {
    const { local, sign, accent, accentLit } = roomShell(world, sector)
    const { angle: a, name } = sector
    const powerLamp = lit(0xe7a955, 1.6)
    const greenLamp = lit(0x6cdec8, 1.4)
    const hazard = lit(0x8f6236, .55)
    if (name === 'Control') {
      for (const x of [-4.15, 4.15]) {
        local(frame, x, 1.35, 24.95, 1.77, 2.7, 1.28, true)
        local(panel, x, 1.67, 24.26, 1.53, .83, .14)
        for (let row = 0; row < 5; row += 1) {
          local(row % 2 ? dimTube : greenLamp, x + .39, 1.35 + row * .145, 24.158, .44, .055, .041)
        }
      }
      local(frame, 0, .74, 24.8, 5.62, 1.5, 1.34, true)
      local(trim, 0, 1.485, 24.73, 5.83, .16, 1.59)
      sign(boards.main, 6.17, 2.2, 0, 2.79, 25.69)
      const mapPoint = roomPoint(sector, -5.56, 21.3)
      placard(add, boards.map, 2.87, 2.16, mapPoint.x, 2.38, mapPoint.z, Math.PI / 2)
      local(frame, 3.64, .58, 21.72, .6, 1.11, .59, true)
      local(yellow, 3.64, 1.16, 21.72, .72, .14, .69)
      const buttonPoint = roomPoint(sector, 3.64, 21.72)
      cylinder(add, lit(0xff4731, .5), buttonPoint.x, 1.34, buttonPoint.z, .22, .27)
      const tag = sign(signTexture('MEETING', 'STANDBY', '#f69b7f', { mainSize: 88 }), 1.67, .57, 3.62, 1.9, 22.22)
      tag.rotation.y = a + Math.PI
      stations.push({ id: 'board', label: 'Status board', ...roomPoint(sector, 0, 24.33), y: 1.95, reach: 3.65 })
      stations.push({ id: 'meeting', label: 'Meeting button', ...buttonPoint, y: 1.36, reach: 2.35 })
      stations.push({ id: 'map', label: 'Wall map', x: mapPoint.x, z: mapPoint.z, y: 2.2, reach: 3.15 })
    } else if (name === 'Cooling') {
      for (const side of [-1, 1]) {
        const point = roomPoint(sector, side * 3.9, 22.9)
        const pipe = cylinder(add, accent, point.x, 3.68, point.z, .46, 4.95, Math.PI / 2, 'x')
        pipe.rotation.y = a
        for (const radius of [20.95, 22.6, 24.5]) {
          const collar = roomPoint(sector, side * 3.9, radius)
          const ring = cylinder(add, trim, collar.x, 3.68, collar.z, .57, .19, Math.PI / 2, 'x')
          ring.rotation.y = a
        }
        const base = roomPoint(sector, side * 3.67, 24.28)
        cylinder(add, panel, base.x, 1.02, base.z, .86, 2.02)
        cylinder(add, accent, base.x, 2.6, base.z, .40, 2.99)
        cylinder(add, trim, base.x, 2.46, base.z, .56, .22)
        local(frame, side * 3.59, .48, 23.73, 2.46, .95, 2.56, true)
        local(dimTube, side * 3.59, .87, 22.405, 1.51, .074, .12)
      }
      local(frame, 0, .65, 24.4, 3.7, 1.3, 1.66, true)
      local(trim, 0, 1.33, 24.28, 3.86, .19, 1.94)
      local(dark, 0, 1.48, 23.89, 2.52, .2, 1.11)
      for (let i = -1; i <= 1; i += 1) {
        local(trim, i * .59, 1.62, 23.78, .25, .16, .48)
        local(i === 0 ? faultGlow : greenLamp, i * .59, 1.72, 23.93, .14, .07, .12)
      }
      sign(boards.pump, 5.1, 1.54, 0, 2.72, 25.64)
      stations.push({ id: 'pump', label: 'Pump console', ...roomPoint(sector, 0, 23.57), y: 1.67, reach: 3.75 })
      const faultLight = new THREE.PointLight(0xff9b44, 0, 11, 1.65)
      const spot = roomPoint(sector, 0, 19.5)
      faultLight.position.set(spot.x, 3.36, spot.z)
      scene.add(faultLight)
      boards.faultLight = faultLight
    } else if (name === 'Power') {
      sign(signTexture('BREAKER BANK', 'KEEP HANDS INSIDE YOUR SLEEVES', sector.color), 5.6, 1.08, 0, 3.87, 24.28)
      for (let col = -2; col <= 2; col += 1) {
        const radius = 23.46 + Math.abs(col) * .093
        const x = col * 1.59
        local(frame, x, 1.47, radius, 1.48, 2.8, 1.39, true)
        local(panel, x, 1.78, radius - .735, 1.15, 1.7, .09)
        local(yellow, x, 2.64, radius - .8, 1.16, .155, .09)
        for (let i = 0; i < 4; i += 1) {
          local(dark, x - .18, 1.17 + i * .325, radius - .803, .4, .245, .13)
          local(trim, x - .18, 1.24 + i * .325, radius - .9, .14, .096, .12)
          local(i === 1 ? powerLamp : greenLamp, x + .32, 1.17 + i * .325, radius - .81, .13, .076, .06)
        }
      }
      stations.push({ id: 'power', label: 'Breaker bank', ...roomPoint(sector, 0, 22.74), y: 1.88, reach: 3.65 })
    } else {
      sign(signTexture('PRESSURE BANK', 'DO NOT HUG THE TANKS', sector.color), 5.6, 1.03, 0, 3.84, 24.89)
      for (const side of [-1, 1]) {
        const pos = roomPoint(sector, side * 3.49, 23.34)
        const tank = cylinder(add, shell, pos.x, 1.72, pos.z, 1.23, 2.64)
        tank.scale.x = tank.scale.z = 1.23
        const dome = add(new THREE.SphereGeometry(1.21, 26, 16), panel, pos.x, 3.01, pos.z)
        dome.scale.y = .58
        cylinder(add, frame, pos.x, 1.01, pos.z, 1.31, .2)
        cylinder(add, accent, pos.x, 2.38, pos.z, 1.28, .18)
        local(dark, side * 3.49, .16, 23.34, 2.5, .3, 2.6, true)
        const w = roomPoint(sector, side * 2.86, 21.96)
        const wheel = torus(add, accentLit, .50, .079, w.x, 1.56, w.z, false)
        wheel.rotation.y = a
        local(accent, side * 2.86, 1.56, 21.96, .96, .085, .095)
        local(accent, side * 2.86, 1.56, 21.96, .09, .93, .09)
        local(bolt, side * 2.86, 1.56, 21.93, .25, .25, .14)
      }
      local(frame, 0, .63, 24.21, 2.71, 1.26, .96, true)
      local(trim, 0, 1.3, 24.11, 2.95, .16, 1.2)
      local(hazard, 0, 1.54, 24.17, 2.36, .37, .43)
      stations.push({ id: 'pressure', label: 'Valve controls', ...roomPoint(sector, 0, 23.6), y: 1.6, reach: 3.55 })
    }
    const fill = new THREE.PointLight(sector.color, name === 'Control' ? 31 : 22, 12, 1.55)
    const point = roomPoint(sector, 0, 22.35)
    fill.position.set(point.x, 3.69, point.z)
    scene.add(fill)
  }
  return stations
}

export function buildStation(boards) {
  const scene = new THREE.Scene()
  scene.background = colorOf('#11222c')
  scene.fog = new THREE.FogExp2(0x182c37, .026)
  scene.add(new THREE.HemisphereLight(0x9ed5e0, 0x424854, 2.1))
  scene.add(new THREE.AmbientLight(0x85a9b5, 1.0))
  const key = new THREE.DirectionalLight(0xb1e2e5, 1.12)
  key.position.set(-7, 10, 7)
  scene.add(key)
  const world = meshes(scene)
  const faultGlow = lit(0x583229, .22)
  const alarmGlow = lit(0x4d393b, .25)
  buildHall(world, faultGlow, alarmGlow)
  const stations = roomProps(scene, world, boards, faultGlow)
  const core = chamber(scene, world, false)
  world.flush()

  const wash = []
  for (let i = 0; i < 8; i += 1) {
    const light = new THREE.PointLight(0xff342c, 0, 11, 1.38)
    const { x, z } = polar(i * TAU / 8, 16.65)
    light.position.set(x, 3.22, z)
    scene.add(light)
    wash.push(light)
  }

  const camera = new THREE.PerspectiveCamera(73, 1, .075, 75)
  camera.rotation.order = 'YXZ'
  return {
    scene,
    camera,
    stations,
    solids: world.solids,
    resize(width, height) {
      camera.aspect = width / height
      camera.fov = width / height < .95 ? 87 : 73
      camera.updateProjectionMatrix()
    },
    update(time, delta, player, state, reduced) {
      const critical = state.phase === 'critical'
      const glow = critical ? (reduced ? .6 : .62 - .38 * Math.cos(time * 4.7)) : 0
      alarmGlow.emissive.copy(colorOf(critical ? '#ff4d36' : '#553331'))
      alarmGlow.emissiveIntensity = critical ? .65 + glow * 1.75 : .22
      wash.forEach(light => { light.intensity = critical ? 12 + 25 * glow : 0 })
      faultGlow.emissive.copy(colorOf(state.pump ? '#583229' : '#ffab49'))
      faultGlow.emissiveIntensity = state.pump ? .22 : 2.3
      boards.faultLight.intensity = state.pump ? 0 : 46
      core.update(time, delta, state.phase, reduced, state.result)
      camera.position.set(player.x, EYE_HEIGHT + player.bob, player.z)
      camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ')
      return glow
    },
  }
}

function canStand(x, z, solids) {
  const radial = Math.hypot(x, z)
  if (radial < INNER_RADIUS + .23 || radial > 28) return false
  const radius = .285
  for (const solid of solids) {
    const dx = x - solid.x
    const dz = z - solid.z
    const side = dx * solid.cos - dz * solid.sin
    const front = dx * solid.sin + dz * solid.cos
    if (Math.abs(side) < solid.width / 2 + radius && Math.abs(front) < solid.depth / 2 + radius) return false
  }
  return true
}

export function walk(player, dx, dz, solids) {
  const startX = player.x
  const startZ = player.z
  if (canStand(player.x + dx, player.z, solids)) player.x += dx
  if (canStand(player.x, player.z + dz, solids)) player.z += dz
  return Math.hypot(player.x - startX, player.z - startZ)
}

export function movePlayer(player, keys, dt, solids, reduced, stick) {
  const mx = stick.x + Number(keys.has('KeyD')) - Number(keys.has('KeyA'))
  const mz = stick.z + Number(keys.has('KeyS')) - Number(keys.has('KeyW'))
  const run = keys.has('ShiftLeft') || keys.has('ShiftRight')
  const distance = Math.hypot(mx, mz)
  let moved = 0
  if (distance) {
    const scale = (run ? 8.65 : 5.7) * dt / Math.max(1, distance)
    const sin = Math.sin(player.yaw)
    const cos = Math.cos(player.yaw)
    moved = walk(player, (mx * cos + mz * sin) * scale, (mz * cos - mx * sin) * scale, solids)
    player.stride += moved
  }
  const bob = !reduced && moved > .001 ? Math.sin(player.stride * 6.4) * (run ? .042 : .026) : 0
  player.bob += (bob - player.bob) * Math.min(1, dt * 14)
  return moved
}

export function freshPlayer() {
  return { x: 0, z: 21.75, yaw: 0, pitch: 0, bob: 0, stride: 0 }
}

export function aimStation(player, stations) {
  let best = .52
  let target = null
  for (const station of stations) {
    const x = station.x - player.x
    const z = station.z - player.z
    const y = station.y - EYE_HEIGHT
    const distance = Math.hypot(x, y, z)
    if (distance > station.reach) continue
    const dot = (-Math.sin(player.yaw) * Math.cos(player.pitch) * x +
      Math.sin(player.pitch) * y - Math.cos(player.yaw) * Math.cos(player.pitch) * z) / Math.max(.01, distance)
    if (dot > best || distance < .6) {
      best = dot
      target = station
    }
  }
  return target
}
