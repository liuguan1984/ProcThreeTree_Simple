import { svg } from '../icons.js'
import './style.css'
export const $ = (id) => document.getElementById(id)
export const presets = {
  leafy: { width: 1, taper: 0.06, shoots: 9, reach: 1, foliage: 1 },
  twig: { width: 0.55, taper: 0.05, shoots: 2, reach: 0.65, foliage: 0.72 },
  bare: { width: 1.2, taper: 0.11, shoots: 0, reach: 1, foliage: 0 },
}
// Outlines on a 24 by 24 grid, one for each crown shape.
const outlines = {
  round: ['Round', 'M12 22v-6M12 3a6.6 6.6 0 1 1 0 13.2A6.6 6.6 0 0 1 12 3z'],
  spreading: [
    'Spreading',
    'M12 22v-7M2 12.5C2 7.5 6.5 4 12 4s10 3.5 10 8.500c0 2-4 2.5-10 2.500S2 14.5 2 12.500z',
  ],
  column: ['Column', 'M12 22v-3M12 2c2.2 0 3 4 3 8.500S14.2 19 12 19s-3-4-3-8.500S9.8 2 12 2z'],
  cone: ['Cone', 'M12 22v-3M12 2l6.5 17h-13z'],
  umbrella: ['Umbrella', 'M12 22V9M2 9c0-3 4.5-5 10-5s10 2 10 5z'],
  vase: ['Vase', 'M12 22v-4M10.5 18 4 6c2-2.5 14-2.5 16 0l-6.5 12z'],
  weeping: ['Weeping', 'M12 22V4M4 18V11a8 8 0 0 1 16 0v7M8 16v-6a4 5 0 0 1 8 0v6'],
  layers: ['Tiers', 'M12 22V5M8 5h8M3 10h7M14 13h7M4 17h6'],
  picture: ['Picture', 'm4 4h16v16H4zM12 17v-3M12 7a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z'],
}
const share = (v) => Math.round(v * 100) + '%'
const sliders = {
  can: [
    ['size', 'Brush size', 0.02, 0.25, 0.01, share],
    ['length', 'Shoot length', 0.02, 0.15, 0.005, (v) => (v * 100).toFixed(1) + '%'],
    ['amount', 'Amount', 1, 8, 1, String],
  ],
  stencil: [
    ['width', 'Width', 0.1, 1.6, 0.02, share],
    ['depth', 'Depth', 0.2, 2, 0.05, share],
    ['from', 'Crown start', 0.05, 0.85, 0.01, share],
    ['lean', 'Lean', -0.8, 0.8, 0.02, share],
    ['layers', 'Tiers', 2, 12, 1, String],
    ['branches', 'Branches', 8, 192, 1, String],
    ['hang', 'Hang', 0, 1, 0.05, share],
  ],
}
function sliderGroup(group, box, set) {
  const shows = sliders[group].map(([key, title, min, max, step, text]) => {
    const label = document.createElement('label'),
      input = document.createElement('input'),
      output = document.createElement('output')
    label.textContent = title
    Object.assign(input, { type: 'range', min, max, step, id: group + '-' + key })
    input.setAttribute('aria-label', title)
    const show = () => {
      input.style.setProperty('--pct', (100 * (input.value - min)) / (max - min) + '%')
      output.textContent = text(+input.value)
    }
    input.oninput = show
    input.onchange = () => set({ [key]: +input.value })
    label.append(input, output)
    box.append(label)
    return (values) => {
      input.value = values[key]
      show()
    }
  })
  return (values) => shows.forEach((show) => show(values))
}
const fields = [
  ['width', 'Thickness', 0.2, 3, 0.05],
  ['taper', 'Tip width', 0.01, 0.8, 0.01],
  ['shoots', 'Side shoots', 0, 16, 1],
  ['reach', 'Shoot length', 0.2, 2, 0.05],
  ['hang', 'Hang', 0, 0.6, 0.01],
  ['foliage', 'Foliage', 0, 2, 0.05],
]
function range([key, title, min, max, step], actions) {
  const label = document.createElement('label')
  label.textContent = title
  const input = document.createElement('input'),
    output = document.createElement('output')
  Object.assign(input, { type: 'range', min, max, step, id: 'pencil-' + key })
  input.setAttribute('aria-label', title)
  const update = () => {
    input.style.setProperty('--pct', (100 * (input.value - min)) / (max - min) + '%')
    output.textContent = key === 'shoots' ? input.value : Math.round(100 * input.value) + '%'
  }
  input.oninput = update
  input.onchange = () => actions.set(key, +input.value)
  label.append(input, output)
  $('pencilFields').append(label)
  return (brush) => {
    input.value = brush[key] ?? 0
    // Hanging shoots have their own length.
    input.disabled =
      ['reach', 'hang'].includes(key) && (!brush.shoots || (key === 'reach' && brush.hang > 0))
    update()
  }
}
export function branchPanel(actions) {
  const ranges = fields.map((f) => range(f, actions))
  const presetButtons = [...$('pencilPresets').children]
  for (const b of presetButtons) b.onclick = () => actions.preset(b.dataset.brush)
  // One tab for each job. A click on a branch opens the tab that edits it.
  const tabs = [...$('pencilTabs').children],
    sections = [...$('branchEditor').querySelectorAll(':scope > [data-tab]')]
  let tab = 'branches'
  // A crown needs a trunk, so until there is one its tab shows how to draw it.
  const intro = () => {
    const wanted = ['picture', 'branches'].includes(tab) || (tab === 'crown' && $('stencilPanel').hidden)
    $('pencilIntro').classList.toggle('offTab', !wanted)
  }
  function open(name) {
    tab = name
    for (const b of tabs) b.setAttribute('aria-selected', b.dataset.tab === name)
    for (const s of sections) s.classList.toggle('offTab', s.dataset.tab !== name)
    intro()
  }
  for (const b of tabs)
    b.onclick = () => {
      actions.tab(b.dataset.tab)
      open(b.dataset.tab)
      $('scroll').scrollTop = 0
    }
  open(tab)
  const buttons = {
    New: actions.ground,
    Ground: actions.ground,
    Draw: () => actions.mode(false),
    Shape: () => actions.mode(true),
    Spray: actions.spray,
    Unspray: actions.unspray,
    Regrow: () => actions.stencil({ seed: Math.floor(Math.random() * 1000000) }),
    Frame: () => $('frame').click(),
    Undo: actions.undo,
    Redo: () => $('redo').click(),
    Done: actions.done,
    Wood: actions.wood,
    Deselect: () => actions.select(null),
    Cut: actions.cut,
    Vary: actions.vary,
    Crown: actions.crown,
    Whorl: actions.whorl,
    Mirror: actions.mirror,
    Unlink: actions.unlink,
    Auto: actions.autoCrown,
    Points: actions.points,
    AddPoint: actions.addPoint,
    LockPoint: actions.lock,
    RemovePoint: actions.removePoint,
  }
  for (const [id, run] of Object.entries(buttons)) $('pencil' + id).onclick = run
  const hosts = [...$('pencilHosts').children]
  for (const b of hosts) b.onclick = () => actions.host(b.dataset.host)
  const modes = [...$('pencilModes').children]
  for (const b of modes) b.onclick = () => actions.symmetry({ mode: b.dataset.mode })
  const spread = ['count', 'angle'].map((key) => {
    const input = $(key === 'angle' ? 'pencilAngle' : 'pencilCopies'),
      show = () => {
        input.style.setProperty(
          '--pct',
          (100 * (input.value - input.min)) / (input.max - input.min) + '%',
        )
        input.nextElementSibling.textContent = input.value + (key === 'angle' ? '°' : '')
      }
    input.oninput = show
    input.onchange = () => actions.symmetry({ [key]: +input.value })
    return (values) => {
      input.value = values[key]
      show()
    }
  })
  const kinds = [...$('pencilKinds').children]
  for (const b of kinds) b.onclick = () => actions.kind(b.dataset.kind)
  const cans = [...$('sprayKinds').children]
  for (const b of cans) b.onclick = () => actions.can({ kind: b.dataset.spray })
  const showCan = sliderGroup('can', $('sprayFields'), actions.can)
  $('stencilShapes').innerHTML = Object.entries(outlines)
    .map(
      ([name, [title, path]]) =>
        `<button data-stencil="${name}" title="${title}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg><span>${title}</span></button>`,
    )
    .join('')
  const shapes = [...$('stencilShapes').children]
  for (const b of shapes) b.onclick = () => actions.stencil({ shape: b.dataset.stencil })
  const leafy = [...$('stencilLeaves').children]
  for (const b of leafy) b.onclick = () => actions.stencil({ foliage: +b.dataset.foliage })
  const showStencil = sliderGroup('stencil', $('stencilFields'), actions.stencil)
  const list = $('pencilList')
  list.onclick = (e) => {
    const row = e.target.closest('[data-branch]')
    if (row) actions.select(+row.dataset.branch)
  }
  function show(on) {
    document.body.classList.toggle('drawing', on)
    for (const id of ['branchEditor', 'pencilBar', 'pencilHud']) $(id).hidden = !on
    $('drawBranches').setAttribute('aria-pressed', on)
    if (!on) $('inspector').classList.remove('open')
  }
  function history(blank) {
    $('pencilUndo').disabled = !blank && $('undo').disabled
    $('pencilRedo').disabled = blank || $('redo').disabled
  }
  function sync({
    blank,
    wood,
    shape,
    brush,
    preset,
    sketch,
    id,
    species,
    height,
    moving,
    point,
    symmetry,
    host,
    autoCrown,
    links,
    spray,
    can,
    stencil,
    pictures,
  }) {
    const drawn = !!sketch.trunk,
      selected = id == null ? null : id === 0 ? sketch.trunk : sketch.branches.find((b) => b.id === id)
    $('pencilSpecies').textContent =
      species + ' · ' + (drawn || blank ? 'Drawn trunk' : 'Generated trunk')
    $('pencilUnits').textContent = 'Scale ' + Number(height.toFixed(2)) + ' m'
    $('pencilGround').hidden = drawn || blank || !!sketch.branches.length
    $('pencilNew').innerHTML = blank
      ? svg('Undo2') + ' Cancel new trunk'
      : svg('Sprout') + ' Start from ground'
    $('pencilGuide').textContent = blank
      ? 'Drag up to draw the trunk. Your first stroke replaces the tree as one undoable edit.'
      : spray
        ? can.kind === 'erase'
          ? 'Drag over sprayed shoots to remove them. Drawn branches stay.'
          : 'Drag over wood to grow shoots on it. Drag empty space to orbit.'
        : shape && point
          ? 'Drag a point to move it alone, or drag the curve between two points. Double-click the curve to add a point. Scroll while dragging to change depth.'
          : shape
            ? 'Drag the curve to bend it or pull its tip. Move a branch by dragging its white base onto another stem. Scroll while dragging to change depth.'
            : 'Click wood to sprout a branch or drag to draw. Drag empty space to orbit. Scroll during a stroke to change depth.'
    $('pencilKeys').hidden = blank || !shape
    $('pencilHint').textContent = moving
      ? 'Drag the picture · scroll to resize'
      : blank
        ? 'Drag up from the ground to draw a trunk'
        : spray
          ? can.kind === 'erase'
            ? 'Drag over sprayed shoots to erase'
            : 'Drag over wood to spray'
          : shape
            ? point
              ? 'Drag a point, a handle or the curve · scroll for depth'
              : 'Pull a bend or tip · scroll for depth'
            : wood
              ? 'Wood only · X to show foliage'
              : 'Click to sprout · drag to draw'
    for (const [tool, on] of [
      ['Wood', wood],
      ['Draw', !shape && !spray],
      ['Shape', shape],
    ])
      $('pencil' + tool).setAttribute('aria-pressed', on)
    $('pencilSpray').setAttribute('aria-pressed', spray)
    $('pencilWood').innerHTML = svg(wood ? 'Eye' : 'EyeOff')
    $('pencilWood').setAttribute('aria-label', wood ? 'Show foliage' : 'Show wood only')
    $('pencilWood').title = wood ? 'Show foliage (X)' : 'Show wood only (X)'
    $('pencilShape').disabled = blank || (!drawn && !sketch.branches.length)
    $('pencilFrame').disabled =
      $('pencilDraw').disabled =
      $('pencilWood').disabled =
      $('pencilSpray').disabled =
        blank
    $('pencilBrush').hidden = blank || spray
    $('sprayPanel').hidden = !spray
    $('pencilUnspray').hidden = !sketch.sprays
    for (const b of cans) b.setAttribute('aria-pressed', b.dataset.spray === can.kind)
    showCan(can)
    $('stencilPanel').hidden = blank || spray
    intro()
    for (const b of shapes) {
      b.setAttribute('aria-pressed', b.dataset.stencil === stencil.shape)
      if (b.dataset.stencil === 'picture') b.hidden = !pictures
    }
    $('stencilControls').hidden = !stencil.shape
    showStencil(stencil)
    for (const key of ['width', 'from', 'lean'])
      $('stencil-' + key).parentElement.hidden = stencil.shape === 'picture'
    $('stencil-layers').parentElement.hidden = stencil.shape !== 'layers'
    for (const b of leafy) b.setAttribute('aria-pressed', !!+b.dataset.foliage === !!stencil.foliage)
    for (const b of presetButtons) b.setAttribute('aria-pressed', b.dataset.brush === preset)
    $('pencilDetail').hidden = blank || spray
    $('pencilSelected').textContent = selected ? (id === 0 ? 'Trunk' : 'Branch ' + id) : 'Brush settings'
    $('pencilDeselect').hidden = !selected
    $('pencilCut').hidden = $('pencilWhorl').hidden = !id
    $('pencilCrown').hidden = !selected || (id !== 0 && !!selected.foliage)
    $('pencilCrown').innerHTML = id
      ? svg('Sprout') + ' Grow foliage'
      : selected?.shoots
        ? svg('GitBranch') + ' Remove crown'
        : svg('TreeDeciduous') + ' Grow crown'
    $('pencilAuto').hidden = !blank
    $('pencilAuto').setAttribute('aria-pressed', autoCrown)
    $('pencilSymmetry').hidden = blank
    $('pencilStart').hidden = blank || spray || shape
    for (const b of hosts) b.setAttribute('aria-pressed', b.dataset.host === host)
    for (const b of modes) b.setAttribute('aria-pressed', b.dataset.mode === symmetry.mode)
    $('pencilSpread').hidden = symmetry.mode !== 'fan'
    for (const show of spread) show(symmetry)
    $('pencilMirror').hidden = !id
    $('pencilUnlink').hidden = !links
    $('pencilPoints').hidden = !selected
    $('pencilPoints').setAttribute('aria-pressed', !!point)
    $('pencilPoint').hidden = !point
    if (point) {
      const { k } = point,
        last = selected.knots.length - 1,
        { kind = 'auto', lock = false } = selected.knots[k]
      $('pencilPointName').textContent = !k ? 'Base' : k === last ? 'Tip' : `Point ${k}`
      $('pencilPointCount').textContent = `${last + 1} points`
      for (const b of kinds) {
        b.setAttribute('aria-pressed', b.dataset.kind === kind)
        b.disabled = lock
      }
      $('pencilLockPoint').setAttribute('aria-pressed', lock)
      $('pencilLockPoint').innerHTML = svg(lock ? 'Lock' : 'LockOpen') + (lock ? ' Locked' : ' Lock')
      $('pencilRemovePoint').disabled = !k || k === last || lock
    }
    $('pencilActions').hidden = !selected || (!id && !selected.shoots)
    $('pencilVary').disabled = !selected?.shoots
    for (const update of ranges) update(selected ?? brush)
    $('pencilTree').hidden = blank || (!drawn && !sketch.branches.length)
    $('pencilCount').textContent = sketch.branches.length
    const rows = [],
      children = new Map()
    for (const b of sketch.branches) {
      if (!children.has(b.parent)) children.set(b.parent, [])
      children.get(b.parent).push(b)
    }
    function row(key, b, level) {
      const length =
        b.points.reduce(
          ({ position, sum }, coords) => ({
            position: coords,
            sum: sum + Math.hypot(...coords.map((v, k) => v - position[k])),
          }),
          { position: [0, 0, 0], sum: 0 },
        ).sum * height
      rows.push(
        '<button data-branch="' +
          key +
          '" aria-pressed="' +
          (key === id) +
          '" style="--indent:' +
          Math.min(level, 5) +
          '">' +
          svg(key ? 'GitBranch' : 'TreeDeciduous') +
          (key ? 'Branch ' + key : 'Trunk') +
          '<small>' +
          Number(length.toFixed(2)) +
          ' m</small></button>',
      )
    }
    if (drawn) row(0, sketch.trunk, 0)
    function listChildren(parent, level) {
      for (const b of children.get(parent) ?? []) {
        row(b.id, b, level)
        listChildren(b.id, level + 1)
      }
    }
    listChildren(0, drawn ? 1 : 0)
    list.innerHTML = rows.join('')
    history(blank)
  }
  return {
    show,
    history,
    sync,
    open,
    get tab() {
      return tab
    },
    act: (name) => actions[name](),
  }
}
