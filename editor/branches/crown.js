import { Vector3 as V, MathUtils } from 'three'
import { along } from './space.js'

// The outline of the crown that growSketch() puts on a drawn trunk.
const { clamp } = MathUtils
export const crownStart = 0.31
const top = 0.96,
  share = 0.45 * 1.35
const up = new V(0, 1, 0)
const length = (line) => line.slice(1).reduce((sum, p, i) => sum + p.distanceTo(line[i]), 0)
const lift = (droop, u = 0) => 0.69 + 0.4 * u - 0.64 * droop

export function crownOutline(trunk, line, right, droop = 0) {
  const from = trunk.from ?? crownStart
  const reach = length(line) * share * trunk.reach
  const rim = (side) =>
    [0, 0.2, 0.4, 0.6, 0.8, 1].map((u) =>
      along(line, from + u * (top - from)).add(
        right
          .clone()
          .multiplyScalar(side)
          .addScaledVector(up, lift(droop, u))
          .setLength(reach * Math.sqrt(1 - 0.78 * u)),
      ),
    )
  const [a, b] = [rim(1), rim(-1)]
  return { outline: [...a, ...b.reverse(), a[0]], grips: [a[0], b.at(-1)] }
}

// Width and lower edge of the crown for a rim dragged to a point in space.
export function pullCrown(trunk, line, right, droop, goal) {
  let from = trunk.from ?? crownStart,
    reach = trunk.reach
  const slope = lift(droop)
  // The trunk can lean, so the width depends on the height and the other way round.
  for (let i = 0; i < 4; i++) {
    const wide = Math.abs(goal.clone().sub(along(line, from)).dot(right))
    reach = clamp((wide * Math.hypot(1, slope)) / (length(line) * share), 0.2, 2)
    const wanted = goal.y - (slope / Math.hypot(1, slope)) * reach * length(line) * share
    let best = Infinity
    for (let t = 0.05; t <= 0.9; t += 0.01) {
      const gap = Math.abs(along(line, t).y - wanted)
      if (gap < best) [best, from] = [gap, t]
    }
  }
  const tidy = (x) => Math.round(x * 100) / 100
  return { ...trunk, reach: tidy(reach), from: tidy(from) }
}
