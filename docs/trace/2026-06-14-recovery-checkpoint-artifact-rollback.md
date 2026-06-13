# Recovery Checkpoint Replay 与 Artifact Rollback

本轮目标是把 Recovery 从“生成恢复计划并重新校验”推进到“可以验证 checkpoint replay，并在可信来源存在时恢复受损 artifact 快照”。

## 新增能力

- `recoverRun()` 读取 validation failure，识别 `evidence_artifact_*` 失败并写入 `affected_artifacts`。
- `recoverRun()` 读取 run checkpoint 文件，用 checkpoint 的 `event_seq`、`event_hash`、`state_hash` 对事件前缀进行 replay 校验。
- recovery plan 新增 `checkpoint_replay.candidates[]`，每个候选带有 replay 后的 state hash 和状态。
- recovery plan 的 `next_actions` 会按事实加入 `replay_checkpoint_state` 和 `restore_artifact_snapshots`。
- `executeRecovery()` 执行 checkpoint replay 动作，并写入 `recovery.checkpoint_replayed` 事件。
- `executeRecovery()` 在 artifact snapshot 漂移时，只在 `source_path` 存在且 hash 匹配 evidence 期望 hash 时恢复 run 内快照。
- artifact 恢复动作写入 `recovery.artifacts_restored` 事件，并在重新 validation 前刷新 `state.json`，避免 state projection 失配。
- Workbench snapshot 的 recovery plan 摘要透出 `checkpoint_replay` 和 `affected_artifacts`。

## 运行时契约

```text
validateRunById()
-> recoverRun()
-> checkpoint replay plan
-> affected artifact plan
-> executeRecovery()
-> recovery.started
-> recovery.checkpoint_replayed
-> recovery.artifacts_restored
-> rerun validation
-> recovery.executed
-> run.recovered
```

## Artifact 恢复边界

当前 artifact 恢复只处理 run 内 evidence snapshot 的漂移或缺失：

- evidence record 必须有 `artifact_refs[].source_path`。
- source 文件必须仍然存在。
- source 文件 hash 必须等于 evidence 中记录的 `content_hash`。
- 若 source 缺失或 hash 不匹配，恢复动作进入 `blocked`，不写入不可信内容。

这个边界保证 Recovery 不把变化后的工作区文件误写成历史事实。

## TDD 记录

红灯：

```text
node --test test\stage-transition.test.mjs --test-name-pattern "executeRecovery restores drifted file artifact snapshots before revalidation"
```

失败原因：

```text
affected_artifacts 为空；没有 restore_artifact_snapshots 动作。
```

红灯：

```text
node --test test\kernel.test.mjs --test-name-pattern "recover|recovery"
```

失败原因：

```text
recovery plan 没有 checkpoint_replay；execute 没有 recovery.checkpoint_replayed 事件。
```

绿灯：

```text
node --test test\kernel.test.mjs --test-name-pattern "recover|recovery"
node --test test\stage-transition.test.mjs --test-name-pattern "executeRecovery restores drifted file artifact snapshots before revalidation"
node --test test\workbench.test.mjs --test-name-pattern "workbench snapshot exposes recovery plans and executions"
```

## 涉及文件

```text
src/runtime/kernel.mjs
src/workbench/model.mjs
test/kernel.test.mjs
test/stage-transition.test.mjs
test/workbench.test.mjs
```

## 当前边界

- checkpoint replay 当前用于验证事件前缀和 state hash，没有截断事件账本。
- artifact 恢复当前恢复 run 内 evidence snapshot，没有直接改写用户工作区文件。
- Workbench 已能读取 replay 与 affected artifact 事实，页面操作按钮仍在下一轮增强。
