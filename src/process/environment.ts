export function buildEnv(shellEnv?: NodeJS.ProcessEnv, baseEnv: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value === undefined || key.startsWith('DSH_')) continue
    env[key] = value
  }
  env.TERM = 'dumb'
  env.NO_COLOR = '1'
  env.PAGER = 'cat'
  env.GIT_PAGER = 'cat'
  if (shellEnv !== undefined) {
    for (const [key, value] of Object.entries(shellEnv)) {
      if (value === undefined) continue
      env[key] = value
    }
  }
  return env
}
