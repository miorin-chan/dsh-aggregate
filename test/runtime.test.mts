import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { build as esbuildBuild } from 'esbuild'
import {
  buildMemberOutlineItems,
  buildRawRowsHideStyle,
  computeRestoreDiff,
  createAggregateSettingsController,
  listAllBundles,
  resolveLocalizedText,
  resolveLocalizedTitle,
  restoreAggregateDefaults,
  toggleMemberRow,
  type AggregateRuntimeContext,
  type PluginManagerRemoteLike,
  type SlotEntryLike,
} from '../src/runtime/controller.ts'
import { copyFixture, runCli } from '../test-support/helpers.mts'

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url))

async function compileGeneratedClient(dir: string, bundleId: string): Promise<string> {
  const runtimeClientEntry = resolve(PACKAGE_ROOT, 'dist', 'runtime', 'client.js')
  const runtimeControllerEntry = resolve(PACKAGE_ROOT, 'dist', 'runtime', 'controller.js')
  const { outputFiles } = await esbuildBuild({
    entryPoints: [join(dir, 'src', 'client', 'index.ts')],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'browser',
    target: 'es2020',
    external: ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', '@deepseek-ai/*'],
    plugins: [{
      name: 'resolve-workspace-aggregate',
      setup(pluginBuild) {
        pluginBuild.onResolve({ filter: /^@miorin\/dsh-aggregate\/client$/ }, () => ({ path: runtimeClientEntry }))
        pluginBuild.onResolve({ filter: /^@miorin\/dsh-aggregate\/controller$/ }, () => ({ path: runtimeControllerEntry }))
      },
    }],
  })
  return `window.__ModuleLoader__.load({
  id: ${JSON.stringify(bundleId)},
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;
${outputFiles[0].text}
    return module.exports;
  },
});`
}

interface RegisteredSlotEntry extends SlotEntryLike {
  readonly name: string
  readonly children?: Record<string, { kind: string; scope: string }>
}

interface RegisteredFactory {
  readonly name: string
  readonly scope: string
  readonly component: unknown
  readonly children?: Record<string, { kind: string; scope: string }>
}

function createFakeSlots() {
  const specs = new Map<string, { kind: string; scope: string }>()
  const entriesBySlot = new Map<string, RegisteredSlotEntry[]>()
  const factories = new Map<string, RegisteredFactory>()
  const subscribers = new Map<string, Set<() => void>>()
  const injectWaiters = new Map<string, Set<() => () => void>>()
  const injectDisposers = new Map<string, Set<() => void>>()

  const notify = (slot: string) => {
    for (const listener of [...(subscribers.get(slot) ?? [])]) listener()
  }

  return {
    specs,
    entriesBySlot,
    factories,
    declare(slot: string, spec: { kind: string; scope: string }) {
      if (specs.has(slot)) throw new Error(`slot "${slot}" already declared`)
      specs.set(slot, spec)
      for (const mount of [...(injectWaiters.get(slot) ?? [])]) {
        const dispose = mount()
        let set = injectDisposers.get(slot)
        if (!set) {
          set = new Set()
          injectDisposers.set(slot, set)
        }
        set.add(dispose)
      }
    },
    teardown(slot: string) {
      for (const dispose of [...(injectDisposers.get(slot) ?? [])]) dispose()
      injectDisposers.delete(slot)
      specs.delete(slot)
      entriesBySlot.delete(slot)
    },
    entriesOfSlot(key: string): readonly SlotEntryLike[] {
      return [...(entriesBySlot.get(key) ?? [])]
    },
    subscribe(key: string, listener: () => void): () => void {
      let set = subscribers.get(key)
      if (!set) {
        set = new Set()
        subscribers.set(key, set)
      }
      set.add(listener)
      return () => { set.delete(listener) }
    },
    inject(key: string, mount: () => () => void): () => void {
      let waiters = injectWaiters.get(key)
      if (!waiters) {
        waiters = new Set()
        injectWaiters.set(key, waiters)
      }
      waiters.add(mount)
      let liveDispose: (() => void) | undefined
      if (specs.has(key)) {
        liveDispose = mount()
        let set = injectDisposers.get(key)
        if (!set) {
          set = new Set()
          injectDisposers.set(key, set)
        }
        set.add(liveDispose)
      }
      return () => {
        waiters.delete(mount)
        if (liveDispose) {
          liveDispose()
          injectDisposers.get(key)?.delete(liveDispose)
          liveDispose = undefined
        }
      }
    },
    register(options: Record<string, unknown>, component: unknown): () => void {
      const slot = options.name as string
      if (!specs.has(slot)) throw new Error(`slot "${slot}" is not declared`)
      const children = options.children as Record<string, { kind: string; scope: string }> | undefined
      if (children) {
        for (const childKey of Object.keys(children)) {
          if (specs.has(childKey)) throw new Error(`slot "${childKey}" is already declared`)
        }
        for (const [childKey, childSpec] of Object.entries(children)) {
          specs.set(childKey, childSpec)
        }
      }
      const entry: RegisteredSlotEntry = {
        name: slot,
        component,
        options: {
          ...(options.key !== undefined ? { key: options.key as string } : {}),
          ...(options.id !== undefined ? { id: options.id as string } : {}),
          ...(options.order !== undefined ? { order: options.order as number } : {}),
          ...(options.priority !== undefined ? { priority: options.priority as number } : {}),
        },
        ...(options.inject !== undefined ? { inject: options.inject as SlotEntryLike['inject'] } : {}),
        ...(options.store !== undefined ? { store: options.store } : {}),
        ...(options.locale !== undefined ? { locale: options.locale as string } : {}),
        ...(children !== undefined ? { children } : {}),
      }
      const list = entriesBySlot.get(slot) ?? []
      list.push(entry)
      entriesBySlot.set(slot, list)
      notify(slot)

      let removed = false
      return () => {
        if (removed) return
        removed = true
        const current = entriesBySlot.get(slot) ?? []
        entriesBySlot.set(slot, current.filter(item => item !== entry))
        if (children) {
          for (const childKey of Object.keys(children)) {
            specs.delete(childKey)
            entriesBySlot.delete(childKey)
          }
        }
        notify(slot)
      }
    },
    registerFactory(options: Record<string, unknown>, component: unknown): () => void {
      const name = options.name as string
      if (factories.has(name)) throw new Error(`slot factory "${name}" already has a definition`)
      const children = options.children as Record<string, { kind: string; scope: string }> | undefined
      if (children) {
        for (const childKey of Object.keys(children)) {
          if (specs.has(childKey)) throw new Error(`slot "${childKey}" is already declared`)
        }
        for (const [childKey, childSpec] of Object.entries(children)) {
          specs.set(childKey, childSpec)
        }
      }
      const definition: RegisteredFactory = {
        name,
        scope: options.scope as string,
        component,
        ...(children !== undefined ? { children } : {}),
      }
      factories.set(name, definition)
      for (const childKey of Object.keys(children ?? {})) notify(childKey)

      let removed = false
      return () => {
        if (removed) return
        removed = true
        if (factories.get(name) !== definition) return
        factories.delete(name)
        if (children) {
          for (const childKey of Object.keys(children)) {
            specs.delete(childKey)
            entriesBySlot.delete(childKey)
            notify(childKey)
          }
        }
      }
    },
  }
}

test('exposes shared member list SlotFactory unconditionally while mirroring configurable members dynamically', () => {
  const slots = createFakeSlots()
  slots.declare('plugins.bundle.config', { kind: 'keyed', scope: 'root' })

  const ctx: AggregateRuntimeContext = { slots }
  let observedOrder: readonly string[] = []
  let capturedFactoryName = ''
  let capturedChildSlot = ''
  const Panel = () => null
  const Outlet = () => null
  const disposeRuntime = createAggregateSettingsController(
    ctx,
    '@miorin/dsh-atlas-test',
    ['@miorin/alpha', '@miorin/beta', '@miorin/gamma'],
    (factoryName, childSlot, activeSource) => {
      capturedFactoryName = factoryName
      capturedChildSlot = childSlot
      activeSource.subscribe(() => { observedOrder = activeSource.getSnapshot() })
      return { panel: Panel, outlet: Outlet }
    },
  )

  // Even with 0 configurable members, the SlotFactory and childSlot mount unconditionally alongside plugins.bundle.config outlet.
  const initialFactory = slots.factories.get(capturedFactoryName)
  assert.ok(initialFactory)
  assert.equal(initialFactory.name, 'dsh-aggregate.config:@miorin/dsh-atlas-test')
  assert.equal(initialFactory.scope, 'root')
  assert.equal(initialFactory.component, Panel)
  assert.deepEqual(initialFactory.children, { [capturedChildSlot]: { kind: 'keyed', scope: 'root' } })
  assert.equal(slots.specs.has(capturedChildSlot), true)
  const initialOuter = slots.entriesOfSlot('plugins.bundle.config').find(e => e.options.key === '@miorin/dsh-atlas-test') as RegisteredSlotEntry | undefined
  assert.ok(initialOuter)
  assert.equal(initialOuter.component, Outlet)
  assert.equal(initialOuter.children, undefined)

  const AlphaComp = () => 'alpha'
  const BetaComp = () => 'beta'
  const betaInject = () => ({ flag: true })
  const betaStore = { token: 'store-b' }

  // Register beta first, then alpha; extraction order must follow manifest order (alpha, beta).
  const disposeBeta = slots.register({
    name: 'plugins.bundle.config',
    key: '@miorin/beta',
    locale: 'beta-ns',
    inject: betaInject,
    store: betaStore,
    children: { 'beta.nested.child': { kind: 'single', scope: 'root' } },
  } as Parameters<typeof slots.register>[0], BetaComp)
  assert.deepEqual(observedOrder, ['@miorin/beta'])

  const disposeAlpha = slots.register({
    name: 'plugins.bundle.config',
    key: '@miorin/alpha',
    locale: 'alpha-ns',
  }, AlphaComp)
  assert.deepEqual(observedOrder, ['@miorin/alpha', '@miorin/beta'])

  assert.equal(slots.factories.get(capturedFactoryName), initialFactory)

  const outer = slots.entriesOfSlot('plugins.bundle.config').find(e => e.options.key === '@miorin/dsh-atlas-test') as RegisteredSlotEntry | undefined
  assert.equal(outer, initialOuter)
  assert.equal(outer?.children, undefined)

  const mirrored = slots.entriesOfSlot(capturedChildSlot)
  assert.deepEqual(new Set(mirrored.map(e => e.options.key)), new Set(['@miorin/alpha', '@miorin/beta']))
  const mirroredBeta = mirrored.find(e => e.options.key === '@miorin/beta') as RegisteredSlotEntry | undefined
  assert.ok(mirroredBeta)
  assert.equal(mirroredBeta.component, BetaComp)
  assert.equal(mirroredBeta.locale, 'beta-ns')
  assert.equal(mirroredBeta.inject, betaInject)
  assert.equal(mirroredBeta.store, betaStore)
  assert.equal(mirroredBeta.children, undefined)

  // Unregister alpha -> beta remains.
  disposeAlpha()
  assert.deepEqual(observedOrder, ['@miorin/beta'])
  assert.deepEqual(slots.entriesOfSlot(capturedChildSlot).map(e => e.options.key), ['@miorin/beta'])

  // Unregister beta -> child mirrors clear, while shared factory and plugins.bundle.config outlet stay mounted.
  disposeBeta()
  assert.deepEqual(observedOrder, [])
  assert.deepEqual(slots.entriesOfSlot(capturedChildSlot), [])
  assert.equal(slots.factories.get(capturedFactoryName), initialFactory)
  assert.equal(slots.specs.has(capturedChildSlot), true)
  assert.equal(slots.entriesOfSlot('plugins.bundle.config').find(e => e.options.key === '@miorin/dsh-atlas-test'), initialOuter)

  // Full runtime dispose tears down both the factory/childSlot and the outlet.
  disposeRuntime()
  assert.equal(slots.factories.has(capturedFactoryName), false)
  assert.equal(slots.specs.has(capturedChildSlot), false)
  assert.equal(slots.entriesOfSlot('plugins.bundle.config').find(e => e.options.key === '@miorin/dsh-atlas-test'), undefined)
})

test('generated client TypeScript entry compiles against dist runtime and executes in ModuleLoader envelope', async t => {
  const dir = copyFixture('basic', t)
  const generated = runCli(dir, 'generate')
  assert.equal(generated.status, 0, generated.output)

  const clientCode = await compileGeneratedClient(dir, '@local/dsh-aggregate-fixture')
  let loaded: { id: string; factory: (req: (id: string) => unknown) => Record<string, unknown> } | undefined
  const context = {
    window: {
      __ModuleLoader__: {
        load(payload: typeof loaded) { loaded = payload },
      },
    },
  }
  vm.runInNewContext(clientCode, context)
  assert.equal(loaded?.id, '@local/dsh-aggregate-fixture')

  const mod = loaded!.factory(id => {
    if (id === 'react') {
      return {
        Fragment: Symbol('Fragment'),
        createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props, children }),
        useEffect: () => {},
        useId: () => 'test-id',
        useRef: (v: unknown) => ({ current: v }),
        useState: (v: unknown) => [v, () => {}],
        useSyncExternalStore: (_sub: unknown, get: () => unknown) => get(),
      }
    }
    if (id === '@deepseek-ai/dsh-client-ui-primitives') {
      return {
        Button: ({ icon, children, ...rest }: Record<string, unknown>) => ({ type: 'button', props: rest, children: [icon, children] }),
        IconChevronRightOutlineRegular: (props: Record<string, unknown>) => ({ type: 'svg', props, children: [] }),
        IconChevronsUpDownOutlineMedium: (props: Record<string, unknown>) => ({ type: 'svg', props, children: [] }),
        Modal: (props: Record<string, unknown>) => ({ type: 'Modal', props, children: props.children }),
        PluginArtworkSubagent: () => null,
        Switch: () => null,
        Tooltip: ({ children }: { children: unknown }) => children,
      }
    }
    throw new Error(`unexpected require: ${id}`)
  }) as { inject: string[]; apply: (ctx: AggregateRuntimeContext) => void }

  assert.deepEqual([...mod.inject], ['locale', 'slots', 'remote', 'remote.pluginManager'])
  const slots = createFakeSlots()
  slots.declare('plugins.bundle.config', { kind: 'keyed', scope: 'root' })
  slots.declare('plugins.detail.actions', { kind: 'list', scope: 'root' })
  let cleanup: (() => void) | undefined
  mod.apply({
    slots,
    effect(cb) {
      const res = cb()
      if (typeof res === 'function') cleanup = res
    },
  })

  // Even with 0 configurable members, restore-defaults, plugins.bundle.config outlet, and shared SlotFactory are mounted.
  const actionEntries = slots.entriesOfSlot('plugins.detail.actions')
  assert.equal(actionEntries.length, 1)
  assert.equal(actionEntries[0].options.id, '@local/dsh-aggregate-fixture:restore-defaults')
  const initialOuter = slots.entriesOfSlot('plugins.bundle.config').find(e => e.options.key === '@local/dsh-aggregate-fixture')
  assert.ok(initialOuter)
  assert.equal(slots.factories.size, 1)

  const disposeAlpha = slots.register({ name: 'plugins.bundle.config', key: 'alpha' }, () => null)
  const factory = slots.factories.get('dsh-aggregate.config:@local/dsh-aggregate-fixture')
  assert.ok(factory)
  assert.equal(factory.scope, 'root')
  assert.deepEqual(Object.keys(factory.children ?? {}), ['dsh-aggregate.member-config:@local/dsh-aggregate-fixture'])
  assert.equal(factory.children?.['dsh-aggregate.member-config:@local/dsh-aggregate-fixture']?.kind, 'keyed')
  assert.equal(factory.children?.['dsh-aggregate.member-config:@local/dsh-aggregate-fixture']?.scope, 'root')
  const outer = slots.entriesOfSlot('plugins.bundle.config').find(e => e.options.key === '@local/dsh-aggregate-fixture') as RegisteredSlotEntry | undefined
  assert.equal(outer, initialOuter)
  assert.equal(outer?.children, undefined)
  assert.equal(slots.entriesOfSlot('dsh-aggregate.member-config:@local/dsh-aggregate-fixture').length, 1)

  const outletCalls: Array<{ name: string; inputProps: Record<string, unknown> }> = []
  const outletFn = outer!.component as (props: {
    view?: 'summary' | 'page'
    renderFactorySlot?: (name: string, inputProps: Record<string, unknown>) => unknown
  }) => unknown
  assert.equal(outletFn({ view: 'summary', renderFactorySlot: () => 'unexpected' }), null)
  const renderedPage = outletFn({
    view: 'page',
    renderFactorySlot: (name, inputProps) => {
      outletCalls.push({ name, inputProps })
      return { delegated: name }
    },
  }) as { props?: Record<string, unknown> }
  assert.equal(renderedPage?.props?.['data-dsh-aggregate-bundle'], '@local/dsh-aggregate-fixture')
  assert.equal(outletCalls.length, 1)
  assert.equal(outletCalls[0].name, 'dsh-aggregate.config:@local/dsh-aggregate-fixture')
  assert.equal(outletCalls[0].inputProps.view, 'page')
  assert.equal(outletCalls[0].inputProps.canToggle, true)
  assert.equal(outletCalls[0].inputProps.labelledBy, 'test-id')

  // With alpha registered (configurable member) and beta (non-configurable), outlet exposes expand-all control.
  const configurableOuterCalls: Array<Record<string, unknown>> = []
  const configurablePage = outletFn({
    view: 'page',
    renderFactorySlot: (_name, inputProps) => {
      configurableOuterCalls.push(inputProps)
      return null
    },
  })
  const configurableSerialized = JSON.stringify(configurablePage)
  assert.match(configurableSerialized, /"data-dsh-aggregate-expand-all":"@local\/dsh-aggregate-fixture"/)
  assert.match(configurableSerialized, /"aria-label":"Expand all"/)
  assert.doesNotMatch(configurableSerialized, /"aria-pressed"/)
  assert.match(configurableSerialized, /"side":"right"/)
  assert.match(configurableSerialized, /"portal":true/)
  assert.match(configurableSerialized, /"delayMs":300/)
  assert.match(configurableSerialized, /"focusDelayMs":300/)
  assert.equal(configurableOuterCalls[0].expandCommand, undefined)

  // With 0 configurable members, expand-all button is omitted cleanly.
  const emptyOutletMod = loaded!.factory(id => {
    if (id === 'react') {
      return {
        Fragment: Symbol('Fragment'),
        createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props, children }),
        useEffect: () => {},
        useId: () => 'empty-id',
        useRef: (v: unknown) => ({ current: v }),
        useState: (v: unknown) => [v, () => {}],
        useSyncExternalStore: (_sub: unknown, get: () => unknown) => get(),
      }
    }
    if (id === '@deepseek-ai/dsh-client-ui-primitives') {
      return {
        Button: ({ icon, children, ...rest }: Record<string, unknown>) => ({ type: 'button', props: rest, children: [icon, children] }),
        IconChevronRightOutlineRegular: () => null,
        IconChevronsUpDownOutlineMedium: () => null,
        Modal: (props: Record<string, unknown>) => ({ type: 'Modal', props, children: props.children }),
        PluginArtworkSubagent: () => null,
        Switch: () => null,
        Tooltip: ({ children }: { children: unknown }) => children,
      }
    }
    throw new Error(`unexpected require: ${id}`)
  }) as { apply: (ctx: AggregateRuntimeContext) => void }
  const emptySlots = createFakeSlots()
  emptySlots.declare('plugins.bundle.config', { kind: 'keyed', scope: 'root' })
  emptySlots.declare('plugins.detail.actions', { kind: 'list', scope: 'root' })
  let emptyCleanup: (() => void) | undefined
  emptyOutletMod.apply({
    slots: emptySlots,
    effect(cb) {
      const res = cb()
      if (typeof res === 'function') emptyCleanup = res
    },
  })
  const emptyOuter = emptySlots.entriesOfSlot('plugins.bundle.config').find(e => e.options.key === '@local/dsh-aggregate-fixture') as RegisteredSlotEntry
  const emptyPage = (emptyOuter.component as typeof outletFn)({ view: 'page', renderFactorySlot: () => null })
  assert.doesNotMatch(JSON.stringify(emptyPage), /data-dsh-aggregate-expand-all/)
  emptyCleanup?.()

  // Shared factory renders all members (configurable + non-configurable) with switches and inline member settings.
  let stateCall = 0
  const expandedMod = loaded!.factory(id => {
    if (id === 'react') {
      return {
        Fragment: Symbol('Fragment'),
        createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props, children }),
        useEffect: () => {},
        useId: () => 'expanded-id',
        useRef: (v: unknown) => ({ current: v }),
        useState: (v: unknown) => {
          const idx = stateCall++
          if (idx === 0) {
            return [[{
              name: '@local/dsh-aggregate-fixture',
              enabled: true,
              rows: [
                { rowId: 'alpha', moduleName: 'alpha', entryId: 'e-alpha', meta: { title: 'Alpha' } },
                { rowId: 'beta', moduleName: 'beta', entryId: 'e-beta', meta: { title: 'Beta' } },
              ],
            }], () => {}]
          }
          if (idx === 1) {
            return [[
              { entryId: 'e-alpha', enabled: true },
              { entryId: 'e-beta', enabled: false },
            ], () => {}]
          }
          if (idx === 2) return [true, () => {}]
          if (idx === 3) return [{ alpha: true }, () => {}]
          return [v, () => {}]
        },
        useSyncExternalStore: (_sub: unknown, get: () => unknown) => get(),
      }
    }
    if (id === '@deepseek-ai/dsh-client-ui-primitives') {
      return {
        Button: ({ icon, children, ...rest }: Record<string, unknown>) => ({ type: 'button', props: rest, children: [icon, children] }),
        IconChevronRightOutlineRegular: () => null,
        IconChevronsUpDownOutlineMedium: () => null,
        Modal: (props: Record<string, unknown>) => ({ type: 'Modal', props, children: props.children }),
        PluginArtworkSubagent: () => null,
        Switch: () => null,
        Tooltip: ({ children }: { children: unknown }) => children,
      }
    }
    throw new Error(`unexpected require: ${id}`)
  }) as { apply: (ctx: AggregateRuntimeContext) => void }
  const expandedSlots = createFakeSlots()
  expandedSlots.declare('plugins.bundle.config', { kind: 'keyed', scope: 'root' })
  expandedSlots.declare('plugins.detail.actions', { kind: 'list', scope: 'root' })
  let expandedCleanup: (() => void) | undefined
  expandedMod.apply({
    slots: expandedSlots,
    effect(cb) {
      const res = cb()
      if (typeof res === 'function') expandedCleanup = res
    },
  })
  const disposeExpandedAlpha = expandedSlots.register({ name: 'plugins.bundle.config', key: 'alpha' }, () => null)
  const expandedFactory = expandedSlots.factories.get('dsh-aggregate.config:@local/dsh-aggregate-fixture')
  assert.ok(expandedFactory)
  const slotCalls: Array<{ slot: string; ownerProps: Record<string, unknown>; opts?: { entryKey?: string } }> = []
  const expandedFactoryView = (expandedFactory.component as (props: {
    view?: 'summary' | 'page'
    expandCommand?: { action: 'expand' | 'collapse'; seq: number }
    renderSlot?: (slot: string, ownerProps: Record<string, unknown>, opts?: { entryKey?: string }) => unknown
  }) => unknown)({
    view: 'page',
    renderSlot: (slot, ownerProps, opts) => {
      slotCalls.push({ slot, ownerProps, opts })
      return { childSlot: slot, key: opts?.entryKey }
    },
  })
  const serialized = JSON.stringify(expandedFactoryView)
  assert.match(serialized, /"data-dsh-aggregate-member-row":"alpha"/)
  assert.match(serialized, /"data-dsh-aggregate-member-row":"beta"/)
  assert.match(serialized, /"data-dsh-aggregate-member":"alpha"/)
  assert.match(serialized, /"data-dsh-aggregate-member-settings":"alpha"/)
  assert.equal(slotCalls.length, 1)
  assert.equal(slotCalls[0].slot, 'dsh-aggregate.member-config:@local/dsh-aggregate-fixture')
  assert.equal(slotCalls[0].ownerProps.view, 'page')
  assert.equal(slotCalls[0].opts?.entryKey, 'alpha')

  // Verify expandCommand initial expand initializes all members open even when default useState isn't pre-seeded.
  let cmdStateCall = 0
  const cmdMod = loaded!.factory(id => {
    if (id === 'react') {
      return {
        Fragment: Symbol('Fragment'),
        createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props, children }),
        useEffect: () => {},
        useId: () => 'cmd-id',
        useRef: (v: unknown) => ({ current: v }),
        useState: (v: unknown) => {
          const idx = cmdStateCall++
          if (idx === 0) {
            return [[{
              name: '@local/dsh-aggregate-fixture',
              enabled: true,
              rows: [{ rowId: 'alpha', moduleName: 'alpha', entryId: 'e-alpha', meta: { title: 'Alpha' } }],
            }], () => {}]
          }
          if (idx === 1) return [[{ entryId: 'e-alpha', enabled: true }], () => {}]
          if (idx === 2) return [true, () => {}]
          return [v, () => {}]
        },
        useSyncExternalStore: (_sub: unknown, get: () => unknown) => get(),
      }
    }
    if (id === '@deepseek-ai/dsh-client-ui-primitives') {
      return {
        Button: ({ icon, children, ...rest }: Record<string, unknown>) => ({ type: 'button', props: rest, children: [icon, children] }),
        IconChevronRightOutlineRegular: () => null,
        IconChevronsUpDownOutlineMedium: () => null,
        Modal: (props: Record<string, unknown>) => ({ type: 'Modal', props, children: props.children }),
        PluginArtworkSubagent: () => null,
        Switch: () => null,
        Tooltip: ({ children }: { children: unknown }) => children,
      }
    }
    throw new Error(`unexpected require: ${id}`)
  }) as { apply: (ctx: AggregateRuntimeContext) => void }
  const cmdSlots = createFakeSlots()
  cmdSlots.declare('plugins.bundle.config', { kind: 'keyed', scope: 'root' })
  cmdSlots.declare('plugins.detail.actions', { kind: 'list', scope: 'root' })
  let cmdCleanup: (() => void) | undefined
  cmdMod.apply({ slots: cmdSlots, effect(cb) { const r = cb(); if (typeof r === 'function') cmdCleanup = r } })
  const disposeCmdAlpha = cmdSlots.register({ name: 'plugins.bundle.config', key: 'alpha' }, () => null)
  const cmdFactory = cmdSlots.factories.get('dsh-aggregate.config:@local/dsh-aggregate-fixture')!
  const cmdView = (cmdFactory.component as (props: {
    view?: 'summary' | 'page'
    expandCommand?: { action: 'expand' | 'collapse'; seq: number }
    renderSlot?: (slot: string, ownerProps: Record<string, unknown>, opts?: { entryKey?: string }) => unknown
  }) => unknown)({
    view: 'page',
    expandCommand: { action: 'expand', seq: 1 },
    renderSlot: () => 'inner-settings',
  })
  assert.match(JSON.stringify(cmdView), /"data-dsh-aggregate-member-settings":"alpha"/)
  assert.match(JSON.stringify(cmdView), /"inner-settings"/)
  cmdCleanup?.()
  disposeCmdAlpha()

  expandedCleanup?.()
  disposeExpandedAlpha()

  cleanup?.()
  assert.equal(slots.entriesOfSlot('plugins.detail.actions').length, 0)
  assert.equal(slots.factories.size, 0)
  // Only leaf member alpha remains in plugins.bundle.config.
  assert.deepEqual(slots.entriesOfSlot('plugins.bundle.config').map(e => e.options.key), ['alpha'])
  disposeAlpha()
})

test('resolves localized member display titles and rejects runtimeRowId collision', t => {
  assert.equal(resolveLocalizedTitle({ en: 'Watch', zh: '常驻会话' }, 'zh-CN', '@miorin/watch'), '常驻会话')
  assert.equal(resolveLocalizedTitle({ en: 'Watch' }, 'fr', '@miorin/watch'), 'Watch')
  assert.equal(resolveLocalizedTitle(undefined, 'zh', '@miorin/watch'), '@miorin/watch')

  const dir = copyFixture('basic', t)
  writeFileSync(
    join(dir, 'aggregate.yml'),
    [
      "name: '@local/dsh-aggregate-fixture'",
      'runtimeRowId: alpha',
      'plugins:',
      '  - name: alpha',
      '    spec: link:./plugins/alpha',
      '    enabled: true',
      '',
    ].join('\n'),
  )
  const collision = runCli(dir, 'generate')
  assert.equal(collision.status, 1, collision.output)
  assert.match(collision.output, /runtimeRowId "alpha" collides/)
})

test('computeRestoreDiff identifies changed member rows and ignores runtime/unknown rows', () => {
  const defaults = { '@miorin/alpha': true, '@miorin/beta': false }
  assert.deepEqual(
    computeRestoreDiff(
      [
        { rowId: 'alpha', moduleName: '@miorin/alpha', enabled: true },
        { rowId: 'beta', moduleName: '@miorin/beta', enabled: false },
        { rowId: 'agg', moduleName: '@miorin/agg', enabled: true },
      ],
      defaults,
    ),
    [],
  )

  assert.deepEqual(
    computeRestoreDiff(
      [
        { rowId: 'alpha', moduleName: '@miorin/alpha/sub', enabled: false },
        { rowId: 'beta', moduleName: '@miorin/beta', enabled: true },
        { rowId: 'agg', moduleName: '@miorin/agg', enabled: false },
        { rowId: 'other', moduleName: '@miorin/other', enabled: false },
      ],
      defaults,
    ),
    [
      {
        rowId: 'alpha',
        moduleName: '@miorin/alpha/sub',
        member: '@miorin/alpha',
        currentEnabled: false,
        defaultEnabled: true,
      },
      {
        rowId: 'beta',
        moduleName: '@miorin/beta',
        member: '@miorin/beta',
        currentEnabled: true,
        defaultEnabled: false,
      },
    ],
  )
})

test('restoreAggregateDefaults handles noop, sequential restore, restart-required, partial-error, error, and unavailable', async () => {
  const defaults = { '@miorin/alpha': true, '@miorin/beta': false }

  // 1. Unavailable when manager missing, bundle missing, or bundle disabled
  assert.deepEqual(await restoreAggregateDefaults(undefined, '@miorin/agg', defaults), {
    status: 'unavailable',
    changed: 0,
    failed: 0,
  })
  assert.deepEqual(
    await restoreAggregateDefaults(
      {
        listBundles: async () => ({ ok: true, value: [{ name: '@miorin/agg', enabled: false, rows: [] }] }),
        setPluginEnabled: async () => ({ ok: true, value: { application: 'applied' } }),
      },
      '@miorin/agg',
      defaults,
    ),
    { status: 'unavailable', changed: 0, failed: 0 },
  )

  // 2. Noop when live states already match defaults
  let calls: Array<[string, boolean]> = []
  const noopManager: PluginManagerRemoteLike = {
    listBundles: async () => ({
      ok: true,
      value: [
        {
          name: '@miorin/agg',
          enabled: true,
          rows: [
            { rowId: 'alpha', moduleName: '@miorin/alpha', entryId: 'e1' },
            { rowId: 'beta', moduleName: '@miorin/beta', entryId: 'e2' },
            { rowId: 'agg', moduleName: '@miorin/agg', entryId: 'e3' },
          ],
        },
      ],
    }),
    listPlugins: async () => ({
      ok: true,
      value: [
        { entryId: 'e1', enabled: true },
        { entryId: 'e2', enabled: false },
      ],
    }),
    setPluginEnabled: async (entryId, enabled) => {
      calls.push([entryId, enabled])
      return { ok: true, value: { application: 'applied' } }
    },
  }
  assert.deepEqual(await restoreAggregateDefaults(noopManager, '@miorin/agg', defaults), {
    status: 'noop',
    changed: 0,
    failed: 0,
  })
  assert.deepEqual(calls, [])

  // 3. Restored sequentially only for differing rows
  const events: string[] = []
  const restoreManager: PluginManagerRemoteLike = {
    listBundles: noopManager.listBundles,
    listPlugins: async () => ({
      ok: true,
      value: [
        { entryId: 'e1', enabled: false },
        { entryId: 'e2', enabled: true },
      ],
    }),
    setPluginEnabled: async (entryId, enabled) => {
      events.push(`start:${entryId}:${enabled}`)
      await Promise.resolve()
      events.push(`end:${entryId}:${enabled}`)
      return { ok: true, value: { application: 'applied' } }
    },
  }
  assert.deepEqual(await restoreAggregateDefaults(restoreManager, '@miorin/agg', defaults), {
    status: 'restored',
    changed: 2,
    failed: 0,
  })
  assert.deepEqual(events, [
    'start:e1:true',
    'end:e1:true',
    'start:e2:false',
    'end:e2:false',
  ])

  // 4. Restart-required
  const restartManager: PluginManagerRemoteLike = {
    ...restoreManager,
    setPluginEnabled: async () => ({ ok: true, value: { application: 'restart-required' } }),
  }
  assert.deepEqual(await restoreAggregateDefaults(restartManager, '@miorin/agg', defaults), {
    status: 'restart-required',
    changed: 2,
    failed: 0,
  })

  // 5. Partial-error when one row is readOnly or fails
  const partialManager: PluginManagerRemoteLike = {
    listBundles: noopManager.listBundles,
    listPlugins: async () => ({
      ok: true,
      value: [
        { entryId: 'e1', enabled: false },
        { entryId: 'e2', enabled: true, readOnlyReason: 'unaddressable' },
      ],
    }),
    setPluginEnabled: async () => ({ ok: true, value: { application: 'applied' } }),
  }
  assert.deepEqual(await restoreAggregateDefaults(partialManager, '@miorin/agg', defaults), {
    status: 'partial-error',
    changed: 1,
    failed: 1,
  })

  // 6. Error when all differing rows fail or overridden
  const errorManager: PluginManagerRemoteLike = {
    ...restoreManager,
    setPluginEnabled: async () => ({ ok: true, value: { application: 'overridden' } }),
  }
  assert.deepEqual(await restoreAggregateDefaults(errorManager, '@miorin/agg', defaults), {
    status: 'error',
    changed: 0,
    failed: 2,
  })
})

test('buildMemberOutlineItems orders rows by manifest, filters out runtime/unknown rows, and projects diagnostics', () => {
  assert.equal(resolveLocalizedText(undefined, 'zh-CN'), undefined)
  assert.equal(resolveLocalizedText({ en: 'English desc', zh: '中文描述' }, 'zh-CN'), '中文描述')

  const items = buildMemberOutlineItems(
    [
      {
        name: '@miorin/agg',
        rows: [
          {
            rowId: 'beta',
            moduleName: '@miorin/beta',
            entryId: 'e-beta',
            meta: { title: { en: 'Beta', zh: '乙' }, description: { en: 'Beta desc', zh: '乙描述' }, error: 'bad-meta' },
          },
          {
            rowId: 'agg',
            moduleName: '@miorin/agg',
            entryId: 'e-agg',
            meta: { title: 'Runtime row' },
          },
          {
            rowId: 'alpha-sub',
            moduleName: '@miorin/alpha/sub',
            entryId: 'e-alpha',
            meta: { title: { en: 'Alpha' }, description: { en: 'Alpha desc' }, icon: 'data:image/svg+xml,a' },
          },
          {
            rowId: 'stray',
            moduleName: '@miorin/stray',
            entryId: 'e-stray',
          },
        ],
      },
    ],
    [
      { entryId: 'e-alpha', enabled: true, fiberPhase: 'active' },
      { entryId: 'e-beta', enabled: false, fiberPhase: 'failed', diagnostic: 'boom', readOnlyReason: 'unaddressable' },
    ],
    '@miorin/agg',
    ['@miorin/alpha', '@miorin/beta'],
    ['@miorin/alpha'],
    'zh-CN',
  )

  assert.deepEqual(items, [
    {
      rowId: 'alpha-sub',
      moduleName: '@miorin/alpha/sub',
      member: '@miorin/alpha',
      entryId: 'e-alpha',
      title: 'Alpha',
      description: 'Alpha desc',
      icon: 'data:image/svg+xml,a',
      enabled: true,
      failed: false,
      hasSettings: true,
    },
    {
      rowId: 'beta',
      moduleName: '@miorin/beta',
      member: '@miorin/beta',
      entryId: 'e-beta',
      title: '乙',
      description: '乙描述',
      enabled: false,
      readOnlyReason: 'unaddressable',
      failed: true,
      diagnostic: 'boom',
      metaError: 'bad-meta',
      hasSettings: false,
    },
  ])

  assert.deepEqual(
    buildMemberOutlineItems([], [], '@miorin/missing', ['@miorin/alpha'], [], 'en'),
    [],
  )
})

test('toggleMemberRow handles applied, restart-required, failed, overridden, and invalid inputs', async () => {
  assert.equal(await toggleMemberRow(undefined, 'e1', true), 'failed')
  assert.equal(await toggleMemberRow({ listBundles: async () => ({ ok: true, value: [] }) }, 'e1', true), 'failed')
  assert.equal(await toggleMemberRow({
    listBundles: async () => ({ ok: true, value: [] }),
    setPluginEnabled: async () => ({ ok: true, value: { application: 'applied' } }),
  }, undefined, true), 'failed')

  assert.equal(await toggleMemberRow({
    listBundles: async () => ({ ok: true, value: [] }),
    setPluginEnabled: async () => ({ ok: true, value: { application: 'applied' } }),
  }, 'e1', true), 'applied')

  assert.equal(await toggleMemberRow({
    listBundles: async () => ({ ok: true, value: [] }),
    setPluginEnabled: async () => ({ ok: true, value: { application: 'restart-required' } }),
  }, 'e1', false), 'restart-required')

  assert.equal(await toggleMemberRow({
    listBundles: async () => ({ ok: true, value: [] }),
    setPluginEnabled: async () => ({ ok: true, value: { application: 'failed' } }),
  }, 'e1', true), 'failed')

  assert.equal(await toggleMemberRow({
    listBundles: async () => ({ ok: true, value: [] }),
    setPluginEnabled: async () => ({ ok: true, value: { application: 'overridden' } }),
  }, 'e1', true), 'failed')

  assert.equal(await toggleMemberRow({
    listBundles: async () => ({ ok: true, value: [] }),
    setPluginEnabled: async () => { throw new Error('network down') },
  }, 'e1', true), 'failed')
})

test('buildRawRowsHideStyle scopes strictly to the bundle detail and keeps failed/error rows visible', () => {
  const css = buildRawRowsHideStyle('@miorin/dsh-atlas-"test"\\x')
  assert.match(css, /^\[data-plugin-detail="@miorin\/dsh-atlas-\\"test\\"\\\\x"\] \[data-plugin-rows\]:not\(:has\(\[data-state="failed"\], \[data-plugin-runtime-error\], \[data-package-meta-error\]\)\)/)
  assert.match(css, /display:\s*none;/)
})

test('RestoreDefaultsAction uses native Button and Modal with scoped styles across locales', async t => {
  const dir = copyFixture('basic', t)
  const generated = runCli(dir, 'generate')
  assert.equal(generated.status, 0, generated.output)

  const clientCode = await compileGeneratedClient(dir, '@local/dsh-aggregate-fixture')
  let loaded: { id: string; factory: (req: (id: string) => unknown) => Record<string, unknown> } | undefined
  const context = {
    window: {
      __ModuleLoader__: {
        load(payload: typeof loaded) { loaded = payload },
      },
    },
  }
  vm.runInNewContext(clientCode, context)

  let activeLocale = 'en'
  const stateValues: unknown[] = []
  let stateIndex = 0
  const ButtonStub = (props: Record<string, unknown>) => ({ type: 'Button', props, children: props.children })
  const ModalStub = (props: Record<string, unknown>) => ({ type: 'Modal', props, children: props.children })
  const mod = loaded!.factory(id => {
    if (id === 'react') {
      return {
        Fragment: Symbol('Fragment'),
        createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props, children }),
        useEffect: () => {},
        useId: () => 'restore-test-id',
        useRef: (v: unknown) => ({ current: v }),
        useState: (v: unknown) => {
          const idx = stateIndex++
          if (!(idx in stateValues)) stateValues[idx] = v
          return [stateValues[idx], (next: unknown) => {
            stateValues[idx] = typeof next === 'function' ? (next as (prev: unknown) => unknown)(stateValues[idx]) : next
          }]
        },
        useSyncExternalStore: (_sub: unknown, get: () => unknown) => get(),
      }
    }
    if (id === '@deepseek-ai/dsh-client-ui-primitives') {
      return {
        Button: ButtonStub,
        IconChevronRightOutlineRegular: () => null,
        IconChevronsUpDownOutlineMedium: () => null,
        Modal: ModalStub,
        PluginArtworkSubagent: () => null,
        Switch: () => null,
        Tooltip: ({ children }: { children: unknown }) => children,
      }
    }
    throw new Error(`unexpected require: ${id}`)
  }) as { apply: (ctx: AggregateRuntimeContext) => void }

  const slots = createFakeSlots()
  slots.declare('plugins.bundle.config', { kind: 'keyed', scope: 'root' })
  slots.declare('plugins.detail.actions', { kind: 'list', scope: 'root' })
  let cleanup: (() => void) | undefined
  mod.apply({
    slots,
    locale: {
      getSnapshot: () => ({ active: activeLocale, revision: 0 }),
      subscribe: () => () => {},
    },
    effect(cb) {
      const res = cb()
      if (typeof res === 'function') cleanup = res
    },
  })

  try {
    const disposeAlpha = slots.register({ name: 'plugins.bundle.config', key: 'alpha' }, () => null)

    const collectNodes = (node: unknown, out: Array<{ type: unknown; props?: Record<string, unknown>; children?: unknown[] }> = []) => {
      if (!node || typeof node !== 'object') return out
      if (Array.isArray(node)) {
        for (const item of node) collectNodes(item, out)
        return out
      }
      const rec = node as { type?: unknown; props?: Record<string, unknown>; children?: unknown[] }
      if ('type' in rec) out.push({ type: rec.type, props: rec.props, children: rec.children })
      if (rec.props && 'footer' in rec.props) collectNodes(rec.props.footer, out)
      if (Array.isArray(rec.children)) collectNodes(rec.children, out)
      return out
    }

    // Verify scoped styles in AggregateConfigPanel and AggregateConfigOutlet
    const panelFactory = slots.factories.get('dsh-aggregate.config:@local/dsh-aggregate-fixture')!
    stateIndex = 0
    const panelNodes = collectNodes((panelFactory.component as (p: Record<string, unknown>) => unknown)({
      view: 'page',
      canToggle: true,
      renderSlot: () => null,
    }))
    const panelStyle = String(panelNodes.find(n => n.type === 'style')?.children?.[0] ?? '')
    assert.match(panelStyle, /\[data-dsh-aggregate-config="@local\/dsh-aggregate-fixture"\]/)
    assert.match(panelStyle, /@media \(hover: hover\)[\s\S]*\.dsh-aggregate-member-toggle:hover/)
    assert.match(panelStyle, /container-type:\s*inline-size/)
    assert.match(panelStyle, /@container \(max-width: 520px\)[\s\S]*\.dsh-aggregate-member-settings/)
    assert.match(panelStyle, /border-bottom:\s*0\.5px solid var\(--dsw-alias-border-l1\)/)
    assert.match(panelStyle, /\.dsh-aggregate-member-settings[\s\S]*margin:\s*6px 0 4px 36px/)
    assert.doesNotMatch(panelStyle, /\.dsh-aggregate-member-settings[\s\S]*--dsw-alias-bg-module-platform/)
    assert.match(panelStyle, /\.dsh-aggregate-member-settings \[data-knobs-scope\] \.knobs-row/)
    assert.match(panelStyle, /\.dsh-aggregate-member-settings \[data-knobs-scope\] \.knobs-control \[role='tablist'\] > button\[role='tab'\]/)
    assert.match(panelStyle, /--dsw-alias-state-business-primary/)
    assert.doesNotMatch(panelStyle, /--dsw-alias-brand-primary/)

    const outletEntry = slots.entriesOfSlot('plugins.bundle.config').find(e => e.options.key === '@local/dsh-aggregate-fixture')!
    stateIndex = 0
    const outletNodes = collectNodes((outletEntry.component as (p: Record<string, unknown>) => unknown)({
      view: 'page',
      renderFactorySlot: () => null,
    }))
    const outletStyle = String(outletNodes.find(n => n.type === 'style')?.children?.[0] ?? '')
    assert.match(outletStyle, /\[data-dsh-aggregate-bundle="@local\/dsh-aggregate-fixture"\]/)
    assert.match(outletStyle, /@media \(hover: hover\)[\s\S]*\.dsh-aggregate-raw-toggle:hover/)
    assert.match(outletStyle, /--dsw-alias-state-business-primary/)
    assert.doesNotMatch(outletStyle, /--dsw-alias-brand-primary/)

    // Reset hook state slots for RestoreDefaultsAction render
    stateValues.length = 0
    const actionEntry = slots.entriesOfSlot('plugins.detail.actions')[0]
    const renderAction = (lang: string) => {
      activeLocale = lang
      stateIndex = 0
      return (actionEntry.component as (p: Record<string, unknown>) => {
        children: unknown[]
      })({
        subject: {
          kind: 'bundle',
          pkg: {
            name: '@local/dsh-aggregate-fixture',
            enabled: true,
            rows: [{ rowId: 'alpha', moduleName: 'alpha', enabled: false }],
          },
        },
        useRemoteAccess: () => true,
      })
    }

    const initialTree = renderAction('en')
    const initialNodes = collectNodes(initialTree)
    const styleNode = initialNodes.find(n => n.type === 'style')
    const restoreStyle = String(styleNode?.children?.[0] ?? '')
    assert.match(restoreStyle, /\[data-dsh-aggregate-restore-status="@local\/dsh-aggregate-fixture"\]/)
    assert.match(restoreStyle, /--dsw-alias-state-error-primary/)
    assert.doesNotMatch(restoreStyle, /--dsw-alias-brand-primary/)

    const triggerButton = initialNodes.find(n => n.type === ButtonStub && n.props?.['data-dsh-aggregate-restore'] === '@local/dsh-aggregate-fixture')
    assert.ok(triggerButton)
    assert.equal(triggerButton.props?.variant, 'outline')
    assert.equal(triggerButton.props?.size, 'sm')

    const initialModal = initialNodes.find(n => n.type === ModalStub)
    assert.ok(initialModal)
    assert.equal(initialModal.props?.open, false)
    assert.equal(initialModal.props?.tone, 'warning')
    assert.equal(typeof initialModal.props?.description, 'string')
    assert.ok(String(initialModal.props?.closeLabel ?? '').length > 0)

    const modalButtons = collectNodes(initialModal.props?.footer).filter(n => n.type === ButtonStub)
    assert.equal(modalButtons.length, 2)
    assert.equal(modalButtons[0].props?.variant, 'ghost')
    assert.equal(modalButtons[0].props?.['data-modal-autofocus'], '')
    assert.equal(modalButtons[1].props?.variant, 'primary')

    // Opening via trigger button flips Modal.open to true
    ;(triggerButton.props?.onClick as () => void)()
    const openedNodes = collectNodes(renderAction('en'))
    const openedModal = openedNodes.find(n => n.type === ModalStub)
    assert.equal(openedModal?.props?.open, true)

    // Verify all 8 locales resolve non-empty closeLabel and localized titles
    const closeLabelsByLang = new Map<string, string>()
    for (const lang of ['en', 'zh-CN', 'ja', 'ko', 'es', 'fr', 'pt', 'ru']) {
      const nodes = collectNodes(renderAction(lang))
      const modal = nodes.find(n => n.type === ModalStub)
      const closeLabel = String(modal?.props?.closeLabel ?? '')
      assert.ok(closeLabel.length > 0, `expected non-empty closeLabel for ${lang}`)
      assert.ok(String(modal?.props?.title ?? '').length > 0, `expected non-empty title for ${lang}`)
      closeLabelsByLang.set(lang, closeLabel)
    }
    assert.notEqual(closeLabelsByLang.get('zh-CN'), closeLabelsByLang.get('en'))

    disposeAlpha()
  } finally {
    cleanup?.()
  }
})

test('listAllBundles satisfies DSH 0.3.0 strict 1-arg arity, falls back on legacy 0-arg gateway, and rethrows real errors', async t => {
  const seen030: unknown[][] = []
  const manager030: PluginManagerRemoteLike = {
    async listBundles(...args: unknown[]) {
      seen030.push(args)
      if (args.length !== 1) {
        throw new Error(`client api: pluginManager/listBundles expected 1 argument(s), got ${args.length}`)
      }
      return {
        ok: true,
        value: [{
          name: '@miorin/agg',
          enabled: true,
          rows: [{ rowId: 'alpha', moduleName: '@miorin/alpha', entryId: 'e-alpha' }],
        }],
      }
    },
    async listPlugins() {
      return { ok: true, value: [{ entryId: 'e-alpha', moduleName: '@miorin/alpha', enabled: false }] }
    },
    async setPluginEnabled() {
      return { ok: true, value: { application: 'applied' } }
    },
  }

  const restore030 = await restoreAggregateDefaults(manager030, '@miorin/agg', { '@miorin/alpha': true })
  assert.deepEqual(restore030, { status: 'restored', changed: 1, failed: 0 })
  assert.equal(seen030.length, 1)
  assert.deepEqual(seen030[0], [{}])

  const seenLegacy: unknown[][] = []
  const managerLegacy: PluginManagerRemoteLike = {
    async listBundles(...args: unknown[]) {
      seenLegacy.push(args)
      if (args.length !== 0) {
        throw new Error(`client api: pluginManager/listBundles expected 0 argument(s), got ${args.length}`)
      }
      return { ok: true, value: [{ name: '@miorin/agg', enabled: true, rows: [] }] }
    },
  }
  const legacyRes = await listAllBundles(managerLegacy)
  assert.equal(legacyRes.ok, true)
  assert.deepEqual(seenLegacy, [[{}], []])

  let transportCalls = 0
  await assert.rejects(
    () => listAllBundles({
      async listBundles() {
        transportCalls += 1
        throw new Error('transport failed')
      },
    }),
    /transport failed/,
  )
  assert.equal(transportCalls, 1)

  // Verify AggregateConfigPanel client effect passes options object to pluginManager.listBundles
  const dir = copyFixture('basic', t)
  const generated = runCli(dir, 'generate')
  assert.equal(generated.status, 0, generated.output)
  const clientCode = await compileGeneratedClient(dir, '@local/dsh-aggregate-fixture')
  let loaded: { id: string; factory: (req: (id: string) => unknown) => Record<string, unknown> } | undefined
  vm.runInNewContext(clientCode, {
    window: { __ModuleLoader__: { load(payload: typeof loaded) { loaded = payload } } },
  })
  const effects: Array<() => void | (() => void)> = []
  const stateValues: unknown[] = []
  let stateIndex = 0
  const mod = loaded!.factory(id => {
    if (id === 'react') {
      return {
        Fragment: Symbol('Fragment'),
        createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props, children }),
        useEffect: (fn: () => void | (() => void)) => { effects.push(fn) },
        useId: () => 'arity-test-id',
        useRef: (v: unknown) => ({ current: v }),
        useState: (v: unknown) => {
          const idx = stateIndex++
          if (!(idx in stateValues)) stateValues[idx] = v
          return [stateValues[idx], (next: unknown) => {
            stateValues[idx] = typeof next === 'function' ? (next as (prev: unknown) => unknown)(stateValues[idx]) : next
          }]
        },
        useSyncExternalStore: (_sub: unknown, get: () => unknown) => get(),
      }
    }
    if (id === '@deepseek-ai/dsh-client-ui-primitives') {
      return {
        Button: () => null,
        IconChevronRightOutlineRegular: () => null,
        IconChevronsUpDownOutlineMedium: () => null,
        Modal: () => null,
        PluginArtworkSubagent: () => null,
        Switch: () => null,
        Tooltip: ({ children }: { children: unknown }) => children,
      }
    }
    throw new Error(`unexpected require: ${id}`)
  }) as { apply: (ctx: AggregateRuntimeContext) => void }

  const clientCalls: unknown[][] = []
  const slots = createFakeSlots()
  slots.declare('plugins.bundle.config', { kind: 'keyed', scope: 'root' })
  slots.declare('plugins.detail.actions', { kind: 'list', scope: 'root' })
  let cleanup: (() => void) | undefined
  mod.apply({
    slots,
    remote: {
      pluginManager: {
        async listBundles(...args: unknown[]) {
          clientCalls.push(args)
          if (args.length !== 1) {
            throw new Error(`client api: pluginManager/listBundles expected 1 argument(s), got ${args.length}`)
          }
          return { ok: true, value: [] }
        },
        async listPlugins() {
          return { ok: true, value: [] }
        },
      },
      $on: () => () => {},
    },
    on: () => () => {},
    effect(cb) {
      const res = cb()
      if (typeof res === 'function') cleanup = res
    },
  })
  try {
    const panelFactory = slots.factories.get('dsh-aggregate.config:@local/dsh-aggregate-fixture')!
    stateIndex = 0
    ;(panelFactory.component as (p: Record<string, unknown>) => unknown)({
      view: 'page',
      canToggle: true,
      renderSlot: () => null,
    })
    for (const run of effects) run()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(clientCalls.length, 1)
    assert.equal(clientCalls[0].length, 1)
    assert.deepEqual(Object.entries(clientCalls[0][0] as Record<string, unknown>), [])
  } finally {
    cleanup?.()
  }
})

test('emitted dist/runtime/*.d.ts files stay standalone without ambient react or primitive leaks', () => {
  const runtimeDist = resolve(PACKAGE_ROOT, 'dist', 'runtime')
  for (const file of ['index.d.ts', 'client.d.ts', 'controller.d.ts', 'host.d.ts']) {
    const filePath = join(runtimeDist, file)
    assert.equal(existsSync(filePath), true, `missing ${filePath}`)
    const dts = readFileSync(filePath, 'utf8')
    assert.doesNotMatch(dts, /declare module/, `${file} must not emit ambient module declarations`)
    assert.doesNotMatch(dts, /['"]react['"]/, `${file} must not leak react import`)
    assert.doesNotMatch(dts, /@deepseek-ai\/dsh-client-ui-primitives/, `${file} must not leak primitives import`)
  }
})
