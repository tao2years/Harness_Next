# 2026-06-13 Assembler Spec -> Package 溯源记录

## 1. 目标

本轮目标是把 `compilePackage` 从硬编码单阶段 package 推进为成品架构方向的 Spec -> Package Assembler。

这不是新增一个临时 MVP 流程，而是把成品系统主链路里的这一段落到代码：

```text
Design / Spec -> Assembler -> PackageLock -> InstanceLock -> Runtime Run -> Evidence Validation
```

## 2. 代码范围

- 新增：`src/runtime/assembler.mjs`
- 新增：`test/assembler.test.mjs`
- 修改：`src/runtime/kernel.mjs`
- 修改：`scripts/harness-next.mjs`
- 更新：`docs/PROGRESS.md`
- 更新：`docs/INDEX.md`
- 更新：`docs/READING_ORDER.md`
- 更新：`docs/trace/2026-06-13-session-log.md`

## 3. TDD 过程

第一组红测：

- 多阶段 Spec 必须编译为稳定 PackageLock。
- `runtime_plan` 必须包含 entry stage、terminal stages、stages、transitions。
- `stage_contracts` 必须包含每个 stage 的 gate 与 capability。
- `capability_plan` 必须从 capability binding 编译。
- `policy_bundle`、`evidence_contract`、`checkpoint_plan`、`recovery_plan`、`trace_plan`、`evolution_plan` 必须进入 package。
- transition 引用未知 stage 必须拒绝。
- stage capability 没有 adapter binding 必须拒绝。
- CLI `compile --spec-file` 必须能读取 Spec 文件。

红测失败原因：

```text
compilePackage 仍返回硬编码 implementation runtime_plan。
未知 transition 没有被拒绝。
缺失 capability binding 没有被拒绝。
CLI 不认识 --spec-file。
```

对应实现：

- 新增 `compileHarnessPackage(spec)`。
- 新增 Spec 规范化与基础校验。
- `compilePackage` 改为委托 Assembler。
- CLI 新增 `--spec-file`。

第二组红测来自真实 CLI 验证和 subagent 审查：

- Windows UTF-8 BOM Spec 文件必须可读取。
- package id / version 必须拒绝路径穿越和 Windows drive path。
- `startRun` 必须从 package `runtime_plan.entry_stage` 启动。
- `validateRunById` 必须兼容 `evidence_contract.gates`。
- validation 必须按当前 stage contract 选择 gate，不提前校验未来 stage。
- `run start` CLI 必须使用传入的 `--package-lock` 和 `--instance-lock`。

对应实现：

- CLI 读取 Spec 后剥离 BOM。
- Assembler 校验 package id / version 安全路径段。
- `startRun` 使用 `runtime_plan.entry_stage`。
- `validateRunById` 使用 `evidence_contract.gates ?? gates`，并按当前 `stage_contracts[current_stage].gates` 过滤。
- CLI 新增 `--instance-lock`，并把 package/instance lock 传入 `startRun`。

## 4. 当前 Assembler 输出

当前 PackageLock 已包含：

- `schema_version`
- `package_id`
- `version`
- `spec_hash`
- `spec_snapshot`
- `runtime_plan`
- `stage_contracts`
- `capability_plan`
- `policy_bundle`
- `evidence_contract`
- `checkpoint_plan`
- `recovery_plan`
- `trace_plan`
- `evolution_plan`
- `gates`
- `package_hash`

当前第一轮仍未包含：

- 独立 package manifest。
- `package_lock_id`。
- template / rule / policy resolution。
- adapter manifest coverage 校验。
- generated plan hash。
- signature / provenance。
- input / output / artifact 数据流校验。
- approval actor 与 delivery authorization 完整校验。

## 5. 真实 CLI 验证

验证目录：

```text
D:\harness_repos\Harness_Next\.tmp\assembler-run-verify
```

验证链路：

```powershell
node scripts\harness-next.mjs compile --root <root> --spec-file <root>\harness.spec.json
node scripts\harness-next.mjs instance create --root <root> --package-lock <package.lock.json> --request "multi-stage assembler verification"
node scripts\harness-next.mjs run start --root <root> --run-id run-assembler --request "multi-stage assembler verification" --package-lock <package.lock.json> --instance-lock <instance.lock.json>
node scripts\harness-next.mjs run validate --root <root> --run-id run-assembler
```

验证结果：

```json
{
  "status": "fail",
  "event_chain": "pass",
  "gates": "fail",
  "projection": "pass",
  "failures": [
    {
      "gate_id": "design-reviewed",
      "reason": "missing_required_evidence",
      "required": {
        "kind": "file_artifact",
        "subject": "design.md"
      }
    }
  ]
}
```

这个 fail 是预期结果：当前 run 位于 `design` stage，尚未提交 `design.md` 的机器可验证 evidence。关键事实是：

- CLI 使用了 `brownfield-refactor` package。
- run 从 `design` entry stage 启动。
- validation 只校验当前 stage 的 `design-reviewed` gate。
- event chain 与 projection 均通过。

## 6. Subagent 审查结论

本轮启动了两个只读 subagent：

- 协议完整性审查：检查 Assembler 与成品架构的差距。
- 运行时风险审查：检查 Assembler 改动可能破坏的 runtime invariant。

已采纳的审查意见：

- 不允许 package id / version 逃逸 `.harness/packages`。
- `validateRunById` 不能只依赖顶层 `gates`。
- 多阶段 run 必须从 package entry stage 启动。
- CLI `run start` 必须使用显式 package / instance lock。
- Windows BOM Spec 文件必须支持。
- 当前 stage gate 与未来 stage gate 必须区分。

保留为后续工作的审查意见：

- 独立 Package Manifest。
- Registry 版本、签名、来源追溯。
- Template / Rule / Governance Policy resolution。
- Adapter Manifest coverage 与 trust level 校验。
- input / output / artifact 数据流校验。
- observed / unsupported capability 与 required gate 的结构化接受规则。
- policy bundle 真正进入 runtime decision。

## 7. 验证结果

自动化测试：

```text
npm test
tests 52
pass 52
fail 0
```

CodeAgentCLI 插件校验：

```text
codeagentcli plugin validate D:\harness_repos\Harness_Next
Validation passed
```

## 8. 下一步

优先进入 MOCO dogfood，用真实 brownfield 项目验证：

- `.harness/` 目录生成。
- Spec -> Package -> Instance -> Run 主链。
- CodeAgentCLI host events。
- current stage gate 阻断。
- evidence 缺口与 recovery plan。

并继续深化 Assembler：

- manifest / package lock 拆分。
- template / rule / policy resolution。
- adapter manifest coverage。
- dataflow 与 artifact ownership。
