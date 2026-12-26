import { statSync } from 'node:fs'
import { basename } from 'node:path'

export type RuntimeOrigin = 'config' | 'managed'

export interface NiuRuntime {
  readonly executable: string
  readonly origin: RuntimeOrigin
  readonly version?: string
}

export interface LocateRuntimeOptions {
  readonly runtimePath?: string
  readonly useManaged: () => NiuRuntime | undefined
}

export function resolveConfiguredRuntime(runtimePath: string): NiuRuntime {
  let info
  try {
    info = statSync(runtimePath)
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String(error.code) : 'UNKNOWN'
    throw new Error(`niu runtimePath is not accessible at ${JSON.stringify(runtimePath)} (${code})`, { cause: error })
  }
  if (!info.isFile()) throw new Error(`niu runtimePath must point to an existing niu.exe file: ${JSON.stringify(runtimePath)}`)
  if (basename(runtimePath).toLowerCase() !== 'niu.exe') {
    throw new Error(`niu runtimePath must point to niu.exe: ${JSON.stringify(runtimePath)}`)
  }
  return { executable: runtimePath, origin: 'config' }
}

export function locateRuntime(options: LocateRuntimeOptions): NiuRuntime | undefined {
  const runtimePath = options.runtimePath
  if (runtimePath !== undefined && runtimePath !== '') return resolveConfiguredRuntime(runtimePath)
  return options.useManaged()
}
