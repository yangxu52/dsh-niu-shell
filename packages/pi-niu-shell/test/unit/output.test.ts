import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'vitest'
import { OutputStreamBuffer } from '@/core/process/output.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

test('small UTF-8 output stays in memory and never creates a spill file', () => {
  const root = makeTempDir()
  const buffer = new OutputStreamBuffer({ tailBytes: 64, spillBytes: 1024, spillPath: join(root, 'out.log') })
  try {
    const chunks = [Buffer.from('hello '), Buffer.from('中文OK', 'utf8')]
    const all = Buffer.concat(chunks)
    for (const chunk of chunks) buffer.push(chunk)

    const tail = buffer.tail()
    assert.equal(tail.text, 'hello 中文OK')
    assert.equal(tail.truncated, false)
    assert.equal(tail.spillPath, undefined)
    assert.equal(existsSync(join(root, 'out.log')), false)
    assert.deepEqual(buffer.readFrom(0), { text: 'hello 中文OK', nextOffset: all.length, lossy: false })
    assert.deepEqual(buffer.readFrom(all.length), { text: '', nextOffset: all.length, lossy: false })
    assert.equal(buffer.readFrom(0).text, 'hello 中文OK')

    buffer.close()
    buffer.push(Buffer.from('ignored after close'))
    assert.equal(buffer.totalBytes, all.length)
  } finally {
    buffer.close()
    removeTempDir(root)
  }
})

test('overflow keeps the tail in memory, exposes lossy offset reads and spills the full bytes', () => {
  const root = makeTempDir()
  const spillPath = join(root, 'out.log')
  const buffer = new OutputStreamBuffer({ tailBytes: 4, spillBytes: 1024, spillPath })
  try {
    const chunks = [Buffer.from('ab'), Buffer.from('中文', 'utf8'), Buffer.from('cd'), Buffer.from('ef')]
    const all = Buffer.concat(chunks)
    for (const chunk of chunks) buffer.push(chunk)

    const tail = buffer.tail()
    assert.equal(tail.truncated, true)
    assert.equal(tail.spillPath, spillPath)
    assert.equal(tail.text, 'cdef')
    assert.deepEqual(readFileSync(spillPath), all)

    const earliest = all.length - Buffer.byteLength(tail.text)
    const tailRead = buffer.readFrom(earliest)
    assert.deepEqual(tailRead, { text: 'cdef', nextOffset: all.length, lossy: false, spillPath })
    const lossyRead = buffer.readFrom(0)
    assert.deepEqual(lossyRead, { text: 'cdef', nextOffset: all.length, lossy: true, spillPath })
    assert.equal(buffer.readFrom(0).text, lossyRead.text)
  } finally {
    buffer.close()
    removeTempDir(root)
  }
})

test('spill writes stop at spillBytes while the in-memory tail remains available', () => {
  const root = makeTempDir()
  const spillPath = join(root, 'out.log')
  const buffer = new OutputStreamBuffer({ tailBytes: 4, spillBytes: 6, spillPath })
  try {
    buffer.push(Buffer.from('0123456789abcdefghij', 'utf8'))
    const tail = buffer.tail()
    assert.equal(tail.truncated, true)
    assert.equal(tail.spillPath, spillPath)
    assert.equal(tail.spillTruncated, true)
    assert.equal(tail.spillBytes, 6)
    assert.equal(tail.text, 'ghij')
    assert.equal(readFileSync(spillPath, 'utf8'), '012345')
    assert.equal(buffer.spillTruncated, true)
    // A capped spill is not a complete stream, so it is not offered as a job spill path.
    assert.equal(buffer.readFrom(0).spillPath, undefined)
    assert.equal(buffer.readFrom(0).spillTruncated, true)
  } finally {
    buffer.close()
    removeTempDir(root)
  }
})

test('a spill that fits exactly at spillBytes is complete and offered as a job spill path', () => {
  const root = makeTempDir()
  const spillPath = join(root, 'out.log')
  const buffer = new OutputStreamBuffer({ tailBytes: 4, spillBytes: 6, spillPath })
  try {
    buffer.push(Buffer.from('012345', 'utf8'))
    const tail = buffer.tail()
    assert.equal(tail.truncated, true)
    assert.equal(tail.spillPath, spillPath)
    assert.equal(tail.spillTruncated, undefined)
    assert.equal(tail.spillBytes, 6)
    assert.equal(buffer.spillTruncated, false)
    assert.deepEqual(buffer.readFrom(0), { text: '2345', nextOffset: 6, lossy: true, spillPath })
    assert.deepEqual(buffer.readFrom(2), { text: '2345', nextOffset: 6, lossy: false, spillPath })
    assert.equal(readFileSync(spillPath, 'utf8'), '012345')
  } finally {
    buffer.close()
    removeTempDir(root)
  }
})

test('a truncated multi-byte tail may contain a replacement character while the spill stays byte-exact', () => {
  const root = makeTempDir()
  const spillPath = join(root, 'out.log')
  const buffer = new OutputStreamBuffer({ tailBytes: 4, spillBytes: 1024, spillPath })
  try {
    const all = Buffer.from('中文', 'utf8')
    buffer.push(all)
    const tail = buffer.tail()
    assert.equal(tail.truncated, true)
    assert.equal(tail.text, '\ufffd文')
    assert.deepEqual(readFileSync(spillPath), all)
  } finally {
    buffer.close()
    removeTempDir(root)
  }
})

test('readFrom withholds a trailing incomplete UTF-8 sequence until the remaining bytes arrive', () => {
  const root = makeTempDir()
  const buffer = new OutputStreamBuffer({ tailBytes: 64, spillBytes: 1024, spillPath: join(root, 'out.log') })
  const bytes = Buffer.from('中文OK', 'utf8')
  try {
    buffer.push(bytes.subarray(0, 2))
    const first = buffer.readFrom(0)
    assert.deepEqual(first, { text: '', nextOffset: 0, lossy: false })

    buffer.push(bytes.subarray(2, 4))
    const second = buffer.readFrom(first.nextOffset)
    assert.deepEqual(second, { text: '中', nextOffset: 3, lossy: false })

    buffer.push(bytes.subarray(4, 5))
    const third = buffer.readFrom(second.nextOffset)
    assert.deepEqual(third, { text: '', nextOffset: 3, lossy: false })

    buffer.push(bytes.subarray(5))
    const fourth = buffer.readFrom(third.nextOffset)
    assert.deepEqual(fourth, { text: '文OK', nextOffset: bytes.length, lossy: false })
  } finally {
    buffer.close()
    removeTempDir(root)
  }
})

test('readFrom splits a four-byte emoji across three chunk boundaries without replacement characters', () => {
  const root = makeTempDir()
  const buffer = new OutputStreamBuffer({ tailBytes: 64, spillBytes: 1024, spillPath: join(root, 'out.log') })
  const emoji = Buffer.from('😀', 'utf8')
  try {
    let offset = 0
    let text = ''
    for (const chunk of [Buffer.from([emoji[0] as number]), emoji.subarray(1, 2), emoji.subarray(2, 3), emoji.subarray(3)]) {
      buffer.push(chunk)
      const read = buffer.readFrom(offset)
      text += read.text
      offset = read.nextOffset
    }
    assert.equal(text, '😀')
    assert.equal(offset, 4)
    assert.equal(text.includes('\ufffd'), false)
  } finally {
    buffer.close()
    removeTempDir(root)
  }
})

test('a spill open failure leaves the retained tail without crashing', () => {
  const root = makeTempDir()
  const buffer = new OutputStreamBuffer({
    tailBytes: 4,
    spillBytes: 1024,
    spillPath: join(root, 'missing-directory', 'out.log'),
  })
  try {
    assert.doesNotThrow(() => buffer.push(Buffer.from('0123456789', 'utf8')))
    const tail = buffer.tail()
    assert.equal(tail.truncated, true)
    assert.equal(tail.text, '6789')
    assert.equal(tail.spillPath, undefined)
    assert.equal(buffer.spilled, false)
    assert.equal(buffer.readFrom(0).spillPath, undefined)
  } finally {
    buffer.close()
    removeTempDir(root)
  }
})
