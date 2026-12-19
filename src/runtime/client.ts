import { Fragment, createElement, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import {
  Button,
  IconChevronRightOutlineRegular,
  IconChevronsUpDownOutlineMedium,
  Modal,
  PluginArtworkSubagent,
  Switch,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import {
  buildMemberOutlineItems,
  buildRawRowsHideStyle,
  computeRestoreDiff,
  createAggregateRestoreController,
  createAggregateSettingsController,
  escapeCssAttrValue,
  listAllBundles,
  restoreAggregateDefaults,
  toggleMemberRow,
  type ActiveMembersSource,
  type AggregateMemberRowItem,
  type AggregateRuntimeContext,
  type BundleInfoLike,
  type LocaleSnapshotLike,
  type MemberDefaultsMap,
  type PluginInfoLike,
  type PluginsSubjectLike,
} from './controller.js'

function buildMemberListStyles(bundleName: string): string {
  const scope = `[data-dsh-aggregate-config="${escapeCssAttrValue(bundleName)}"]`
  const knobs = `${scope} .dsh-aggregate-member-settings [data-knobs-scope]`
  return `
  .dsh-aggregate-members-root${scope} {
    display: grid;
    min-inline-size: 0;
    container-type: inline-size;
  }
  ${scope} .dsh-aggregate-member-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
  }
  ${scope} .dsh-aggregate-member-row {
    display: grid;
    gap: 0;
    padding: 10px 0;
    border-bottom: 0.5px solid var(--dsw-alias-border-l1);
  }
  ${scope} .dsh-aggregate-member-row:first-child {
    padding-top: 4px;
  }
  ${scope} .dsh-aggregate-member-row:last-child {
    padding-bottom: 4px;
    border-bottom: 0;
  }
  ${scope} .dsh-aggregate-member-main {
    display: grid;
    grid-template-columns: 36px minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px 12px;
  }
  ${scope} .dsh-aggregate-member-icon {
    box-sizing: border-box;
    display: grid;
    place-items: center;
    align-self: center;
    inline-size: 36px;
    block-size: 36px;
    padding: 0;
    border: 0.5px solid var(--dsw-alias-border-l2);
    border-radius: 9px;
    background: color-mix(in srgb, var(--dsw-alias-label-primary) 3%, transparent);
    color: var(--dsw-alias-label-secondary);
    transition: opacity 120ms ease;
  }
  ${scope} .dsh-aggregate-member-icon > img,
  ${scope} .dsh-aggregate-member-icon > svg {
    inline-size: 22px;
    block-size: 22px;
    object-fit: contain;
    border-radius: 4px;
  }
  ${scope} .dsh-aggregate-member-icon-btn {
    cursor: pointer;
    font: inherit;
  }
  ${scope} .dsh-aggregate-member-copy {
    min-inline-size: 0;
    transition: opacity 120ms ease;
  }
  ${scope} .dsh-aggregate-member-row[data-state="off"] .dsh-aggregate-member-icon,
  ${scope} .dsh-aggregate-member-row[data-state="off"] .dsh-aggregate-member-copy {
    opacity: 0.56;
  }
  ${scope} .dsh-aggregate-member-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 14px;
    line-height: 20px;
    font-weight: 500;
    color: var(--dsw-alias-label-primary);
    overflow-wrap: anywhere;
  }
  ${scope} .dsh-aggregate-member-toggle {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-inline-size: 100%;
    padding: 1px 6px;
    margin: -1px 0 -1px -6px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  ${scope} .dsh-aggregate-chevron {
    flex-shrink: 0;
    color: var(--dsw-alias-label-secondary);
    transition: transform 140ms ease;
  }
  ${scope} [aria-expanded="true"] > .dsh-aggregate-chevron {
    transform: rotate(90deg);
  }
  @media (hover: hover) {
    ${scope} .dsh-aggregate-member-icon-btn:hover {
      border-color: var(--dsw-alias-border-l2);
      background: var(--dsw-alias-interactive-bg-hover);
    }
    ${scope} .dsh-aggregate-member-toggle:hover {
      background: var(--dsw-alias-interactive-bg-hover);
    }
    ${scope} .dsh-aggregate-member-row[data-state="off"]:hover .dsh-aggregate-member-icon,
    ${scope} .dsh-aggregate-member-row[data-state="off"]:hover .dsh-aggregate-member-copy {
      opacity: 1;
    }
  }
  ${scope} .dsh-aggregate-member-settings {
    margin: 6px 0 4px 48px;
    padding: 2px 0;
    min-inline-size: 0;
  }
  @container (max-width: 520px) {
    ${scope} .dsh-aggregate-member-settings {
      margin-left: 16px;
    }
  }
  /* Compatibility bridge for member plugins still bundling @miorin/dsh-plugin-knobs-ui@0.1.1; remove once all members rebuild. */
  ${knobs} .knobs-heading { font-size: 12px; line-height: 16px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
  ${knobs} .knobs-item + .knobs-item { border-top: 0; }
  ${knobs} .knobs-row { gap: 8px 12px; padding: 6px 0; }
  ${knobs} .knobs-icon { display: none; }
  ${knobs} .knobs-title { font-size: 12.5px; line-height: 18px; font-weight: 450; color: var(--dsw-alias-label-secondary); }
  ${knobs} .knobs-desc, ${knobs} .knobs-preview, ${knobs} .knobs-feedback { font-size: 11.5px; line-height: 16px; }
  ${knobs} .knobs-control [role='switch'] { transform: scale(0.88); opacity: 0.85; }
  ${knobs} .knobs-control [role='tablist'] > button[role='tab'] { height: 22px; padding: 0 10px; font-size: 12px; line-height: 18px; }
  ${knobs} .knobs-control :has(> input), ${knobs} .knobs-reset-button { height: 28px; }
  ${knobs} .knobs-reset-button { width: 28px; }
  ${knobs} .knobs-control input { font-size: 12.5px; line-height: 18px; }
  @media (pointer: coarse) {
    ${knobs} .knobs-control input { font-size: 16px; }
  }
  @container (max-width: 520px) {
    ${knobs} .knobs-row > .knobs-control { padding-inline-start: 0; }
  }
  ${scope} .dsh-aggregate-member-failed-tag {
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 11px;
    line-height: 16px;
    font-weight: 500;
    color: var(--dsw-alias-state-error-primary);
    background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent);
  }
  ${scope} .dsh-aggregate-member-desc {
    margin: 2px 0 0;
    font-size: 12px;
    line-height: 17px;
    color: var(--dsw-alias-label-tertiary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  ${scope} .dsh-aggregate-member-status {
    margin: 4px 0 0;
    font-size: 12px;
    line-height: 16px;
    color: var(--dsw-alias-label-secondary);
    overflow-wrap: anywhere;
  }
  ${scope} .dsh-aggregate-member-status[data-error] {
    color: var(--dsw-alias-state-error-primary);
  }
  ${scope} .dsh-aggregate-member-toggle:focus-visible {
    outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
    outline-offset: 2px;
  }
  @media (prefers-reduced-motion: reduce) {
    ${scope} .dsh-aggregate-member-icon,
    ${scope} .dsh-aggregate-member-copy,
    ${scope} .dsh-aggregate-chevron {
      transition: none;
    }
  }
`
}

function buildOutletStyles(bundleName: string): string {
  const scope = `[data-dsh-aggregate-bundle="${escapeCssAttrValue(bundleName)}"]`
  return `
  .dsh-aggregate-detail-panel${scope} {
    display: grid;
    gap: 10px;
    min-inline-size: 0;
  }
  ${scope} .dsh-aggregate-list-head {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 6px;
    flex-wrap: wrap;
  }
  /* Matches .sectionTitle / .sectionCount in @deepseek-ai/dsh-client-ui-plugin-manager@0.2.2-rc.5. */
  ${scope} .dsh-aggregate-list-title {
    margin: 0;
    font-size: 14px;
    font-weight: 500;
    line-height: 20px;
    color: var(--dsw-alias-label-primary);
  }
  ${scope} .dsh-aggregate-list-count {
    display: inline-flex;
    align-items: center;
    height: 18px;
    padding: 0 6px;
    border-radius: 999px;
    font-size: 11px;
    line-height: 18px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    color: var(--dsw-alias-label-secondary);
    background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent);
  }
  ${scope} .dsh-aggregate-expand-all {
    display: inline-grid;
    place-items: center;
    inline-size: 24px;
    block-size: 24px;
    min-width: 24px;
    min-height: 24px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--dsw-alias-label-secondary);
    cursor: pointer;
    transition: color 120ms ease, background-color 120ms ease;
  }
  @media (hover: hover) {
    ${scope} .dsh-aggregate-expand-all:hover {
      color: var(--dsw-alias-label-primary);
      background: var(--dsw-alias-interactive-bg-hover);
    }
    ${scope} .dsh-aggregate-raw-toggle:hover {
      color: var(--dsw-alias-label-primary);
      background: var(--dsw-alias-interactive-bg-hover);
    }
  }
  ${scope} .dsh-aggregate-expand-all:active {
    color: var(--dsw-alias-label-primary);
    background: var(--dsw-alias-interactive-bg-active);
  }
  ${scope} .dsh-aggregate-expand-all:focus-visible {
    outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
    outline-offset: 2px;
  }
  ${scope} .dsh-aggregate-raw-footer {
    display: flex;
    justify-content: flex-start;
    padding-top: 8px;
    border-top: 0.5px solid var(--dsw-alias-border-l1);
  }
  ${scope} .dsh-aggregate-raw-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 8px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--dsw-alias-label-secondary);
    font: inherit;
    font-size: 12px;
    line-height: 18px;
    cursor: pointer;
  }
  ${scope} .dsh-aggregate-raw-chevron {
    flex-shrink: 0;
    transition: transform 140ms ease;
  }
  ${scope} .dsh-aggregate-raw-toggle[aria-expanded="true"] .dsh-aggregate-raw-chevron {
    transform: rotate(90deg);
  }
  ${scope} .dsh-aggregate-raw-toggle:focus-visible {
    outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
    outline-offset: 2px;
  }
  @media (prefers-reduced-motion: reduce) {
    ${scope} .dsh-aggregate-expand-all,
    ${scope} .dsh-aggregate-raw-chevron {
      transition: none;
    }
  }
`
}

function buildRestoreStyles(bundleName: string): string {
  const scope = `[data-dsh-aggregate-restore-status="${escapeCssAttrValue(bundleName)}"]`
  return `
  ${scope} {
    font-size: 12px;
    line-height: 16px;
    color: var(--dsw-alias-label-secondary);
  }
  ${scope}[data-error] {
    color: var(--dsw-alias-state-error-primary);
  }
`
}

interface RestoreLabels {
  readonly restoreButton: string
  readonly restoring: string
  readonly confirmTitle: string
  readonly confirmBody: string
  readonly confirmAction: string
  readonly cancelAction: string
  readonly closeAction: string
  readonly alreadyDefaultTitle: string
  readonly restartRequired: string
  readonly restoreFailed: string
}

const RESTORE_LABELS: Readonly<Record<string, RestoreLabels>> = {
  en: {
    restoreButton: 'Restore defaults',
    restoring: 'Restoring…',
    confirmTitle: 'Restore default sub-plugins?',
    confirmBody: 'Restore {count} changed sub-plugin switch(es) to this bundle’s defaults? Saved plugin settings are kept.',
    confirmAction: 'Restore defaults',
    cancelAction: 'Cancel',
    closeAction: 'Close',
    alreadyDefaultTitle: 'All sub-plugins match defaults',
    restartRequired: 'Restart required to apply defaults',
    restoreFailed: 'Could not restore all defaults',
  },
  zh: {
    restoreButton: '恢复默认',
    restoring: '正在恢复…',
    confirmTitle: '恢复子插件默认开关？',
    confirmBody: '将把 {count} 项已改动的子插件开关恢复为本聚合包的默认状态，各子插件已保存的设置会保留。',
    confirmAction: '恢复默认',
    cancelAction: '取消',
    closeAction: '关闭',
    alreadyDefaultTitle: '所有子插件均已是默认状态',
    restartRequired: '需要重启以完成生效',
    restoreFailed: '未能恢复全部默认开关',
  },
  ja: {
    restoreButton: 'デフォルトに戻す',
    restoring: '復元中…',
    confirmTitle: 'サブプラグインの既定状態に戻しますか？',
    confirmBody: '変更された {count} 件のサブプラグインのスイッチをこのバンドルの既定状態に戻します。保存された設定は維持されます。',
    confirmAction: 'デフォルトに戻す',
    cancelAction: 'キャンセル',
    closeAction: '閉じる',
    alreadyDefaultTitle: 'すべてのサブプラグインは既定状態です',
    restartRequired: '反映には再起動が必要です',
    restoreFailed: 'すべての既定状態を復元できませんでした',
  },
  de: {
    restoreButton: 'Standard wiederherstellen',
    restoring: 'Wird wiederhergestellt…',
    confirmTitle: 'Standard-Unterplugins wiederherstellen?',
    confirmBody: '{count} geänderte Unterplugin-Schalter auf die Standardwerte dieses Pakets zurücksetzen? Gespeicherte Einstellungen bleiben erhalten.',
    confirmAction: 'Standard wiederherstellen',
    cancelAction: 'Abbrechen',
    closeAction: 'Schließen',
    alreadyDefaultTitle: 'Alle Unterplugins entsprechen den Standardwerten',
    restartRequired: 'Neustart erforderlich, um Änderungen anzuwenden',
    restoreFailed: 'Nicht alle Standardwerte konnten wiederhergestellt werden',
  },
  es: {
    restoreButton: 'Restaurar valores predeterminados',
    restoring: 'Restaurando…',
    confirmTitle: '¿Restaurar los subcomplementos predeterminados?',
    confirmBody: 'Se restaurarán {count} interruptores modificados a los valores predeterminados del paquete. La configuración guardada se conservará.',
    confirmAction: 'Restaurar valores predeterminados',
    cancelAction: 'Cancelar',
    closeAction: 'Cerrar',
    alreadyDefaultTitle: 'Todos los subcomplementos coinciden con los valores predeterminados',
    restartRequired: 'Se requiere reiniciar para aplicar los cambios',
    restoreFailed: 'No se pudieron restaurar todos los valores predeterminados',
  },
  fr: {
    restoreButton: 'Rétablir les valeurs par défaut',
    restoring: 'Rétablissement…',
    confirmTitle: 'Rétablir les sous-plugins par défaut ?',
    confirmBody: 'Rétablir {count} interrupteur(s) modifié(s) aux valeurs par défaut de ce paquet ? Les paramètres enregistrés sont conservés.',
    confirmAction: 'Rétablir les valeurs par défaut',
    cancelAction: 'Annuler',
    closeAction: 'Fermer',
    alreadyDefaultTitle: 'Tous les sous-plugins correspondent aux valeurs par défaut',
    restartRequired: 'Redémarrage requis pour appliquer les modifications',
    restoreFailed: 'Impossible de rétablir toutes les valeurs par défaut',
  },
  pt: {
    restoreButton: 'Restaurar padrões',
    restoring: 'Restaurando…',
    confirmTitle: 'Restaurar subplugins padrão?',
    confirmBody: 'Restaurar {count} interruptor(es) alterado(s) para os padrões deste pacote? As configurações salvas serão mantidas.',
    confirmAction: 'Restaurar padrões',
    cancelAction: 'Cancelar',
    closeAction: 'Fechar',
    alreadyDefaultTitle: 'Todos os subplugins estão no padrão',
    restartRequired: 'Reinicialização necessária para aplicar',
    restoreFailed: 'Não foi possível restaurar todos os padrões',
  },
  ru: {
    restoreButton: 'Сбросить по умолчанию',
    restoring: 'Восстановление…',
    confirmTitle: 'Восстановить подплагины по умолчанию?',
    confirmBody: 'Восстановить {count} изменённых переключателей до значений по умолчанию? Сохранённые настройки плагинов сохранятся.',
    confirmAction: 'Сбросить по умолчанию',
    cancelAction: 'Отмена',
    closeAction: 'Закрыть',
    alreadyDefaultTitle: 'Все подплагины соответствуют значениям по умолчанию',
    restartRequired: 'Требуется перезапуск для применения изменений',
    restoreFailed: 'Не удалось восстановить все значения по умолчанию',
  },
}

interface OutlineLabels {
  readonly headingPlugins: string
  readonly headingPluginsAndSettings: string
  readonly expandAll: string
  readonly collapseAll: string
  readonly toggleMember: string
  readonly memberFailed: string
  readonly memberToggleFailed: string
  readonly memberRestartRequired: string
  readonly showRawComponents: string
  readonly hideRawComponents: string
  readonly loadingMembers: string
  readonly emptyMembers: string
}

const OUTLINE_LABELS: Readonly<Record<string, OutlineLabels>> = {
  en: {
    headingPlugins: 'Sub-plugins',
    headingPluginsAndSettings: 'Sub-plugins & settings',
    expandAll: 'Expand all',
    collapseAll: 'Collapse all',
    toggleMember: 'Toggle {name}',
    memberFailed: 'Failed to start',
    memberToggleFailed: 'Could not update this sub-plugin',
    memberRestartRequired: 'Restart required to apply change',
    showRawComponents: 'Show included components',
    hideRawComponents: 'Hide included components',
    loadingMembers: 'Loading sub-plugins…',
    emptyMembers: 'No sub-plugins found',
  },
  zh: {
    headingPlugins: '子插件',
    headingPluginsAndSettings: '子插件及设置',
    expandAll: '展开全部',
    collapseAll: '折叠全部',
    toggleMember: '切换 {name}',
    memberFailed: '启动失败',
    memberToggleFailed: '无法更改该子插件状态',
    memberRestartRequired: '需要重启以生效',
    showRawComponents: '显示包含的组件',
    hideRawComponents: '收起包含的组件',
    loadingMembers: '正在加载子插件…',
    emptyMembers: '未找到子插件',
  },
  ja: {
    headingPlugins: 'サブプラグイン',
    headingPluginsAndSettings: 'サブプラグインと設定',
    expandAll: 'すべて展開',
    collapseAll: 'すべて折りたたむ',
    toggleMember: '{name} を切り替え',
    memberFailed: '起動に失敗しました',
    memberToggleFailed: 'このサブプラグインの状態を変更できませんでした',
    memberRestartRequired: '反映には再起動が必要です',
    showRawComponents: '含まれるコンポーネントを表示',
    hideRawComponents: '含まれるコンポーネントを非表示',
    loadingMembers: 'サブプラグインを読み込み中…',
    emptyMembers: 'サブプラグインが見つかりません',
  },
  de: {
    headingPlugins: 'Unterplugins',
    headingPluginsAndSettings: 'Unterplugins & Einstellungen',
    expandAll: 'Alle aufklappen',
    collapseAll: 'Alle zuklappen',
    toggleMember: '{name} umschalten',
    memberFailed: 'Start fehlgeschlagen',
    memberToggleFailed: 'Dieses Unterplugin konnte nicht geändert werden',
    memberRestartRequired: 'Neustart erforderlich, um Änderungen anzuwenden',
    showRawComponents: 'Enthaltene Komponenten anzeigen',
    hideRawComponents: 'Enthaltene Komponenten ausblenden',
    loadingMembers: 'Unterplugins werden geladen…',
    emptyMembers: 'Keine Unterplugins gefunden',
  },
  es: {
    headingPlugins: 'Subcomplementos',
    headingPluginsAndSettings: 'Subcomplementos y configuración',
    expandAll: 'Expandir todo',
    collapseAll: 'Contraer todo',
    toggleMember: 'Alternar {name}',
    memberFailed: 'Error al iniciar',
    memberToggleFailed: 'No se pudo actualizar este subcomplemento',
    memberRestartRequired: 'Se requiere reiniciar para aplicar el cambio',
    showRawComponents: 'Mostrar componentes incluidos',
    hideRawComponents: 'Ocultar componentes incluidos',
    loadingMembers: 'Cargando subcomplementos…',
    emptyMembers: 'No se encontraron subcomplementos',
  },
  fr: {
    headingPlugins: 'Sous-plugins',
    headingPluginsAndSettings: 'Sous-plugins et paramètres',
    expandAll: 'Tout développer',
    collapseAll: 'Tout réduire',
    toggleMember: 'Activer ou désactiver {name}',
    memberFailed: 'Échec du démarrage',
    memberToggleFailed: 'Impossible de modifier ce sous-plugin',
    memberRestartRequired: 'Redémarrage requis pour appliquer la modification',
    showRawComponents: 'Afficher les composants inclus',
    hideRawComponents: 'Masquer les composants inclus',
    loadingMembers: 'Chargement des sous-plugins…',
    emptyMembers: 'Aucun sous-plugin trouvé',
  },
  pt: {
    headingPlugins: 'Subplugins',
    headingPluginsAndSettings: 'Subplugins e configurações',
    expandAll: 'Expandir tudo',
    collapseAll: 'Recolher tudo',
    toggleMember: 'Alternar {name}',
    memberFailed: 'Falha ao iniciar',
    memberToggleFailed: 'Não foi possível atualizar este subplugin',
    memberRestartRequired: 'Reinicialização necessária para aplicar a alteração',
    showRawComponents: 'Mostrar componentes incluídos',
    hideRawComponents: 'Ocultar componentes incluídos',
    loadingMembers: 'Carregando subplugins…',
    emptyMembers: 'Nenhum subplugin encontrado',
  },
  ru: {
    headingPlugins: 'Подплагины',
    headingPluginsAndSettings: 'Подплагины и настройки',
    expandAll: 'Развернуть всё',
    collapseAll: 'Свернуть всё',
    toggleMember: 'Переключить {name}',
    memberFailed: 'Ошибка запуска',
    memberToggleFailed: 'Не удалось обновить состояние подплагина',
    memberRestartRequired: 'Требуется перезапуск для применения изменений',
    showRawComponents: 'Показать входящие компоненты',
    hideRawComponents: 'Скрыть входящие компоненты',
    loadingMembers: 'Загрузка подплагинов…',
    emptyMembers: 'Подплагины не найдены',
  },
}

const NOOP_SUBSCRIBE = () => () => {}
const DEFAULT_LOCALE: LocaleSnapshotLike = { active: 'en', revision: 0 }

function resolveLocaleEntry<T>(table: Readonly<Record<string, T>>, activeLocale: string | undefined): T {
  if (activeLocale) {
    if (table[activeLocale]) return table[activeLocale]
    const base = activeLocale.split('-')[0]
    if (base && table[base]) return table[base]
  }
  return table.en
}

function useActiveLocaleSnapshot(ctx: AggregateRuntimeContext): LocaleSnapshotLike {
  return useSyncExternalStore(
    listener => (ctx.locale ? ctx.locale.subscribe(listener) : NOOP_SUBSCRIBE()),
    () => (ctx.locale ? ctx.locale.getSnapshot() : DEFAULT_LOCALE),
    () => (ctx.locale ? ctx.locale.getSnapshot() : DEFAULT_LOCALE),
  )
}

function usePluginInventory(
  ctx: AggregateRuntimeContext,
  includePlugins: boolean,
  enabled = true,
): { readonly bundles: readonly BundleInfoLike[]; readonly plugins: readonly PluginInfoLike[]; readonly loaded: boolean } {
  const [bundles, setBundles] = useState<readonly BundleInfoLike[]>([])
  const [plugins, setPlugins] = useState<readonly PluginInfoLike[]>([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (!enabled) {
      setLoaded(true)
      return
    }
    const manager = ctx.remote?.pluginManager
    if (!manager) {
      setLoaded(true)
      return
    }
    let cancelled = false
    const load = async () => {
      try {
        const [bundlesResult, pluginsResult] = await Promise.all([
          listAllBundles(manager),
          includePlugins && typeof manager.listPlugins === 'function'
            ? manager.listPlugins()
            : Promise.resolve(undefined),
        ])
        if (cancelled) return
        if (bundlesResult.ok) setBundles(bundlesResult.value)
        if (pluginsResult?.ok) setPlugins(pluginsResult.value)
      } catch {
        // Retain fallback metadata if inventory lookup fails.
      } finally {
        if (!cancelled) setLoaded(true)
      }
    }
    void load()
    const offChanged = ctx.remote?.$on?.('plugin-manager/changed', () => { void load() })
    const offReset = ctx.on?.('connection/reset', () => { void load() })
    return () => {
      cancelled = true
      offChanged?.()
      offReset?.()
    }
  }, [ctx, includePlugins, enabled])

  return { bundles, plugins, loaded }
}

function ChevronArrow({ className }: { readonly className: string }) {
  if (typeof IconChevronRightOutlineRegular === 'function') {
    return createElement(IconChevronRightOutlineRegular, {
      size: 12,
      className,
      'aria-hidden': true,
    })
  }
  return createElement(
    'svg',
    {
      className,
      width: 12,
      height: 12,
      viewBox: '0 0 12 12',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.5,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
    },
    createElement('path', { d: 'M4.5 2.5 8 6l-3.5 3.5' }),
  )
}

function ExpandCollapseAllIcon({ expanded }: { readonly expanded: boolean }) {
  if (!expanded) {
    if (typeof IconChevronsUpDownOutlineMedium === 'function') {
      return createElement(IconChevronsUpDownOutlineMedium, { size: 14, 'aria-hidden': true })
    }
    return createElement(
      'svg',
      {
        width: 14,
        height: 14,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.3,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      createElement('path', { d: 'm5.1 6 2.9-2.9L10.9 6' }),
      createElement('path', { d: 'm5.1 10 2.9 2.9 2.9-2.9' }),
    )
  }
  // Inward chevron mirror of IconChevronsUpDownOutlineMedium in @deepseek-ai/dsh-client-ui-primitives@0.2.2-rc.5.
  return createElement(
    'svg',
    {
      width: 14,
      height: 14,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.3,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
    },
    createElement('path', { d: 'm5.1 3.5 2.9 2.9 2.9-2.9' }),
    createElement('path', { d: 'm5.1 12.5 2.9-2.9 2.9 2.9' }),
  )
}

interface ExpandCommand {
  readonly action: 'expand' | 'collapse'
  readonly seq: number
}

function buildExpandedMap(members: readonly string[]): Readonly<Record<string, true>> {
  const next: Record<string, true> = {}
  for (const member of members) next[member] = true
  return next
}

export function createAggregateSettingsRuntime(
  ctx: AggregateRuntimeContext,
  bundleName: string,
  members: readonly string[],
): () => void {
  const orderedMembers = members.filter((member, index) => member !== bundleName && members.indexOf(member) === index)

  return createAggregateSettingsController(
    ctx,
    bundleName,
    orderedMembers,
    (factoryName: string, childSlot: string, activeSource: ActiveMembersSource) => {
      function AggregateConfigPanel(props: {
        readonly view?: 'summary' | 'page'
        readonly member?: string
        readonly canToggle?: boolean
        readonly labelledBy?: string
        readonly expandCommand?: ExpandCommand
        readonly onAllExpandedChange?: (expanded: boolean) => void
        readonly useRemoteAccess?: (method: string) => boolean
        readonly renderSlot?: (slot: string, ownerProps: Record<string, unknown>, opts?: { readonly entryKey?: string }) => unknown
      }) {
        const currentMembers = useSyncExternalStore(activeSource.subscribe, activeSource.getSnapshot, activeSource.getSnapshot)
        const localeSnapshot = useActiveLocaleSnapshot(ctx)
        const singleMember = props.member !== undefined
        const { bundles, plugins, loaded } = usePluginInventory(ctx, !singleMember, !singleMember)
        const [expandedMembers, setExpandedMembers] = useState<Readonly<Record<string, true>>>(
          props.expandCommand?.action === 'expand' ? buildExpandedMap(orderedMembers) : {},
        )
        const [busyEntries, setBusyEntries] = useState<Readonly<Record<string, true>>>({})
        const [rowNotices, setRowNotices] = useState<Readonly<Record<string, 'restart-required' | 'error'>>>({})
        const lastExpandSeqRef = useRef<number | undefined>(props.expandCommand?.seq)
        const allExpandedCallbackRef = useRef(props.onAllExpandedChange)
        allExpandedCallbackRef.current = props.onAllExpandedChange
        const listId = useId()

        useEffect(() => {
          const command = props.expandCommand
          if (!command || command.seq === lastExpandSeqRef.current) return
          lastExpandSeqRef.current = command.seq
          setExpandedMembers(command.action === 'expand' ? buildExpandedMap(orderedMembers) : {})
        }, [props.expandCommand?.seq, props.expandCommand?.action])

        const allMembersExpanded = currentMembers.length > 0 && currentMembers.every(member => Boolean(expandedMembers[member]))
        useEffect(() => {
          if (props.view === 'page' && !singleMember) {
            allExpandedCallbackRef.current?.(allMembersExpanded)
          }
        }, [props.view, singleMember, allMembersExpanded])

        if (props.view !== 'page') return null

        if (singleMember) {
          if (typeof props.renderSlot !== 'function' || !currentMembers.includes(props.member!)) {
            return null
          }
          return props.renderSlot(childSlot, { view: 'page' }, { entryKey: props.member! })
        }

        const canToggle = props.canToggle ?? props.useRemoteAccess?.('pluginManager/setPluginEnabled') ?? true
        const labels = resolveLocaleEntry(OUTLINE_LABELS, localeSnapshot.active)
        const items = buildMemberOutlineItems(
          bundles,
          plugins,
          bundleName,
          orderedMembers,
          currentMembers,
          localeSnapshot.active,
        )

        const toggleExpanded = (member: string) => {
          setExpandedMembers(prev => {
            const next = { ...prev }
            if (next[member]) delete next[member]
            else next[member] = true
            return next
          })
        }

        const handleToggle = async (item: AggregateMemberRowItem, nextEnabled: boolean) => {
          if (!item.entryId || busyEntries[item.entryId]) return
          const entryId = item.entryId
          setBusyEntries(prev => ({ ...prev, [entryId]: true }))
          setRowNotices(prev => {
            if (!prev[entryId]) return prev
            const next = { ...prev }
            delete next[entryId]
            return next
          })
          try {
            const outcome = await toggleMemberRow(ctx.remote?.pluginManager, entryId, nextEnabled)
            if (outcome === 'restart-required') {
              setRowNotices(prev => ({ ...prev, [entryId]: 'restart-required' }))
            } else if (outcome === 'failed') {
              setRowNotices(prev => ({ ...prev, [entryId]: 'error' }))
            }
          } finally {
            setBusyEntries(prev => {
              const next = { ...prev }
              delete next[entryId]
              return next
            })
          }
        }

        return createElement(
          'div',
          { className: 'dsh-aggregate-members-root', 'data-dsh-aggregate-config': bundleName },
          createElement('style', null, buildMemberListStyles(bundleName)),
          !loaded && items.length === 0
            ? createElement('p', { className: 'dsh-aggregate-member-status', role: 'status' }, labels.loadingMembers)
            : items.length === 0
              ? createElement('p', { className: 'dsh-aggregate-member-status', role: 'status' }, labels.emptyMembers)
              : createElement(
                'ul',
                {
                  className: 'dsh-aggregate-member-list',
                  ...(props.labelledBy !== undefined ? { 'aria-labelledby': props.labelledBy } : {}),
                  'data-dsh-aggregate-panel': 'plugins',
                },
                ...items.map((item, index) => {
                  const canExpand = item.hasSettings && typeof props.renderSlot === 'function'
                  const isExpanded = canExpand && Boolean(expandedMembers[item.member])
                  const isBusy = item.entryId !== undefined && Boolean(busyEntries[item.entryId])
                  const notice = item.entryId !== undefined ? rowNotices[item.entryId] : undefined
                  const settingsBodyId = `${listId}-settings-${index}`
                  const iconNode = item.icon
                    ? createElement('img', { src: item.icon, width: 22, height: 22, alt: '' })
                    : typeof PluginArtworkSubagent === 'function'
                      ? createElement(PluginArtworkSubagent, { size: 22 })
                      : null
                  const descParagraph = item.description
                    ? createElement('p', { className: 'dsh-aggregate-member-desc' }, item.description)
                    : null
                  const descNode = descParagraph && item.description
                    ? (typeof Tooltip === 'function'
                      ? createElement(Tooltip, {
                        label: item.description,
                        side: 'top',
                        portal: true,
                        delayMs: 250,
                        onlyWhenClipped: true,
                      }, descParagraph)
                      : descParagraph)
                    : null
                  return createElement(
                    'li',
                    {
                      key: item.rowId,
                      className: 'dsh-aggregate-member-row',
                      'data-dsh-aggregate-row': item.rowId,
                      'data-dsh-aggregate-member-row': item.member,
                      ...(item.failed ? { 'data-state': 'failed' } : item.enabled ? {} : { 'data-state': 'off' }),
                    },
                    createElement(
                      'div',
                      { className: 'dsh-aggregate-member-main' },
                      canExpand
                        ? createElement(
                          'button',
                          {
                            type: 'button',
                            className: 'dsh-aggregate-member-icon dsh-aggregate-member-icon-btn',
                            tabIndex: -1,
                            'aria-hidden': true,
                            onClick: () => { toggleExpanded(item.member) },
                          },
                          iconNode,
                        )
                        : createElement('span', { className: 'dsh-aggregate-member-icon', 'aria-hidden': true }, iconNode),
                      createElement(
                        'div',
                        { className: 'dsh-aggregate-member-copy' },
                        createElement(
                          'div',
                          { className: 'dsh-aggregate-member-head' },
                          canExpand
                            ? createElement(
                              'button',
                              {
                                type: 'button',
                                className: 'dsh-aggregate-member-toggle',
                                'data-dsh-aggregate-member-toggle': item.member,
                                'aria-expanded': isExpanded,
                                'aria-controls': settingsBodyId,
                                onClick: () => { toggleExpanded(item.member) },
                              },
                              createElement('span', null, item.title),
                              createElement(ChevronArrow, { className: 'dsh-aggregate-chevron' }),
                            )
                            : createElement('span', null, item.title),
                          item.failed
                            ? createElement('span', { className: 'dsh-aggregate-member-failed-tag' }, labels.memberFailed)
                            : null,
                        ),
                        descNode,
                        item.metaError
                          ? createElement('p', { className: 'dsh-aggregate-member-status', role: 'status', 'data-error': '' }, item.metaError)
                          : null,
                        item.diagnostic
                          ? createElement('p', { className: 'dsh-aggregate-member-status', role: 'status', 'data-error': '' }, item.diagnostic)
                          : null,
                        notice !== undefined
                          ? createElement(
                            'p',
                            {
                              className: 'dsh-aggregate-member-status',
                              role: 'status',
                              ...(notice === 'error' ? { 'data-error': '' } : {}),
                            },
                            notice === 'restart-required' ? labels.memberRestartRequired : labels.memberToggleFailed,
                          )
                          : null,
                      ),
                      createElement(Switch, {
                        checked: item.enabled,
                        label: labels.toggleMember.replace('{name}', item.title),
                        disabled: !canToggle || !item.entryId || item.readOnlyReason !== undefined || isBusy,
                        ...(item.readOnlyReason !== undefined ? { title: item.readOnlyReason } : {}),
                        onChange: (next: boolean) => { void handleToggle(item, next) },
                      }),
                    ),
                    isExpanded
                      ? createElement(
                        'div',
                        {
                          id: settingsBodyId,
                          className: 'dsh-aggregate-member-settings',
                          'data-dsh-aggregate-member': item.member,
                          'data-dsh-aggregate-member-settings': item.member,
                        },
                        props.renderSlot!(childSlot, { view: 'page' }, { entryKey: item.member }),
                      )
                      : null,
                  )
                }),
              ),
        )
      }

      function AggregateConfigOutlet(props: {
        readonly view?: 'summary' | 'page'
        readonly renderFactorySlot?: (name: string, inputProps: Record<string, unknown>) => unknown
        readonly useRemoteAccess?: (method: string) => boolean
      }) {
        const currentMembers = useSyncExternalStore(activeSource.subscribe, activeSource.getSnapshot, activeSource.getSnapshot)
        const localeSnapshot = useActiveLocaleSnapshot(ctx)
        const [showRawRows, setShowRawRows] = useState(false)
        const [allExpanded, setAllExpanded] = useState(false)
        const [expandCommand, setExpandCommand] = useState<ExpandCommand | undefined>(undefined)
        const listId = useId()

        if (props.view !== 'page') return null

        const labels = resolveLocaleEntry(OUTLINE_LABELS, localeSnapshot.active)
        const canToggle = props.useRemoteAccess?.('pluginManager/setPluginEnabled') ?? true
        const hasAnySettings = currentMembers.length > 0
        const canExpandAll = hasAnySettings && typeof props.renderFactorySlot === 'function'

        const handleToggleExpandAll = () => {
          const action = allExpanded ? 'collapse' : 'expand'
          setExpandCommand(prev => ({ action, seq: (prev?.seq ?? 0) + 1 }))
        }
        const expandLabel = allExpanded ? labels.collapseAll : labels.expandAll
        const expandIcon = createElement(ExpandCollapseAllIcon, { expanded: allExpanded })
        const rawExpandButton = typeof Button === 'function'
          ? createElement(Button, {
            variant: 'ghost',
            size: 'sm',
            className: 'dsh-aggregate-expand-all',
            'data-dsh-aggregate-expand-all': bundleName,
            'aria-label': expandLabel,
            ...(typeof Tooltip === 'function' ? {} : { title: expandLabel }),
            icon: expandIcon,
            onClick: handleToggleExpandAll,
          })
          : createElement(
            'button',
            {
              type: 'button',
              className: 'dsh-aggregate-expand-all',
              'data-dsh-aggregate-expand-all': bundleName,
              'aria-label': expandLabel,
              title: expandLabel,
              onClick: handleToggleExpandAll,
            },
            expandIcon,
          )
        const expandControl = canExpandAll
          ? (typeof Tooltip === 'function'
            ? createElement(Tooltip, {
              label: expandLabel,
              side: 'right',
              portal: true,
              delayMs: 300,
              focusDelayMs: 300,
            }, rawExpandButton)
            : rawExpandButton)
          : null

        return createElement(
          'div',
          { className: 'dsh-aggregate-detail-panel', 'data-dsh-aggregate-bundle': bundleName },
          createElement('style', null, buildOutletStyles(bundleName)),
          !showRawRows
            ? createElement('style', { 'data-dsh-aggregate-hide-rows': bundleName }, buildRawRowsHideStyle(bundleName))
            : null,
          createElement(
            'div',
            { className: 'dsh-aggregate-list-head' },
            createElement(
              'h4',
              { className: 'dsh-aggregate-list-title', id: listId },
              hasAnySettings ? labels.headingPluginsAndSettings : labels.headingPlugins,
            ),
            orderedMembers.length > 0
              ? createElement('span', { className: 'dsh-aggregate-list-count' }, String(orderedMembers.length))
              : null,
            expandControl,
          ),
          typeof props.renderFactorySlot === 'function'
            ? props.renderFactorySlot(factoryName, {
              view: 'page',
              canToggle,
              labelledBy: listId,
              expandCommand,
              onAllExpandedChange: setAllExpanded,
            })
            : null,
          createElement(
            'div',
            { className: 'dsh-aggregate-raw-footer' },
            createElement(
              'button',
              {
                type: 'button',
                className: 'dsh-aggregate-raw-toggle',
                'data-dsh-aggregate-raw-rows-toggle': bundleName,
                'aria-expanded': showRawRows,
                onClick: () => { setShowRawRows(prev => !prev) },
              },
              showRawRows ? labels.hideRawComponents : labels.showRawComponents,
              createElement(ChevronArrow, { className: 'dsh-aggregate-raw-chevron' }),
            ),
          ),
        )
      }

      return { panel: AggregateConfigPanel, outlet: AggregateConfigOutlet }
    },
  )
}

export function createAggregateRestoreRuntime(
  ctx: AggregateRuntimeContext,
  bundleName: string,
  defaults: MemberDefaultsMap,
): () => void {
  return createAggregateRestoreController(
    ctx,
    bundleName,
    defaults,
    () => function RestoreDefaultsAction(props: {
      readonly subject?: PluginsSubjectLike
      readonly useRemoteAccess?: (method: string) => boolean
    }) {
      const canSetPlugin = props.useRemoteAccess?.('pluginManager/setPluginEnabled') ?? true
      const canListBundles = props.useRemoteAccess?.('pluginManager/listBundles') ?? true
      const localeSnapshot = useActiveLocaleSnapshot(ctx)
      const [working, setWorking] = useState(false)
      const [notice, setNotice] = useState<'restart-required' | 'error' | undefined>(undefined)
      const [confirmOpen, setConfirmOpen] = useState(false)

      const subject = props.subject
      const activeBundle = subject?.kind === 'bundle' && subject.pkg.name === bundleName && subject.pkg.enabled
        ? subject.pkg
        : undefined
      const diffs = activeBundle ? computeRestoreDiff(activeBundle.rows, defaults) : []

      useEffect(() => {
        if (diffs.length === 0 && notice === 'error') {
          setNotice(undefined)
        }
      }, [diffs.length, notice])

      useEffect(() => {
        if (diffs.length === 0 && confirmOpen) {
          setConfirmOpen(false)
        }
      }, [diffs.length, confirmOpen])

      if (!activeBundle) return null

      const labels = resolveLocaleEntry(RESTORE_LABELS, localeSnapshot.active)
      const canRestore = canSetPlugin && canListBundles
      const disabled = working || !canRestore || diffs.length === 0

      const handleOpenDialog = () => {
        if (disabled) return
        setNotice(undefined)
        setConfirmOpen(true)
      }

      const handleConfirm = async () => {
        setConfirmOpen(false)
        if (working || !canRestore) return
        setWorking(true)
        setNotice(undefined)
        try {
          const outcome = await restoreAggregateDefaults(ctx.remote?.pluginManager, bundleName, defaults)
          if (outcome.status === 'restart-required') {
            setNotice('restart-required')
          } else if (outcome.status === 'error' || outcome.status === 'partial-error' || outcome.status === 'unavailable') {
            setNotice('error')
          }
        } finally {
          setWorking(false)
        }
      }

      return createElement(
        Fragment,
        null,
        createElement('style', null, buildRestoreStyles(bundleName)),
        notice !== undefined
          ? createElement(
            'span',
            {
              className: 'dsh-aggregate-restore-status',
              'data-dsh-aggregate-restore-status': bundleName,
              role: 'status',
              ...(notice === 'error' ? { 'data-error': '' } : {}),
            },
            notice === 'restart-required' ? labels.restartRequired : labels.restoreFailed,
          )
          : null,
        createElement(
          Button,
          {
            type: 'button',
            variant: 'outline',
            size: 'sm',
            'data-dsh-aggregate-restore': bundleName,
            disabled,
            ...(diffs.length === 0 && !working ? { title: labels.alreadyDefaultTitle } : {}),
            onClick: handleOpenDialog,
          },
          working ? labels.restoring : labels.restoreButton,
        ),
        createElement(Modal, {
          open: confirmOpen,
          onClose: () => { setConfirmOpen(false) },
          title: labels.confirmTitle,
          tone: 'warning',
          closeLabel: labels.closeAction,
          description: labels.confirmBody.replace('{count}', String(diffs.length)),
          footer: createElement(
            Fragment,
            null,
            createElement(
              Button,
              {
                type: 'button',
                variant: 'ghost',
                'data-modal-autofocus': '',
                onClick: () => { setConfirmOpen(false) },
              },
              labels.cancelAction,
            ),
            createElement(
              Button,
              {
                type: 'button',
                variant: 'primary',
                disabled: working || !canRestore,
                onClick: () => { void handleConfirm() },
              },
              labels.confirmAction,
            ),
          ),
        }),
      )
    },
  )
}

export function createAggregateRuntime(
  ctx: AggregateRuntimeContext,
  bundleName: string,
  members: readonly string[],
  defaults: MemberDefaultsMap,
): () => void {
  const disposeSettings = createAggregateSettingsRuntime(ctx, bundleName, members)
  const disposeRestore = createAggregateRestoreRuntime(ctx, bundleName, defaults)
  return () => {
    disposeRestore()
    disposeSettings()
  }
}

export type {
  ActiveMembersSource,
  AggregateMemberRowItem,
  AggregateRuntimeContext,
  BundleInfoLike,
  LocaleSnapshotLike,
  MemberDefaultsMap,
  PluginInfoLike,
  PluginsSubjectLike,
} from './controller.js'

export {
  buildMemberListStyles,
  buildOutletStyles,
  buildRestoreStyles,
}

export const AGGREGATE_CLIENT_INJECT = [
  'locale',
  'slots',
  'remote',
  'remote.pluginManager',
] as const

export interface AggregateClientOptions {
  readonly bundleName: string
  readonly members: readonly string[]
  readonly defaults: MemberDefaultsMap
}

export interface AggregateClientPlugin {
  readonly inject: readonly string[]
  apply(ctx: AggregateRuntimeContext): void
}

export function createAggregateClient(options: AggregateClientOptions): AggregateClientPlugin {
  return {
    inject: [...AGGREGATE_CLIENT_INJECT],
    apply(ctx: AggregateRuntimeContext): void {
      const dispose = createAggregateRuntime(ctx, options.bundleName, options.members, options.defaults)
      if (typeof ctx.effect === 'function') {
        ctx.effect(() => dispose, `${options.bundleName}: aggregate runtime`)
      }
    },
  }
}
