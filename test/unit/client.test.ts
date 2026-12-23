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

interface FieldState {
  text: string
  overridden: boolean
  invalid: boolean
}

interface FormActions {
  edit: (field: string, text: string) => void
  resetField: (field: string) => void
  save: () => void
  discard: () => void
}

class FakeSettingsFormModel {
  static latest: FakeSettingsFormModel | undefined

  readonly specs: { field: string }[]
  readonly actionHandlers: FormActions
  disposed = false

  constructor(_scope: unknown, specs: { field: string }[]) {
    this.specs = specs
    this.actionHandlers = {
      edit: vi.fn(),
      resetField: vi.fn(),
      save: vi.fn(),
      discard: vi.fn(),
    }
    FakeSettingsFormModel.latest = this
  }

  actions(): FormActions {
    return this.actionHandlers
  }

  bind<S>(project: () => S) {
    const snapshot = project()
    return {
      getSnapshot: () => snapshot,
      subscribe: () => () => {},
    }
  }

  shell() {
    return { available: true, writable: true, dirty: false, invalid: false, saving: false, failed: false }
  }

  field(_name: string): FieldState {
    return { text: '', overridden: false, invalid: false }
  }

  dispose(): void {
    this.disposed = true
  }
}

const FIELD_ORDER = [
  'runtimePath',
  'defaultTimeoutMs',
  'maxTimeoutMs',
  'outputTailBytes',
  'outputSpillBytes',
  'terminateGraceMs',
  'enableRunInBackground',
  'promoteOnTimeout',
  'promptGuidance',
]

test('client bundle registers the plugin configuration page against the niu settings entry', () => {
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
    if (id === '@deepseek-ai/dsh-client-ui-primitives/client') {
      return {
        SettingsFormModel: FakeSettingsFormModel,
        settingsTextField: (field: string) => ({ field }),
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
        return {}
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

  const form = FakeSettingsFormModel.latest
  assert.ok(form)
  assert.equal(entryId, 'niu')
  assert.deepEqual([...servedNamespaces], ['niu'])

  assert.equal(dictionaryRegistrations.length, 1)
  assert.equal(dictionaryRegistrations[0]?.ns, module.NS)
  assert.equal(dictionaryRegistrations[0]?.dicts.zh?.runtimePath, '运行时路径')
  assert.equal(dictionaryRegistrations[0]?.dicts.en?.runtimePath, 'Runtime path')
  assert.deepEqual(
    Array.from(form.specs, (spec) => spec.field),
    FIELD_ORDER
  )

  assert.deepEqual(slotInjections, ['plugins.bundle.config'])
  assert.equal(slotRegistrations.length, 1)
  const registration = slotRegistrations[0]
  assert.ok(registration)
  assert.equal(registration.options.name, 'plugins.bundle.config')
  assert.equal(registration.options.key, 'dsh-niu-shell')
  assert.equal(registration.options.locale, module.NS)
  assert.equal(registration.component, module.NiuConfigPage)

  const face = registration.options.inject() as {
    hooks: { settingsForm: { getSnapshot(): { fields: Record<string, FieldState> } } }
    edit: unknown
    resetField: unknown
    save: unknown
    discard: unknown
  }
  assert.equal(face.edit, form.actionHandlers.edit)
  assert.equal(face.resetField, form.actionHandlers.resetField)
  assert.equal(face.save, form.actionHandlers.save)
  assert.equal(face.discard, form.actionHandlers.discard)
  assert.deepEqual(Object.keys(face.hooks.settingsForm.getSnapshot().fields), FIELD_ORDER)
  assert.equal(typeof face.hooks.settingsForm, 'object')

  for (const dispose of cleanup) dispose()
  assert.equal(form.disposed, true)
  assert.equal(localeDisposed, true)
  assert.equal(pageDisposed, true)
})
