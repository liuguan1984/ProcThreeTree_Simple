import * as T from 'three'
import { empty, leaves, wood } from './picture-layers.js'

const fine = 2
const mask = (id, leaf) =>
  new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { map: { value: null }, cut: { value: leaf ? 0.3 : 0 }, id: { value: id } },
    vertexShader:
      'varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:
      'uniform sampler2D map; uniform float cut,id; varying vec2 vUv; void main(){if(texture2D(map,vUv).a<cut) discard; gl_FragColor=vec4(id,0.,0.,1.);}',
  })

// Draws the tree into the cells of a picture: which show wood, which leaves.
export function silhouettes(renderer) {
  const camera = new T.OrthographicCamera(),
    materials = { bark: mask(0.5, false), leaf: mask(1, true) }
  let target
  return function render(tree, { cols, rows, cell, x, y }, { right, normal }, tall) {
    const w = cols * fine,
      h = rows * fine
    target ??= new T.WebGLRenderTarget(w, h, { minFilter: T.NearestFilter, magFilter: T.NearestFilter })
    target.setSize(w, h)
    const far = 50 * tall
    Object.assign(camera, {
      left: x * tall,
      right: (x + cols * cell) * tall,
      bottom: y * tall,
      top: (y + rows * cell) * tall,
      near: 0.01 * tall,
      far: 2 * far,
    })
    camera.position.copy(normal).multiplyScalar(far)
    camera.up.set(0, 1, 0)
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    const before = {
      target: renderer.getRenderTarget(),
      colour: renderer.getClearColor(new T.Color()),
      alpha: renderer.getClearAlpha(),
      auto: renderer.autoClear,
      shadows: renderer.shadowMap.autoUpdate,
    }
    const scene = new T.Scene()
    for (const mesh of tree.children) {
      if (!materials[mesh.name] || !mesh.geometry.index?.count) continue
      const material = materials[mesh.name]
      material.uniforms.map.value = mesh.material.map
      const copy = new T.Mesh(mesh.geometry, material)
      copy.frustumCulled = false
      copy.matrixAutoUpdate = false
      copy.matrix.copy(mesh.matrixWorld)
      scene.add(copy)
    }
    const pixels = new Uint8Array(w * h * 4)
    try {
      renderer.shadowMap.autoUpdate = false
      renderer.autoClear = true
      renderer.setClearColor(0, 0)
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels)
    } finally {
      renderer.setRenderTarget(before.target)
      renderer.setClearColor(before.colour, before.alpha)
      renderer.autoClear = before.auto
      renderer.shadowMap.autoUpdate = before.shadows
    }
    const result = new Uint8Array(cols * rows)
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < cols; col++) {
        let bark = 0,
          leaf = 0
        for (let j = 0; j < fine; j++)
          for (let i = 0; i < fine; i++) {
            const v = pixels[((row * fine + j) * w + col * fine + i) * 4]
            if (v > 200) leaf++
            else if (v > 60) bark++
          }
        result[row * cols + col] = bark + leaf < 2 ? empty : leaf >= bark ? leaves : wood
      }
    return result
  }
}
