import * as T from 'three'
import { pieceFrame } from '../../src/branch-pieces.js'
import { proceduralModel } from '../../src/leaf-transforms.js'

const fine = 2
const picture = (leaf, bump) =>
  new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexColors: true,
    uniforms: {
      map: { value: null },
      tint: { value: new T.Color() },
      reach: { value: 1 },
    },
    vertexShader: `varying vec2 vUv; varying vec3 vTint, vN; varying float vZ; uniform float reach;
void main() {
  vUv = uv; vTint = color; vN = normalMatrix * normal;
  vec4 p = modelViewMatrix * vec4(position, 1.);
  gl_Position = projectionMatrix * p;
  vZ = clamp(.5 + .5 * (p.z + 10. * reach) / reach, 0., 1.);
}`,
    fragmentShader: `uniform sampler2D map; uniform vec3 tint; varying vec2 vUv; varying vec3 vTint, vN; varying float vZ;
void main() {
  vec4 texel = texture2D(map, vUv);
  ${leaf ? 'if (texel.a < .4) discard;' : ''}
  ${
    bump
      ? 'vec3 n = normalize(vN); if (n.z < 0.) n = -n; gl_FragColor = vec4(normalize(n + vec3(0., 0., .5)) * .5 + .5, 1.);'
      : 'vec3 c = texel.rgb * tint * vTint * mix(.74, 1.08, vZ); gl_FragColor = vec4(pow(clamp(c, 0., 1.), vec3(1. / 2.2)), 1.);'
  }
}`,
  })

// The triangles of some branches with everything on them.
function part(tree, limbs, owners) {
  const [{ geometry: bark, material: skin }, { geometry: crown, material: leaf }] =
    proceduralModel(tree).children
  const own = new Map(limbs.map((limb) => [limb.grid, limb.owner]))
  const { lodGrids, rigLinks } = bark
  const count = rigLinks.length / 3,
    inside = new Uint8Array(count),
    wood = new Uint8Array(bark.attributes.position.count)
  for (let grid = 0, start = 0; grid < count; grid++) {
    const [rows, sides] = lodGrids.subarray(grid * 3, grid * 3 + 2),
      size = (rows + 1) * (sides + 1),
      owner = own.get(grid)
    inside[grid] = owner == null ? (inside[rigLinks[grid * 3]] ?? 0) : +owners.has(owner)
    if (inside[grid]) wood.fill(1, start, start + size)
    start += size
  }
  const blades = crown.rigLinks.length / 2,
    stride = crown.userData.bladeStride ?? crown.attributes.position.count / blades,
    leaves = new Uint8Array(crown.attributes.position.count)
  for (let i = 0; i < blades; i++)
    if (inside[crown.rigLinks[i * 2]]) leaves.fill(1, i * stride, (i + 1) * stride)
  const pick = (geometry, on) => {
    const result = new T.BufferGeometry()
    for (const key of ['position', 'normal', 'uv', 'color'])
      result.setAttribute(key, geometry.attributes[key])
    const from = geometry.index.array,
      index = []
    for (let i = 0; i < from.length; i += 3)
      if (on[from[i]] && on[from[i + 1]] && on[from[i + 2]])
        index.push(from[i], from[i + 1], from[i + 2])
    result.setIndex(index)
    return result
  }
  return [
    { geometry: pick(bark, wood), material: skin },
    { geometry: pick(crown, leaves), material: leaf, leaf: true },
  ]
}

// Pictures of one branch, seen from where the camera is, with its foot in the
// middle of the lower edge and its tip pointing up.
export function bakeBranch(renderer, camera, tree, limbs, owners, axis, size = 512) {
  const parts = part(tree, limbs, owners)
  const base = axis.line[0],
    up = axis.line.at(-1).clone().sub(base).normalize()
  const view = camera.getWorldDirection(new T.Vector3()).negate()
  view.addScaledVector(up, -view.dot(up))
  if (view.length() < 0.15)
    view.set(0, 1, 0).applyQuaternion(camera.quaternion).addScaledVector(up, -view.dot(up))
  view.normalize()
  const right = new T.Vector3().crossVectors(up, view)
  let span = 0
  const p = new T.Vector3()
  for (const { geometry } of parts)
    for (const i of geometry.index.array) {
      p.fromBufferAttribute(geometry.attributes.position, i).sub(base)
      span = Math.max(span, p.dot(up), 2 * Math.abs(p.dot(right)))
    }
  if (!span) throw Error('This branch has nothing to show.')
  span *= 1.02
  const lens = new T.OrthographicCamera(-span / 2, span / 2, span, 0, span * 0.01, span * 20)
  lens.position.copy(base).addScaledVector(view, span * 10)
  lens.up.copy(up)
  lens.lookAt(base)
  lens.updateMatrixWorld()
  const n = size * fine,
    target = new T.WebGLRenderTarget(n, n)
  const before = {
    target: renderer.getRenderTarget(),
    colour: renderer.getClearColor(new T.Color()),
    alpha: renderer.getClearAlpha(),
    auto: renderer.autoClear,
    shadows: renderer.shadowMap.autoUpdate,
  }
  const shoot = (bump) => {
    const scene = new T.Scene(),
      materials = []
    for (const { geometry, material, leaf } of parts) {
      if (!geometry.index.count) continue
      const paint = picture(leaf, bump)
      paint.uniforms.map.value = material.map
      paint.uniforms.tint.value.copy(material.color)
      paint.uniforms.reach.value = span
      materials.push(paint)
      const mesh = new T.Mesh(geometry, paint)
      mesh.frustumCulled = false
      scene.add(mesh)
    }
    const pixels = new Uint8Array(n * n * 4)
    renderer.setRenderTarget(target)
    renderer.render(scene, lens)
    renderer.readRenderTargetPixels(target, 0, 0, n, n, pixels)
    for (const paint of materials) paint.dispose()
    return shrink(pixels, n, size, bump)
  }
  try {
    renderer.shadowMap.autoUpdate = false
    renderer.autoClear = true
    renderer.setClearColor(0, 0)
    // The turn that shows a card the way its branch was seen.
    const [, across, sky] = pieceFrame(up.toArray()).map((v) => new T.Vector3(...v))
    const turn = Math.round(T.MathUtils.radToDeg(Math.atan2(-view.dot(across), view.dot(sky))))
    return { albedo: shoot(false), normal: shoot(true), span, turn }
  } finally {
    renderer.setRenderTarget(before.target)
    renderer.setClearColor(before.colour, before.alpha)
    renderer.autoClear = before.auto
    renderer.shadowMap.autoUpdate = before.shadows
    target.dispose()
    for (const { geometry } of parts) geometry.dispose()
  }
}

// Averages the fine pixels and turns the rows the right way up. Clear pixels take
// the average colour, so no dark line shows around the leaves.
function shrink(pixels, n, size, bump) {
  const out = new ImageData(size, size),
    { data } = out,
    mean = [0, 0, 0, 0]
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const at = ((size - 1 - y) * size + x) * 4
      let hits = 0
      for (let j = 0; j < fine; j++)
        for (let i = 0; i < fine; i++) {
          const k = ((y * fine + j) * n + x * fine + i) * 4
          if (!pixels[k + 3]) continue
          hits++
          mean[3]++
          for (let c = 0; c < 3; c++) mean[c] += pixels[k + c]
        }
      if (!hits) continue
      for (let c = 0; c < 3; c++) {
        let sum = 0
        for (let j = 0; j < fine; j++)
          for (let i = 0; i < fine; i++) {
            const k = ((y * fine + j) * n + x * fine + i) * 4
            if (pixels[k + 3]) sum += pixels[k + c]
          }
        data[at + c] = sum / hits
      }
      data[at + 3] = (255 * hits) / (fine * fine)
    }
  const fill = bump ? [128, 128, 255] : mean.slice(0, 3).map((v) => v / (mean[3] || 1))
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) data.set(fill, i)
    if (bump) data[i + 3] = 255
  }
  return out
}
