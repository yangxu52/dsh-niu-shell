import type { InferValue, ValueSchemaSpec } from '@deepseek-ai/dsh-tools'

const STREAM_OUTPUT = {
  type: 'object',
  additionalProperties: false,
  required: true,
  properties: {
    text: { type: 'string', required: true },
    truncated: { type: 'boolean', required: true },
    spillPath: { type: 'string' },
    spillTruncated: { type: 'boolean' },
    spillBytes: { type: 'integer' },
  },
} as const

const SANDBOX_FACTS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    mode: { type: 'string', required: true },
    denied: { type: 'boolean', required: true },
    enforcement: { type: 'string' },
    runnerFailed: { type: 'boolean' },
  },
} as const

export const OUTPUT_SCHEMA = {
  oneOf: [
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', required: true, const: 'background' },
        jobId: { type: 'string', required: true },
        cwd: { type: 'string', required: true },
      },
    },
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', required: true, const: 'promoted' },
        cwd: { type: 'string', required: true },
        jobId: { type: 'string', required: true },
        timeoutMs: { type: 'number', required: true },
        output: { type: 'string', required: true },
      },
    },
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', required: true, const: 'foreground' },
        cwd: { type: 'string', required: true },
        exitCode: { required: true, oneOf: [{ type: 'integer' }, { type: 'null' }] },
        signal: { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] },
        timedOut: { type: 'boolean', required: true },
        aborted: { type: 'boolean', required: true },
        stopped: { type: 'string' },
        timeoutMs: { type: 'number', required: true },
        stdout: STREAM_OUTPUT,
        stderr: STREAM_OUTPUT,
        sandbox: SANDBOX_FACTS,
      },
    },
  ],
} as const satisfies ValueSchemaSpec

export type NiuResultValue = InferValue<typeof OUTPUT_SCHEMA>
