import type { JobHooks, JobId, JobOutcome, JobRead, JobSpec, JobView } from '@deepseek-ai/dsh-jobs'

interface FakeJob {
  readonly id: JobId
  readonly spec: JobSpec
  view: JobView
  outcome?: JobOutcome
  hooks?: JobHooks
  waiters: Array<(view: JobView) => void>
  settled: boolean
}

/**
 * A deliberately small JobRegistry stand-in for unit tests: lifecycle, wait,
 * kill and owner fencing are not modelled; only the calls the niu producer
 * makes are implemented, and the output ring is left empty (ring rendering is
 * tested separately as a pure function).
 */
export class FakeJobs {
  private readonly jobs = new Map<JobId, FakeJob>()
  private sequence = 0

  get size(): number {
    return this.jobs.size
  }

  start(spec: JobSpec): JobId {
    const id = `niu-${++this.sequence}` as JobId
    const job: FakeJob = {
      id,
      spec,
      view: {
        id,
        kind: spec.kind,
        label: spec.label,
        ...(spec.owner === undefined ? {} : { owner: spec.owner }),
        status: 'running',
        startedAt: Date.now(),
        output: { total: 0, earliest: 0 },
      },
      waiters: [],
      settled: false,
    }
    this.jobs.set(id, job)
    let hooks: JobHooks
    try {
      hooks = spec.run({ id, append: () => {}, updateProgress: () => {} })
    } catch (error) {
      this.jobs.delete(id)
      throw error
    }
    job.hooks = hooks
    void hooks.done.then(
      (outcome) => this.settle(job, outcome),
      (error: unknown) => this.settle(job, { status: 'failed', detail: String(error) })
    )
    return id
  }

  get(id: JobId): JobView {
    return this.job(id).view
  }

  list(): JobView[] {
    return [...this.jobs.values()].map((job) => job.view)
  }

  wait(id: JobId, timeoutMs: number, _caller?: unknown, signal?: AbortSignal): Promise<JobView> {
    const job = this.job(id)
    if (job.settled) return Promise.resolve(job.view)
    return new Promise<JobView>((resolve, reject) => {
      let done = false
      let timer: NodeJS.Timeout | undefined
      const cleanup = (): void => {
        if (timer !== undefined) clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
      }
      const finish = (view: JobView): void => {
        if (done) return
        done = true
        cleanup()
        job.waiters = job.waiters.filter((waiter) => waiter !== finish)
        resolve(view)
      }
      const onAbort = (): void => {
        if (done) return
        done = true
        cleanup()
        job.waiters = job.waiters.filter((waiter) => waiter !== finish)
        reject(signal?.reason ?? new Error('aborted'))
      }
      job.waiters.push(finish)
      timer = setTimeout(() => finish(job.view), timeoutMs)
      signal?.addEventListener('abort', onAbort, { once: true })
      if (signal?.aborted) onAbort()
    })
  }

  read(id: JobId): JobRead {
    return { chunks: [], lossy: false, job: this.job(id).view }
  }

  kill(id: JobId, _caller?: unknown, reason?: string): 'requested' | 'already-finished' {
    const job = this.job(id)
    if (job.settled) return 'already-finished'
    job.view = { ...job.view, status: 'stopping' }
    job.hooks?.cancel(reason)
    return 'requested'
  }

  remove(id: JobId): void {
    const job = this.job(id)
    if (!job.settled) throw new Error(`job still live: ${id}`)
    this.jobs.delete(id)
  }

  private job(id: JobId): FakeJob {
    const job = this.jobs.get(id)
    if (job === undefined) throw new Error(`unknown job: ${id}`)
    return job
  }

  private settle(job: FakeJob, outcome: JobOutcome): void {
    if (job.settled) return
    job.settled = true
    job.outcome = outcome
    job.view = {
      ...job.view,
      status: outcome.status,
      ...(outcome.detail === undefined ? {} : { detail: outcome.detail }),
      ...(outcome.exitCode === undefined ? {} : { exitCode: outcome.exitCode }),
      finishedAt: Date.now(),
    }
    for (const waiter of job.waiters.splice(0)) waiter(job.view)
  }
}
