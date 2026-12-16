export const MAX_COMMAND_CHARS = 32000
export const WINDOWS_COMMAND_LINE_MAX = 32767
export const COMMAND_LINE_HEADROOM = 16

export const TOO_LONG_GUIDANCE =
  `Command line too long: Windows limits a single command to about ${MAX_COMMAND_CHARS} characters. ` +
  'Write the script to a file and run that file, or split the command into smaller calls.'

export interface CommandSpec {
  readonly program: string
  readonly args: readonly string[]
}

const QUOTING_TRIGGER = /[ \t\n\v"]/

/**
 * Length of one argument after MSVC/libuv quoting: empty arguments become `""`,
 * arguments without whitespace or quotes stay bare, and every other argument is
 * wrapped in quotes with backslashes before a quote (or before the closing
 * quote) doubled.
 */
export function quotedArgumentLength(arg: string): number {
  if (arg.length === 0) return 2
  if (!QUOTING_TRIGGER.test(arg)) return arg.length
  let length = 1
  let index = 0
  while (index < arg.length) {
    let backslashes = 0
    while (index < arg.length && arg[index] === '\\') {
      backslashes += 1
      index += 1
    }
    if (index === arg.length) {
      length += backslashes * 2
      break
    }
    if (arg[index] === '"') {
      length += backslashes * 2 + 2
    } else {
      length += backslashes + 1
    }
    index += 1
  }
  return length + 1
}

export function commandLengthProblem(command: string): string | undefined {
  return command.length > MAX_COMMAND_CHARS ? TOO_LONG_GUIDANCE : undefined
}

export function commandLineLength(argv: readonly string[]): number {
  if (argv.length === 0) return 0
  let length = 0
  for (const arg of argv) length += quotedArgumentLength(arg)
  return length + argv.length - 1
}

export function commandLineFits(spec: CommandSpec): boolean {
  return commandLineLength([spec.program, ...spec.args]) <= WINDOWS_COMMAND_LINE_MAX - COMMAND_LINE_HEADROOM
}

export function commandLineProblem(spec: CommandSpec): string | undefined {
  return commandLineFits(spec) ? undefined : TOO_LONG_GUIDANCE
}

export function assertCommandLineFits(spec: CommandSpec): void {
  const problem = commandLineProblem(spec)
  if (problem !== undefined) throw new Error(problem)
}
