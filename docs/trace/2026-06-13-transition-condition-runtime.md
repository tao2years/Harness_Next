# Transition Condition Runtime 记录

日期：2026-06-13

分支：`wt/runtime-kernel-dev`

## 1. 目标

补齐 Runtime Kernel 的阶段转移条件语义，让 Package 中声明的 `runtime_plan.transitions[].condition` 真正进入执行链路。

本轮之前，`advanceRun` 在当前阶段 validation 通过后只会选择第一条 outgoing transition。这个行为无法支撑成品系统中的分支流程、条件路由、证据驱动推进和可审计阻断。

## 2. 新增能力

`advanceRun` 现在会读取当前 run 的：

- `package.lock.json`
- 当前阶段状态
- validation 结果
- evidence records

然后按 transition condition 选择目标阶段。

支持的 condition 形态：

```json
"always"
```

```json
"validation.pass"
```

```json
"design-reviewed.pass"
```

```json
{
  "evidence": {
    "kind": "file_artifact",
    "subject": "automation-plan.md"
  }
}
```

```json
{
  "all": [
    "design-reviewed.pass",
    {
      "evidence": {
        "kind": "file_artifact",
        "subject": "automation-plan.md"
      }
    }
  ]
}
```

```json
{
  "any": [
    "manual-review.pass",
    "automated-review.pass"
  ]
}
```

```json
{
  "not": {
    "evidence": {
      "kind": "file_artifact",
      "subject": "manual-plan.md"
    }
  }
}
```

## 3. 阻断语义

如果当前阶段没有 outgoing transition，`advanceRun` 仍会把 run 标记为 completed。

如果当前阶段存在 outgoing transition，但没有任何 condition 匹配，Runtime 不再把 run 误判为 completed，而是写入：

- `transition.blocked`
- `run.blocked`

返回：

```json
{
  "status": "blocked",
  "reason": "no_transition_condition_matched"
}
```

## 4. TDD 记录

新增测试：

- `advanceRun selects the transition whose evidence condition is satisfied`
- `advanceRun blocks when outgoing transition conditions do not match`

RED 结果：

```text
Expected: automated
Actual: manual
```

第二个 RED：

```text
Expected: blocked
Actual: completed
```

GREEN 结果：

```text
node --test test/stage-transition.test.mjs
tests 8
pass 8
fail 0
```

## 5. 修改文件

- `src/runtime/kernel.mjs`
- `test/stage-transition.test.mjs`

## 6. 验收点

1. 单路径 transition 保持兼容。
2. `gate-id.pass` 字符串 condition 可按 gate evidence 判断。
3. 结构化 evidence condition 可驱动分支选择。
4. `all` / `any` / `not` 组合条件可递归求值。
5. 有 outgoing transition 但无匹配条件时不会完成 run。
6. 无匹配条件时会留下 `transition.blocked` 事实。

## 7. 后续缺口

- transition condition schema 尚未冻结。
- transition priority / ambiguity 策略尚未产品化。
- condition evaluator 尚未抽出为独立协议模块。
- Workbench UI 尚未提供可视化条件编辑器。
