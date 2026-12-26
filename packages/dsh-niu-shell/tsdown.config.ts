import { defineConfig } from 'tsdown'
import pkg from './package.json' with { type: 'json' }

export default defineConfig([
  {
    entry: ['src/**/*.ts'],
    unbundle: true,
    clean: true,
    dts: true,
    format: 'esm',
    platform: 'node',
    target: 'es2024',
    deps: { neverBundle: [/^node:/, /^@deepseek-ai\//] },
    fixedExtension: false,
  },
  {
    entry: ['src/client.tsx'],
    clean: false,
    dts: false,
    format: 'cjs',
    platform: 'browser',
    inputOptions: { platform: 'browser' },
    target: 'es2022',
    tsconfig: 'tsconfig.client.json',
    deps: { neverBundle: ['react', 'react/jsx-runtime', 'react-dom', /^@deepseek-ai\//] },
    outputOptions: {
      entryFileNames: 'client.js',
      banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkg.name)}, factory: (require) => {`,
      intro: 'var module = { exports: {} }; var exports = module.exports;',
      footer: 'return module.exports; } });',
    },
  },
])
