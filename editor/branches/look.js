import { leafSizes } from '../../src/branch-sketch.js'
import { barkColourLimits } from '../../src/bark-colours.js'
import { cordLimits } from '../../src/cords.js'
import { entries } from '../designer.js'
import { syncPicker } from '../picker.js'

const $ = (id) => document.getElementById(id)
const share = (v) => Math.round(v * 100) + '%'
const times = (v) => +v.toFixed(2) + '×'

// Height or Colour alone would name several rows. Those also carry the name of their section.
function name(label, input, title, section) {
  if (!section) {
    label.textContent = title
    input.setAttribute('aria-label', title)
    return
  }
  const text = document.createElement('span')
  text.id = input.id + '-name'
  text.textContent = title
  label.append(text)
  input.setAttribute('aria-labelledby', section + ' ' + text.id)
}

// Rows of a panel. Each one reads its value from the tree and writes it back.
function slider(box, { id, title, limits, step = 0.01, text = share, section, get, set }) {
  const label = document.createElement('label'),
    input = document.createElement('input'),
    output = document.createElement('output')
  Object.assign(input, { type: 'range', id, min: limits[0], max: limits[1], step })
  name(label, input, title, section)
  const show = () => {
    input.style.setProperty('--pct', (100 * (input.value - input.min)) / (input.max - input.min) + '%')
    output.textContent = text(+input.value)
  }
  input.oninput = show
  input.onchange = () => set(+input.value)
  label.append(input, output)
  box.append(label)
  return (values) => {
    const value = get(values)
    label.hidden = value === undefined
    if (label.hidden) return
    input.value = value
    show()
  }
}
function choice(box, { id, title, list, get, set }) {
  const label = document.createElement('label'),
    select = document.createElement('select')
  label.className = 'lookChoice'
  label.textContent = title
  select.id = id
  select.setAttribute('aria-label', title)
  select.append(...list.map(([value, text]) => new Option(text, value)))
  select.onchange = () => set(select.value)
  label.append(select)
  box.append(label)
  return (values) => {
    const value = get(values)
    label.hidden = value === undefined
    if (label.hidden) return
    select.value = value
    syncPicker(select)
  }
}
function colour(box, { id, title, section, get, set, clear }) {
  const label = document.createElement('label'),
    input = document.createElement('input'),
    code = document.createElement('output')
  label.className = 'lookColour'
  Object.assign(input, { type: 'color', id })
  name(label, input, title, section)
  input.onchange = () => set(input.value)
  label.append(input, code)
  box.append(label)
  let off
  if (clear) {
    off = document.createElement('button')
    off.textContent = 'Off'
    off.id = id + 'Off'
    off.setAttribute('aria-label', title + ' off')
    off.onclick = (e) => {
      e.preventDefault()
      clear()
    }
    label.append(off)
  }
  return (values) => {
    const value = get(values)
    label.classList.toggle('unset', !value)
    input.value = value ?? '#808080'
    code.textContent = value ? value.toUpperCase() : 'As the tree'
    if (off) off.hidden = !value
  }
}

// The Leaves and Bark tabs. `edit` changes the tree, `stroke` one branch.
export function lookPanel({ limits, edit, stroke }) {
  const recipe = (key, title, step, text) => ({
    id: 'look-' + key,
    title,
    limits: limits(key),
    step,
    text,
    get: ({ recipe }) => recipe[key],
    set: (v) => edit({ [key]: v }),
  })
  const paint = (key, title) => ({
    id: 'look-' + key,
    title,
    get: ({ recipe }) => recipe[key],
    set: (v) => edit({ [key]: v }),
  })
  const zone = (key, title, rest) => ({
    id: 'bark-' + key,
    title,
    get: ({ recipe }) => recipe.barkColours?.[key],
    set: (v) => edit(({ barkColours }) => ({ barkColours: { ...barkColours, [key]: v } })),
    ...rest,
  })
  const cord = (key, title, rest) => ({
    id: 'cords-' + key,
    title,
    limits: cordLimits[key],
    get: ({ recipe }) => recipe.cords?.[key] ?? { depth: 0, twist: 1, count: 5 }[key],
    set: (v) => edit(({ cords }) => ({ cords: { ...cords, [key]: v } })),
    ...rest,
  })
  const without = (key) => () =>
    edit(({ barkColours: { [key]: _, ...rest } }) => ({
      barkColours: rest.foot || rest.patch ? rest : false,
    }))
  const leaves = $('leafFields'),
    one = $('leafOneFields'),
    bark = $('barkFields'),
    foot = $('barkFootFields'),
    patch = $('barkPatchFields'),
    form = $('trunkFormFields')
  const shows = [
    colour(leaves, paint('leaf', 'Leaf colour')),
    colour(leaves, paint('tips', 'New growth')),
    slider(leaves, recipe('variation', 'Colour variation')),
    slider(leaves, recipe('leafSize', 'Leaf scale')),
    slider(leaves, recipe('density', 'Density')),
    slider(leaves, recipe('leafSpacing', 'Spacing', 0.01, times)),
    slider(leaves, recipe('droop', 'Droop')),
    slider(leaves, recipe('leafCurl', 'Curl')),
    slider(leaves, recipe('leafTwist', 'Twist')),
    slider(leaves, recipe('leafFold', 'Fold')),
    slider(leaves, recipe('leafCup', 'Cupping')),
    slider(leaves, recipe('autumn', 'Autumn progress')),
    colour(leaves, paint('underside', 'Underside')),
    slider(one, {
      id: 'pencil-leafSize',
      title: 'Leaf scale',
      limits: leafSizes,
      step: 0.05,
      text: share,
      get: ({ look }) => look.leafSize ?? 1,
      set: (v) => stroke('leafSize', v),
    }),
    colour(one, {
      id: 'pencil-leafColour',
      title: 'Leaf colour',
      get: ({ look }) => look.leafColour,
      set: (v) => stroke('leafColour', v),
      clear: () => stroke('leafColour', undefined),
    }),
    choice(bark, { ...paint('barkType', 'Surface'), list: entries('barkType') }),
    colour(bark, paint('bark', 'Base colour')),
    slider(bark, recipe('ridges', 'Bark relief')),
    slider(bark, recipe('barkScale', 'Bark scale', 0.01, times)),
    slider(bark, recipe('weathering', 'Weathering')),
    slider(bark, recipe('lichen', 'Lichen')),
    slider(bark, recipe('barkTransition', 'Rough base')),
    colour(bark, paint('youngBark', 'Young bark')),
    slider(form, recipe('flare', 'Root flare')),
    slider(form, cord('depth', 'Cords')),
    slider(form, cord('twist', 'Winding', { step: 0.1, text: times })),
    slider(form, cord('count', 'Cord count', { step: 1, text: String })),
    colour(foot, zone('foot', 'Colour', { section: 'barkFootName', clear: without('foot') })),
    slider(
      foot,
      zone('footHeight', 'Height', { section: 'barkFootName', limits: barkColourLimits.footHeight }),
    ),
    colour(patch, zone('patch', 'Colour', { section: 'barkPatchName', clear: without('patch') })),
    slider(
      patch,
      zone('patches', 'Amount', { section: 'barkPatchName', limits: barkColourLimits.patches }),
    ),
    slider(
      patch,
      zone('patchSize', 'Size', {
        section: 'barkPatchName',
        limits: barkColourLimits.patchSize,
        text: times,
      }),
    ),
    slider(
      patch,
      zone('patchLength', 'Length', {
        section: 'barkPatchName',
        limits: barkColourLimits.patchLength,
        step: 0.1,
        text: times,
      }),
    ),
  ]
  return (values) => {
    $('leafOneName').textContent = values.name
    for (const show of shows) show(values)
    $('bark-footHeight').parentElement.hidden = !values.recipe.barkColours?.foot
    for (const key of ['twist', 'count'])
      $('cords-' + key).parentElement.hidden = !values.recipe.cords?.depth
    for (const key of ['patches', 'patchSize', 'patchLength'])
      $('bark-' + key).parentElement.hidden = !values.recipe.barkColours?.patch
  }
}
