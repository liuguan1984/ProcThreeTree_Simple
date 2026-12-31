import * as T from 'three'
import {
  branchLimit,
  branchSketch,
  pointLimit,
  sprayLimit,
  withoutBranch,
} from '../../src/branch-sketch.js'
import {
  addKnot,
  closest,
  curvePoints,
  fitKnots,
  handles,
  knotLimit,
  moveKnot,
  removeKnot,
  setKind,
  setLock,
} from '../../src/branch-curve.js'
import { branchPanel, presets, $ } from './panel.js'
import { pencilSpace, scaffold, along, simplify, bend, knot, round } from './space.js'
import {
  addBranch,
  arrange,
  copyFork,
  linked,
  nextId,
  place,
  replaceBranch,
  spreadLimits,
  unlink,
} from '../../src/branch-symmetry.js'
import { crownDefaults, fillCrown } from '../../src/branch-fill.js'
import { drawTree } from '../../src/branch-steps.js'
import { crownOutline, pullCrown } from './crown.js'
import { axisNames, hold, openAxes, slide, toggleLock, typeDistance, typedMove } from './constrain.js'
import { drawingOverlay } from './ink.js'
import { longLens, referenceImages } from './reference.js'
import { lookPanel } from './look.js'
import { bakeBranch } from './bake.js'
import { cardRoom, cardSlot, freshPick, pieceEntry, pieceLines, piecesPanel } from './pieces.js'
import { placeCard, placePiece, takePiece } from '../../src/branch-pieces.js'
import { limits } from '../../src/rules.js'
import { silhouettes } from './silhouette.js'

const { clamp } = T.MathUtils
const V = T.Vector3
const empty = () => ({ branches: [] })
const correct = (own, goal, seen) => {
  const [a, b, c] = [own, goal, seen].map((hex) => new T.Color(hex))
  for (const k of ['r', 'g', 'b'])
    a[k] = clamp(a[k] * clamp((b[k] + 0.004) / (c[k] + 0.004), 0.2, 5), 0, 1)
  return '#' + a.getHexString()
}
const trunkBrush = { width: 1, taper: 0.025, shoots: 0, foliage: 0, reach: 1 }
const point = (canvas, e) => {
  const rect = canvas.getBoundingClientRect()
  return new V(e.clientX - rect.left, e.clientY - rect.top, 0)
}

export function branchEditor({
  camera,
  controls,
  canvas,
  model,
  ready,
  enter,
  exit,
  commit,
  invalidate,
  notify,
  referenceChanged,
  renderer,
  snapshot,
  restyle,
}) {
  const space = pencilSpace(camera, canvas)
  const ink = drawingOverlay(canvas)
  ink.show(false)
  let active = false,
    blank = false,
    wood = false,
    shape = false,
    spray = false
  let axes,
    sketch = empty(),
    preset = 'leafy',
    brush = presets.leafy,
    autoCrown = false,
    // Where a new stroke starts when several stems overlap.
    host = 'near',
    symmetry = { mode: 'off', count: 3, angle: 360 },
    can = { kind: 'leaves', size: 0.07, length: 0.05, amount: 3 },
    stencil = {
      shape: null,
      width: 0.74,
      from: 0.3,
      depth: 1,
      lean: 0,
      layers: 6,
      branches: 60,
      hang: 0,
      foliage: 1,
      seed: 1,
    },
    grown
  let id = null,
    height,
    drag,
    hover,
    grip,
    pressed,
    cursor,
    beforeGround,
    viewDirty = true,
    projected = false
  const firstBrush = () => (autoCrown ? { ...trunkBrush, shoots: 12, foliage: 1 } : trunkBrush)
  // Leaves of the next stroke that differ from the rest of the tree.
  const leafLook = () => {
    const { leafSize, leafColour } = brush
    return { ...(leafSize && { leafSize }), ...(leafColour && { leafColour }) }
  }
  const strokeOf = (key) =>
    key == null ? null : key === 0 ? sketch.trunk : sketch.branches.find((b) => b.id === key)
  const selected = () => strokeOf(id)
  // The point of the selected stroke that G moves: the last one pressed, or the tip.
  const held = () => knot(selected(), grip?.id === id ? grip.t : 1)
  // The same on a stroke with control points: a point, or one of its two handles.
  function gripped({ knots } = selected()) {
    const { k, side } = grip?.id === id ? grip : {}
    if (!(k < knots.length)) return { k: knots.length - 1 }
    return handles(knots)[k][side] ? { k, side } : { k }
  }
  const pinned = ({ k, side, i }, { knots }) =>
    k == null ? !!(knots[i].lock && knots[i + 1].lock) : !!knots[k].lock || (!k && !side)
  // Screen and world positions of the control points, with the handles of the held one.
  function knotNet({ knots }, origin, { k, side }) {
    const spot = (...parts) => {
      const base = parts.reduce((sum, v) => sum.addScaledVector(new V(...v), height), origin.clone())
      return Object.assign(space.project(base), { base })
    }
    const hands = Object.entries(handles(knots)[k]).map(([side, v]) =>
      Object.assign(spot(knots[k].p, v), { side }),
    )
    const dots = knots.map(({ p, kind, lock }) => Object.assign(spot(p), { kind, lock }))
    return { dots, hands, k, held: hands.find((h) => h.side === side) ?? dots[k] }
  }
  function reshape(d, delta) {
    const stroke = selected()
    if (!stroke.knots) return bend(stroke, Math.max(0.15, d.hit.t), delta)
    if (pinned(d.hit, stroke)) return stroke
    const knots = moveKnot(stroke.knots, d.hit, delta.toArray())
    return { ...stroke, knots, points: curvePoints(knots, pointLimit) }
  }
  // Half the trunk above its flare, as a share of the height.
  const girth = ({ radius, height }) => (0.85 * radius) / height
  const allowed = (tree) => !!tree?.children[0].geometry.branchLayout && tree.recipe.habit !== 'uprooted'
  const busy = () => !$('busy').hidden
  // The saved piece in the hand, and how the next copy of it differs.
  let stamp,
    chance = { turn: 0, size: 1 }
  const roll = () => (chance = { turn: 50 * (Math.random() - 0.5), size: 0.85 + 0.3 * Math.random() })
  function pose(to, turn = 0) {
    const vary = stamp.vary ? chance : { turn: 0, size: 1 }
    return {
      to: to.toArray ? to.toArray() : to,
      turn: ((((stamp.entry.turn + stamp.turn + turn + vary.turn + 180) % 360) + 360) % 360) - 180,
      size: clamp(stamp.size * vary.size, 0.1, 5),
      flip: stamp.flip,
    }
  }
  const outlined = (origin, how) =>
    pieceLines(stamp.entry, how).map((line) =>
      line.map((p) => space.project(new V(...p).multiplyScalar(height).add(origin))),
    )
  const family = (key) => {
    const rest = new Set(withoutBranch(sketch, key).branches.map((b) => b.id))
    return new Set(sketch.branches.map((b) => b.id).filter((k) => !rest.has(k)))
  }
  function pickPiece(entry) {
    drop()
    if (blank || drag) return
    stamp = !entry || stamp?.entry === entry ? undefined : { entry, ...freshPick() }
    reference.stop()
    shape = spray = false
    hover = null
    roll()
    sync()
  }
  const pieces = piecesPanel({
    notify,
    changed: () => sync(),
    picked: () => stamp?.entry,
    pick: pickPiece,
    set(value) {
      if (stamp) Object.assign(stamp, value)
      sync()
    },
    save(kind) {
      drop()
      const axis = id && axes.handles.get(id)
      if (!axis || busy() || drag) return
      const { species } = model().recipe
      const name = species + ' ' + (pieces.count() + 1)
      try {
        const size = clamp(model().recipe.resolution / 2 || 512, 256, 512)
        const pictures = bakeBranch(renderer, camera, model(), axes.limbs, family(id), axis, size)
        const entry = pieceEntry(kind, name, species, pictures, {
          size: pictures.span / height,
          turn: kind === 'card' ? pictures.turn : 0,
          ...(kind === 'branch' && { piece: takePiece(sketch, id) }),
        })
        pieces.add(entry)
        invalidate()
        pickPiece(entry)
        notify(kind === 'card' ? 'Card saved' : 'Branch saved')
      } catch (e) {
        notify(e.message)
      }
    },
    closeUp() {
      drop()
      if (!id || busy() || !axes.handles.has(id)) return
      const box = new T.Box3(),
        own = family(id)
      for (const limb of axes.limbs)
        if (own.has(limb.owner)) for (const p of limb.line) box.expandByPoint(p)
      const ball = box.getBoundingSphere(new T.Sphere())
      const away =
        (ball.radius * 1.25) /
        Math.sin(T.MathUtils.degToRad(camera.fov * 0.5)) /
        Math.min(1, camera.aspect)
      const from = camera.getWorldDirection(new V()).negate()
      controls.target.copy(ball.center)
      camera.position.copy(ball.center).addScaledVector(from, away)
      controls.update()
      viewDirty = true
      invalidate()
      paint()
    },
    everywhere() {
      if (stamp?.entry.kind !== 'card' || busy()) return
      try {
        const { patch } = cardSlot(model().recipe, stamp.entry)
        edit({ ...patch, branchCards: 'crossed' })
      } catch (e) {
        notify(e.message)
      }
    },
  })
  // Puts the piece on a stem, and on every place the symmetry repeats.
  function stampOn({ axis, t }, origin, how) {
    const { entry } = stamp
    const tip = new V(...how.to).multiplyScalar(height).add(origin)
    const spots = [
      { host: axis, to: how.to },
      ...repeats({ axis, t }, origin, [tip]).map(({ host, apply }) => ({ host, to: apply(how.to) })),
    ]
    try {
      let next = sketch,
        slot
      if (entry.kind === 'card') slot = cardSlot(model().recipe, entry)
      for (const { host, to } of spots) {
        const socket = { parent: host.owner, path: host.path, t: round(t) }
        if (!slot) next = placePiece(next, entry.piece, socket, { ...how, to })
        else {
          const long = (entry.size * how.size) / (Math.hypot(...to) || 1)
          next = placeCard(next, socket, {
            to: to.map((v) => v * long),
            card: slot.card,
            turn: how.turn,
          })
        }
      }
      roll()
      if (slot && Object.keys(slot.patch).length) restyle({ ...slot.patch, branchSketch: next })
      else save(next, null)
    } catch (e) {
      notify(e.message)
      sync()
    }
  }
  const lens = longLens(camera, controls)
  const reference = referenceImages({
    camera,
    controls,
    canvas,
    space,
    lens,
    busy,
    notify,
    changed: referenceChanged,
    hint: () => sync(),
    height: () => height ?? 1,
    silhouette: (() => {
      let render
      return (...rest) => (render ??= silhouettes(renderer))(model(), ...rest)
    })(),
    snapshot,
    // The picture has light and shade in it. So has the tree, so compare the
    // two on screen and correct the colours of the tree by the difference.
    match(goal, seen) {
      const { recipe } = model(),
        patch = {}
      for (const key of ['bark', 'leaf', 'tips'])
        if (goal[key] && seen[key]) patch[key] = correct(recipe[key], goal[key], seen[key])
      const zones = Object.fromEntries(
        ['foot', 'patch']
          .filter((key) => goal[key] && seen.bark)
          .map((key) => [key, correct(recipe.bark, goal[key], seen.bark)]),
      )
      if (zones.foot || zones.patch) patch.barkColours = { ...recipe.barkColours, ...zones }
      if (Object.keys(patch).length) return edit(patch)
    },
    redraw() {
      viewDirty = true
      paint()
      invalidate()
    },
  })
  // Changes to the whole tree wait for each other.
  const edit = (patch) => {
    drop()
    if (blank || drag || busy()) return sync()
    return restyle(typeof patch === 'function' ? patch(model().recipe) : patch)
  }
  const look = lookPanel({
    limits: (key) => limits[key],
    edit,
    stroke(key, value) {
      if (!selected() || spray) {
        brush = { ...brush, [key]: value }
        return sync()
      }
      const { [key]: _, ...rest } = selected()
      change(value === undefined ? rest : { ...rest, [key]: value })
    },
  })
  const panel = branchPanel({
    tab(name) {
      if (spray && name !== 'leaves') sprayMode()
    },
    ground,
    done,
    mode,
    spray: sprayMode,
    can(value) {
      can = { ...can, ...value }
      sync()
    },
    unspray: () => save({ ...sketch, sprays: undefined }, id),
    stencil: growStencil,
    select,
    cut,
    undo() {
      if (blank) ground()
      else $('undo').click()
    },
    wood: toggleWood,
    preset(name) {
      brush = { ...presets[name], ...leafLook() }
      preset = name
      select(null)
    },
    set(key, value) {
      if (selected()) change({ ...selected(), [key]: value })
      else {
        brush = { ...brush, [key]: value }
        preset = null
        sync()
      }
    },
    vary() {
      if (selected()) change({ ...selected(), variation: (selected().variation + 1) % 1000001 })
    },
    crown() {
      if (id && selected()) {
        change({ ...selected(), shoots: selected().shoots || presets.leafy.shoots, foliage: 1 })
        if (wood) toggleWood()
      } else if (id === 0)
        change({
          ...sketch.trunk,
          ...(sketch.trunk.shoots ? { shoots: 0, foliage: 0 } : { shoots: 12, foliage: 1 }),
        })
    },
    points() {
      const stroke = selected()
      if (!stroke) return
      const { knots, ...plain } = stroke
      grip = null
      change(knots ? plain : { ...plain, knots: fitKnots(stroke.points) })
    },
    kind: (kind) => rework((knots, k) => setKind(knots, k, kind)),
    lock: () => rework((knots, k) => setLock(knots, k, !knots[k].lock)),
    addPoint: () => rework((knots, k) => insert(knots, Math.min(k, knots.length - 2), 0.5)),
    removePoint,
    whorl() {
      drop()
      if (!id || busy()) return
      copy('fan')
    },
    mirror() {
      drop()
      if (id && !busy()) copy('mirror')
    },
    unlink() {
      drop()
      if (id && !busy()) save(unlink(sketch, id), id)
    },
    host(name) {
      host = name
      sync()
    },
    symmetry(value) {
      drop()
      symmetry = { ...symmetry, ...value }
      for (const key of ['count', 'angle']) symmetry[key] = clamp(symmetry[key], ...spreadLimits[key])
      sync()
    },
    autoCrown() {
      autoCrown = !autoCrown
      sync()
    },
  })
  // Grows the crown inside a shape. While nothing else was edited, the sliders
  // regrow it. After that they only set up the next one.
  async function growStencil(value) {
    drop()
    if (blank || drag || busy()) return
    const { shape: name, seed, foliage } = value
    if (name) stencil = { ...stencil, ...crownDefaults[name], lean: 0 }
    const same = !!grown && grown === sketch
    stencil = { ...stencil, ...value }
    if (!name && !same && seed === undefined) return sync()
    if (!stencil.shape) return sync()
    // Only the leaves change, so every branch stays where it is.
    if (same && foliage !== undefined && !name) {
      const { own } = grown
      save(drawTree(sketch, [{ do: 'leaves', amount: foliage }]), id)
      grown = Object.defineProperty(sketch, 'own', { value: own, configurable: true })
      return sync()
    }
    try {
      const picture = stencil.shape === 'picture' ? await reference.outlines() : undefined
      if (!active || blank || drag || busy()) return
      const { width, from, lean, ...rest } = stencil
      // A trunk that came with the last crown moves with the outline.
      const trunk = same && grown.own ? 'new' : undefined
      const own = !!trunk || !sketch.trunk
      const next = branchSketch(
        fillCrown(sketch, {
          ...rest,
          ...(picture ? { picture } : { width, from, lean }),
          girth: girth(model().recipe),
          trunk,
        }),
      )
      save(next, null)
      if (sketch === next) {
        grown = next
        Object.defineProperty(grown, 'own', { value: own, configurable: true })
      }
    } catch (e) {
      notify(e.message)
    }
    sync()
  }
  const flow = (line, t) => along(line, Math.min(1, t + 0.02)).sub(along(line, Math.max(0, t - 0.02)))
  function copy(mode) {
    const { t, points } = selected()
    const copies = arrange(
      { ...symmetry, mode },
      flow(axes.handles.get(id).parent.line, t).toArray(),
      points.at(-1),
    )
    try {
      save(copyFork(sketch, id, copies), id)
    } catch (e) {
      notify(e.message)
    }
  }
  // Where the symmetry repeats a new stroke: one start and one turn for each copy.
  function repeats(hit, origin, path) {
    const { owner, path: limb } = hit.axis
    const family = owner ? linked(sketch, owner) : []
    if (family.length)
      return family.flatMap(({ id, apply }) => {
        const host = axes.limbs.find((a) => a.owner === id && a.path.join() === limb.join())
        return host ? [{ host, origin: along(host.line, hit.t), apply }] : []
      })
    const out = path.at(-1).clone().sub(origin)
    if (symmetry.mode === 'off' || out.lengthSq() < 1e-12) return []
    return arrange(symmetry, flow(hit.axis.line, hit.t).toArray(), out.toArray()).map((how) => ({
      host: hit.axis,
      origin,
      apply: (v) => place(how, v),
    }))
  }
  const repeated = (twins, origin, path) =>
    twins.map((twin) =>
      [
        twin.origin,
        ...path.map((p) => new V(...twin.apply(p.clone().sub(origin).toArray())).add(twin.origin)),
      ].map((p) => space.project(p)),
    )
  const right = () => new V(1, 0, 0).applyQuaternion(camera.quaternion).setY(0).normalize()
  const crown = (trunk = sketch.trunk) =>
    trunk?.shoots && crownOutline(trunk, axes.handles.get(0).line, right(), model().recipe.droop)
  function save(next, selection) {
    try {
      commit(next)
      sketch = next
      id = selection
      hover = null
      blank = false
      if (id == null) shape = false
      // The drawing is re-indexed when the geometry worker returns.
      panel.history(false)
      invalidate()
    } catch (error) {
      notify(error.message)
      sync()
    }
  }
  function change(value) {
    drop()
    if (!selected() || drag) return
    save(id === 0 ? { ...sketch, trunk: value } : replaceBranch(sketch, value), id)
  }
  function rework(edit) {
    drop()
    const stroke = selected()
    if (!stroke?.knots || drag || blank || busy()) return
    const { k } = gripped()
    grip = { id, k, t: k / (stroke.knots.length - 1) }
    const knots = edit(stroke.knots, k)
    if (knots !== stroke.knots) change({ ...stroke, knots, points: curvePoints(knots, pointLimit) })
  }
  function insert(knots, i, u) {
    if (knots.length >= knotLimit) {
      notify(`A branch can have up to ${knotLimit} points.`)
      return knots
    }
    grip = { id, k: i + 1, t: 0.5 }
    return addKnot(knots, i, u)
  }
  function removePoint() {
    rework((knots, k) => {
      if (!k || k === knots.length - 1) notify('The base and the tip cannot be removed.')
      else if (knots[k].lock) notify('Unlock this point first.')
      else return removeKnot(knots, k)
      return knots
    })
  }
  function cut() {
    drop()
    if (!id || busy() || blank) return
    const next = withoutBranch(sketch, id)
    save(next, null)
  }
  function sync() {
    if (!active) return
    panel.sync({
      blank,
      wood,
      shape,
      brush,
      preset,
      sketch,
      id,
      species: model().recipe.species,
      height,
      moving: reference.moving,
      point: selected()?.knots && gripped(),
      symmetry,
      host,
      autoCrown,
      links: id ? linked(sketch, id).length : 0,
      spray,
      can,
      stencil,
      pictures: reference.ready,
    })
    const own = !spray && selected()
    look({
      recipe: model().recipe,
      look: own || brush,
      name: own ? (id ? 'Branch ' + id : 'Trunk') : spray ? 'Spray brush' : 'Next stroke',
    })
    pieces.sync({ branch: id, room: cardRoom(model().recipe), stamp })
    if (stamp) $('pencilHint').textContent = 'Click wood to place · drag to aim · scroll to turn'
    if (drag?.grab)
      $('pencilHint').innerHTML =
        '<span id="pencilMove" translate="no"></span> <span id="pencilSocket"></span> <small>Enter or click to confirm · Esc to cancel</small>'
    if (drag?.move) readout()
    paint()
  }
  function toggleWood() {
    if (blank) return
    wood = !wood
    sync()
    invalidate()
  }
  function mode(on) {
    drop()
    reference.stop()
    if (blank || drag) return
    if (on && !sketch.trunk && !sketch.branches.length) return
    stamp = undefined
    shape = on
    spray = false
    hover = null
    if (shape && !selected()) id = sketch.branches.at(-1)?.id ?? 0
    sync()
  }
  function sprayMode() {
    drop()
    reference.stop()
    if (blank || drag) return
    spray = !spray
    shape = false
    stamp = undefined
    if (spray) panel.open('leaves')
    hover = null
    sync()
  }
  // The spray circle in pixels, for a tree seen from any distance.
  function circle() {
    const middle = new V(0, height / 2, 0)
    const edge = right()
      .multiplyScalar(can.size * height)
      .add(middle)
    return Math.max(8, space.project(middle).distanceTo(space.project(edge)))
  }
  function sprayAt(d, pt) {
    if (d.last && d.last.distanceTo(pt) < d.radius * 0.45) return
    d.last = pt
    if (can.kind === 'erase') {
      for (const row of d.old)
        if (row.ends.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) < d.radius)) d.gone.add(row.dab)
      return
    }
    for (let i = 0; i < can.amount; i++) {
      const angle = Math.random() * 2 * Math.PI,
        away = d.radius * Math.sqrt(Math.random())
      const spot = new V(pt.x + away * Math.cos(angle), pt.y + away * Math.sin(angle), 0)
      const hit = space.pick(axes.limbs, spot, d.radius * 0.6)
      if (!hit) continue
      const forward = flow(hit.axis.line, hit.t).normalize()
      const out = new V().randomDirection()
      out.addScaledVector(forward, -out.dot(forward)).normalize()
      // Shoots lean towards the place that was sprayed.
      const aim = space
        .unproject(spot, hit.base)
        .sub(hit.base)
        .divideScalar(height * can.size)
      const to = out
        .multiplyScalar(0.8)
        .addScaledVector(forward, 0.45)
        .add(aim.clampLength(0, 1))
        .add(new V(0, 0.22, 0))
        .setLength(can.length * (0.75 + 0.5 * Math.random()))
      const add = (axis, vector) => {
        if ((sketch.sprays?.length ?? 0) + d.dabs.length >= sprayLimit) return (d.full = true)
        const base = along(axis.line, hit.t)
        d.dabs.push({
          row: {
            parent: axis.owner,
            path: axis.path,
            t: round(hit.t),
            to: vector.map(round),
            ...(can.kind === 'twigs' && { bare: true }),
            ...leafLook(),
          },
          ends: [base, new V(...vector).multiplyScalar(height).add(base)].map((p) => space.project(p)),
        })
      }
      add(hit.axis, to.toArray())
      const path = [to.clone().multiplyScalar(height).add(hit.base)]
      for (const { host, apply } of repeats(hit, hit.base, path)) add(host, apply(to.toArray()))
    }
  }
  function sprayed() {
    const limbs = new Map(axes.limbs.map((a) => [a.owner + ':' + a.path.join(), a]))
    return (sketch.sprays ?? []).flatMap((dab) => {
      const host = limbs.get(dab.parent + ':' + dab.path.join())
      if (!host) return []
      const base = along(host.line, dab.t)
      return [
        {
          dab,
          ends: [base, new V(...dab.to).multiplyScalar(height).add(base)].map((p) => space.project(p)),
        },
      ]
    })
  }
  function select(key) {
    drop()
    if (blank || drag) return
    id = key
    panel.open('branches')
    mode(key != null)
  }
  function ground() {
    if (!active || busy()) return
    cancel()
    if (!blank) {
      beforeGround = {
        position: camera.position.clone(),
        target: controls.target.clone(),
        id,
        shape,
        wood,
        flat: lens.on,
      }
      blank = true
      stamp = undefined
      shape = spray = wood = false
      id = null
      reference.stop()
      if (!reference.match()) {
        // Open a clean drawing plane with room above the root and the controls.
        const distance =
          (height * 0.68) /
          (Math.tan(T.MathUtils.degToRad(camera.fov * 0.5)) * Math.min(camera.aspect, 1))
        controls.target.set(0, height * 0.47, 0)
        camera.position.set(0, height * 0.47 + distance * 0.12, distance)
        controls.update()
      }
      viewDirty = true
    } else restoreView()
    hover = null
    $('inspector').classList.remove('open')
    invalidate()
    sync()
  }
  function restoreView() {
    if (!blank) return
    blank = false
    lens.set(beforeGround.flat)
    camera.position.copy(beforeGround.position)
    controls.target.copy(beforeGround.target)
    ;({ id, shape, wood } = beforeGround)
    controls.update()
    viewDirty = true
  }
  function paint() {
    if (!active || !axes) return
    if (viewDirty) {
      lens.clip(height)
      space.update(axes.limbs)
      reference.draw()
      viewDirty = false
    }
    let ghost,
      twins = []
    if (drag?.kind === 'stamp') twins = drag.how ? outlined(drag.origin, drag.how) : []
    else if (drag && drag.kind !== 'spray') {
      const path = drag.edited
        ? drag.edited.points.map((q) => new V(...q).multiplyScalar(height).add(drag.origin))
        : expanded()
      ghost = [drag.origin, ...path].map((p) => space.project(p))
      if (drag.kind === 'add' && path.length)
        twins = repeated(repeats(drag.hit, drag.origin, path), drag.origin, path)
      else if (drag.kind === 'shape' && id)
        twins = repeated(
          linked(sketch, id).flatMap(({ id, apply }) =>
            axes.handles.has(id) ? [{ origin: axes.handles.get(id).line[0], apply }] : [],
          ),
          drag.origin,
          path,
        )
    }
    const pulling = !!drag?.edited
    let mark, guides, net, dust
    if (spray && cursor) {
      const { x, y } = point(canvas, cursor)
      dust = { x, y, r: drag?.radius ?? circle(), erase: can.kind === 'erase' }
      if (drag?.kind === 'spray') {
        dust.fresh = drag.dabs.map((d) => d.ends)
        dust.gone = drag.old.filter((d) => drag.gone.has(d.dab)).map((d) => d.ends)
      }
    }
    const stroke = drag ? drag.edited : shape && axes.handles.has(id) && selected()
    if (stroke?.knots)
      net = knotNet(
        stroke,
        drag ? drag.origin : axes.handles.get(id).line[0],
        drag?.hit.k == null ? gripped(stroke) : drag.hit,
      )
    if (net) mark = net.held
    if (drag?.grab) {
      if (!net) {
        const { t } = drag.hit
        mark = ghost[Math.round(t * drag.edited.points.length)]
        mark.inner = t > 0 && t < 1
      }
      if (drag.lock || drag.typed)
        guides = openAxes(drag.lock)
          .slice(0, drag.lock ? 2 : 1)
          .map((axis) => ({ axis, ends: space.guide(drag.hit.base, axis, height * 4) }))
          .filter((g) => g.ends)
    } else if (!net && shape && !drag && axes.handles.has(id) && selected()) {
      const t = grip?.id === id && !grip.t ? 0 : held()
      mark = along(axes.handles.get(id).screen, t)
      mark.inner = t > 0 && t < 1
    }
    const outline =
      shape && id === 0 && (!drag || drag.kind === 'crown') && crown(drag ? drag.edited : undefined)
    ink.paint({
      blank,
      origin: space.project(new V()),
      shape: shape || pulling,
      grip: mark,
      net,
      guides,
      axes,
      id,
      hover,
      ghost,
      twins,
      dust,
      crown: outline && {
        outline: outline.outline.map((p) => space.project(p)),
        grips: outline.grips.map((p) => space.project(p)),
      },
      brush: blank ? firstBrush() : brush,
      drawn: sketch.trunk,
    })
  }
  function refresh(tree) {
    const ok = allowed(tree)
    for (const key of ['drawBranches', 'drawWorkspace', 'editDrawing']) {
      if (!$(key)) continue
      $(key).disabled = !ok
      $(key).title = ok ? 'Draw branches (B)' : 'Choose an upright woody tree or shrub to draw branches'
    }
    if (!active) return
    if (!ok) {
      done()
      return
    }
    cancel()
    const bark = tree.children[0].geometry
    axes = scaffold(bark)
    height = bark.branchLayout.height
    sketch = tree.recipe.branchSketch ?? empty()
    blank = false
    if (!selected()) id = null
    if (!sketch.trunk && !sketch.branches.length) shape = false
    if (grown && JSON.stringify(grown) === JSON.stringify(sketch)) {
      const { own } = grown
      grown = Object.defineProperty(sketch, 'own', { value: own, configurable: true })
    }
    hover = null
    viewDirty = true
    ink.resize()
    reference.sync()
    reference.compare()
    sync()
  }
  async function start(fromGround = false) {
    if (active) {
      if (fromGround && !blank) ground()
      return
    }
    if (
      !(await ready()) ||
      document.body.inert ||
      !allowed(model()) ||
      document.body.classList.contains('forest')
    )
      return
    enter()
    active = true
    shape = spray = wood = blank = false
    id = null
    ink.show(true)
    panel.show(true)
    pieces.load()
    refresh(model())
    reference.show(true)
    if (fromGround) ground()
  }
  function done() {
    if (!active) return
    cancel()
    restoreView()
    lens.set(false)
    reference.show(false)
    active = blank = shape = spray = wood = false
    stamp = undefined
    axes = hover = null
    sketch = empty()
    canvas.classList.remove('pencilOrbit', 'pencilShape')
    ink.show(false)
    panel.show(false)
    exit()
  }
  $('drawBranches').onclick = $('drawWorkspace').onclick = () => start()
  $('undo').addEventListener(
    'click',
    (e) => {
      if (!active || (!blank && !drag)) return
      e.stopImmediatePropagation()
      if (drag) cancel()
      else ground()
    },
    true,
  )
  // A clean slate is a pending replacement. Never export the hidden tree
  // by accident. Leaving the blank plane restores the previous model.
  for (const key of ['export', 'save'])
    $(key).addEventListener(
      'click',
      () => {
        if (blank) ground()
      },
      true,
    )
  controls.addEventListener('change', () => {
    if (!active) return
    // The start of the move was measured in the old view.
    drop()
    hover = null
    viewDirty = true
    if (!projected) {
      projected = true
      requestAnimationFrame(() => {
        projected = false
        if (viewDirty) paint()
      })
    }
  })
  new ResizeObserver(() => {
    if (active) {
      ink.resize()
      viewDirty = true
      paint()
    }
  }).observe(canvas)

  function pick(pt, touch) {
    if (viewDirty) paint()
    // At a joint two paths overlap. Give the selected base grip priority.
    if (shape && id === 0)
      for (const base of crown()?.grips ?? []) {
        const { x, y } = space.project(base)
        if (Math.hypot(x - pt.x, y - pt.y) < (touch ? 22 : 12))
          return { axis: axes.handles.get(0), base, x, y, t: 1, crown: true }
      }
    if (shape && id != null && axes.handles.has(id)) {
      const axis = axes.handles.get(id),
        stroke = selected()
      if (stroke?.knots) {
        const { dots, hands } = knotNet(stroke, axis.line[0], gripped())
        const last = dots.length - 1
        const spots = [...hands.map((h) => [h, gripped().k]), ...dots.map((dot, k) => [dot, k])]
        let hit,
          reach = touch ? 20 : 10
        for (const [{ x, y, base, side }, k] of spots) {
          const distance = Math.hypot(x - pt.x, y - pt.y)
          if (distance >= reach) continue
          reach = distance
          hit = { axis, base, x, y, t: k / last, k, side, graft: !!id && !k && !side }
        }
        if (hit) return hit
      } else
        for (const t of id ? [0, 1, 0.5] : [1, 0.5]) {
          const { x, y } = along(axis.screen, t)
          if (Math.hypot(x - pt.x, y - pt.y) < (touch ? 20 : 10))
            return { axis, base: along(axis.line, t), x, y, t, graft: t === 0 }
        }
    }
    const candidates = shape
      ? [...axes.handles.values()].filter((a) => a.owner || sketch.trunk)
      : axes.limbs
    const reach = touch ? 24 : shape ? 15 : 12
    const trunk = !shape && host === 'trunk' && axes.handles.get(0)
    const hit = (trunk && space.pick([trunk], pt, reach)) || space.pick(candidates, pt, reach, shape)
    const knots = shape && hit && strokeOf(hit.axis.owner)?.knots
    if (knots) {
      const { i, u } = closest(
        knots,
        hit.base.clone().sub(hit.axis.line[0]).divideScalar(height).toArray(),
      )
      Object.assign(hit, { i, u })
    }
    return hit
  }
  // Starts a pull. The mouse and the G key share everything from here on.
  function take(kind, hit, rest) {
    controls.enabled = false
    drag = {
      kind,
      hit,
      samples: [],
      depth: 0,
      travel: 0,
      edited: ['shape', 'graft', 'crown'].includes(kind) ? selected() : null,
      ...rest,
    }
    if (kind === 'graft') {
      // Exclude the moving subtree to prevent attaching it to itself.
      const remaining = withoutBranch(sketch, id)
      const allowed = new Set([0, ...remaining.branches.map((b) => b.id)])
      drag.hosts = axes.limbs.filter((axis) => allowed.has(axis.owner))
      drag.family = sketch.branches.filter((b) => !allowed.has(b.id))
      drag.remaining = remaining.branches
    }
    hover = null
    sync()
  }
  function grab() {
    if (blank || spray || busy()) return
    if (!sketch.trunk && !sketch.branches.length) return notify('Draw a trunk or a branch first.')
    reference.stop()
    const before = id
    if (!selected()) id = sketch.branches.at(-1)?.id ?? 0
    const axis = axes.handles.get(id)
    if (!axis) {
      id = before
      return
    }
    if (viewDirty) paint()
    const stroke = selected(),
      origin = axis.line[0]
    let part = {}
    if (stroke.knots) {
      part = shape ? gripped() : { k: stroke.knots.length - 1 }
      const { k, side } = part
      const foot = !id && !k && !side
      if (stroke.knots[k].lock || foot) {
        id = before
        return notify(foot ? 'The trunk stays on the ground.' : 'Unlock this point to move it.')
      }
    }
    const graft =
        shape && !!id && (stroke.knots ? !part.k && !part.side : grip?.id === id && grip.t === 0),
      t = graft ? 0 : stroke.knots ? 1 : shape ? held() : 1
    const base = origin.clone()
    if (stroke.knots) base.copy(knotNet(stroke, origin, part).held.base)
    else if (!graft)
      base.addScaledVector(new V(...stroke.points[Math.round(t * stroke.points.length) - 1]), height)
    take(
      graft ? 'graft' : 'shape',
      { axis, base, t, graft, ...part },
      { grab: true, before, origin, lock: null, typed: '' },
    )
    canvas.classList.remove('pencilOrbit')
    canvas.classList.add('pencilShape')
    update(cursor && point(canvas, cursor))
  }
  // Gives up a grab before another tool changes the drawing.
  function drop() {
    if (drag?.grab) cancel()
  }
  function confirmGrab() {
    const d = drag
    release()
    finish(d, d.move.lengthSq() > 0)
  }
  function grabKey(e) {
    const key = e.key.toLowerCase(),
      axis = axisNames.indexOf(key.toUpperCase())
    if (key === 'enter') confirmGrab()
    else if (key === 'escape') cancel()
    else if (key.length > 1 && !['backspace', 'delete'].includes(key)) return false
    else {
      if (axis < 0) drag.typed = typeDistance(drag.typed, e.key)
      else if (!e.repeat) drag.lock = toggleLock(drag.lock, axis, e.shiftKey)
      update(drag.current)
    }
    return true
  }
  function readout() {
    const { move, lock, typed, kind, socket } = drag
    const open = openAxes(lock)
    $('pencilMove').innerHTML =
      open
        .map((axis, i) => {
          const value = typed && !i ? typed + '<i></i>' : (move.getComponent(axis) || 0).toFixed(2)
          return `<b data-axis="${axis}">${axisNames[axis]}</b> ${value.replace(/^-(?=0\.00$)/, '')}`
        })
        .join(' ') + ' m'
    $('pencilSocket').textContent =
      kind !== 'graft'
        ? ''
        : !socket
          ? 'Move over wood to attach'
          : socket.axis.owner
            ? 'Branch ' + socket.axis.owner
            : 'Trunk'
  }
  function down(e) {
    if (drag?.grab) {
      e.stopImmediatePropagation()
      e.preventDefault()
      if (e.button === 0) confirmGrab()
      else if (e.button === 2) cancel()
      return
    }
    if (!active || e.button !== 0 || drag || !e.isPrimary) return
    if (busy()) {
      e.stopImmediatePropagation()
      return
    }
    const pt = point(canvas, e)
    if (spray) {
      cursor = { clientX: e.clientX, clientY: e.clientY }
      if (viewDirty) paint()
      const radius = circle()
      // Outside the tree a drag still turns the view.
      if (!space.pick(axes.limbs, pt, radius)) return
      e.stopImmediatePropagation()
      e.preventDefault()
      canvas.setPointerCapture(e.pointerId)
      controls.enabled = false
      drag = {
        kind: 'spray',
        pointer: e.pointerId,
        pt,
        radius,
        dabs: [],
        gone: new Set(),
        old: sprayed(),
        depth: 0,
      }
      return update(pt)
    }
    const hit = blank ? null : pick(pt, e.pointerType === 'touch')
    if (!blank && !hit) return // Empty space remains available for OrbitControls.
    e.stopImmediatePropagation()
    e.preventDefault()
    if (!blank && !shape && !stamp && sketch.branches.length >= branchLimit) {
      notify('This tree already has ' + branchLimit + ' drawn branches. Cut one to add another.')
      return
    }
    if (blank) {
      // Translate the camera and orbit target together so the first click
      // places the ground origin under the pointer. The mesh stays at (0,0,0).
      const shift = space.unproject(pt, new V())
      camera.position.sub(shift)
      controls.target.sub(shift)
      controls.update()
      camera.updateMatrixWorld()
      reference.shift(shift)
      viewDirty = true
      invalidate()
    }
    canvas.setPointerCapture(e.pointerId)
    const base = hit?.base ?? new V()
    if (shape) {
      // Pressing the curve between two points keeps the held one.
      if (!hit.crown && (hit.i == null || id !== hit.axis.owner))
        grip = { id: hit.axis.owner, t: hit.t, k: hit.k, side: hit.side }
      id = hit.axis.owner
      if (hit.graft && selected().knots?.[0].lock) hit.graft = false
    }
    take(
      stamp
        ? 'stamp'
        : blank
          ? 'trunk'
          : hit.crown
            ? 'crown'
            : hit.graft
              ? 'graft'
              : shape
                ? 'shape'
                : 'add',
      hit,
      {
        pointer: e.pointerId,
        pt,
        start: space.unproject(pt, base),
        origin: shape ? hit.axis.line[0] : base,
      },
    )
    if (hit?.graft) $('pencilHint').textContent = 'Drop the white handle on another stem'
  }
  function expanded() {
    return drag.samples.map((p, i) =>
      p
        .clone()
        .addScaledVector(
          camera.getWorldDirection(new V()),
          drag.depth * height * ((i + 1) / drag.samples.length) ** 1.6,
        ),
    )
  }
  // How far the held point has moved, in world units.
  function pulled(d, pt) {
    if (d.typed) return typedMove(d.typed, d.lock)
    const view = camera.getWorldDirection(new V())
    const depth = hold(view.multiplyScalar(d.depth * height), d.lock)
    if (!pt) return depth
    const { base } = d.hit
    const free = space.unproject(pt, base).sub(d.start)
    if (!d.lock) return free.add(depth)
    const rise = free.dot(new V(0, 1, 0).applyQuaternion(camera.quaternion))
    return slide(space.aim(d.pt).clone(), space.aim(pt), { anchor: base, free, rise, lock: d.lock }).add(
      depth,
    )
  }
  function update(pt) {
    const d = drag
    d.current = pt
    if (d.kind === 'spray') {
      sprayAt(d, pt)
      paint()
      return
    }
    if (d.grab) {
      // Without a mouse so far, its first position is where the move starts.
      if (pt && !d.pt) {
        d.pt = pt
        d.start = space.unproject(pt, d.hit.base)
      }
      d.move = pulled(d, pt)
      if (d.kind === 'graft') {
        const goal = d.hit.base.clone().add(d.move)
        d.socket =
          d.lock || d.typed
            ? space.nearest(d.hosts, goal, d.hit.axis.parent)
            : space.pick(d.hosts, space.project(goal), 19)
        d.origin = d.socket?.base ?? goal
      } else d.edited = reshape(d, d.move.clone().divideScalar(height))
      readout()
      paint()
      return
    }
    d.travel = Math.max(d.travel, pt.distanceTo(d.pt))
    if (d.kind === 'graft') {
      const socket = space.pick(d.hosts, pt, 19)
      d.socket = socket
      d.origin = socket?.base ?? space.unproject(pt, d.hit.base)
      $('pencilHint').textContent = socket
        ? 'Release to attach · ' + (socket.axis.owner ? 'Branch ' + socket.axis.owner : 'Trunk')
        : 'Move over wood to attach'
      paint()
      return
    }
    if (d.kind === 'crown') {
      const goal = d.hit.base.clone().add(space.unproject(pt, d.hit.base)).sub(d.start)
      d.edited = pullCrown(selected(), d.hit.axis.line, right(), model().recipe.droop, goal)
      paint()
      return
    }
    if (d.kind === 'shape') {
      d.edited = reshape(d, pulled(d, pt).divideScalar(height))
      paint()
      return
    }
    if (d.kind === 'stamp') {
      const aim =
        d.travel < 6 ? sprout(d).at(-1).sub(d.origin) : space.unproject(pt, d.origin).sub(d.origin)
      d.how = pose(aim.divideScalar(height), d.turned)
      paint()
      return
    }
    const world = space.unproject(pt, d.hit?.base ?? d.origin)
    if (!d.samples.length || d.samples.at(-1).distanceTo(world) > height * 0.002) {
      if (d.kind === 'trunk') world.y = Math.max(height * 0.001, world.y)
      d.samples.push(world)
      if (d.samples.length > 512) d.samples = d.samples.filter((_, i) => i % 2 === 0)
    }
    paint()
  }
  function move(e) {
    if (!active || !e.isPrimary) return
    const pt = point(canvas, e)
    if (drag && e.pointerId === drag.pointer) {
      e.stopImmediatePropagation()
      update(pt)
    } else if (!drag && !blank && !e.buttons && !busy()) {
      hover = spray ? null : pick(pt, e.pointerType === 'touch')
      if (hover && !shape) {
        const origin = hover.base
        const path = sprout({ pt, origin, hit: hover, depth: 0 })
        if (stamp) {
          const tip = path.at(-1).sub(origin).divideScalar(height)
          ;[hover.preview, ...hover.twins] = outlined(origin, pose(tip))
        } else {
          hover.preview = [origin, ...path].map((p) => space.project(p))
          hover.twins = repeated(repeats(hover, origin, path), origin, path)
        }
      }
      canvas.classList.toggle('pencilOrbit', !hover && !spray)
      canvas.classList.toggle('pencilShape', !!hover && shape)
      paint()
    }
  }
  function release() {
    const { pointer } = drag
    drag = null
    if (pointer !== undefined && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer)
    controls.enabled = true
  }
  function cancel() {
    if (!drag) return
    if (drag.grab) id = drag.before
    release()
    sync()
  }
  function sprout(d) {
    // The mouse side of the stem chooses the side of the new shoot. Keep a
    // small depth component so repeated clicks also have a useful side view.
    const side =
      Math.abs(d.pt.x - d.hit.x) > 1
        ? Math.sign(d.pt.x - d.hit.x)
        : Math.sign(d.hit.x - space.project(new V()).x) || 1
    const scale = (d.hit.axis.grid === 0 ? 0.27 : 0.16) * height
    const right = new V(1, 0, 0).applyQuaternion(camera.quaternion)
    const depth = camera.getWorldDirection(new V())
    const phase = nextId(sketch) * 2.39996
    return [0.18, 0.4, 0.66, 0.85, 1].map((t) =>
      d.origin
        .clone()
        .addScaledVector(right, side * scale * t * (1 + 0.07 * Math.cos(t * 5 + phase)))
        .addScaledVector(depth, scale * t * 0.52 * Math.sin(phase) + height * d.depth * t * t)
        .add(new V(0, scale * t * (0.32 + 0.57 * t + 0.18 * Math.cos(phase)), 0)),
    )
  }
  // Stores a pulled point or a moved fork as a single edit.
  function finish(d, moved) {
    if (['shape', 'crown'].includes(d.kind) && moved && d.edited !== selected()) change(d.edited)
    else if (d.kind === 'graft' && moved && d.socket) {
      const { axis, t } = d.socket
      const [stem, ...descendants] = d.family
      const branch = { ...stem, parent: axis.owner, path: axis.path, t: round(t) }
      save({ ...sketch, branches: [...d.remaining, branch, ...descendants] }, id)
    } else sync()
  }
  function up(e) {
    if (!drag || e.pointerId !== drag.pointer) return
    e.stopImmediatePropagation()
    update(point(canvas, e))
    const d = drag
    if (d.kind === 'spray') {
      release()
      if (d.full) notify(`A tree can hold up to ${sprayLimit} sprayed shoots.`)
      const sprays = [
        ...(sketch.sprays ?? []).filter((dab) => !d.gone.has(dab)),
        ...d.dabs.map(({ row }) => row),
      ]
      if (d.dabs.length || d.gone.size)
        save({ ...sketch, sprays: sprays.length ? sprays : undefined }, id)
      else sync()
      return
    }
    if (d.kind === 'stamp') {
      release()
      return stampOn(d.hit, d.origin, d.how)
    }
    const path = d.kind === 'add' && d.travel < 6 ? sprout(d) : expanded()
    release()
    if (d.kind === 'graft' || d.kind === 'crown') return finish(d, d.travel > 3)
    if (d.kind === 'shape') {
      const moved = d.travel > 2 || !!d.depth
      const stroke = selected(),
        { i, u } = d.hit
      if (moved && stroke.knots && pinned(d.hit, stroke))
        notify(!id && d.hit.k === 0 ? 'The trunk stays on the ground.' : 'Unlock this point to move it.')
      // Two quick presses on the same place of the curve add a point there.
      const twice =
        !moved &&
        i != null &&
        pressed?.id === id &&
        e.timeStamp - pressed.time < 400 &&
        pressed.pt.distanceTo(d.pt) < 8
      pressed = moved || twice ? null : { id, pt: d.pt, time: e.timeStamp }
      if (twice) return rework((knots) => insert(knots, i, u))
      return finish(d, moved)
    }
    const points = simplify([d.origin, ...path], height)
    if (d.kind === 'trunk') {
      if (d.travel < 5 || !points.some((v) => v[1] > 0.025) || points[0][1] <= 0) {
        notify('Drag upwards to draw the trunk.')
        sync()
        return
      }
      save({ trunk: { ...firstBrush(), points }, branches: [] }, 0)
      return
    }
    const { axis, t } = d.hit
    const branch = {
      id: nextId(sketch),
      parent: axis.owner,
      path: axis.path,
      t: round(t),
      points,
      ...brush,
    }
    const copies = arrange(symmetry, flow(axis.line, t).toArray(), points.at(-1))
    try {
      save(addBranch(sketch, branch, copies), branch.id)
    } catch (e) {
      notify(e.message)
      sync()
    }
  }
  // Follow the mouse everywhere, so a grab starts from where it is.
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!e.isPrimary) return
      cursor = { clientX: e.clientX, clientY: e.clientY }
      if (drag?.grab) update(point(canvas, cursor))
    },
    true,
  )
  canvas.addEventListener('pointerdown', down, true)
  canvas.addEventListener('pointermove', move, true)
  canvas.addEventListener('pointerup', up, true)
  for (const event of ['pointercancel', 'lostpointercapture'])
    canvas.addEventListener(
      event,
      (e) => {
        if (e.pointerId === drag?.pointer) cancel()
      },
      true,
    )
  canvas.addEventListener('pointerleave', () => {
    if (!drag && hover) {
      hover = null
      paint()
    }
  })
  window.addEventListener('blur', cancel)
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!drag) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (['graft', 'crown', 'spray'].includes(drag.kind)) return
      if (drag.kind === 'stamp') {
        drag.turned = (drag.turned ?? 0) + Math.sign(e.deltaY) * 10
        return update(drag.current ?? drag.pt)
      }
      drag.depth = clamp(drag.depth + Math.sign(e.deltaY) * 0.035, -1.2, 1.2)
      update(drag.current ?? drag.pt)
      if (drag.grab) return
      $('pencilHint').textContent =
        'Depth ' + (drag.depth > 0 ? '+' : '') + (drag.depth * height).toFixed(2) + ' m'
    },
    { capture: true, passive: false },
  )
  document.addEventListener(
    'keydown',
    (e) => {
      if (
        e.altKey ||
        !$('exportMenu').hidden ||
        document.querySelector('dialog[open]') ||
        document.body.inert
      )
        return
      const key = e.key.toLowerCase()
      if (e.target.matches('input:not([type="range"]),select,textarea,[contenteditable]')) return
      // A grab owns the plain keys. X locks an axis then and leaves the leaves alone.
      if (drag?.grab && !e.metaKey && !e.ctrlKey) {
        if (!grabKey(e)) return
        e.stopImmediatePropagation()
        e.preventDefault()
        return
      }
      if (e.repeat) return
      if (e.metaKey || e.ctrlKey) {
        if (!active || key !== 'z') return
        if (drag) cancel()
        else if (blank) ground()
        else $(e.shiftKey ? 'redo' : 'undo').click()
      } else if (active && blank && key === 'f') {
        return e.stopImmediatePropagation()
      } else if (key === 'b') {
        if (active) mode(false)
        else start()
      } else if (!active) return
      else if (key === 'escape') {
        if (drag) cancel()
        else if (stamp) pickPiece(null)
        else if (reference.moving) reference.stop()
        else if (blank) ground()
        else done()
      } else if (drag) return
      else if (key === 'v') mode(true)
      else if (key === 's') sprayMode()
      else if (key === 'g') grab()
      else if (key === 'x') toggleWood()
      else if (key === 'p' && shape) panel.act('points')
      else if (key === 'l' && shape) panel.act('lock')
      else if (key === 'delete') {
        // With a point held, Delete is about that point and never the branch.
        if (shape && selected()?.knots && grip?.id === id && grip.k != null) removePoint()
        else cut()
      } else return
      e.stopImmediatePropagation()
      e.preventDefault()
    },
    true,
  )
  return {
    get active() {
      return active
    },
    get blank() {
      return blank
    },
    get wood() {
      return wood
    },
    get reference() {
      return reference.value
    },
    allowed,
    girth,
    // The picture of a branch with its place among the cards of the tree.
    card(branch, view) {
      const axis = axes?.handles.get(branch)
      if (!active || !branch || !axis) throw Error(`No branch ${branch}`)
      const { recipe } = model()
      const lens = view ? new T.PerspectiveCamera() : camera
      if (view) {
        const [x, y, z] = { front: [0, 0, 1], side: [1, 0, 0], top: [0, 1, 0.001] }[view]
        lens.position.set(x, y, z)
        lens.lookAt(0, 0, 0)
      }
      const size = clamp(recipe.resolution / 2 || 512, 256, 512)
      const pictures = bakeBranch(renderer, lens, model(), axes.limbs, family(branch), axis, size)
      const entry = pieceEntry('card', recipe.species, recipe.species, pictures, {
        size: pictures.span / height,
        turn: pictures.turn,
      })
      invalidate()
      return { ...cardSlot(recipe, entry), size: entry.size, turn: entry.turn }
    },
    layers: (value) => reference.layers(value),
    recolour: () => reference.recolour(),
    outlines: () => reference.outlines(),
    scores: () => reference.scores(),
    colours: () => reference.colours(),
    setPictures: (files) => reference.set(files),
    set reference(value) {
      reference.value = value
    },
    start,
    done,
    refresh,
    history: () => panel.history(blank),
  }
}
