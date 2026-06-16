import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xEDB88320 ^ (value >>> 1) : value >>> 1
  }
  return value >>> 0
})

function crc32(buffer) {
  let crc = 0xFFFFFFFF
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xFF] ^ (crc >>> 8)
  }
  return (crc ^ 0xFFFFFFFF) >>> 0
}

async function walkFiles(root, dir = root) {
  const entries = await readdir(dir, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...await walkFiles(root, fullPath))
    } else if (entry.isFile()) {
      files.push({
        fullPath,
        relativePath: path.relative(root, fullPath).split(path.sep).join('/'),
      })
    }
  }
  return files.sort((a, b) => a.relativePath.localeCompare(b.relativePath))
}

function dosDateTime(date) {
  const year = Math.max(date.getFullYear(), 1980)
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2)
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  return { dosDate, dosTime }
}

function uint16(value) {
  const buffer = Buffer.alloc(2)
  buffer.writeUInt16LE(value)
  return buffer
}

function uint32(value) {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32LE(value >>> 0)
  return buffer
}

export async function createPluginZip({ sourceDir, zipPath }) {
  const root = path.resolve(sourceDir)
  const files = await walkFiles(root)
  const localParts = []
  const centralParts = []
  let offset = 0

  for (const file of files) {
    const data = await readFile(file.fullPath)
    const info = await stat(file.fullPath)
    const name = Buffer.from(file.relativePath, 'utf8')
    const checksum = crc32(data)
    const { dosDate, dosTime } = dosDateTime(info.mtime)

    const localHeader = Buffer.concat([
      uint32(0x04034b50),
      uint16(20),
      uint16(0x0800),
      uint16(0),
      uint16(dosTime),
      uint16(dosDate),
      uint32(checksum),
      uint32(data.length),
      uint32(data.length),
      uint16(name.length),
      uint16(0),
      name,
    ])
    localParts.push(localHeader, data)

    const centralHeader = Buffer.concat([
      uint32(0x02014b50),
      uint16(20),
      uint16(20),
      uint16(0x0800),
      uint16(0),
      uint16(dosTime),
      uint16(dosDate),
      uint32(checksum),
      uint32(data.length),
      uint32(data.length),
      uint16(name.length),
      uint16(0),
      uint16(0),
      uint16(0),
      uint16(0),
      uint32(0),
      uint32(offset),
      name,
    ])
    centralParts.push(centralHeader)
    offset += localHeader.length + data.length
  }

  const centralDirectory = Buffer.concat(centralParts)
  const end = Buffer.concat([
    uint32(0x06054b50),
    uint16(0),
    uint16(0),
    uint16(files.length),
    uint16(files.length),
    uint32(centralDirectory.length),
    uint32(offset),
    uint16(0),
  ])
  const archive = Buffer.concat([...localParts, centralDirectory, end])
  await writeFile(path.resolve(zipPath), archive)
  return { zipPath: path.resolve(zipPath), fileCount: files.length, size: archive.length }
}
