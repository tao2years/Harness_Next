import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'

import { NextResponse } from 'next/server'

export async function GET(request) {
  const { searchParams } = new URL(request.url)
  const file = path.basename(searchParams.get('file') || '')
  if (!file.endsWith('.zip')) {
    return NextResponse.json({ ok: false, message: '无效下载文件。' }, { status: 400 })
  }

  const filePath = path.join(process.cwd(), 'generated', 'downloads', file)
  try {
    const info = await stat(filePath)
    const bytes = await readFile(filePath)
    return new NextResponse(bytes, {
      headers: {
        'content-type': 'application/zip',
        'content-length': String(info.size),
        'content-disposition': `attachment; filename="${file}"`,
      },
    })
  } catch {
    return NextResponse.json({ ok: false, message: '下载文件不存在。' }, { status: 404 })
  }
}
