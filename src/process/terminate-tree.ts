import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { CONFIG_FIELDS } from '../config-defaults.js'

export const DEFAULT_TERMINATE_GRACE_MS = CONFIG_FIELDS.terminateGraceMs.default

export interface DestroyableStream {
  destroy(error?: Error): unknown
}

export interface TerminableChild {
  readonly pid?: number | undefined
  kill(signal?: NodeJS.Signals | number): boolean
  readonly stdout?: DestroyableStream | null | undefined
  readonly stderr?: DestroyableStream | null | undefined
}

export type TaskkillRunner = (pid: number, fallback: () => void) => void

export interface TreeTerminatorOptions {
  readonly child: TerminableChild
  readonly graceMs: number
  readonly onGrace: () => void
  readonly platform?: NodeJS.Platform
  readonly runTaskkill?: TaskkillRunner
}

export interface TreeTerminator {
  kill(reason: string): void
  wasKilled(): boolean
  killReason(): string | undefined
  dispose(): void
}

export function defaultTaskkillPath(env: NodeJS.ProcessEnv = process.env, exists: (path: string) => boolean = existsSync): string | undefined {
  const systemRoot = env.SystemRoot ?? env.windir ?? env.SYSTEMROOT ?? env.WINDIR
  if (systemRoot === undefined || systemRoot === '') return undefined
  const candidate = join(systemRoot, 'System32', 'taskkill.exe')
  return exists(candidate) ? candidate : undefined
}

export function runTaskkill(pid: number, fallback: () => void): void {
  const taskkill = defaultTaskkillPath()
  if (taskkill === undefined) {
    fallback()
    return
  }
  let failed = false
  const fail = (): void => {
    if (failed) return
    failed = true
    fallback()
  }
  try {
    const killer = spawn(taskkill, ['/F', '/T', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true })
    killer.once('error', fail)
    killer.once('exit', (code) => {
      if (code !== 0) fail()
    })
  } catch {
    fail()
  }
}

export function createTreeTerminator(options: TreeTerminatorOptions): TreeTerminator {
  const runTaskkillFor = options.runTaskkill ?? runTaskkill
  const platform = options.platform ?? process.platform
  let killed = false
  let reason: string | undefined
  let timer: NodeJS.Timeout | undefined
  let disposed = false

  const fallback = (): void => {
    if (disposed) return
    try {
      options.child.kill('SIGKILL')
    } catch {
      // The child may already be gone.
    }
  }

  const finalKill = (): void => {
    try {
      options.child.kill('SIGKILL')
    } catch {
      // The child may already be gone.
    }
  }

  const destroyStreams = (): void => {
    for (const stream of [options.child.stdout, options.child.stderr]) {
      try {
        stream?.destroy()
      } catch {
        // A stream that is already destroyed needs no further cleanup.
      }
    }
  }

  const kill = (nextReason: string): void => {
    if (disposed || killed) return
    killed = true
    reason = nextReason
    const pid = options.child.pid
    if (platform === 'win32' && pid !== undefined) runTaskkillFor(pid, fallback)
    else fallback()
    timer = setTimeout(
      () => {
        timer = undefined
        if (disposed) return
        disposed = true
        finalKill()
        destroyStreams()
        options.onGrace()
      },
      Math.max(0, options.graceMs)
    )
    timer.unref?.()
  }

  const dispose = (): void => {
    disposed = true
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
  }

  return { kill, wasKilled: () => killed, killReason: () => reason, dispose }
}
