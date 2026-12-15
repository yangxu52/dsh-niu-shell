import type { Context } from '@deepseek-ai/cordis'
import { Config, type NiuConfig } from './config.js'
import { applyNiu } from './plugin/register.js'

export { Config }

export const name = 'niu'

export const inject = ['tools', 'systemPrompt', 'workingDirectory']

export function apply(ctx: Context, config: Partial<NiuConfig> = {}): void {
  applyNiu(ctx, config)
}
