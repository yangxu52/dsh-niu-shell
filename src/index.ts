import type { Context } from '@deepseek-ai/cordis'
import { Config, type NiuConfigInput } from './config.js'
import { applyNiu } from './plugin/register.js'

export { Config }

export const name = 'niu'

export const inject = ['tools', 'systemPrompt', 'workingDirectory']

export function apply(ctx: Context, config: NiuConfigInput = {}): void {
  applyNiu(ctx, config, { autoCheck: true, autoInstall: true })
}
