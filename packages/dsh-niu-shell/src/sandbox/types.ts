export interface SandboxFacts {
  readonly mode: string
  readonly denied: boolean
  readonly enforcement?: string
  readonly runnerFailed?: boolean
}
