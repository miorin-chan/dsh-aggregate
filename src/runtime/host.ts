export interface AggregateHostPlugin {
  readonly name: string
  apply(): void
}

export function createAggregateHost(bundleName: string): AggregateHostPlugin {
  return {
    name: bundleName,
    apply(): void {},
  }
}
