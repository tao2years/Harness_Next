# Workbench Design Studio 记录

日期：2026-06-13

## 范围

本轮补齐 Workbench 的 Design Studio 首批产品入口，让工程流程意图从页面进入 `.harness/changes/{change_id}/` 变更工作区，并生成可编译的 `package.spec.json`。该能力连接主链路前段：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence
```

本轮不把 Evolution 自动晋升为正式规则，也不改 Runtime 事件、验证、策略和证据语义。

## 新增行为

- Workbench snapshot 新增 `changes[]`。
- `.harness/changes/{change_id}/` 固定生成：
  - `change.json`
  - `spec.md`
  - `design.md`
  - `test.md`
  - `proposal.md`
  - `tasks.md`
  - `package.spec.json`
- `POST /api/changes/create` 创建 change workspace。
- `POST /api/changes/publish` 从 change workspace 的 `package.spec.json` 编译并发布 Package。
- Workbench 页面新增 `Design Studio` 面板。
- Workbench 页面新增 `Publish Change Package` 操作。
- change id `archive` 被保留，不能作为新变更工作区。
- 已存在的 change workspace 不会被重复创建覆盖。

## 生成的 Package Spec

Design Studio 当前生成三阶段生命周期：

```text
design -> implementation -> validation
```

阶段与 gate：

- `design` 阶段要求 `file_artifact: design.md`。
- `implementation` 阶段要求 `command_result: npm test`。
- `validation` 阶段作为当前首批验收终点。

该 Spec 仍由 Assembler 编译为 PackageLock，再由 Registry 发布和安装。Workbench 不绕过 Package/Instance/Run 的文件锁边界。

## TDD 记录

先写失败测试：

- app shell 必须出现 `Design Studio`、`change_id` 输入和 `Publish Change Package`。
- `POST /api/changes/create` 必须写入 change workspace 文件。
- snapshot 必须暴露 `changes[]`。
- `POST /api/changes/publish` 必须从 change workspace 发布 Package。
- `archive` 不能作为 change id。
- 重复创建同一个 change workspace 不能覆盖已有设计文件。
- Design Studio 生成的 Package 必须能继续安装 Instance、启动 Run、提交 `design.md` 文件证据、推进到 implementation、提交 `npm test` 命令证据，并推进到 validation。

RED 结果：

```text
node --test test\workbench.test.mjs
fail: app shell 缺少 Design Studio
fail: package.spec.json 缺失
fail: /api/changes/publish 返回 404
fail: archive change id 被接受
fail: Publish Change Package 文案缺失
```

GREEN 结果：

```text
node --test test\workbench.test.mjs
tests 15
pass 15
fail 0
```

## 浏览器验证

验证目录：

```text
D:\harness_repos\Harness_Next_E2E\workbench-design-studio-20260613-224221
```

验证入口：

```text
http://127.0.0.1:4793/
```

事实链：

```text
change_id: us-browser-design-studio
package_id: browser-design-studio-flow
package_hash: 2da460c572334b39c1bc8feded5cf198762bcdb0187493a341afc641752440ce
instance_id: inst-2ccaa4d81556
run_id: run-browser-design-studio
design_evidence_id: ev-6974ec72161a1212
test_evidence_id: ev-74ac5536cd53e03d
design_validation: pass
design_advance_to: implementation
implementation_validation: pass
implementation_advance_to: validation
current_stage: validation
evidence_count: 2
```

浏览器渲染状态：

```json
{
  "hasDesignStudio": true,
  "hasPublishChangePackage": true,
  "packageCount": "1",
  "instanceCount": "1",
  "runCount": "1",
  "latestRun": "run-browser-design-studio",
  "consoleErrors": []
}
```

## 当前边界

- Design Studio 当前提供首批 change workspace 生成和发布，不提供可视化 stage graph 编辑。
- 生成的 lifecycle template 是 Workbench 默认模板，不写死到 Runtime。
- Evidence 详情页仍未完成。
- Recovery Center 的 replay / rollback 操作仍未完成。
- Evolution 仍停留在 Package 计划字段和任务提示，尚未形成 lesson candidate、review、promotion 的治理链路。
