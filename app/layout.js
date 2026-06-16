import './globals.css'

export const metadata = {
  title: 'Harness MVP 配置看板',
  description: '配置 workflow 并生成 CodeAgentCLI plugin',
}

export default function RootLayout({ children }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  )
}
