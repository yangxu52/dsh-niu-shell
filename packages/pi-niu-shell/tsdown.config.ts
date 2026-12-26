import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/**/*.ts'],
  unbundle: true,
  clean: true,
  dts: true,
  format: 'esm',
  platform: 'node',
  target: 'es2024',
  deps: { neverBundle: [/^node:/, /^@earendil-works\//, /^typebox($|\/)/] },
  fixedExtension: false,
})
