# Vendored three.js GTAO pass

`GTAOPass`, `GTAOShader` and `PoissonDenoiseShader` from three.js r187
(`examples/jsm`), with type declarations from `@types/three` 0.187.0.
three r188 removed these WebGL addons (only the WebGPU `GTAONode`
remains); `src/render/postprocessing.ts` extends `GTAOPass` for the
ambient-occlusion pass, so the files live here now.

Changes from upstream: relative imports of `Pass`, `CopyShader` and
`SimplexNoise` point at `three/addons/…`, which still ships them.
Nothing else is modified — keep it that way so a diff against r187
stays readable. MIT licensed, see `LICENSE`.

Drop this directory when the renderer moves to `WebGPURenderer` and
the TSL `GTAONode`.
