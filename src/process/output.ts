import { closeSync, openSync, unlinkSync, writeSync } from 'node:fs'
import { CONFIG_FIELDS } from '../config-defaults.js'

export const DEFAULT_OUTPUT_TAIL_BYTES = CONFIG_FIELDS.outputTailBytes.default
export const DEFAULT_OUTPUT_SPILL_BYTES = CONFIG_FIELDS.outputSpillBytes.default

export interface OutputStreamBufferOptions {
  readonly tailBytes?: number
  readonly spillBytes?: number
  readonly spillPath: string
}

export interface OutputRead {
  readonly text: string
  readonly nextOffset: number
  readonly lossy: boolean
  /** Only set when the spill file holds the complete stream. */
  readonly spillPath?: string
  readonly spillTruncated?: boolean
}

export interface OutputTail {
  readonly text: string
  readonly truncated: boolean
  readonly spillPath?: string
  readonly spillTruncated?: boolean
  readonly spillBytes?: number
}

interface BufferedChunk {
  readonly at: number
  readonly bytes: Buffer
}

/**
 * Returns the byte length that ends at a complete UTF-8 sequence boundary. A
 * trailing, still-incomplete sequence is held back so the next read can decode
 * it once the remaining bytes arrive.
 */
function completeUtf8Length(bytes: Buffer): number {
  const window = Math.min(4, bytes.length)
  for (let back = 1; back <= window; back += 1) {
    const index = bytes.length - back
    const byte = bytes[index] as number
    if ((byte & 0xc0) === 0x80) continue
    if ((byte & 0x80) === 0) return bytes.length
    let expected = 4
    if ((byte & 0xe0) === 0xc0) expected = 2
    else if ((byte & 0xf0) === 0xe0) expected = 3
    else if ((byte & 0xf8) !== 0xf0) return bytes.length
    return bytes.length - index < expected ? index : bytes.length
  }
  return bytes.length
}

/**
 * Retains the tail of one output stream in memory and lazily spills the full
 * byte stream to disk once the configured tail budget is exceeded.
 */
export class OutputStreamBuffer {
  readonly #chunks: BufferedChunk[] = []
  readonly #tailBytes: number
  readonly #spillBytes: number
  readonly #spillPath: string
  #retainedBytes = 0
  #total = 0
  #spillFd: number | null = null
  #spillAttempted = false
  #spillFailed = false
  #spillWritten = 0
  #spillTruncated = false
  #closed = false

  constructor(options: OutputStreamBufferOptions) {
    const tailBytes = options.tailBytes ?? DEFAULT_OUTPUT_TAIL_BYTES
    const spillBytes = options.spillBytes ?? DEFAULT_OUTPUT_SPILL_BYTES
    if (!Number.isInteger(tailBytes) || tailBytes <= 0) throw new Error('tailBytes must be a positive integer')
    if (!Number.isInteger(spillBytes) || spillBytes <= 0) throw new Error('spillBytes must be a positive integer')
    this.#tailBytes = tailBytes
    this.#spillBytes = spillBytes
    this.#spillPath = options.spillPath
  }

  get totalBytes(): number {
    return this.#total
  }

  get spilled(): boolean {
    return this.#spillAttempted && !this.#spillFailed
  }

  get spillTruncated(): boolean {
    return this.spilled && this.#spillTruncated
  }

  push(buffer: Buffer): void {
    if (this.#closed || buffer.length === 0) return
    const at = this.#total
    this.#total += buffer.length

    if (!this.#spillAttempted && this.#total > this.#tailBytes) this.#startSpill()
    if (this.#spillFd !== null && !this.#spillFailed) {
      try {
        this.#writeSpill(buffer)
      } catch {
        this.#failSpill()
      }
    }

    this.#chunks.push({ at, bytes: buffer })
    this.#retainedBytes += buffer.length
    while (this.#chunks.length > 1) {
      const first = this.#chunks[0]
      if (first === undefined || this.#retainedBytes - first.bytes.length < this.#tailBytes) break
      this.#chunks.shift()
      this.#retainedBytes -= first.bytes.length
    }
    if (this.#chunks.length === 1) {
      const only = this.#chunks[0]
      if (only !== undefined && this.#retainedBytes > this.#tailBytes) {
        const keep = only.bytes.subarray(only.bytes.length - this.#tailBytes)
        this.#chunks[0] = { at: only.at + (only.bytes.length - keep.length), bytes: keep }
        this.#retainedBytes = keep.length
      }
    }
  }

  #startSpill(): void {
    this.#spillAttempted = true
    try {
      this.#spillFd = openSync(this.#spillPath, 'w')
      for (const chunk of this.#chunks) this.#writeSpill(chunk.bytes)
    } catch {
      this.#failSpill()
    }
  }

  #writeSpill(buffer: Buffer): void {
    if (this.#spillTruncated) return
    if (this.#spillFd === null) throw new Error('spill file is not open')
    const room = this.#spillBytes - this.#spillWritten
    if (room <= 0) {
      this.#spillTruncated = true
      return
    }
    const slice = buffer.length <= room ? buffer : buffer.subarray(0, room)
    writeSync(this.#spillFd, slice)
    this.#spillWritten += slice.length
    if (slice.length < buffer.length) this.#spillTruncated = true
  }

  #failSpill(): void {
    this.#spillFailed = true
    if (this.#spillFd !== null) {
      try {
        closeSync(this.#spillFd)
      } catch {
        // The spill descriptor is already unusable; the in-memory tail remains.
      }
      this.#spillFd = null
    }
    try {
      unlinkSync(this.#spillPath)
    } catch {
      // A failure before the file was created leaves nothing to remove.
    }
  }

  readFrom(fromByte: number): OutputRead {
    const total = this.#total
    const extra = this.spilled ? (this.#spillTruncated ? { spillTruncated: true } : { spillPath: this.#spillPath }) : {}
    if (fromByte >= total) return { text: '', nextOffset: total, lossy: false, ...extra }
    const earliest = this.#chunks[0]?.at ?? total
    const lossy = fromByte < earliest
    const start = lossy ? earliest : fromByte
    const parts: Buffer[] = []
    for (const chunk of this.#chunks) {
      const end = chunk.at + chunk.bytes.length
      if (end <= start) continue
      const offset = Math.max(0, start - chunk.at)
      parts.push(offset === 0 ? chunk.bytes : chunk.bytes.subarray(offset))
    }
    const bytes = Buffer.concat(parts)
    const complete = completeUtf8Length(bytes)
    return { text: bytes.subarray(0, complete).toString('utf8'), nextOffset: start + complete, lossy, ...extra }
  }

  tail(): OutputTail {
    const earliest = this.#chunks[0]?.at ?? 0
    const read = this.readFrom(earliest)
    return {
      text: read.text,
      truncated: this.#total > this.#tailBytes,
      ...(this.spilled ? { spillPath: this.#spillPath, spillBytes: this.#spillWritten } : {}),
      ...(this.spillTruncated ? { spillTruncated: true } : {}),
    }
  }

  close(): void {
    this.#closed = true
    if (this.#spillFd !== null) {
      try {
        closeSync(this.#spillFd)
      } catch {
        // Best effort: the bytes already reached the disk.
      }
      this.#spillFd = null
    }
  }
}
