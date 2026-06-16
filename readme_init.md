# Harness_Next 基础引擎初始化与标准流程使用说明

## 1. 当前可用的基础链路

Harness_Next 当前优先打通的基础链路是：

```text
用户配置 / Workflow 意图
  -> HarnessSpec
  -> PackageLock
  -> InstanceLock
  -> Run
  -> codeagentcli plugin 加载
  -> Evidence
  -> Validation
```

这条链路的定位是：用户不直接写运行时细节，而是配置流程意图、阶段、验收证据和能力绑定。Harness_Next 将意图编译为可锁定、可运行、可追溯的 Package，并在目标项目本地生成 `.harness/` 运行目录。

## 2. 标准流程模板

内置模板：

```text
software-delivery-standard@1.0.0
```

标准阶段：

```text
需求分析 -> 方案设计 -> 代码开发 -> 测试验证
```

阶段与证据要求：

| 阶段 | stage_id | 需要的证据 | 说明 |
| --- | --- | --- | --- |
| 需求分析 | `requirement_analysis` | `file_artifact: spec.md` | 生成或补充 `.harness/changes/{change_id}/spec.md` |
| 方案设计 | `solution_design` | `file_artifact: design.md` | 生成或补充 `.harness/changes/{change_id}/design.md` |
| 代码开发 | `code_development` | `adapter_result: codeagentcli development action` | 通过 `codeagentcli.execute` 调用本插件执行动作 |
| 测试验证 | `test_validation` | `command_result: {test_command}` | 记录测试命令结果，例如 `npm test` |

模板参数：

| 参数 | 默认值 | 用途 |
| --- | --- | --- |
| `change_id` | `change-001` | 生成 `.harness/changes/{change_id}/` |
| `test_command` | `npm test` | 测试验证阶段要求的 command evidence subject |
| `implementation_prompt` | `/harness-next:harness run status --root . --run-id latest` | 代码开发阶段传给 `codeagentcli` 的默认动作 |
| `trace_provider` | `ccrt` | Package 记录的 trace provider |
| `trace_required` | `false` | 是否强制要求 trace evidence |

## 3. 在目标项目中初始化

假设目标项目路径是：

```powershell
$env:TARGET_REPO="D:\harness_repos\MOCO"
$env:HARNESS_PLUGIN="D:\harness_repos\Harness_Next"
```

初始化 `.harness/`：

```powershell
node $env:HARNESS_PLUGIN\scripts\harness-next.mjs init --root $env:TARGET_REPO
```

查看内置模板：

```powershell
node $env:HARNESS_PLUGIN\scripts\harness-next.mjs template list --root $env:TARGET_REPO
```

## 4. 用标准模板生成 HarnessSpec 和 PackageLock

```powershell
node $env:HARNESS_PLUGIN\scripts\harness-next.mjs template instantiate `
  --root $env:TARGET_REPO `
  --template-id software-delivery-standard `
  --change-id change-standard-flow `
  --package-id software-delivery-standard-demo `
  --parameter-file "$env:HARNESS_PLUGIN\examples\workflows\software-delivery-standard.parameters.json"
```

生成内容包括：

```text
.harness/
  changes/change-standard-flow/
    change.json
    spec.md
    design.md
    instantiation.json
  packages/software-delivery-standard-demo/1.0.0/
    package.lock.json
```

## 5. 创建 Instance 和 Run

创建 InstanceLock：

```powershell
node $env:HARNESS_PLUGIN\scripts\harness-next.mjs instance create `
  --root $env:TARGET_REPO `
  --package-lock "$env:TARGET_REPO\.harness\packages\software-delivery-standard-demo\1.0.0\package.lock.json" `
  --request "标准软件交付流程实例"
```

启动 Run：

```powershell
node $env:HARNESS_PLUGIN\scripts\harness-next.mjs run start `
  --root $env:TARGET_REPO `
  --run-id run-standard-flow `
  --package-lock "$env:TARGET_REPO\.harness\packages\software-delivery-standard-demo\1.0.0\package.lock.json" `
  --instance-lock "$env:TARGET_REPO\.harness\instances\{instance_id}\instance.lock.json" `
  --request "执行标准软件交付流程"
```

`{instance_id}` 使用上一步输出的 `instanceId` 替换。

## 6. 推进四个阶段

需求分析阶段记录 `spec.md`：

```powershell
node $env:HARNESS_PLUGIN\scripts\harness-next.mjs evidence file-artifact `
  --root $env:TARGET_REPO `
  --run-id run-standard-flow `
  --subject spec.md `
  --path "$env:TARGET_REPO\.harness\changes\change-standard-flow\spec.md"

node $env:HARNESS_PLUGIN\scripts\harness-next.mjs run execute-stage --root $env:TARGET_REPO --run-id run-standard-flow
```

方案设计阶段记录 `design.md`：

```powershell
node $env:HARNESS_PLUGIN\scripts\harness-next.mjs evidence file-artifact `
  --root $env:TARGET_REPO `
  --run-id run-standard-flow `
  --subject design.md `
  --path "$env:TARGET_REPO\.harness\changes\change-standard-flow\design.md"

node $env:HARNESS_PLUGIN\scripts\harness-next.mjs run execute-stage --root $env:TARGET_REPO --run-id run-standard-flow
```

代码开发阶段通过 `codeagentcli` 加载插件：

```powershell
node $env:HARNESS_PLUGIN\scripts\harness-next.mjs run execute-stage `
  --root $env:TARGET_REPO `
  --run-id run-standard-flow `
  --input-json "{ `"codeagentcli.execute`": { `"plugin_dir`": `"$env:HARNESS_PLUGIN`", `"prompt`": `"/harness-next:harness run status --root . --run-id latest`", `"output_format`": `"json`" } }"
```

测试验证阶段记录测试结果：

```powershell
node $env:HARNESS_PLUGIN\scripts\harness-next.mjs evidence command-result `
  --root $env:TARGET_REPO `
  --run-id run-standard-flow `
  --subject "npm test" `
  --exit-code 0 `
  --stdout "npm test passed"

node $env:HARNESS_PLUGIN\scripts\harness-next.mjs run execute-stage --root $env:TARGET_REPO --run-id run-standard-flow
```

查看状态和验证：

```powershell
node $env:HARNESS_PLUGIN\scripts\harness-next.mjs run status --root $env:TARGET_REPO --run-id run-standard-flow
node $env:HARNESS_PLUGIN\scripts\harness-next.mjs run validate --root $env:TARGET_REPO --run-id run-standard-flow
```

## 7. codeagentcli 插件入口

在目标项目内可以直接通过 `codeagentcli` 加载 Harness_Next 插件：

```powershell
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next -p "/harness-next:harness run status --root . --run-id latest" --output-format json
```

插件命令入口来自：

```text
D:\harness_repos\Harness_Next\commands\harness.md
```

## 8. 一键 smoke 验证

在 Harness_Next 仓库中执行：

```powershell
npm run workflow:standard:smoke
```

该脚本会在以下目录创建一个临时目标项目并完整跑通标准流程：

```text
D:\harness_repos\Harness_Next\.tmp\standard-workflow-smoke
```

验证报告输出：

```text
D:\harness_repos\Harness_Next\docs\review\standard-workflow-smoke.json
```

## 9. 启动 Workbench

在 Harness_Next 仓库中启动界面：

```powershell
npm run workbench -- --root D:\harness_repos\Harness_Next --host 127.0.0.1 --port 4792
```

浏览器打开：

```text
http://127.0.0.1:4792
```

当前 Workbench 已可查看 Run、Lifecycle、Task Runtime、Task DAG Readiness、Audit、Trace Graph 等基础运行事实。配置侧优先通过模板和 `.harness/changes/{change_id}/` 文件完成，后续云端配置下发会接入同一套 HarnessSpec / Instance / Run 数据结构。

## 10. 用户自定义 Workflow 配置

标准流程只是内置默认模板。实际产品形态里，用户或云端下发的是 Workflow 意图，Harness_Next 负责把它转换成可运行的 HarnessSpec / Template / PackageLock。

用户自定义 Workflow 的推荐路径：

```text
用户 Workflow 配置
  -> HarnessSpec JSON
  -> template create
  -> template instantiate
  -> PackageLock
  -> InstanceLock
  -> Run
  -> codeagentcli plugin / tool / MCP / human
  -> Evidence / Validation
```

最小配置字段：

| 字段 | 说明 |
| --- | --- |
| `package_id` / `version` | Workflow 编译后的 Package 身份 |
| `entry_stage` | 起始阶段 |
| `stages[]` | 阶段列表，每个阶段包含 `stage_id`、`gates`、`capabilities`、`tasks` |
| `transitions[]` | 阶段流转条件 |
| `gates[]` | 每个阶段必须满足的 evidence |
| `capability_bindings[]` | 将能力绑定到 adapter，例如 `codeagentcli.execute -> codeagentcli.execute` |
| `policy.rules[]` | 允许、阻断或要求审批的能力策略 |
| `trace` | trace provider 和是否强制要求 trace |
| `context.items[]` | 运行时需要加载、注入或冻结的上下文 |
| `evolution` | Lessons / patterns / pitfalls 的沉淀类型 |

用户可变参数通过模板参数注入，例如：

```json
{
  "change_id": "change-payment-refactor",
  "test_command": "npm test",
  "implementation_prompt": "/harness-next:harness run status --root . --run-id latest",
  "trace_provider": "ccrt",
  "trace_required": false
}
```

示例文件：

```text
D:\harness_repos\Harness_Next\examples\workflows\custom-workflow.spec.json
D:\harness_repos\Harness_Next\examples\workflows\custom-workflow.parameters.json
```

把自定义 HarnessSpec 注册成模板：

```powershell
node $env:HARNESS_PLUGIN\scripts\harness-next.mjs template create `
  --root $env:TARGET_REPO `
  --template-id custom-software-workflow `
  --name "Custom Software Workflow" `
  --description "用户自定义软件工程流程" `
  --category software-delivery `
  --spec-file "$env:HARNESS_PLUGIN\examples\workflows\custom-workflow.spec.json"
```

实例化用户模板：

```powershell
node $env:HARNESS_PLUGIN\scripts\harness-next.mjs template instantiate `
  --root $env:TARGET_REPO `
  --template-id custom-software-workflow `
  --change-id change-custom-flow `
  --package-id custom-software-workflow-demo `
  --parameter-file "$env:HARNESS_PLUGIN\examples\workflows\custom-workflow.parameters.json"
```

如果用户不需要模板注册，也可以直接编译 HarnessSpec：

```powershell
node $env:HARNESS_PLUGIN\scripts\harness-next.mjs compile `
  --root $env:TARGET_REPO `
  --spec-file "$env:HARNESS_PLUGIN\examples\workflows\custom-workflow.spec.json"
```

## 11. 云端配置对接时的配置边界

云端不应该下发写死的运行脚本，而应该下发结构化配置：

| 配置层 | 云端/用户提供 | Runtime 生成 |
| --- | --- | --- |
| Workflow Template | 阶段、转移、gate、task、capability、policy、参数 schema | template hash、registry record |
| Template Parameters | `change_id`、测试命令、实现 prompt、trace 策略、团队偏好 | resolved parameters、parameter hash |
| Instance Config | repo、branch、workspace、权限、adapter binding、secret profile | InstanceLock、instance hash |
| Run Request | request、inputs、execution mode、trace correlation | Run、events、checkpoint、evidence |

这样标准流程和用户自定义流程共用同一条 plugin 链路：只要 PackageLock 中的 `capability_bindings` 指向 `codeagentcli.execute`，Runtime 就会通过 `codeagentcli --plugin-dir D:\harness_repos\Harness_Next` 调用当前插件，而不是依赖某个写死流程。
