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

export function commandLengthProblem(command: string): string | undefined {
  return command.length > MAX_COMMAND_CHARS ? TOO_LONG_GUIDANCE : undefined
}

export function commandLineLength(argv: readonly string[]): number {
  let length = 1
  for (const arg of argv) length += arg.length + 3
  return length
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
