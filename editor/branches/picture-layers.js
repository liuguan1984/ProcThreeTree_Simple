// Splits a reference picture into wood and leaves by colour, and compares it
// with the tree. Everything here works on plain arrays.
export const empty = 0,
  wood = 1,
  leaves = 2
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))

// The mean of a square window around each cell.
export function blur(values, cols, rows, radius) {
  const out = new Float32Array(values.length),
    half = new Float32Array(values.length),
    span = 2 * radius + 1
  const pass = (from, to, count, length, step, stride) => {
    for (let line = 0; line < count; line++) {
      const start = line * stride
      let sum = 0
      for (let i = 0; i < Math.min(radius, length); i++) sum += from[start + i * step]
      for (let i = 0; i < length; i++) {
        if (i + radius < length) sum += from[start + (i + radius) * step]
        if (i - radius > 0) sum -= from[start + (i - radius - 1) * step]
        to[start + i * step] = sum / span
      }
    }
  }
  pass(values, half, rows, cols, 1, cols)
  pass(half, out, cols, rows, cols, 1)
  return out
}

// Otsu's method: the value that best separates two groups.
function threshold(values, lo, hi) {
  const bins = new Float64Array(64)
  for (const v of values) bins[clamp(Math.floor(((v - lo) / (hi - lo)) * 64), 0, 63)]++
  const total = values.length,
    all = bins.reduce((sum, n, i) => sum + n * i, 0)
  let count = 0,
    sum = 0,
    best = -1,
    at = 0
  for (let i = 0; i < 63; i++) {
    count += bins[i]
    sum += bins[i] * i
    if (!count || count === total) continue
    const apart = (all / total - sum / count) ** 2 * (count / (total - count))
    if (apart > best) {
      best = apart
      at = i
    }
  }
  return lo + ((at + 1) / 64) * (hi - lo)
}

// Leaves are greener than wood. Without green leaves, like in autumn or in
// bloom, they are what differs most from the colour at the foot of the trunk.
// A higher `bias` turns more of the picture into leaves.
export function splitPicture({ data, width, height }, solid, bias = 0) {
  const size = width * height,
    result = new Uint8Array(size)
  const planes = [0, 1, 2].map(() => new Float32Array(size)),
    cover = new Float32Array(size)
  let bottom = -1,
    top = height
  for (let y = 0, i = 0; y < height; y++)
    for (let x = 0; x < width; x++, i++) {
      if (!solid(x, y)) continue
      cover[i] = 1
      for (let k = 0; k < 3; k++) planes[k][i] = data[i * 4 + k]
      bottom = y
      top = Math.min(top, y)
    }
  if (bottom < 0) return result
  const radius = Math.max(1, Math.round(height / 260))
  const soft = planes.map((plane) => blur(plane, width, height, radius))
  const at = [],
    score = new Float32Array(size)
  for (let i = 0; i < size; i++) {
    if (!cover[i]) continue
    at.push(i)
    const [r, g, b] = soft.map((plane) => plane[i])
    score[i] = (2 * g - r - b) / (r + g + b + 1)
  }
  let cut = clamp(
    threshold(
      at.map((i) => score[i]),
      -0.1,
      0.3,
    ),
    0.02,
    0.1,
  )
  if (at.filter((i) => score[i] > cut).length < at.length * 0.06) {
    const foot = at.filter((i) => i >= (bottom - (bottom - top) * 0.1) * width)
    const tone = (i) => {
      const [r, g, b] = soft.map((plane) => plane[i]),
        sum = r + g + b + 1
      return [r / sum, g / sum]
    }
    const base = [0, 1].map((k) => foot.reduce((sum, i) => sum + tone(i)[k], 0) / foot.length)
    for (const i of at) {
      const [r, g] = tone(i)
      score[i] = Math.hypot(r - base[0], g - base[1])
    }
    cut = clamp(
      threshold(
        at.map((i) => score[i]),
        0,
        0.3,
      ),
      0.02,
      0.15,
    )
  }
  cut -= bias * 0.08
  for (const i of at) result[i] = score[i] > cut ? leaves : wood
  return result
}

const parts = {
  all: (v) => +(v !== empty),
  leaves: (v) => +(v === leaves),
  wood: (v) => +(v === wood),
}
// How well the tree covers the picture. Both are grids with one kind per cell.
// `field` is above 0 where the tree lacks something, and below 0 where it has
// too much. `both` is how much of a place the two share.
export function comparePictures(picture, tree, cols, rows) {
  const radius = Math.max(1, Math.round(rows * 0.012))
  const result = {}
  for (const [name, part] of Object.entries(parts)) {
    const a = blur(Float32Array.from(picture, part), cols, rows, radius),
      b = blur(Float32Array.from(tree, part), cols, rows, radius)
    let least = 0,
      most = 0
    for (let i = 0; i < a.length; i++) {
      least += Math.min(a[i], b[i])
      most += Math.max(a[i], b[i])
    }
    result[name] = {
      score: most ? least / most : 1,
      field: a.map((v, i) => v - b[i]),
      both: a.map((v, i) => Math.min(v, b[i])),
    }
  }
  return result
}

// Red where something is missing, blue where there is too much, green for a match.
export function heatPixels({ field, both }, target) {
  for (let i = 0; i < field.length; i++) {
    const d = field[i],
      strength = Math.min(1, Math.abs(d) * 1.4)
    const [r, g, b] = d > 0 ? [235, 60 + 120 * (1 - strength), 30] : [30, 110, 245]
    const rest = both[i] * (1 - strength)
    const alpha = Math.max(strength, rest * 0.55)
    const t = strength / (strength + rest * 0.55 || 1)
    target.set([r * t + 40 * (1 - t), g * t + 190 * (1 - t), b * t + 90 * (1 - t), alpha * 235], i * 4)
  }
  return target
}

// Typical colours of a picture, for the bark and the leaves of the tree.
export function pictureColours({ data, width, height }, kinds) {
  const rows = []
  for (let i = 0; i < kinds.length; i++) if (kinds[i]) rows.push(i)
  if (!rows.length) return {}
  const top = Math.floor(rows[0] / width),
    bottom = Math.floor(rows.at(-1) / width)
  const light = (i) => 0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2]
  // The mean of the cells between two shares of all cells, from dark to light.
  const tone = (cells, from, to) => {
    if (cells.length < 12) return
    const some = cells
      .sort((a, b) => light(a) - light(b))
      .slice(Math.floor(cells.length * from), Math.ceil(cells.length * to))
    return (
      '#' +
      [0, 1, 2]
        .map((k) => Math.round(some.reduce((sum, i) => sum + data[i * 4 + k], 0) / some.length))
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('')
    )
  }
  const level = (i) => (bottom - Math.floor(i / width)) / Math.max(1, bottom - top)
  const bark = rows.filter((i) => kinds[i] === wood),
    leaf = rows.filter((i) => kinds[i] === leaves)
  const stem = bark.filter((i) => level(i) > 0.14).sort((a, b) => light(a) - light(b))
  // Patches are what differs in colour from the rest, not what lies in shade.
  const share = (i) => {
    const [r, g, b] = [0, 1, 2].map((k) => data[i * 4 + k] + 2),
      sum = r + g + b
    return [r / sum, g / sum]
  }
  const mean = stem.reduce(([a, b], i) => [a + share(i)[0], b + share(i)[1]], [0, 0])
  const apart = (i) => Math.hypot(...share(i).map((v, k) => v - mean[k] / stem.length))
  const odd = stem
    .slice(Math.floor(stem.length * 0.2), Math.ceil(stem.length * 0.75))
    .sort((a, b) => apart(b) - apart(a))
  return {
    foot: tone(
      bark.filter((i) => level(i) < 0.1),
      0.3,
      0.75,
    ),
    bark: tone([...stem], 0.4, 0.8),
    patch: tone(odd.slice(0, Math.ceil(odd.length / 4)), 0, 1),
    leaf: tone([...leaf], 0.35, 0.7),
    tips: tone([...leaf], 0.82, 0.97),
  }
}
