function countIndent(line) {
  return line.match(/^ */)[0].length
}

function stripComment(line) {
  let inQuote = false
  let quote = ''
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if ((char === '"' || char === "'") && line[index - 1] !== '\\') {
      if (!inQuote) {
        inQuote = true
        quote = char
      } else if (quote === char) {
        inQuote = false
      }
    }
    if (char === '#' && !inQuote && (index === 0 || /\s/.test(line[index - 1]))) {
      return line.slice(0, index).trimEnd()
    }
  }
  return line.trimEnd()
}

function normalizeLines(text) {
  return text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(stripComment)
}

function parseScalar(value) {
  const trimmed = value.trim()
  if (trimmed === '') return ''
  if (trimmed === 'true') return true
  if (trimmed === 'false') return false
  if (trimmed === 'null') return null
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1)
  }
  if (/^-?\d+(\.\d+)?$/.test(trimmed) && !/^0\d+/.test(trimmed)) {
    return Number(trimmed)
  }
  return trimmed
}

function splitKeyValue(text) {
  const index = text.indexOf(':')
  if (index < 0) return null
  return [text.slice(0, index).trim(), text.slice(index + 1).trimStart()]
}

function nextContentIndex(lines, start) {
  let index = start
  while (index < lines.length && lines[index].trim() === '') index += 1
  return index
}

function readBlockScalar(lines, start, parentIndent) {
  const chunks = []
  let index = start
  let blockIndent = null

  while (index < lines.length) {
    const line = lines[index]
    if (line.trim() === '') {
      chunks.push('')
      index += 1
      continue
    }
    const indent = countIndent(line)
    if (indent <= parentIndent) break
    if (blockIndent === null) blockIndent = indent
    chunks.push(line.slice(Math.min(blockIndent, line.length)))
    index += 1
  }

  return { value: `${chunks.join('\n').replace(/\s+$/, '')}\n`, index }
}

function parseYamlBlock(lines, start, indent) {
  const first = nextContentIndex(lines, start)
  if (first >= lines.length || countIndent(lines[first]) < indent) {
    return { value: null, index: first }
  }
  if (lines[first].slice(indent).startsWith('- ')) {
    return parseArray(lines, first, indent)
  }
  return parseObject(lines, first, indent)
}

function parseArray(lines, start, indent) {
  const value = []
  let index = start

  while (index < lines.length) {
    index = nextContentIndex(lines, index)
    if (index >= lines.length) break
    const line = lines[index]
    const lineIndent = countIndent(line)
    if (lineIndent < indent) break
    if (lineIndent > indent) {
      index += 1
      continue
    }
    const text = line.slice(indent)
    if (!text.startsWith('- ')) break

    const rest = text.slice(2).trimEnd()
    if (rest === '') {
      const nested = parseYamlBlock(lines, index + 1, indent + 2)
      value.push(nested.value)
      index = nested.index
      continue
    }

    const pair = splitKeyValue(rest)
    if (pair) {
      const [key, raw] = pair
      const item = {}
      if (raw === '|') {
        const block = readBlockScalar(lines, index + 1, indent)
        item[key] = block.value
        index = block.index
      } else if (raw === '') {
        const nested = parseYamlBlock(lines, index + 1, indent + 4)
        item[key] = nested.value
        index = nested.index
      } else {
        item[key] = parseScalar(raw)
        index += 1
      }

      const continuationStart = nextContentIndex(lines, index)
      if (continuationStart < lines.length && countIndent(lines[continuationStart]) >= indent + 2) {
        const nested = parseObject(lines, continuationStart, indent + 2)
        Object.assign(item, nested.value)
        index = nested.index
      }
      value.push(item)
    } else {
      value.push(parseScalar(rest))
      index += 1
    }
  }

  return { value, index }
}

function parseObject(lines, start, indent) {
  const value = {}
  let index = start

  while (index < lines.length) {
    index = nextContentIndex(lines, index)
    if (index >= lines.length) break
    const line = lines[index]
    const lineIndent = countIndent(line)
    if (lineIndent < indent) break
    if (lineIndent > indent) {
      index += 1
      continue
    }

    const pair = splitKeyValue(line.slice(indent).trimEnd())
    if (!pair) {
      throw new Error(`Invalid YAML line: ${line}`)
    }

    const [key, raw] = pair
    if (raw === '|') {
      const block = readBlockScalar(lines, index + 1, indent)
      value[key] = block.value
      index = block.index
    } else if (raw === '') {
      const nested = parseYamlBlock(lines, index + 1, indent + 2)
      value[key] = nested.value
      index = nested.index
    } else {
      value[key] = parseScalar(raw)
      index += 1
    }
  }

  return { value, index }
}

export function parseYaml(text) {
  const lines = normalizeLines(text)
  const parsed = parseYamlBlock(lines, 0, 0).value
  return parsed ?? {}
}
