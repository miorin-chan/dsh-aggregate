// Internal ambient declarations for peer host/browser modules provided by DeepSeek Harness.
// Kept outside src/runtime so public .d.ts files emitted into dist/runtime stay standalone.

declare module 'react' {
  export const Fragment: unknown
  export function createElement<P>(
    type: (props: P) => unknown,
    props?: P | null,
    ...children: unknown[]
  ): unknown
  export function createElement(
    type: unknown,
    props?: Record<string, unknown> | null,
    ...children: unknown[]
  ): unknown
  export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void
  export function useId(): string
  export function useRef<T>(initial: T): { current: T }
  export function useState<S>(initial: S | (() => S)): [S, (next: S | ((prev: S) => S)) => void]
  export function useSyncExternalStore<T>(
    subscribe: (onStoreChange: () => void) => () => void,
    getSnapshot: () => T,
    getServerSnapshot?: () => T,
  ): T
}

// Adapted from @deepseek-ai/dsh-client-ui-primitives@0.2.2-rc.5:
// - lib/types/Button.d.ts (Button)
// - lib/types/Modal.d.ts (Modal)
// - lib/types/Switch.d.ts (Switch)
// - lib/types/Tooltip.d.ts (Tooltip)
// - lib/types/icons/index.d.ts (IconChevronsUpDownOutlineMedium, IconChevronRightOutlineRegular)
// - lib/types/index.d.ts (PluginArtworkSubagent)
declare module '@deepseek-ai/dsh-client-ui-primitives' {
  export function Switch(props: {
    readonly checked: boolean
    readonly onChange: (next: boolean) => void
    readonly label: string
    readonly disabled?: boolean
    readonly title?: string
    readonly className?: string
  }): unknown

  export function Button(props: {
    readonly variant?: 'primary' | 'ghost' | 'outline' | 'toolbar'
    readonly size?: 'md' | 'sm'
    readonly icon?: unknown
    readonly className?: string
    readonly children?: unknown
    readonly [attr: string]: unknown
  }): unknown

  export function Tooltip(props: {
    readonly label: string | (() => string)
    readonly side?: 'top' | 'bottom' | 'left' | 'right'
    readonly delayMs?: number
    readonly portal?: boolean
    readonly onlyWhenClipped?: boolean
    readonly children: unknown
  }): unknown

  export function IconChevronsUpDownOutlineMedium(props: {
    readonly size?: number
    readonly className?: string
    readonly 'aria-hidden'?: boolean
  }): unknown

  export function IconChevronRightOutlineRegular(props: {
    readonly size?: number
    readonly className?: string
    readonly 'aria-hidden'?: boolean
  }): unknown

  export function PluginArtworkSubagent(props: {
    readonly size?: number
    readonly className?: string
  }): unknown

  export function Modal(props: {
    readonly open: boolean
    readonly onClose: () => void
    readonly title: string
    readonly tone?: 'warning'
    readonly description?: string
    readonly children?: unknown
    readonly footer?: unknown
    readonly className?: string
    readonly contentClassName?: string
    readonly closeLabel: string
  }): unknown
}
