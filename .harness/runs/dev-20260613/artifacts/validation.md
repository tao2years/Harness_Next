# Runtime Kernel 开发验证记录

日期：2026-06-13

## 单元测试

命令：

```powershell
npm test
```

结果：

```text
tests 24
pass 24
fail 0
```

## CLI Self-loop

命令链：

```powershell
node scripts/harness-next.mjs init --root .tmp/self-loop
node scripts/harness-next.mjs run --root .tmp/self-loop --request "self loop validation"
node scripts/harness-next.mjs validate --root .tmp/self-loop
node scripts/harness-next.mjs evidence command-result --root .tmp/self-loop --run-id latest --subject "npm test" --exit-code 0 --stdout "24 tests pass"
node scripts/harness-next.mjs validate --root .tmp/self-loop
node scripts/harness-next.mjs status --root .tmp/self-loop
```

关键结果：

```json
{
  "status": "pass",
  "event_chain": "pass",
  "gates": "pass",
  "projection": "pass",
  "failures": []
}
```

最终状态：

```json
{
  "status": "validated",
  "current_stage": "implementation",
  "event_count": 8
}
```

## 回归修复

- 修复 `node --test` 扫描 `ref_material/` 的问题，测试命令收窄到 `test/*.test.mjs`。
- 修复 Windows 下 CLI main module 判断。
- 修复 `latest` Run 指针解析。
- 修复成功 revalidation 后 projection 仍保持 blocked 的问题。
- 修正 `hooks/hooks.json` 为 CodeAgentCLI loader 期望的 `{ description, hooks }` 包装结构。
