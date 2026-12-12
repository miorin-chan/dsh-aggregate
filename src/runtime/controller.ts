export interface SlotEntryLike {
  readonly component: unknown
  readonly options: {
    readonly key?: string
    readonly id?: string
    readonly order?: number
    readonly priority?: number
  }
  readonly inject?: ((...args: never[]) => Record<string, unknown>) | undefined
  readonly store?: unknown
  readonly locale?: string | undefined
}

export interface SlotsLike {
  entriesOfSlot(key: string): readonly SlotEntryLike[]
  subscribe(key: string, listener: () => void): () => void
  inject(key: string, mount: () => () => void): () => void
  register(options: Record<string, unknown>, component: unknown): () => void
  registerFactory(options: Record<string, unknown>, component: unknown): () => void
}

export interface LocaleSnapshotLike {
  readonly active: string
  readonly revision: number
}

export interface LocaleLike {
  getSnapshot(): LocaleSnapshotLike
  subscribe(listener: () => void): () => void
}

export type LocalizedTitleLike = string | Readonly<Record<string, string>>

export type MemberDefaultsMap = Readonly<Record<string, boolean>>

export interface PluginRowRefLike {
  readonly rowId: string
  readonly moduleName: string
  readonly enabled: boolean
}

export interface PluginPackageRefLike {
  readonly name: string
  readonly enabled: boolean
  readonly rows: readonly PluginRowRefLike[]
}

export type PluginsSubjectLike =
  | { readonly kind: 'bundle'; readonly pkg: PluginPackageRefLike }
  | { readonly kind: 'row' | 'item' }

export interface PluginInfoLike {
  readonly entryId: string
  readonly enabled: boolean
  readonly readOnlyReason?: string
  readonly fiberPhase?: 'pending' | 'active' | 'failed' | 'disposing' | 'disposed' | null
  readonly diagnostic?: string
}

export interface ChangeResultLike {
  readonly application: string
  readonly error?: { readonly code: string; readonly diagnostic?: string }
}

export interface RestoreDiffItem {
  readonly rowId: string
  readonly moduleName: string
  readonly member: string
  readonly currentEnabled: boolean
  readonly defaultEnabled: boolean
}

export interface RestoreOutcome {
  readonly status: 'noop' | 'restored' | 'restart-required' | 'partial-error' | 'error' | 'unavailable'
  readonly changed: number
  readonly failed: number
}

export interface BundleRowLike {
  readonly rowId: string
  readonly moduleName: string
  readonly entryId?: string
  readonly meta?: {
    readonly title?: LocalizedTitleLike
    readonly description?: LocalizedTitleLike
    readonly icon?: string
    readonly error?: string
  }
}

export interface BundleInfoLike {
  readonly name: string
  readonly enabled?: boolean
  readonly rows: readonly BundleRowLike[]
}

export interface PluginManagerRemoteLike {
  listBundles(options?: Readonly<Record<string, never>>): Promise<{ ok: true; value: readonly BundleInfoLike[] } | { ok: false }>
  listPlugins?(): Promise<{ ok: true; value: readonly PluginInfoLike[] } | { ok: false }>
  setPluginEnabled?(
    entryId: string,
    enabled: boolean,
  ): Promise<{ ok: true; value: ChangeResultLike } | { ok: false }>
}

/**
 * Call Client `pluginManager.listBundles({})` for DSH 0.3.0+ strict positional arity,
 * falling back to 0 arguments when running on legacy DSH 0.2.2/0.2.3 gateways.
 */
export async function listAllBundles(
  manager: Pick<PluginManagerRemoteLike, 'listBundles'>,
): ReturnType<PluginManagerRemoteLike['listBundles']> {
  try {
    return await manager.listBundles({})
  } catch (error) {
    if (error instanceof Error && /expected 0 argument/.test(error.message)) {
      return await (manager.listBundles as () => ReturnType<PluginManagerRemoteLike['listBundles']>)()
    }
    throw error
  }
}

export interface AggregateRuntimeContext {
  readonly slots: SlotsLike
  readonly locale?: LocaleLike
  readonly remote?: {
    readonly pluginManager?: PluginManagerRemoteLike
    $on?(event: string, listener: () => void): () => void
  }
  on?(event: string, listener: () => void): () => void
  effect?(cb: () => void | (() => void), label?: string): void
}

export interface ActiveMembersSource {
  getSnapshot(): readonly string[]
  subscribe(listener: () => void): () => void
}

export interface AggregateMemberRowItem {
  readonly rowId: string
  readonly moduleName: string
  readonly member: string
  readonly entryId?: string
  readonly title: string
  readonly description?: string
  readonly icon?: string
  readonly enabled: boolean
  readonly readOnlyReason?: string
  readonly failed: boolean
  readonly diagnostic?: string
  readonly metaError?: string
  readonly hasSettings: boolean
}

export type MemberToggleOutcome = 'applied' | 'restart-required' | 'failed'

function packageNameOf(specifier: string): string {
  const parts = specifier.split('/')
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

export function resolveLocalizedText(
  text: LocalizedTitleLike | undefined,
  activeLocale: string | undefined,
): string | undefined {
  if (typeof text === 'string') return text === '' ? undefined : text
  if (text === undefined || typeof text !== 'object') return undefined
  if (activeLocale) {
    const exact = text[activeLocale]
    if (typeof exact === 'string' && exact !== '') return exact
    const base = activeLocale.split('-')[0]
    if (base && typeof text[base] === 'string' && text[base] !== '') return text[base]
  }
  if (typeof text.en === 'string' && text.en !== '') return text.en
  return undefined
}

export function resolveLocalizedTitle(
  title: LocalizedTitleLike | undefined,
  activeLocale: string | undefined,
  fallback: string,
): string {
  return resolveLocalizedText(title, activeLocale) ?? fallback
}

export function buildMemberOutlineItems(
  bundles: readonly BundleInfoLike[],
  plugins: readonly PluginInfoLike[],
  bundleName: string,
  orderedMembers: readonly string[],
  activeMembers: readonly string[],
  activeLocale: string | undefined,
): AggregateMemberRowItem[] {
  const bundle = bundles.find(item => item.name === bundleName)
  if (bundle === undefined) return []
  const pluginByEntryId = new Map(plugins.map(entry => [entry.entryId, entry]))
  const activeSet = new Set(activeMembers)
  const rowsByMember = new Map<string, BundleRowLike[]>()
  for (const member of orderedMembers) rowsByMember.set(member, [])
  for (const row of bundle.rows) {
    const owner = packageNameOf(row.moduleName)
    const bucket = rowsByMember.get(owner)
    if (bucket !== undefined) bucket.push(row)
  }

  const items: AggregateMemberRowItem[] = []
  for (const member of orderedMembers) {
    const rows = rowsByMember.get(member) ?? []
    for (const row of rows) {
      const live = row.entryId ? pluginByEntryId.get(row.entryId) : undefined
      const description = resolveLocalizedText(row.meta?.description, activeLocale)
      const icon = typeof row.meta?.icon === 'string' && row.meta.icon !== '' ? row.meta.icon : undefined
      items.push({
        rowId: row.rowId,
        moduleName: row.moduleName,
        member,
        ...(row.entryId !== undefined ? { entryId: row.entryId } : {}),
        title: resolveLocalizedTitle(row.meta?.title, activeLocale, member),
        ...(description !== undefined ? { description } : {}),
        ...(icon !== undefined ? { icon } : {}),
        enabled: live?.enabled ?? false,
        ...(live?.readOnlyReason !== undefined ? { readOnlyReason: live.readOnlyReason } : {}),
        failed: live?.fiberPhase === 'failed',
        ...(live?.diagnostic !== undefined ? { diagnostic: live.diagnostic } : {}),
        ...(row.meta?.error !== undefined ? { metaError: row.meta.error } : {}),
        hasSettings: activeSet.has(member),
      })
    }
  }
  return items
}

export async function toggleMemberRow(
  manager: PluginManagerRemoteLike | undefined,
  entryId: string | undefined,
  enabled: boolean,
): Promise<MemberToggleOutcome> {
  if (!manager || typeof manager.setPluginEnabled !== 'function' || !entryId) {
    return 'failed'
  }
  try {
    const response = await manager.setPluginEnabled(entryId, enabled)
    if (!response.ok || response.value.application === 'failed' || response.value.application === 'overridden') {
      return 'failed'
    }
    return response.value.application === 'restart-required' ? 'restart-required' : 'applied'
  } catch {
    return 'failed'
  }
}

/** Escape a literal attribute value for safe interpolation inside CSS `[attr="..."]` selectors. */
export function escapeCssAttrValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

/**
 * Builds a bundle-scoped CSS rule that soft-folds DSH's unconditional `[data-plugin-rows]`
 * section while keeping any row error diagnostics visible.
 * Targets semantic attributes emitted by `BundleDetail` and `RowsSection` in
 * `@deepseek-ai/dsh-client-ui-plugin-manager@0.2.2-rc.5` (`src/client/PluginManagerPage.tsx`).
 */
export function buildRawRowsHideStyle(bundleName: string): string {
  const escaped = escapeCssAttrValue(bundleName)
  return `[data-plugin-detail="${escaped}"] [data-plugin-rows]:not(:has([data-state="failed"], [data-plugin-runtime-error], [data-package-meta-error])) {\n  display: none;\n}`
}

const CONFIG_SLOT = 'plugins.bundle.config'
export const AGGREGATE_CONFIG_FACTORY_PREFIX = 'dsh-aggregate.config:'

export function aggregateConfigFactoryName(bundleName: string): string {
  return `${AGGREGATE_CONFIG_FACTORY_PREFIX}${bundleName}`
}

export function aggregateMemberSlotName(bundleName: string): string {
  return `dsh-aggregate.member-config:${bundleName}`
}

export function createAggregateSettingsController(
  ctx: AggregateRuntimeContext,
  bundleName: string,
  members: readonly string[],
  createComponents: (
    factoryName: string,
    childSlot: string,
    activeMembers: ActiveMembersSource,
  ) => { readonly panel: unknown; readonly outlet: unknown },
): () => void {
  const factoryName = aggregateConfigFactoryName(bundleName)
  const childSlot = aggregateMemberSlotName(bundleName)
  const orderedMembers = members.filter((member, index) => member !== bundleName && members.indexOf(member) === index)
  const memberSet = new Set(orderedMembers)

  let disposed = false
  let activeMembers: readonly string[] = []
  const listeners = new Set<() => void>()

  const activeSource: ActiveMembersSource = {
    getSnapshot: () => activeMembers,
    subscribe: listener => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
  const emitActive = () => {
    for (const listener of listeners) listener()
  }

  const { panel, outlet } = createComponents(factoryName, childSlot, activeSource)

  let unmountSlot: (() => void) | undefined
  if (orderedMembers.length > 0) {
    unmountSlot = ctx.slots.inject(CONFIG_SLOT, () => {
      let factoryDispose: (() => void) | undefined
      let outerDispose: (() => void) | undefined
      const mirrored = new Map<string, { entry: SlotEntryLike; dispose: () => void }>()

      const safeDispose = (fn: (() => void) | undefined) => {
        if (!fn) return
        try { fn() } catch { /* Slot teardown may already have released the entry. */ }
      }

      const disposeMirrors = () => {
        for (const record of mirrored.values()) safeDispose(record.dispose)
        mirrored.clear()
        if (activeMembers.length > 0) {
          activeMembers = []
          emitActive()
        }
      }

      const disposeAll = () => {
        disposeMirrors()
        safeDispose(factoryDispose)
        factoryDispose = undefined
        safeDispose(outerDispose)
        outerDispose = undefined
      }

      const runReconcile = () => {
        if (disposed) return
        const winners = new Map<string, SlotEntryLike>()
        for (const entry of ctx.slots.entriesOfSlot(CONFIG_SLOT)) {
          const key = entry.options.key
          if (typeof key !== 'string' || !memberSet.has(key) || winners.has(key)) continue
          winners.set(key, entry)
        }

        const nextMembers = orderedMembers.filter(member => winners.has(member))
        const sameOrder = nextMembers.length === activeMembers.length
          && nextMembers.every((member, index) => member === activeMembers[index])
        const sameEntries = sameOrder
          && nextMembers.every(member => mirrored.get(member)?.entry === winners.get(member))
        if (sameEntries) return

        if (nextMembers.length === 0) {
          disposeMirrors()
          return
        }

        for (const [member, record] of [...mirrored.entries()]) {
          const nextEntry = winners.get(member)
          if (nextEntry === undefined || nextEntry !== record.entry) {
            safeDispose(record.dispose)
            mirrored.delete(member)
          }
        }

        const registeredMembers: string[] = []
        for (const member of nextMembers) {
          const nextEntry = winners.get(member)!
          const existing = mirrored.get(member)
          if (existing !== undefined && existing.entry === nextEntry) {
            registeredMembers.push(member)
            continue
          }
          try {
            // Do NOT forward options.children: DSH SlotCore.register throws synchronously
            // when two live entries declare ownership of the same child slot name.
            const dispose = ctx.slots.register({
              name: childSlot,
              key: member,
              ...(nextEntry.locale !== undefined ? { locale: nextEntry.locale } : {}),
              ...(nextEntry.inject !== undefined ? { inject: nextEntry.inject } : {}),
              ...(nextEntry.store !== undefined ? { store: nextEntry.store } : {}),
            }, nextEntry.component)
            mirrored.set(member, { entry: nextEntry, dispose })
            registeredMembers.push(member)
          } catch (error) {
            console.warn(`[${bundleName}] failed to mirror settings for ${member}:`, error)
          }
        }

        if (registeredMembers.length === 0) {
          disposeMirrors()
          return
        }
        activeMembers = registeredMembers
        emitActive()
      }

      let reconciling = false
      let needsReconcile = false
      const reconcile = () => {
        if (disposed) return
        if (reconciling) {
          needsReconcile = true
          return
        }
        reconciling = true
        try {
          do {
            needsReconcile = false
            runReconcile()
          } while (needsReconcile && !disposed)
        } finally {
          reconciling = false
        }
      }

      // Mount factory before plugins.bundle.config so subscribers (such as Atlas Manager)
      // immediately see the factory snapshot on both registration and teardown.
      factoryDispose = ctx.slots.registerFactory({
        name: factoryName,
        scope: 'root',
        children: {
          [childSlot]: { kind: 'keyed', scope: 'root' },
        },
      }, panel)
      outerDispose = ctx.slots.register({
        name: CONFIG_SLOT,
        key: bundleName,
      }, outlet)
      const unsubscribe = ctx.slots.subscribe(CONFIG_SLOT, reconcile)
      reconcile()

      return () => {
        unsubscribe()
        disposeAll()
      }
    })
  }

  return () => {
    if (disposed) return
    disposed = true
    if (unmountSlot) {
      try { unmountSlot() } catch { /* Ignore double disposal. */ }
      unmountSlot = undefined
    }
    activeMembers = []
  }
}

const DETAIL_ACTIONS_SLOT = 'plugins.detail.actions'

export function computeRestoreDiff(
  rows: readonly PluginRowRefLike[],
  defaults: MemberDefaultsMap,
): RestoreDiffItem[] {
  const diffs: RestoreDiffItem[] = []
  for (const row of rows) {
    const member = packageNameOf(row.moduleName)
    if (!Object.prototype.hasOwnProperty.call(defaults, member)) continue
    const defaultEnabled = defaults[member]
    if (row.enabled !== defaultEnabled) {
      diffs.push({
        rowId: row.rowId,
        moduleName: row.moduleName,
        member,
        currentEnabled: row.enabled,
        defaultEnabled,
      })
    }
  }
  return diffs
}

export async function restoreAggregateDefaults(
  manager: PluginManagerRemoteLike | undefined,
  bundleName: string,
  defaults: MemberDefaultsMap,
): Promise<RestoreOutcome> {
  if (!manager || typeof manager.setPluginEnabled !== 'function') {
    return { status: 'unavailable', changed: 0, failed: 0 }
  }
  const bundlesResult = await listAllBundles(manager)
  if (!bundlesResult.ok) {
    return { status: 'unavailable', changed: 0, failed: 0 }
  }
  const bundle = bundlesResult.value.find(item => item.name === bundleName)
  if (bundle === undefined || bundle.enabled === false) {
    return { status: 'unavailable', changed: 0, failed: 0 }
  }

  const pluginByEntryId = new Map<string, PluginInfoLike>()
  if (typeof manager.listPlugins === 'function') {
    const pluginsResult = await manager.listPlugins()
    if (pluginsResult.ok) {
      for (const entry of pluginsResult.value) {
        pluginByEntryId.set(entry.entryId, entry)
      }
    }
  }

  let changed = 0
  let failed = 0
  let restartRequired = false

  for (const row of bundle.rows) {
    const member = packageNameOf(row.moduleName)
    if (!Object.prototype.hasOwnProperty.call(defaults, member)) continue
    const target = defaults[member]
    if (!row.entryId) {
      failed += 1
      continue
    }
    const live = pluginByEntryId.get(row.entryId)
    if (live !== undefined && live.enabled === target) continue
    if (live?.readOnlyReason !== undefined) {
      failed += 1
      continue
    }
    try {
      const response = await manager.setPluginEnabled(row.entryId, target)
      if (!response.ok || response.value.application === 'failed' || response.value.application === 'overridden') {
        failed += 1
      } else {
        changed += 1
        if (response.value.application === 'restart-required') restartRequired = true
      }
    } catch {
      failed += 1
    }
  }

  if (failed > 0 && changed === 0) return { status: 'error', changed, failed }
  if (failed > 0) return { status: 'partial-error', changed, failed }
  if (changed === 0) return { status: 'noop', changed: 0, failed: 0 }
  if (restartRequired) return { status: 'restart-required', changed, failed: 0 }
  return { status: 'restored', changed, failed: 0 }
}

export function createAggregateRestoreController(
  ctx: AggregateRuntimeContext,
  bundleName: string,
  defaults: MemberDefaultsMap,
  createAction: () => unknown,
): () => void {
  if (Object.keys(defaults).length === 0) return () => {}
  const ActionComponent = createAction()
  let disposed = false
  let unmountSlot: (() => void) | undefined = ctx.slots.inject(DETAIL_ACTIONS_SLOT, () =>
    ctx.slots.register({
      name: DETAIL_ACTIONS_SLOT,
      id: `${bundleName}:restore-defaults`,
    }, ActionComponent),
  )

  return () => {
    if (disposed) return
    disposed = true
    if (unmountSlot) {
      try { unmountSlot() } catch { /* Ignore double disposal. */ }
      unmountSlot = undefined
    }
  }
}
