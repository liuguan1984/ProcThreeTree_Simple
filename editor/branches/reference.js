import { Matrix4, Vector3 as V, MathUtils } from 'three'
import { svg } from '../icons.js'
import { cleanReference, sides } from './reference-data.js'
import {
  comparePictures,
  heatPixels,
  leaves,
  pictureColours,
  splitPicture,
  wood,
} from './picture-layers.js'

const $ = (id) => document.getElementById(id)
const { clamp } = MathUtils
// Local axes of each picture. A side picture is the tree seen from its right.
const planes = {
  front: { right: new V(1, 0, 0), normal: new V(0, 0, 1) },
  side: { right: new V(0, 0, -1), normal: new V(1, 0, 0) },
}
const flatView = 3
const longest = 1600
const sizeLimit = 900000

// Photos of trees are taken from far away. A long lens gives the same nearly
// parallel view, and keeps every tool that expects a perspective camera.
export function longLens(camera, controls) {
  let normal
  const span = () => Math.tan(MathUtils.degToRad(camera.fov / 2))
  return {
    get on() {
      return normal !== undefined
    },
    set(on) {
      if (on === this.on) return
      const before = span()
      if (on) {
        normal = camera.fov
        camera.fov = flatView
      } else {
        camera.fov = normal
        normal = undefined
      }
      const scale = before / span()
      controls.minDistance *= scale
      controls.maxDistance *= scale
      camera.near *= scale
      camera.far *= scale
      camera.position.sub(controls.target).multiplyScalar(scale).add(controls.target)
      camera.updateProjectionMatrix()
      controls.update()
    },
    // Keep the depth range tight. The camera is up to forty trees away.
    clip(height) {
      if (!this.on) return
      const distance = controls.getDistance()
      camera.near = Math.max(distance * 0.02, distance - height * 8)
      camera.far = distance + height * 40
      camera.updateProjectionMatrix()
    },
  }
}

function canvasOf(source, width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

// Tells the tree from a transparent or plain background. Nothing for a real photo.
function separate({ data, width, height }) {
  const at = (x, y) => (y * width + x) * 4
  const edge = []
  for (let i = 0; i < 16; i++) {
    const x = Math.round((i / 15) * (width - 1)),
      y = Math.round((i / 15) * (height - 1))
    edge.push(at(x, 0), at(0, y), at(width - 1, y))
  }
  const clear = edge.filter((i) => data[i + 3] < 16).length > edge.length * 0.6
  const mean = [0, 1, 2].map((k) => edge.reduce((sum, i) => sum + data[i + k], 0) / edge.length)
  const far = (i) => Math.max(...mean.map((v, k) => Math.abs(data[i + k] - v)))
  if (!clear && edge.filter((i) => far(i) > 16).length > edge.length * 0.12) return
  return (x, y) => (clear ? data[at(x, y) + 3] > 40 : far(at(x, y)) > 34)
}
// The height of the tree and the foot of its trunk as fractions of the picture.
export function findSubject(pixels) {
  const solid = separate(pixels),
    { width, height } = pixels
  if (!solid) return
  const rows = new Array(height).fill(0)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (solid(x, y)) rows[y]++
  const top = rows.findIndex((n) => n > 1),
    bottom = rows.findLastIndex((n) => n > 1)
  if (top < 0 || bottom - top < height * 0.2) return
  // Low limbs, grass and shadows touch the ground too. Only over the trunk does
  // the picture stay solid on the way up.
  const band = Math.max(top, bottom - Math.ceil(height * 0.02)),
    most = Math.ceil((bottom - top) * 0.2)
  const rise = Array.from({ length: width }, (_, x) => {
    let y = bottom
    while (y >= band && !solid(x, y)) y--
    if (y < band) return 0
    const start = y
    while (y > top && start - y < most && solid(x, y)) y--
    return start - y
  })
  const tall = Math.max(...rise) * 0.8
  let sum = 0,
    count = 0
  rise.forEach((n, x) => {
    if (n < tall) return
    sum += x + 0.5
    count++
  })
  return {
    height: (bottom - top + 1) / height,
    foot: 1 - (bottom + 1) / height,
    centre: sum / count / width,
  }
}

const plain = 'Use a picture with a plain or transparent background for this.'
async function decode(image) {
  const img = new Image()
  img.src = image
  await img.decode()
  return img
}
// The wood and the leaves of a picture as two pictures without a background.
async function cutOut(image, bias) {
  const img = await decode(image)
  const k = Math.min(1, 1000 / img.naturalHeight)
  const whole = canvasOf(img, img.naturalWidth * k, img.naturalHeight * k)
  const pixels = whole.getContext('2d').getImageData(0, 0, whole.width, whole.height)
  const solid = separate(pixels)
  if (!solid) throw Error(plain)
  const kinds = splitPicture(pixels, solid, bias)
  const layer = (kind) => {
    const canvas = canvasOf(whole, whole.width, whole.height),
      ctx = canvas.getContext('2d')
    const part = new ImageData(new Uint8ClampedArray(pixels.data), whole.width, whole.height)
    for (let i = 0; i < kinds.length; i++) if (kinds[i] !== kind) part.data[i * 4 + 3] = 0
    ctx.putImageData(part, 0, 0)
    return canvas
  }
  return { wood: layer(wood), leaves: layer(leaves), colours: pictureColours(pixels, kinds) }
}

// The outline of a placed picture as a grid of cells, seen from the front of its plane.
async function outlineOf({ image, aspect, x, y, size, flip }, bias) {
  const img = await decode(image)
  const k = Math.min(1, 200 / img.naturalHeight, 400 / img.naturalWidth)
  const small = canvasOf(img, img.naturalWidth * k, img.naturalHeight * k)
  const { width: cols, height: rows } = small
  const pixels = small.getContext('2d').getImageData(0, 0, cols, rows)
  const solid = separate(pixels)
  if (!solid) throw Error(plain)
  const kinds = splitPicture(pixels, solid, bias)
  const data = new Uint8Array(cols * rows)
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++)
      data[row * cols + col] = kinds[(rows - 1 - row) * cols + (flip ? cols - 1 - col : col)]
  return { cols, rows, cell: size / rows, x: x - (size * aspect) / 2, y, data }
}
export async function readPicture(file) {
  if (!/^image\/(png|jpeg|webp|avif|gif|bmp)$/.test(file.type))
    throw Error('Choose a PNG, JPEG or WebP picture.')
  let source
  try {
    source = await createImageBitmap(file)
  } catch {
    throw Error('This picture could not be read. Try a PNG or JPEG copy.')
  }
  try {
    const { width, height } = source
    if (width < 16 || height < 16) throw Error('Choose a larger picture.')
    let scale = Math.min(1, longest / Math.max(width, height)),
      quality = 0.86,
      image
    // Every saved project carries its pictures, so keep them small.
    do {
      const canvas = canvasOf(source, width * scale, height * scale)
      image = canvas.toDataURL('image/webp', quality)
      // Safari cannot write WebP and returns a PNG.
      if (!image.startsWith('data:image/webp') && image.length > sizeLimit && file.type === 'image/jpeg')
        image = canvas.toDataURL('image/jpeg', quality)
      scale *= 0.84
      quality = Math.max(0.6, quality - 0.06)
    } while (image.length > sizeLimit)
    const aspect = width / height
    const k = Math.min(1, 480 / Math.max(width, height))
    const small = canvasOf(source, width * k, height * k)
    const found = findSubject(small.getContext('2d').getImageData(0, 0, small.width, small.height))
    const size = found ? clamp(1 / found.height, 0.2, 5) : 1
    return {
      image,
      aspect,
      size,
      x: found ? (0.5 - found.centre) * size * aspect : 0,
      y: found ? -found.foot * size : 0,
      flip: false,
    }
  } finally {
    source.close()
  }
}

// Pictures sit on planes through the trunk. They are page elements under or
// over the transparent canvas, so no export, capture or trace can include them.
export function referenceImages({
  camera,
  controls,
  canvas,
  space,
  lens,
  redraw,
  height,
  busy,
  notify,
  changed,
  hint,
  silhouette,
  snapshot,
  match: matched,
}) {
  // One layer under the tree and one over it.
  const [back, fore] = ['referenceBack', 'referenceFore'].map((id) => {
    const layer = document.createElement('div')
    layer.id = id
    layer.className = 'referenceLayer'
    layer.setAttribute('aria-hidden', 'true')
    return layer
  })
  // Elements on the plane of each picture, by side and role.
  const pictures = {},
    cuts = new Map(),
    grids = new Map()
  let comparing = false,
    part = 'all',
    scores,
    task = 0
  let state = {},
    slot = 'front',
    active = false,
    moving = false,
    drag,
    request = 0
  const current = () => state[slot]
  const any = () => sides.some((side) => state[side])

  function draw() {
    if (!active) return
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      tall = height()
    camera.updateMatrixWorld()
    const eye = new V().subVectors(camera.position, controls.target).normalize()
    const screen = new Matrix4()
      .set(w / 2, 0, 0, w / 2, 0, -h / 2, 0, h / 2, 0, 0, 0, 0, 0, 0, 0, 1)
      .multiply(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse)
    for (const side of sides) {
      const item = state[side]
      if (!item) continue
      const { right, normal } = planes[side]
      // Fade a picture out before it turns into a sliver.
      const facing = clamp((Math.abs(eye.dot(normal)) - 0.45) / 0.3, 0, 1)
      const high = item.size * tall,
        wide = high * item.aspect
      for (const [role, element] of Object.entries(pictures[side] ?? {})) {
        const heat = role === 'heat'
        element.style.opacity = (heat ? 0.8 : state.opacity) * facing
        // The heat map is already seen from the front of its plane.
        const sign = item.flip && !heat ? -1 : 1
        const pixels = element.clientWidth || 1,
          lines = element.clientHeight || 1
        const corner = right
          .clone()
          .multiplyScalar(item.x * tall - (sign * wide) / 2)
          .add(new V(0, item.y * tall + high, 0))
        const m = new Matrix4()
          .makeBasis(
            right.clone().multiplyScalar((sign * wide) / pixels),
            new V(0, -high / lines, 0),
            normal,
          )
          .setPosition(corner)
          .premultiply(screen)
        // A picture has no thickness, but browsers skip a matrix without a depth axis.
        m.elements.splice(8, 4, 0, 0, 1, 0)
        element.style.transform = 'matrix3d(' + m.elements.map((v) => +v.toPrecision(9)).join() + ')'
      }
    }
  }
  const fail = (error) => {
    notify(error.message)
    state = { ...state, layers: undefined }
    comparing = false
    mount()
    sync()
  }
  // Both layers of a picture. Kept until its colours are split another way.
  function cut(side) {
    const { image } = state[side],
      key = (state.bias ?? 0) + image
    if (!cuts.has(key)) {
      for (const old of cuts.keys()) if (cuts.size > 5) cuts.delete(old)
      cuts.set(key, cutOut(image, state.bias))
    }
    return cuts.get(key)
  }
  function grid(side) {
    const { image, flip } = state[side],
      key = [flip, state.bias ?? 0, image].join()
    if (!grids.has(key)) {
      for (const old of grids.keys()) if (grids.size > 5) grids.delete(old)
      grids.set(key, outlineOf(state[side], state.bias))
    }
    // Moving or resizing a picture keeps its cells.
    return grids.get(key).then((found) => {
      const { x, y, size, aspect } = state[side]
      return { ...found, cell: size / found.rows, x: x - (size * aspect) / 2, y }
    })
  }
  function put(side, role, layer, element) {
    const item = state[side],
      own = (pictures[side] ??= {})
    if (own[role] !== element) {
      own[role]?.remove()
      own[role] = element
    }
    element.className = 'referencePicture'
    // A fixed layout size keeps the transform independent of image loading.
    element.style.width = Math.round(1000 * Math.min(1, item.aspect)) + 'px'
    element.style.height = Math.round(1000 * Math.min(1, 1 / item.aspect)) + 'px'
    if (element.parentNode !== layer) layer.append(element)
  }
  function drop(side, roles) {
    for (const role of roles) {
      pictures[side]?.[role]?.remove()
      delete pictures[side]?.[role]
    }
  }
  function mount() {
    for (const side of sides) {
      const item = state[side]
      if (!item) {
        drop(side, ['image', 'wood', 'leaves', 'heat'])
        continue
      }
      if (!comparing) drop(side, ['heat'])
      if (!state.layers) {
        drop(side, ['wood', 'leaves'])
        const img = pictures[side]?.image ?? new Image()
        if (img.src !== item.image) {
          img.alt = ''
          img.draggable = false
          img.src = item.image
        }
        put(side, 'image', state.above ? fore : back, img)
        continue
      }
      const wanted = cut(side)
      wanted.then((cuts) => {
        if (!active || !state[side] || !state.layers || cut(side) !== wanted) return
        drop(side, ['image'])
        for (const [role, layer] of [
          ['wood', back],
          ['leaves', fore],
        ])
          if ([role, 'both'].includes(state.layers) && !(comparing && role === 'leaves'))
            put(side, role, layer, cuts[role])
          else drop(side, [role])
        draw()
      }, fail)
    }
    if (!active || !any()) {
      back.remove()
      fore.remove()
    } else if (back.parentNode !== canvas.parentNode) {
      canvas.before(back)
      canvas.after(fore)
    }
    draw()
  }
  // Compares the tree with each picture. Runs again whenever either changes.
  async function compare() {
    if (!comparing || !active || !any()) return
    const mine = ++task
    try {
      const found = {}
      for (const side of sides) {
        if (!state[side]) continue
        const cells = await grid(side)
        if (mine !== task || !active || !comparing) return
        const tree = silhouette(cells, planes[side], height())
        found[side] = { ...comparePictures(cells.data, tree, cells.cols, cells.rows), cells }
      }
      scores = found
      paintHeat()
      sync()
    } catch (error) {
      if (mine === task) fail(error)
    }
  }
  function paintHeat() {
    for (const side of sides) {
      if (!scores?.[side] || !state[side]) continue
      const { cols, rows } = scores[side].cells
      const heat = pictures[side]?.heat ?? document.createElement('canvas')
      heat.width = cols
      heat.height = rows
      const ctx = heat.getContext('2d'),
        pixels = ctx.createImageData(cols, rows)
      // Cells start at the bottom, pixels at the top.
      const flipped = new Uint8ClampedArray(cols * rows * 4)
      heatPixels(scores[side][part], flipped)
      for (let row = 0; row < rows; row++)
        pixels.data.set(
          flipped.subarray((rows - 1 - row) * cols * 4, (rows - row) * cols * 4),
          row * cols * 4,
        )
      ctx.putImageData(pixels, 0, 0)
      put(side, 'heat', fore, heat)
    }
    draw()
  }
  function sync() {
    const item = current()
    $('referenceTabs').hidden = !any()
    for (const side of sides) $('reference-' + side).setAttribute('aria-pressed', side === slot)
    $('referenceControls').hidden = !item
    $('referenceHint').hidden = any()
    $('referenceAdd').innerHTML = svg('ImagePlus') + (item ? ' Replace' : ' Add image')
    $('referenceMove').setAttribute('aria-pressed', moving)
    $('referenceMoveHint').hidden = !moving
    $('referenceFlat').setAttribute('aria-pressed', lens.on)
    $('referenceFlip').setAttribute('aria-pressed', !!item?.flip)
    $('referenceBehind').setAttribute('aria-pressed', !state.above && !state.layers)
    $('referenceAbove').setAttribute('aria-pressed', !!state.above && !state.layers)
    $('referenceSplit').setAttribute('aria-pressed', !!state.layers)
    $('referenceLayers').hidden = !state.layers
    for (const b of $('referenceShow').children)
      b.setAttribute('aria-pressed', b.dataset.layer === state.layers)
    $('referenceCompare').setAttribute('aria-pressed', comparing)
    $('compareResult').hidden = !comparing || !scores?.[slot]
    for (const b of $('compareParts').children) {
      b.setAttribute('aria-pressed', b.dataset.part === part)
      const score = scores?.[slot]?.[b.dataset.part].score ?? 0
      b.lastElementChild.textContent = Math.round(score * 100) + '%'
    }
    canvas.classList.toggle('referenceMove', moving)
    for (const [id, value, text] of [
      ['referenceOpacity', state.opacity ?? 0.6, (v) => Math.round(v * 100) + '%'],
      ['referenceBias', state.bias ?? 0, (v) => (v > 0 ? '+' : '') + Math.round(v * 100)],
      ['referenceSize', item?.size ?? 1, (v) => +(v * height()).toPrecision(3) + ' m'],
    ]) {
      const input = $(id)
      input.value = value
      input.style.setProperty('--pct', (100 * (value - input.min)) / (input.max - input.min) + '%')
      input.nextElementSibling.textContent = text(value)
    }
  }
  function update(next, done = true) {
    state = next
    mount()
    sync()
    redraw()
    if (done) {
      changed()
      compare()
    }
  }
  const edit = (patch, done) =>
    current() && update({ ...state, [slot]: { ...current(), ...patch } }, done)
  function move(on) {
    if (moving === (on && !!current())) return
    moving = on && !!current()
    drag = null
    if (moving) {
      const eye = new V().subVectors(camera.position, controls.target).normalize()
      if (Math.abs(eye.dot(planes[slot].normal)) < 0.95) match()
    }
    sync()
    hint()
  }
  // Look straight at the picture with level, nearly parallel lines of sight.
  function match() {
    const item = current()
    if (!item) return false
    lens.set(true)
    const tall = height()
    const bottom = Math.min(0, item.y),
      top = Math.max(1, item.y + item.size)
    const half = Math.max(
      ((top - bottom) * 1.24) / 2,
      ((Math.abs(item.x) + (item.size * item.aspect) / 2) * 1.1) / camera.aspect,
    )
    const distance = (half * tall) / Math.tan(MathUtils.degToRad(camera.fov / 2))
    controls.minDistance = Math.min(controls.minDistance, distance * 0.1)
    controls.maxDistance = Math.max(controls.maxDistance, distance * 6)
    // Leave room for the toolbar under the roots.
    controls.target.set(0, ((bottom + top) / 2 - half * 0.05) * tall, 0)
    camera.position.copy(controls.target).addScaledVector(planes[slot].normal, distance)
    controls.update()
    lens.clip(tall)
    sync()
    redraw()
    return true
  }
  async function load(file) {
    if (!file) return
    const target = slot,
      id = ++request
    try {
      const picture = await readPicture(file)
      if (id !== request || !active) return
      update({ opacity: 0.6, above: false, ...state, [target]: picture })
      if (!busy()) match()
    } catch (error) {
      notify(error.message)
    }
  }

  $('referenceAdd').onclick = () => $('referenceFile').click()
  $('referenceFile').onchange = (e) => {
    load(e.target.files[0])
    e.target.value = ''
  }
  for (const side of sides)
    $('reference-' + side).onclick = () => {
      slot = side
      move(false)
      sync()
      if (!busy()) match()
    }
  $('referenceView').onclick = match
  $('referenceMove').onclick = () => move(!moving)
  $('referenceFlat').onclick = () => {
    lens.set(!lens.on)
    lens.clip(height())
    sync()
    redraw()
  }
  // Mirror about the trunk, so an aligned picture stays aligned.
  $('referenceFlip').onclick = () => edit({ flip: !current().flip, x: -current().x })
  $('referenceRemove').onclick = () => {
    const { [slot]: gone, ...rest } = state
    moving = false
    slot = sides.find((side) => rest[side]) ?? 'front'
    update(sides.some((side) => rest[side]) ? rest : {})
  }
  const lay = (above, layers) => {
    const { layers: _, ...rest } = state
    update({ ...rest, above, ...(layers && { layers }) })
  }
  $('referenceBehind').onclick = () => lay(false)
  $('referenceAbove').onclick = () => lay(true)
  $('referenceSplit').onclick = () => lay(false, state.layers ?? 'both')
  for (const b of $('referenceShow').children) b.onclick = () => lay(false, b.dataset.layer)
  $('referenceCompare').onclick = () => {
    comparing = !comparing
    scores = undefined
    mount()
    sync()
    if (comparing && !busy()) match()
    compare()
  }
  for (const b of $('compareParts').children)
    b.onclick = () => {
      part = b.dataset.part
      paintHeat()
      sync()
    }
  async function recolour() {
    const { colours } = await cut(slot),
      cells = await grid(slot)
    if (active && !busy() && match()) return matched(colours, seen(cells))
  }
  $('referenceColours').onclick = () => recolour().catch((error) => notify(error.message))
  // The colours of the tree on screen, in the cells of the picture.
  function seen(cells) {
    const { cols, rows, cell, x, y } = cells
    const kinds = silhouette(cells, planes[slot], height())
    const spot = (u, v) =>
      space.project(
        planes[slot].right
          .clone()
          .multiplyScalar(u * height())
          .setY(v * height()),
      )
    const a = spot(x, y + rows * cell),
      b = spot(x + cols * cell, y)
    const shot = snapshot(),
      k = shot.width / canvas.clientWidth
    const small = document.createElement('canvas')
    small.width = cols
    small.height = rows
    const ctx = small.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(shot, a.x * k, a.y * k, (b.x - a.x) * k, (b.y - a.y) * k, 0, 0, cols, rows)
    const upright = new Uint8Array(kinds.length)
    for (let row = 0; row < rows; row++)
      upright.set(kinds.subarray((rows - 1 - row) * cols, (rows - row) * cols), row * cols)
    return pictureColours(ctx.getImageData(0, 0, cols, rows), upright)
  }
  for (const [id, apply] of [
    ['referenceOpacity', (v, done) => update({ ...state, opacity: v }, done)],
    ['referenceBias', (bias, done) => done !== false && update({ ...state, bias }, done)],
    [
      'referenceSize',
      (size, done) =>
        edit(
          { size, y: (current().y / current().size) * size, x: (current().x / current().size) * size },
          done,
        ),
    ],
  ]) {
    $(id).oninput = (e) => apply(+e.target.value, false)
    $(id).onchange = (e) => apply(+e.target.value)
  }

  // Drop or paste a picture anywhere in the drawing view.
  const stage = $('stage')
  const carriesFile = (e) => active && [...(e.dataTransfer?.types ?? [])].includes('Files')
  stage.addEventListener('dragover', (e) => {
    if (!carriesFile(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  })
  stage.addEventListener('drop', (e) => {
    if (!carriesFile(e)) return
    e.preventDefault()
    load(e.dataTransfer.files[0])
  })
  document.addEventListener('paste', (e) => {
    const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
    if (!active || !file || e.target.matches?.('input:not([type="range"]),textarea')) return
    e.preventDefault()
    load(file)
  })

  // Registered before the branch tools, which share the same canvas.
  const onPlane = (e) => {
    const rect = canvas.getBoundingClientRect()
    const point = space.unproject(new V(e.clientX - rect.left, e.clientY - rect.top, 0), new V())
    return point && [point.dot(planes[slot].right) / height(), point.y / height()]
  }
  const own = (e) => {
    e.stopImmediatePropagation()
    e.preventDefault()
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (!moving || e.button !== 0 || !e.isPrimary) return
      own(e)
      const start = onPlane(e)
      if (!start) return
      canvas.setPointerCapture(e.pointerId)
      drag = { id: e.pointerId, start, x: current().x, y: current().y }
    },
    true,
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (!moving) return
      if (!drag) return e.buttons ? undefined : e.stopImmediatePropagation()
      if (e.pointerId !== drag.id) return
      own(e)
      const p = onPlane(e)
      if (p)
        edit(
          {
            x: clamp(drag.x + p[0] - drag.start[0], -20, 20),
            y: clamp(drag.y + p[1] - drag.start[1], -20, 20),
          },
          false,
        )
    },
    true,
  )
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(
      type,
      (e) => {
        if (!drag || e.pointerId !== drag.id) return
        e.stopImmediatePropagation()
        drag = null
        changed()
      },
      true,
    )
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!moving) return
      own(e)
      const p = onPlane(e),
        item = current()
      if (!p) return
      const size = clamp(item.size * Math.exp(-Math.sign(e.deltaY) * 0.03), 0.2, 5),
        k = size / item.size
      edit({ size, x: p[0] + (item.x - p[0]) * k, y: p[1] + (item.y - p[1]) * k })
    },
    { capture: true, passive: false },
  )
  return {
    draw,
    match,
    sync,
    compare,
    // The scores of each side, for scripts and agents.
    async scores() {
      const on = comparing
      comparing = true
      scores = undefined
      await compare()
      const result = Object.fromEntries(
        Object.entries(scores ?? {}).map(([side, { all, leaves, wood }]) => [
          side,
          Object.fromEntries(
            Object.entries({ all, leaves, wood }).map(([k, v]) => [k, +v.score.toFixed(3)]),
          ),
        ]),
      )
      comparing = on
      if (!on) mount()
      sync()
      return result
    },
    recolour,
    layers: (value) => lay(false, value === 'off' ? undefined : value),
    colours: async () => (await cut(state.front ? 'front' : 'side')).colours,
    get moving() {
      return moving
    },
    // Grids for the crown that grows inside the pictures.
    async outlines() {
      if (!state.front && !state.side) throw Error('Add a reference picture first.')
      const front = await grid(state.front ? 'front' : 'side')
      return { front, ...(state.front && state.side && { side: await grid('side') }) }
    },
    // Places pictures without the file dialog.
    async set(files) {
      const next = { opacity: 0.6, above: false, ...state }
      for (const side of sides) if (files[side]) next[side] = await readPicture(files[side])
      request++
      update(next)
    },
    get ready() {
      return !!current()
    },
    stop: () => move(false),
    show(on) {
      active = on
      if (!on) {
        moving = false
        drag = null
        comparing = false
        request++
        task++
        canvas.classList.remove('referenceMove')
      }
      mount()
      if (on) sync()
    },
    // The first click picks the foot of the trunk. Move the pictures with the
    // view, so that point of the picture becomes the ground origin.
    shift(offset) {
      if (!any()) return
      const next = { ...state }
      for (const side of sides)
        if (next[side])
          next[side] = {
            ...next[side],
            x: next[side].x - offset.dot(planes[side].right) / height(),
            y: next[side].y - offset.y / height(),
          }
      update(next)
    },
    get value() {
      return any() ? state : undefined
    },
    set value(next) {
      state = cleanReference(next) ?? {}
      slot = sides.find((side) => state[side]) ?? 'front'
      moving = false
      mount()
      if (active) sync()
    },
  }
}
