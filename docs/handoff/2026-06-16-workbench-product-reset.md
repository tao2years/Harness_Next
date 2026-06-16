# Harness_Next 工作台产品方向重置与下一步 Action

更新时间：2026-06-16

## 1. 重新理解后的产品目标

Harness_Next 的工作台不应该只是 Runtime 调试面板。正确的产品形态应该是：

```text
用户在工作台新建/拖拽配置业务流程与能力意图
  -> 生成 Harness Spec
  -> 组装编译为 Harness Package
  -> 产出可安装/可下载/可引用的 plugin package
  -> 用户在目标项目通过 codeagentcli --plugin-dir 使用
  -> Runtime Kernel 受控运行并沉淀 Evidence / Trace / Checkpoint / Recovery / Evolution
```

一句话：用户配置的是“业务流程与能力意图”，平台补齐治理和运行时控制能力，最后交付一个可以被 `codeagentcli --plugin-dir` 加载执行的 Harness plugin/package。

## 2. 当前已完成的进度

### 2.1 Runtime 基础链路

当前核心链路已经跑通：

```text
Workflow 意图
  -> HarnessSpec
  -> PackageLock
  -> InstanceLock
  -> Run
  -> codeagentcli plugin 加载
  -> Evidence
  -> Validation
```

已验证：

- `software-delivery-standard@1.0.0` 内置标准流程已加入。
- 标准流程覆盖：`需求分析 -> 方案设计 -> 代码开发 -> 测试验证`。
- `npm run workflow:standard:smoke` 已跑通。
- smoke 结果：Run 最终状态 `completed`。
- codeagentcli 插件加载链路已验证：`codeagentcli --plugin-dir D:\harness_repos\Harness_Next` 可调用当前插件。

相关入口：

- `readme_init.md`
- `scripts/smoke-standard-workflow.mjs`
- `docs/review/standard-workflow-smoke.md`
- `docs/review/standard-workflow-smoke.json`
- `examples/workflows/software-delivery-standard.parameters.json`

### 2.2 自定义 Workflow 配置入口

当前不是只支持写死标准流程。已经补充自定义 Workflow 示例：

- `examples/workflows/custom-workflow.spec.json`
- `examples/workflows/custom-workflow.parameters.json`

已验证：

- 用户自定义 HarnessSpec 可以通过 `template create` 注册成模板。
- 用户模板可以通过 `template instantiate` 生成 Change 工作区和 PackageLock。
- 这说明标准流程只是默认模板，自定义 workflow 可以接入同一条 Package / Run / plugin 链路。

### 2.3 当前 Workbench 状态

Workbench 当前更偏 Runtime 观察和调试：

- Run / Lifecycle / Task Runtime
- Task DAG Readiness
- Audit
- Trace Graph
- Evidence / validation / recovery 基础视图

问题：

- 界面丑，信息密度和视觉层次都不对。
- 用户不知道应该从哪里开始。
- 现在缺少“新建流程 -> 拖拽配置 -> 生成 Spec -> 发布/下载 plugin -> 在目标项目运行”的主路径。
- 当前页面像运行时后台，不像用户工作台。

## 3. 参考 UI 的产品启发

参考：`https://vinniechenyu.github.io/AgentSpace/`

可借鉴点：

- 左侧是 Workspace / 项目 / 能力中心 / 知识库 / 环境变量 / Agent 角色 / AgentFlow 等稳定导航。
- 首页不是日志列表，而是项目、待审批、任务记录、团队动态、产物等工作台信息。
- AgentFlow 是一个可选择、可发布、可启动的流程资产。
- 会话里能看到 Agent、Skill、MCP、Memory、产物、审批、diff 等协作事实。
- 产物有“查看 / 下载 / 编辑 / 提交审批”等明确动作。

对 Harness_Next 的转化：

```text
AgentFlow ~= Harness Workflow Template
能力中心 ~= Capability / Adapter / Skill / MCP Registry
产物中心 ~= Spec / Package / Evidence / Report / Plugin Artifact
项目 Session ~= Harness Run / Instance
审批流 ~= Human Approval / Policy Gate
```

## 4. 新 Workbench 应该长什么样

### 4.1 一级导航

建议改成产品化导航：

| 导航 | 作用 |
| --- | --- |
| 工作台首页 | 展示最近流程、待审批、最近生成 Package、最近 Run |
| Workflow Studio | 新建/拖拽配置流程，核心入口 |
| 模板库 | 标准流程、自定义流程、团队模板、版本发布 |
| 能力中心 | Agent / Skill / Tool / MCP / Human Approval 能力绑定 |
| Package 发布 | 查看 PackageLock、发布、下载、复制 plugin-dir 使用命令 |
| Runs | 运行记录、Evidence、Trace、Checkpoint、Recovery |
| 配置中心 | repo、branch、环境变量、secret profile、云端同步配置 |
| 治理与审计 | Policy、Hook、Approval、Audit |

### 4.2 Workflow Studio 主界面

核心布局：

```text
左侧：组件库
  - Stage
  - Gate
  - Agent Capability
  - Skill / Tool / MCP
  - Human Approval
  - Evidence Output
  - Policy Rule

中间：流程画布
  - 拖拽阶段节点
  - 连线表示 transitions
  - 节点上显示 gate / capability / outputs
  - 支持标准流程一键生成

右侧：属性面板
  - 当前 stage 的目标
  - 输入参数
  - 输出产物
  - 验收 evidence
  - capability binding
  - policy / approval

底部或右侧抽屉：生成结果
  - HarnessSpec YAML / JSON 预览
  - Package 编译结果
  - plugin 使用命令
```

### 4.3 用户主路径

必须做到第一屏用户就知道怎么用：

```text
新建 Workflow
  -> 选择标准模板或空白画布
  -> 拖拽配置阶段
  -> 为阶段绑定能力
  -> 配置输入/输出/验收标准
  -> 生成 Harness Spec
  -> 编译 Harness Package
  -> 发布/下载/复制 plugin-dir 使用命令
  -> 在目标项目执行 codeagentcli --plugin-dir ...
  -> 回到 Runs 查看 Evidence / Trace / Recovery
```

## 5. Plugin 打包与下载要补齐的产品能力

当前已有 `.cac-plugin/plugin.json` 和 `commands/harness.md`，仓库本身可以作为 plugin-dir 被 `codeagentcli` 加载。

还缺少产品层的“生成 plugin”能力：

| 能力 | 说明 |
| --- | --- |
| Package Artifact | 将 Harness Package、模板、命令入口、必要 runtime metadata 打成一个可安装目录 |
| Download Zip | 用户从 Workbench 下载 plugin zip |
| Copy Command | 页面直接给出 `codeagentcli --plugin-dir <path> -p "<command>"` |
| Install Guide | 告诉用户 plugin 解压到哪里、如何在目标项目执行 |
| Versioning | 每次发布生成 package version / plugin version / package hash |
| Registry | 云端/本地记录可安装版本、发布者、状态、废弃/回滚 |

注意：plugin 不应该包含用户项目代码。它应该包含流程定义、runtime adapter、命令入口和 package lock；用户项目路径通过 InstanceConfig / RunRequest 提供。

## 6. 下一步 Action

### A1. 产品信息架构重做

目标：先把 Workbench 从“Runtime 调试台”改成“Workflow / Package / Run 工作台”。

交付：

- 新左侧导航。
- 首页显示“新建 Workflow / 从模板开始 / 导入 Spec / 查看最近 Run”。
- 原有 Runtime 页面保留，但降级为 Runs 下的详情页。

预计：4-6 小时。

### A2. Workflow Studio 第一版

目标：用户能在 UI 里配置标准流程。

交付：

- 标准流程可视化画布。
- 节点属性面板。
- stage / gate / capability / output / instance params 可编辑。
- 生成 HarnessSpec JSON 预览。
- 支持保存到 `.harness/changes/{change_id}/package.spec.json`。

预计：8-12 小时。

### A3. 自定义 Workflow 模板化

目标：不是只跑标准流程，用户可以自己配置流程。

交付：

- 新建空白 workflow。
- 添加/删除 stage。
- 拖拽连线生成 transitions。
- 每个 stage 绑定 `codeagentcli.execute`、Skill、Tool、MCP、Human Approval。
- 输出 `template create` 可用的 spec。

预计：8-16 小时。

### A4. Package / Plugin 发布页

目标：用户配置完后能得到可用 plugin。

交付：

- 编译 PackageLock。
- 展示 package hash / spec hash / stage count / gate count。
- 生成 plugin artifact 目录。
- 支持下载 zip 或复制本地 plugin-dir 命令。
- 显示：

```powershell
codeagentcli --dangerously-skip-permissions --plugin-dir <generated-plugin-dir> -p "/harness-next:harness run start ..."
```

预计：8-12 小时。

### A5. 端到端 UI 验收

目标：从 UI 配置到命令行运行闭环可演示。

验收路径：

```text
Workbench 新建 workflow
  -> 保存 HarnessSpec
  -> 编译 PackageLock
  -> 生成 plugin artifact
  -> codeagentcli --plugin-dir 执行
  -> Workbench Runs 查看 Evidence / Validation
```

验收命令：

```powershell
npm run workflow:standard:smoke
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next -p "/harness-next:harness run status --root D:\harness_repos\Harness_Next\.tmp\standard-workflow-smoke --run-id run-standard-workflow-smoke" --output-format json
```

预计：4-8 小时。

## 7. 新 session 接入建议

新 session 不要从 Runtime 细节继续堆页面，应该先做产品主路径。

建议启动语：

```text
继续 Harness_Next Workbench 产品化改版。
先阅读 docs/handoff/2026-06-16-workbench-product-reset.md、readme_init.md、progress_table.md。
目标是把前端从 Runtime 调试台改成 Workflow Studio + Package 发布 + codeagentcli plugin 使用闭环。
优先实现 A1/A2：新首页、新导航、标准流程可视化配置、HarnessSpec 预览和保存。
不要碎片化跑测试，完成阶段后用 npm run workflow:standard:smoke 做一次验证。
```

## 8. 当前状态判断

基础引擎可用，但产品入口还不对。

下一步的核心不是继续加 Runtime 能力，而是把“用户如何配置、如何生成 package/plugin、如何拿去 codeagentcli 使用”做成清晰、漂亮、可操作的工作台主链路。
