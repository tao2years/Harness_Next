# Workbench Adapter 真实执行输入

日期：2026-06-14
分支：`wt/runtime-kernel-dev`

## 1. 目标

本轮目标是把 Workbench Adapter Invoke 从手填结果推进到真实执行入口。

执行链路：

```text
Workbench Adapter Registry
-> Execute Adapter
-> Input JSON
-> POST /api/adapters/invoke
-> recordAdapterInvocation()
-> executeAdapterOperation()
-> adapter_result evidence
-> snapshot refresh
```

## 2. 代码变更

涉及文件：

```text
src/workbench/server.mjs
test/workbench.test.mjs
```

新增行为：

- Workbench `POST /api/adapters/invoke` 支持 `execute_adapter`。
- Workbench `POST /api/adapters/invoke` 支持 `input`。
- Adapter Registry 表单新增 `Execute Adapter` 复选框。
- Adapter Registry 表单新增 `Input JSON`。
- 表单提交时同时解析 `input_json` 和 `output_json`。
- 手填结果模式继续保留。
- 真实执行模式会把 Input JSON 交给 Runtime executor。

## 3. TDD 记录

红灯：

```powershell
node --test test\workbench.test.mjs --test-name-pattern "workbench adapter registry can execute adapters with input json"
```

失败信号：

```text
fail: app shell 缺少 name="execute_adapter"
```

原因：

```text
Workbench 只有 Output JSON 表单，没有真实执行开关和 Input JSON。
```

绿灯：

```powershell
node --test test\workbench.test.mjs --test-name-pattern "workbench adapter registry can execute adapters with input json"
```

结果：

```text
tests 20
pass 20
fail 0
```

验证覆盖：

- 页面包含 `name="execute_adapter"`。
- 页面包含 `name="input_json"`。
- API 使用 `execute_adapter = true`。
- API 使用 `input` 执行 `ci.run_check`。
- 返回 `ci_check` 归一化 evidence。
- Run snapshot evidence count 刷新。

## 4. 当前边界

已经具备：

- Workbench 可触发 Runtime 真实 Adapter executor。
- Workbench 可保留手填 Adapter result 模式。
- Workbench API 与 CLI 的 `--execute-adapter --input-json` 能力对齐。

仍需继续：

- 页面根据 Adapter manifest 自动生成输入字段。
- Adapter invocation 与 Trace Center 的 record 级 correlation key。
- Workbench 中 evidence / trace 点击后自动加载详情。
