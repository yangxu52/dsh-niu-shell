import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { test, vi } from 'vitest'

const root = new URL('../../', import.meta.url)
const packageJson = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')) as {
  exports: Record<string, string>
  dsh: { bundle?: { patch?: string }; client?: { platform?: string; inject?: string[] } }
}

test('package declares the browser client bundle and its required services', () => {
  assert.equal(packageJson.exports['./client'], './dist/client.js')
  assert.equal(packageJson.dsh.client?.platform, 'web')
  assert.deepEqual(packageJson.dsh.client?.inject, [
    '@deepseek-ai/dsh-client-locale',
    '@deepseek-ai/dsh-client-ui-settings',
    '@deepseek-ai/dsh-client-ui-plugin-manager',
  ])
})

interface ClientModule {
  inject: string[]
  NS: string
  NiuConfigPage: unknown
  apply(ctx: unknown): void
}

interface ModuleRegistration {
  id: string
  factory: (require: (id: string) => unknown) => ClientModule
}

test('client bundle registers the niu configuration page against the niu settings entry', () => {
  let registered: ModuleRegistration | undefined
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(definition: ModuleRegistration) {
          registered = definition
        },
      },
    },
  }
  const source = readFileSync(fileURLToPath(new URL('dist/client.js', root)), 'utf8')
  vm.runInNewContext(source, sandbox)
  assert.ok(registered)

  const module = registered.factory((id) => {
    if (id === 'react') {
      return {
        useEffect: () => {},
        useRef: (value: unknown) => ({ current: value }),
        useState: (value: unknown) => (typeof value === 'function' ? value() : value),
        useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
      }
    }
    if (id === 'react/jsx-runtime') return { jsx: () => null, jsxs: () => null, Fragment: '' }
    throw new Error(`unexpected client import: ${id}`)
  })

  assert.equal(registered.id, 'dsh-niu-shell')
  assert.deepEqual([...module.inject], ['slots', 'locale', 'configForms'])

  const dictionaryRegistrations: { ns: string; dicts: Record<string, Record<string, string>> }[] = []
  const slotRegistrations: { options: { name: string; key: string; locale: string; inject: () => unknown }; component: unknown }[] = []
  const slotInjections: string[] = []
  const cleanup: (() => void)[] = []
  let entryId = ''
  let servedNamespaces: readonly string[] = []
  let localeDisposed = false
  let pageDisposed = false
  const fakeForm = { getSnapshot: vi.fn(), subscribe: vi.fn() }

  const ctx = {
    effect(callback: () => (() => void) | void) {
      const disposer = callback()
      if (typeof disposer === 'function') cleanup.push(disposer)
      return () => {}
    },
    locale: {
      register(ns: string, dicts: Record<string, Record<string, string>>) {
        dictionaryRegistrations.push({ ns, dicts })
        return () => {
          localeDisposed = true
        }
      },
    },
    configForms: {
      get(id: string) {
        entryId = id
        return fakeForm
      },
      whileServed(namespaces: readonly string[], register: (served: ReadonlySet<string>) => () => void) {
        servedNamespaces = namespaces
        register(new Set(namespaces))
        return () => {
          pageDisposed = true
        }
      },
    },
    slots: {
      inject(name: string, callback: () => () => void) {
        slotInjections.push(name)
        return callback()
      },
      register(options: { name: string; key: string; locale: string; inject: () => unknown }, component: unknown) {
        slotRegistrations.push({ options, component })
        return () => {}
      },
    },
  }

  module.apply(ctx)

  assert.equal(entryId, 'niu')
  assert.deepEqual([...servedNamespaces], ['niu'])
  assert.equal(dictionaryRegistrations.length, 1)
  assert.equal(dictionaryRegistrations[0]?.ns, module.NS)
  assert.equal(dictionaryRegistrations[0]?.dicts.zh?.runtimePath, '自定义 Niubash 路径')
  assert.equal(dictionaryRegistrations[0]?.dicts.en?.runtimePath, 'Custom Niubash path')
  assert.equal(dictionaryRegistrations[0]?.dicts.zh?.groupEmbedded, '运行时配置')
  assert.equal(dictionaryRegistrations[0]?.dicts.en?.groupEmbedded, 'Runtime')
  assert.equal(dictionaryRegistrations[0]?.dicts.zh?.embeddedActions, '版本更新')
  assert.equal(dictionaryRegistrations[0]?.dicts.en?.embeddedActions, 'Version update')
  assert.equal(dictionaryRegistrations[0]?.dicts.zh?.embeddedCustomUnrunnable, '无法运行（自定义）')
  assert.equal(dictionaryRegistrations[0]?.dicts.en?.embeddedCustomUnrunnable, 'Cannot run (custom)')
  assert.equal(dictionaryRegistrations[0]?.dicts.zh?.embeddedCustomUnknownVersion, '版本未知（自定义）')
  assert.equal(dictionaryRegistrations[0]?.dicts.zh?.runtimePathHint, '填写 niu.exe 文件的完整路径。留空使用内置 Niubash。')

  assert.deepEqual(slotInjections, ['plugins.bundle.config'])
  assert.equal(slotRegistrations.length, 1)
  const registration = slotRegistrations[0]
  assert.ok(registration)
  assert.equal(registration.options.name, 'plugins.bundle.config')
  assert.equal(registration.options.key, 'dsh-niu-shell')
  assert.equal(registration.options.locale, module.NS)
  assert.equal(registration.component, module.NiuConfigPage)

  const face = registration.options.inject() as { configForm: unknown }
  assert.equal(face.configForm, fakeForm)

  for (const dispose of cleanup) dispose()
  assert.equal(localeDisposed, true)
  assert.equal(pageDisposed, true)
})
