import { cardTargets, textureSettings } from '../../src/texture-images.js'
import { pieceFrame, placePiece } from '../../src/branch-pieces.js'
import { branchCardTiles, placedCardTiles } from '../../src/plants/gum-spray.js'
import { bareShoots } from '../../src/plants/catalog.js'
import { organShape } from '../../src/designer.js'
import { foliageProfile } from '../../src/foliage.js'
import { forgetPiece, rememberPiece, savedPieces } from '../scene-recovery.js'
import { svg } from '../icons.js'

const $ = (id) => document.getElementById(id)
export const freshPick = () => ({ size: 1, turn: 0, flip: false, vary: true })

function canvasOf(image, size = image.width) {
  const whole = document.createElement('canvas')
  whole.width = whole.height = image.width
  whole.getContext('2d').putImageData(image, 0, 0)
  if (size === image.width) return whole
  const small = document.createElement('canvas')
  small.width = small.height = size
  const ctx = small.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(whole, 0, 0, size, size)
  return small
}
function base64({ data }) {
  let text = ''
  for (let i = 0; i < data.length; i += 8192) text += String.fromCharCode(...data.subarray(i, i + 8192))
  return btoa(text)
}
export function pieceEntry(kind, name, species, pictures, rest) {
  return {
    id: Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    kind,
    name,
    species,
    thumb: canvasOf(pictures.albedo, 144).toDataURL('image/png'),
    ...(kind === 'card' && {
      maps: Object.fromEntries(
        ['albedo', 'normal'].map((key) => [
          key,
          { size: pictures[key].width, data: base64(pictures[key]) },
        ]),
      ),
    }),
    ...rest,
  }
}

// How many different cards one tree can hold. Fruit and flowers need their own room.
export function cardRoom(recipe) {
  if (!Object.hasOwn(recipe, 'cardSplits') || bareShoots(recipe)) return 0
  const organ = organShape(recipe)
  return Math.min(
    branchCardTiles(recipe, organ).length,
    placedCardTiles(recipe, foliageProfile(recipe), organ).length,
  )
}
// Gives the picture of a card a place in the tree and returns what changes.
export function cardSlot(recipe, { maps }) {
  const room = cardRoom(recipe)
  if (!room) throw Error('This species cannot hold branch cards.')
  const images = recipe.images ?? {}
  const used = new Set((recipe.branchSketch?.sprays ?? []).map((row) => row.card))
  const slots = cardTargets.slice(0, room)
  let slot = slots.findIndex((key) => images[key]?.albedo?.data === maps.albedo.data)
  const same = slot >= 0
  if (!same) slot = slots.findIndex((key, i) => !images[key] && !used.has(i + 1))
  if (slot < 0) slot = slots.findIndex((_, i) => !used.has(i + 1))
  if (slot < 0)
    throw Error(`This tree already holds ${room} different cards. Erase the ones of one kind first.`)
  return {
    card: slot + 1,
    patch: {
      ...(!same && { images: textureSettings({ ...images, [slots[slot]]: maps }) }),
      ...(recipe.branchCards === 'off' && { branchCards: 'placed' }),
    },
  }
}

const walk = (path, t) => {
  const steps = path.slice(1).map((p, i) => Math.hypot(...p.map((v, k) => v - path[i][k])))
  let left = t * steps.reduce((a, b) => a + b, 0)
  for (let i = 0; i < steps.length; i++) {
    if (left <= steps[i] || i === steps.length - 1) {
      const u = steps[i] ? Math.min(1, left / steps[i]) : 0
      return path[i].map((v, k) => v + (path[i + 1][k] - v) * u)
    }
    left -= steps[i]
  }
}
// The strokes of a piece as lines from its foot, in shares of the height.
export function pieceLines(entry, { to, turn, size, flip }) {
  if (entry.kind === 'card') {
    const s = entry.size * size,
      [along, across] = pieceFrame(to, turn)
    const spot = (x, y) => along.map((v, k) => s * (v * y + across[k] * x))
    return [
      [spot(-0.5, 0), spot(-0.5, 1), spot(0.5, 1), spot(0.5, 0), spot(-0.5, 0)],
      [[0, 0, 0], spot(0, 0.82)],
      ...[-1, 1].flatMap((x) => [0.3, 0.55].map((y) => [spot(0, y - 0.12), spot(x * 0.3, y + 0.14)])),
    ]
  }
  const { branches } = placePiece(
    { branches: [] },
    { ...entry.piece, sprays: [] },
    { t: 0 },
    { to, turn, size, flip },
  )
  const lines = new Map()
  for (const b of branches) {
    const foot = b.parent ? walk(lines.get(b.parent), b.t) : [0, 0, 0]
    lines.set(b.id, [foot, ...b.points.map((p) => p.map((v, k) => v + foot[k]))])
  }
  return [...lines.values()]
}

// The Pieces tab: a shelf of saved branches and cards.
export function piecesPanel(actions) {
  let entries = [],
    armed
  const list = $('pieceList')
  const run = (job) => job.catch((e) => actions.notify(e.message))
  async function load() {
    entries = (await savedPieces()).sort((a, b) => (a.id < b.id ? 1 : -1))
    actions.changed()
  }
  $('pieceSave').onclick = () => actions.save('branch')
  $('pieceCard').onclick = () => actions.save('card')
  $('pieceClose').onclick = actions.closeUp
  $('pieceEverywhere').onclick = actions.everywhere
  list.onclick = (e) => {
    const tile = e.target.closest('[data-piece]')
    if (tile) actions.pick(entries.find((p) => p.id === tile.dataset.piece))
  }
  $('pieceName').onchange = () => {
    const entry = actions.picked()
    const name = $('pieceName').value.trim().slice(0, 40)
    if (!entry || !name) return actions.changed()
    entry.name = name
    run(rememberPiece(entry))
    actions.changed()
  }
  $('pieceDelete').onclick = () => {
    const entry = actions.picked()
    if (armed !== entry) {
      armed = entry
      return actions.changed()
    }
    armed = null
    entries = entries.filter((p) => p !== entry)
    run(forgetPiece(entry.id))
    actions.pick(null)
  }
  const sliders = [
    ['size', (v) => Math.round(v * 100) + '%'],
    ['turn', (v) => Math.round(v) + '°'],
  ].map(([key, text]) => {
    const input = $('piece-' + key)
    const show = () => {
      input.style.setProperty('--pct', (100 * (input.value - input.min)) / (input.max - input.min) + '%')
      input.nextElementSibling.textContent = text(+input.value)
    }
    input.oninput = () => {
      show()
      actions.set({ [key]: +input.value })
    }
    return (values) => {
      if (+input.value !== values[key]) input.value = values[key]
      show()
    }
  })
  for (const key of ['flip', 'vary'])
    $('piece-' + key).onclick = () =>
      actions.set({ [key]: $('piece-' + key).getAttribute('aria-pressed') !== 'true' })
  return {
    load: () => run(load()),
    add(entry) {
      entries.unshift(entry)
      run(rememberPiece(entry))
    },
    count: () => entries.length,
    sync({ branch, room, stamp }) {
      $('pieceFrom').textContent = branch ? 'Branch ' + branch : 'No branch selected'
      $('pieceHelp').hidden = !!branch
      for (const id of ['pieceSave', 'pieceCard', 'pieceClose']) $(id).disabled = !branch
      if (!room) $('pieceCard').disabled = true
      $('pieceEmpty').hidden = !!entries.length
      if (armed !== stamp?.entry) armed = null
      list.replaceChildren(
        ...entries.map((entry) => {
          const tile = document.createElement('button')
          tile.dataset.piece = entry.id
          tile.setAttribute('aria-pressed', stamp?.entry === entry)
          tile.title = entry.name
          const image = new Image()
          image.src = entry.thumb
          image.alt = ''
          const name = document.createElement('span')
          name.translate = false
          name.textContent = entry.name
          const kind = document.createElement('small')
          kind.innerHTML = svg(entry.kind === 'card' ? 'Layers2' : 'GitBranch')
          tile.append(image, name, kind)
          return tile
        }),
      )
      $('piecePlace').hidden = !stamp
      if (!stamp) return
      $('pieceName').value = stamp.entry.name
      for (const show of sliders) show(stamp)
      for (const key of ['flip', 'vary']) $('piece-' + key).setAttribute('aria-pressed', stamp[key])
      $('pieceEverywhere').hidden = stamp.entry.kind !== 'card' || !room
      $('pieceDelete').textContent = armed ? 'Delete for good' : 'Delete'
    },
  }
}
