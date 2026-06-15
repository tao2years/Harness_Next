# Harness工程配置服务 实现设计方案

---

## 1. 目标

### 1.1 设计目标

基于Harness工程配置服务业务规格，实现以下目标：

| 目标 | 说明 |
|------|------|
| 流程端到端连接 | 通过Workflow编排+Plugin执行引擎，打通需求→设计→开发→测试的端到端AI辅助流程 |
| AI能力统一复用 | 通过对接AgentCenter，实现Skill/Agent/MCP的统一装配和复用 |
| SDD流程可控 | 通过前置条件/验收条件/Gate/Review机制，保障流程遵从性 |
| 经验沉淀与演进 | 通过evo目录+运营分析+自优化建议，实现经验持续沉淀和回流 |

### 1.2 设计约束

| 约束编号 | 约束内容 | 原因 |
|----------|----------|------|
| C-01 | 一个Session只允许一个Harness Workflow实例运行 | 支持Workflow恢复，避免状态冲突 |
| C-02 | `.harness/` 运行目录放置在项目根目录下 | 遵循项目级资产管理惯例 |
| C-03 | MCP先作为dependency/adapter，不作为第一类command | 降低首版复杂度，后续视需要扩展 |
| C-04 | Plugin安装目录遵从Agent一致的目录设计 | 兼容现有Agent Plugin生态 |
| C-05 | `rules/`、`changes/`、`specs/` 目录跟随产业SDD流程自定义 | 支持多产业场景差异化 |

---

## 2. 系统设计

### 2.1 系统架构

```mermaid
flowchart TD
    subgraph platform["Harness工程配置服务"]
        subgraph ws["SDD流程编排服务（Web端）"]
            editor["编排器\n(Workflow可视编排)"]
            validator["验证器\n(云端沙箱执行验证)"]
            publisher["Plugin发布组件\n(打包+注册→AgentCenter)"]
            registry["Workflow Registry\n(Workflow/Plugin管理：CRUD、归属、状态、版本)"]
            ops["运营分析中心\n(从数据湖读取运营数据、自优化建议、运营看板)"]
            editor --> registry
            validator --> registry
            publisher --> registry
            registry --> ops
        end

        subgraph client["Agent客户端（TUI / Desktop）"]
            subgraph plugin["Agent Plugin（内置组件）"]
                engine["执行引擎\n(Task调度+约束条件校验+状态机)"]
                instance["实例管理器\n(启动/中断/取消/恢复/监控)"]
                harness[".harness/ 运行时资产目录\nrules/ | changes/ | specs/ | runs/ | evo/"]
                logiface["标准日志接口\n(状态变更/Artifact/约束校验/错误/性能→本地日志文件)"]
                engine --> harness
                instance --> harness
                engine --> logiface
            end
            plugmgr["Plugin管理器\n(元数据同步+下载安装/更新/卸载)"]
            cmdroute["Command路由\n(斜杠命令→Workflow)"]
            logsync["日志同步器\n(采集本地日志→数据湖)"]
        end
    end

    ac["AgentCenter\n(AI资产中心+Plugin仓库)"]
    dl["数据湖\n(作业数据存储+运营分析)"]
    sandbox["云端沙箱\n(Workflow验证执行环境)"]

    ws -->|"AgentCenter接口\n(AI资产查询) + Plugin发布"| ac
    logsync -->|"日志同步至数据湖"| dl
    ws -->|"验证请求"| sandbox
    sandbox -->|"验证结果"| ws
    client -->|"元数据同步+下载"| ac
    dl -->|"运营数据"| ws
```

### 2.2 系统职责划分

| 系统 | 核心职责 | 部署形态 |
|------|----------|----------|
| SDD流程编排服务 | 流程编排、云端沙箱验证、Plugin打包发布、运营管理 | Web端（服务端部署） |
| Agent客户端 | 内置Agent Plugin（执行引擎、约束条件校验、状态管理、实例管理、日志输出）；Plugin管理、Command路由、日志同步 | 本地应用（TUI/Desktop） |
| AgentCenter | AI资产注册与查询、Plugin包存储、元数据同步与分发 | 已有系统（对接） |
| 云端沙箱 | Workflow执行验证环境 | 云端服务（SDD流程编排服务调用） |
| 数据湖 | 作业数据存储、运营分析、自优化建议数据 | 已有系统（对接） |

### 2.3 数据流

```mermaid
sequenceDiagram
    participant Team as AI工程能力团队
    participant AC as AgentCenter
    participant WS as SDD流程编排服务
    participant SB as 云端沙箱
    participant Client as Agent客户端
    participant Plugin as Agent Plugin（客户端内）
    participant LSM as 日志同步机制（客户端内）
    participant DL as 数据湖

    rect rgb(230,245,255)
        Note over Team,AC: 资产注册流
        Team->>AC: 注册Skill/Agent/MCP
    end

    rect rgb(230,255,230)
        Note over WS,AC: 编排流
        WS->>AC: 查询AI资产
        AC-->>WS: 返回AI资产列表
        Team->>WS: 编排Workflow（拖拽AI资产到Stage/Task）
    end

    rect rgb(255,245,230)
        Note over WS,SB: 验证流
        WS->>SB: 提交Workflow执行验证请求
        SB-->>WS: 返回验证结果
    end

    rect rgb(255,230,230)
        Note over WS,AC: 发布流
        WS->>AC: 发布Plugin包
        WS->>WS: 注册Plugin元数据+Command
    end

    rect rgb(245,230,255)
        Note over Client,AC: 同步流
        Client->>AC: 查询可同步Plugin元数据
        AC-->>Client: 返回Plugin元数据列表
        Client->>AC: 下载Plugin包
        Client->>Client: 安装Plugin到标准目录
    end

    rect rgb(255,255,230)
        Note over Client,Plugin: 执行流
        Client->>Plugin: 输入Command，启动Workflow实例
        Plugin->>Plugin: 写入config/state/artifacts
        Plugin->>Plugin: 约束条件评估
    end

    rect rgb(230,255,255)
        Note over Plugin,DL: 上报流
        Plugin->>Plugin: 标准日志接口→写入本地日志文件
        LSM->>Plugin: 采集日志（定时/定量）
        LSM->>DL: 同步作业数据（含自优化建议）
    end

    rect rgb(240,240,240)
        Note over DL,Team: 运营流
        WS->>DL: 读取运营数据
        DL-->>WS: 返回运营数据
        WS->>Team: 运营看板+优化建议
    end
```

### 2.4 核心交互时序

**主流程：从资产沉淀到员工使用**

```mermaid
sequenceDiagram
    participant Team as AI工程能力团队
    participant WS as SDD流程编排服务
    participant AC as AgentCenter
    participant Sandbox as 云端沙箱
    participant Client as Agent客户端
    participant DL as 数据湖

    Note over Team,DL: 主流程：从资产沉淀到员工使用

    Team->>AC: 注册AI资产（Skill/Agent/MCP）
    WS->>AC: 查询AI资产
    AC-->>WS: 返回AI资产列表
    Team->>WS: 编排Workflow
    Team->>WS: 验证Workflow
    WS->>Sandbox: 提交Workflow执行验证请求
    Sandbox-->>WS: 返回验证结果
    Team->>WS: 打包发布Plugin
    WS->>AC: Plugin发布

    Note over Client,AC: 员工同步Plugin
    Client->>AC: 查询可同步Plugin元数据
    AC-->>Client: 返回Plugin元数据列表
    Client->>AC: 下载Plugin包
    AC-->>Client: 返回Plugin包

    Client->>Client: 执行command，写入本地日志
    Note over Client,DL: 日志同步机制采集并同步至数据湖
    Client->>DL: 日志同步→同步作业数据（含自优化建议）至数据湖

    Team->>WS: 运营分析
    DL-->>WS: 返回运营数据（编排服务从数据湖读取）
```

---

## 3. SDD流程编排服务实现设计

### 3.1 模块划分

```
SDD流程编排服务
├── 编排器模块（Workflow Editor）
│   ├── 可视化画布：Stage/Task拖拽编排
│   ├── AI资产面板：对接AgentCenter查询Skill/Agent/MCP
│   ├── 属性编辑器：Task属性配置（command/dependencies/constraints）
│   └── 模板市场：预置Workflow模板
│
├── 验证器模块（Workflow Validator）
│   ├── 语法校验：YAML结构完整性
│   ├── 依赖校验：previous_tasks引用有效性、DAG环路检测
│   ├── 资产校验：dependencies引用的Skill/Agent/MCP可用性
│   └── 执行验证：调用后台云端沙箱试运行Workflow
│
├── Plugin发布组件（Plugin Publisher）
│   ├── Workflow收集：按用户选择收集Workflow文件
│   ├── 依赖解析：解析Workflow引用的Skill/Agent/MCP/Template
│   ├── 目录生成：按Plugin标准目录结构组织文件
│   ├── Command注册：为每个Workflow生成commands/*.md
│   ├── plugin.json生成：生成插件清单
│   └── AgentCenter发布：将Plugin包发布至AgentCenter仓库
│
├── Workflow Registry模块
│   ├── Workflow CRUD
│   ├── Plugin CRUD
│   ├── 归属管理：组织/个人/产品/workspace关联
│   ├── 版本管理：Workflow/Plugin版本控制
│   └── 可见性控制：按归属类别过滤可见范围
│
└── 运营分析模块
    ├── 执行数据看板：Workflow/Plugin执行统计
    ├── 自优化建议：接收Agent推送的优化建议
    ├── 热点分析：高频Workflow/Task/资产使用排名
    └── 问题诊断：失败率高的Task/Stage分析
```

### 3.2 Workflow核心数据模型

#### 3.2.1 Workflow YAML 定义

```yaml
workflow:
  id: plm-harness-req-e2e          # 平台唯一
  version: 1.0.0
  description: 复杂需求端到端开发流程

  stages:
    - id: proposal
      description: 需求提案
      tasks:
        - write-proposal
        - approve-proposal

    - id: spec
      description: 规格说明
      tasks:
        - write-delta-spec
        - review-spec

    - id: design
      description: 技术设计
      tasks:
        - write-delta-design
        - approve-design

    - id: task
      description: 任务分解与开发
      tasks:
        - decompose-tasks
        - implement

    - id: validation
      description: 一致性验证
      tasks:
        - validate-consistency

  tasks:
    - id: write-proposal
      stage: proposal
      description: 生成需求提案
      need_confirm: false
      command:
        type: skill
        ref: enterprise-spec-proposal
      previous_tasks: []
      dependencies:
        - type: skill
          ref: enterprise-spec-proposal
          version: ">=1.0.0"
          required: true
      constraints:
        - expression: spec_base_initialized
          required: true

    - id: approve-proposal
      stage: proposal
      description: 审批需求提案
      need_confirm: true
      command:
        type: instruction
        prompt: "请确认需求提案内容是否满足要求"
      previous_tasks:
        - write-proposal
      constraints:
        - expression: proposal_approved
          required: true

    - id: write-delta-spec
      stage: spec
      description: 生成增量规格说明
      need_confirm: false
      command:
        type: skill
        ref: enterprise-spec-detail
        input:
          template: templates/enterprise-spec.md
      previous_tasks:
        - approve-proposal
      dependencies:
        - type: skill
          ref: enterprise-spec-detail
          required: true
        - type: mcp
          ref: internal-doc
          required: false
          fallback: skip
      constraints:
        - expression: proposal_exists
          required: true

    - id: review-spec
      stage: spec
      description: 规格评审
      need_confirm: false
      command:
        type: subagent
        ref: spec-reviewer
        input:
          review_type: spec_compliance
      previous_tasks:
        - write-delta-spec
      constraints:
        - expression: spec_compliance_checked
          required: true

    - id: write-delta-design
      stage: design
      description: 生成增量设计
      need_confirm: false
      command:
        type: skill
        ref: enterprise-spec-design
      previous_tasks:
        - review-spec
      constraints:
        - expression: delta_spec_exists
          required: true

    - id: approve-design
      stage: design
      description: 审批设计方案
      need_confirm: true
      command:
        type: instruction
        prompt: "请确认设计方案是否满足要求"
      previous_tasks:
        - write-delta-design
      constraints:
        - expression: design_approved
          required: true

    - id: decompose-tasks
      stage: task
      description: 任务分解
      need_confirm: false
      command:
        type: skill
        ref: enterprise-spec-task
      previous_tasks:
        - approve-design
      constraints:
        - expression: delta_design_exists
          required: true

    - id: implement
      stage: task
      description: 代码实现
      need_confirm: false
      command:
        type: instruction
        prompt: "根据任务分解实现代码开发"
      previous_tasks:
        - decompose-tasks
      constraints: []

    - id: validate-consistency
      stage: validation
      description: 一致性验证
      need_confirm: false
      command:
        type: skill
        ref: enterprise-spec-validation
      previous_tasks:
        - write-proposal
        - write-delta-spec
        - write-delta-design
        - decompose-tasks
      constraints:
        - expression: all_artifacts_exist
          required: true
```

#### 3.2.2 Workflow管理数据模型

```json
{
  "id": "plm-harness-req-e2e",
  "version": "1.0.0",
  "ownership": {
    "category": "organization",
    "owner": "ORG-TERMINAL-IT"
  },
  "category": "需求开发",
  "status": "published",
  "created_by": "z00567890",
  "created_at": "2026-06-01T00:00:00Z",
  "updated_at": "2026-06-12T00:00:00Z",
  "associated_products": ["PROD-TERMINAL-ACE"],
  "associated_modules": ["MOD-CHECKOUT"]
}
```

#### 3.2.3 Plugin管理数据模型

```json
{
  "id": "plm-harness-plugin",
  "version": "1.0.0",
  "ownership": {
    "category": "organization",
    "owner": "ORG-TERMINAL-IT"
  },
  "category": "需求开发",
  "status": "published",
  "created_by": "z00567890",
  "created_at": "2026-06-01T00:00:00Z",
  "updated_at": "2026-06-12T00:00:00Z",
  "workflows": ["plm-harness-req-e2e", "plm-harness-req-simple", "plm-harness-bugfix"],
  "commands": ["/harness-req-e2e", "/harness-req-simple", "/harness-bugfix"],
  "associated_products": ["PROD-TERMINAL-ACE"],
  "associated_modules": ["MOD-CHECKOUT"]
}
```

### 3.3 编排器设计

#### 3.3.1 可视化编排

编排器采用DAG可视化画布：

- **Stage** 为泳道（Lane），纵向排列，表示流程阶段
- **Task** 为节点（Node），在泳道内排列，表示具体作业
- **Edge** 为连线，从previous_tasks指向当前Task，表示依赖关系
- **AI资产面板** 从AgentCenter加载，支持拖拽到Task节点

编排操作：

| 操作 | 说明 |
|------|------|
| 新增Stage | 在画布上新增泳道 |
| 新增Task | 在Stage内新增Task节点 |
| 拖拽AI资产 | 从面板拖拽Skill/Agent到Task，自动填充command |
| 连线 | 从previous_task拖向当前task，建立依赖 |
| 编辑属性 | 点击Task打开属性编辑器，配置need_confirm/constraints等 |
| 删除 | 删除Stage/Task，自动清理关联连线 |

#### 3.3.2 AI资产集成

SDD流程编排服务通过AgentCenter API查询AI资产：

| 接口 | 用途 |
|------|------|
| GET /api/v1/skills?org={org_id} | 查询Skill列表 |
| GET /api/v1/agents?org={org_id} | 查询Agent列表 |
| GET /api/v1/mcps?org={org_id} | 查询MCP列表 |

资产面板按用户归属类别过滤：
- AI全栈工程师：仅返回个人注册的资产
- AI工程能力团队：返回组织级资产

### 3.4 验证器设计

#### 3.4.1 校验规则

| 校验层级 | 校验项 | 失败处理 |
|----------|--------|----------|
| 语法层 | YAML格式正确 | 提示语法错误 |
| 结构层 | Workflow必须有stages；Stage必须有tasks；Task必须有id+command | 提示缺失字段 |
| 依赖层 | previous_tasks引用的Task存在；DAG无环路 | 提示引用错误/环路 |
| 资产层 | dependencies引用的Skill/Agent/MCP在AgentCenter可查 | 标记不可用资产 |
| 约束层 | constraints定义完整（type+target+required） | 提示缺失约束定义 |

#### 3.4.2 DAG环路检测

采用Kahn算法进行拓扑排序检测环路：统计每个Task节点的入度，将入度为0的节点入队，依次出队并减小后继节点入度；若最终访问的节点数 < 总节点数，则存在环路。

#### 3.4.3 执行验证（云端沙箱）

SDD流程编排服务调用后台云端沙箱执行Workflow验证：

1. SDD流程编排服务将Workflow YAML提交至云端沙箱
2. 云端沙箱加载Workflow YAML，构建Task DAG
3. 按拓扑顺序逐Task模拟执行（不实际调用Skill/Agent）
4. 校验每步的条件约束
5. 云端沙箱将验证报告返回SDD流程编排服务：通过/阻塞/缺失依赖

### 3.5 Plugin发布组件设计

#### 3.5.1 打包与发布流程

```mermaid
flowchart TD
    A["用户选择Workflow列表"] --> B["1.依赖解析\n解析每个Workflow引用的Skill/Agent/MCP"]
    B --> C["2.资产收集\n从AgentCenter下载Skill/Agent/MCP定义文件"]
    C --> D["3.目录生成\n按Plugin标准目录结构组织文件"]
    D --> E["4.Command注册\n为每个Workflow生成commands/{name}.md"]
    E --> F["5.打包发布\n生成Plugin包，注册到Registry"]
    F --> G["6.AgentCenter发布\n将Plugin包发布至AgentCenter仓库\n供Agent客户端下载安装"]
```

#### 3.5.2 Command生成规则

为每个Workflow生成一个Command文件 `commands/{command-name}.md`：

```markdown
---
name: {command-name}
description: {workflow.description}
---

# {workflow.description}

## 使用方式

输入 `/{command-name}` 启动Workflow实例。

## Workflow

- ID: {workflow.id}
- Version: {workflow.version}
- Stages: {列出所有Stage}
```

#### 3.5.3 plugin.json 结构

```json
{
  "name": "{plugin-name}",
  "description": "{plugin描述}",
  "version": "{version}",
  "author": {
    "name": "{创建人}",
    "id": "{创建人工号}"
  },
  "workflows": [
    {
      "id": "{workflow-id}",
      "version": "{version}",
      "command": "/{command-name}"
    }
  ],
  "dependencies": {
    "skills": ["{skill-ref-list}"],
    "agents": ["{agent-ref-list}"],
    "mcps": ["{mcp-ref-list}"]
  }
}
```

### 3.6 运营分析设计

#### 3.6.1 数据采集

| 数据来源 | 采集内容 | 采集方式 |
|----------|----------|----------|
| Agent Plugin标准日志 | Task状态变更、Artifact、Gate/Review、错误、性能 | 写入本地日志→日志同步机制→数据湖 |
| Agent客户端 | 自优化建议、用户接纳情况 | 写入本地日志→日志同步机制→数据湖 |
| SDD流程编排服务 | Workflow/Plugin发布、版本变更 | 内部事件 |

#### 3.6.2 运营看板

| 看板模块 | 指标 |
|----------|------|
| 执行概览 | Workflow实例总数、成功率、平均耗时 |
| 热点分析 | 高频Workflow排名、高频Task排名、高频AI资产排名 |
| 问题诊断 | 失败率高的Task、频繁阻塞的precondition、常见错误 |
| 优化建议 | Agent自优化建议列表、用户接纳率、建议回流状态 |

---

## 4. Agent客户端实现设计（含内置Agent Plugin）

### 4.1 模块划分

```
Agent客户端
├── Agent Plugin（内置组件）
│   ├── 执行引擎（Runtime Engine）
│   │   ├── Workflow加载器：解析YAML，构建Task DAG
│   │   ├── Task调度器：按DAG拓扑顺序调度Task
│   │   ├── 条件校验器：约束条件评估（expression）
│   │   ├── 状态机：管理Workflow/Stage/Task状态流转
│   │   ├── Checkpoint管理器：自动/手动检查点创建与恢复
│   │   └── Artifact管理器：产物注册与追踪
│   │
│   ├── 实例管理器（Instance Manager）
│   │   ├── 启动：创建run，初始化config/state
│   │   ├── 中断：暂停当前Task，保存checkpoint
│   │   ├── 取消：终止实例，标记cancelled
│   │   ├── 恢复：从checkpoint恢复执行
│   │   └── 监控：实时状态展示
│   │
│   ├── 日志模块（Logger）
│   │   ├── 状态变更日志
│   │   ├── Artifact日志
│   │   ├── 约束校验日志
│   │   ├── 错误日志
│   │   └── 性能日志
│   │
│   └── 运行时资产目录管理（Runtime Assets）
│       ├── .harness/目录初始化
│       ├── rules/管理
│       ├── changes/管理
│       ├── specs/管理
│       ├── runs/管理
│       └── evo/管理
│
├── Plugin管理器
│   ├── 元数据同步（从AgentCenter）
│   ├── 下载安装/更新/卸载
│   └── Plugin列表展示
│
├── Command路由
│   ├── 斜杠命令识别
│   └── 命令→Workflow映射
│
└── 日志同步器
    ├── 本地日志采集（定时/定量）
    └── 同步至数据湖
```

### 4.2 执行引擎设计（汪涛 / 架构设计）

#### 4.2.1 整体架构

执行引擎是客户端内置 Agent Plugin 的 Runtime Kernel，负责把云端发布的 Workflow/Plugin 运行包转换为本地项目中的一次可治理执行。

为避免运行期直接解释用户草稿导致不可追溯，执行引擎采用“锁定契约 + 事件事实 + 证据验收”的架构：

```text
HarnessSpec
  → PackageLock
  → InstanceLock
  → Run
  → Event Ledger
  → Evidence / Checkpoint / Trace
  → Validation / Recovery / Evolution
```

其中：

- `HarnessSpec`：云端或本地 Workbench 编排出的流程意图，包含阶段、转移、输入输出、Gate、能力绑定和策略。
- `PackageLock`：由 `HarnessSpec` 编译出的不可变运行包快照，是 Runtime 的主要执行契约。
- `InstanceLock`：由用户项目、执行人、权限、Adapter、Secret、交付模式等实例化配置生成，是单次项目执行的边界契约。
- `Run`：一次真实运行，拥有独立的事件、状态、证据、检查点、Trace、恢复记录和校验报告。

```mermaid
flowchart TD
    subgraph runtime["Runtime Kernel"]
        loader["Package / Instance Loader\n加载不可变运行契约"]
        orchestrator["Run Orchestrator\n创建Run并驱动阶段推进"]
        context["Context Manager\n上下文装载/冻结/蒸馏/提升"]
        policy["Policy Engine\n能力调用策略裁决"]
        approval["Approval Broker\n人工审批与等待恢复"]
        hook["Hook Gateway\n标准化调用Agent/Skill/Tool/MCP/Human"]
        adapter["Adapter Dispatcher\n执行codeagentcli/CI/Git/MCP等能力"]
        evidence["Evidence Engine\n沉淀结构化证据"]
        validator["Validation Engine\nGate与运行一致性校验"]
        checkpoint["Checkpoint Manager\n检查点与恢复锚点"]
        ledger["Event Ledger\n事件链与state投影"]
        trace["Trace Correlator\n外部Trace引用关联"]
        evo["Evolution Extractor\n经验候选沉淀"]

        loader --> orchestrator
        orchestrator --> context
        context --> policy
        policy --> approval
        approval --> hook
        hook --> adapter
        adapter --> evidence
        evidence --> validator
        validator --> checkpoint
        checkpoint --> ledger
        ledger --> trace
        trace --> evo
    end

    cmd["Command触发"] --> orchestrator
```

核心职责划分：

| 模块 | 职责 |
|------|------|
| Package / Instance Loader | 加载 `PackageLock`、`InstanceLock`，校验hash，提供阶段、Gate、能力绑定、策略和上下文计划 |
| Run Orchestrator | 创建Run目录，写入启动事件，驱动当前阶段执行、阻断、恢复和完成 |
| Context Manager | 按Package声明管理上下文生命周期，避免长期上下文污染 |
| Policy Engine | 对 capability、resource_scope、enforceability 做运行期裁决 |
| Approval Broker | 处理需要人工确认的能力调用、Gate和恢复动作 |
| Hook Gateway | 统一接入 Agent、Skill、Tool、MCP、Human，不让核心调度器绑定具体执行技术 |
| Adapter Dispatcher | 调用具体适配器，例如 `codeagentcli.execute`、`ci.run_check`、`git.diff`、`mcp.invoke` |
| Evidence Engine | 将执行结果转换为可校验 Evidence，而不是只记录日志文本 |
| Validation Engine | 校验事件链、Package/Instance hash、Gate所需证据、审批事实和运行报告 |
| Checkpoint Manager | 在Run启动、阶段推进、关键Gate、错误和恢复前后创建检查点 |
| Trace Correlator | 关联外部LLM/Agent trace引用，作为诊断材料，不作为权威完成事实 |
| Evolution Extractor | 从完成Run中提取可沉淀的模式、风险、规则和流程改进候选 |

#### 4.2.2 状态机设计

执行引擎状态机分为Run、Stage、Capability Invocation和Gate四层。Workflow YAML中的Task概念在Runtime中应编译为Stage内的capability plan，避免运行期直接解释草稿。

**Run状态：**

```
created → running → completed
                 → failed
                 → cancelled
                 → waiting_approval
                 → recovering → running
```

**Stage状态：**

```
pending → running → completed
                → failed
                → skipped
                → blocked
                → waiting_approval
```

**Capability Invocation状态：**

```
planned → policy_checked → approval_waiting → executing → evidence_recorded → validated
                         → rejected
                         → failed
                         → timeout
```

**Gate状态：**

```
pending → evaluating → passed
                    → failed
                    → waiting_evidence
                    → waiting_approval
```

状态推进原则：

1. 状态变化必须写入事件链，`state.json` 只是事件投影结果。
2. Stage完成必须以Gate校验通过为准，而不是以Agent口头声明为准。
3. 能力调用必须先经过Policy裁决，再进入Adapter执行或Approval等待。
4. 恢复动作必须有checkpoint锚点，并写入恢复事件和报告。

#### 4.2.3 运行调度流程

```
┌──────────────────────────────────────────────────────┐
│                   主调度循环                           │
│                                                      │
│  1. 加载PackageLock与InstanceLock                      │
│     ├── 校验hash与schema                               │
│     ├── 合并策略与权限边界                              │
│     └── 投影当前Run状态                                 │
│                                                      │
│  2. 获取当前Stage                                      │
│     ├── stage为completed → 计算转移                     │
│     ├── stage为blocked/waiting → 输出next-action        │
│     └── stage为running/pending → 继续                   │
│                                                      │
│  3. 执行Stage能力计划                                  │
│     ├── 按capability_bindings找到adapter/operation      │
│     ├── Policy Engine裁决allow/deny/approval            │
│     ├── 必要时创建approval request                      │
│     └── 通过Hook Gateway调用Adapter                     │
│                                                      │
│  4. 记录执行事实与证据                                  │
│     ├── 写adapter invocation event                      │
│     ├── 生成EvidenceRecord                              │
│     ├── 关联Trace引用                                   │
│     └── 更新state投影                                   │
│                                                      │
│  5. 校验Gate                                           │
│     ├── 读取required_evidence                           │
│     ├── 校验证据payload hash与producer event             │
│     ├── 校验审批事实                                    │
│     └── 通过则推进Stage，否则阻断或恢复                   │
│                                                      │
│  6. 创建Checkpoint                                     │
│     ├── stage进入/完成                                  │
│     ├── gate通过                                        │
│     ├── 错误发生                                        │
│     └── recovery动作前后                                │
│                                                      │
│  7. 输出next-action或完成Run                            │
│     ├── 需要人工动作 → next-action.json                 │
│     ├── 需要恢复 → recovery plan                        │
│     ├── 可继续 → 下一Stage                              │
│     └── 无后续Stage → run.completed                     │
└──────────────────────────────────────────────────────┘
```

#### 4.2.4 能力调用与适配器模型

执行引擎不直接内嵌具体工具逻辑，所有外部能力通过Adapter manifest声明并通过Hook Gateway调用。

| 能力类型 | 当前/规划Adapter | 说明 |
|----------|------------------|------|
| Runtime Host | `codeagentcli.execute` | 在用户项目内调用本机 `codeagentcli` 执行工程任务 |
| CI | `ci.run_check` | 执行测试、lint、构建等校验命令 |
| Git | `git.diff`、`git.status` | 采集变更事实和审计材料 |
| MCP | `mcp.invoke` | 通过MCP连接外部工具或知识源 |
| Human | `human.approval` | 发起审批、确认、拒绝和补充输入 |
| Artifact | `artifact.record` | 注册文档、代码、测试报告等产物 |

`codeagentcli.execute` 是本地Runtime Host的核心适配器，默认调用形式为：

```text
codeagentcli --dangerously-skip-permissions --plugin-dir <Harness_Next插件目录> -p <prompt> --output-format json
```

执行结果必须归一化为Evidence可消费结构：

```json
{
  "kind": "codeagentcli_execute",
  "summary": "codeagentcli success",
  "refs": [
    {"kind": "prompt_hash", "value": "..."},
    {"kind": "plugin_dir_hash", "value": "..."},
    {"kind": "host_conclusion", "value": "success"}
  ],
  "metrics": {
    "duration_ms": 1200,
    "exit_code": 0
  }
}
```

归一化原则：

1. Evidence中不保存原始prompt全文，只保存hash和必要摘要。
2. 插件目录、Secret、环境变量等敏感信息不以明文进入归一化结果。
3. Adapter失败不直接破坏事件链，应记录为失败Evidence并交由Validation/Recovery判断。
4. Adapter stdout/stderr可保留摘要，完整Trace由Trace引用承载。

#### 4.2.5 Gate与约束评估规则

参考资料中的precondition、acceptance、gate、review在Runtime中统一收敛为Gate与Policy两类机制：

| 类型 | 作用 | 不通过处理 |
|------|------|------------|
| Policy | 决定某个capability是否允许执行、是否需要审批、是否拒绝 | `deny`则阻断；`approval`则等待人工决策 |
| Gate | 判断Stage是否达到可推进条件 | 缺少Evidence则等待；Evidence失败则进入blocked或recovery |
| Review | 作为Gate的一类Evidence或Approval事实 | 未通过则阻断 |
| Acceptance | 编译为Gate required_evidence或Validation rule | 未满足则Stage不能完成 |

Gate评估上下文来源：

- `.harness/runs/{run-id}/events.jsonl` 中的事件事实。
- `.harness/runs/{run-id}/evidence/` 中的结构化证据。
- `.harness/runs/{run-id}/approvals/` 中的审批决策。
- `.harness/runs/{run-id}/reports/` 中的校验报告。
- `.harness/runs/{run-id}/traces/` 中的外部Trace引用。
- `.harness/changes/`、`.harness/specs/`、`.harness/rules/` 中的项目文档和规则。

#### 4.2.6 Checkpoint设计

**自动Checkpoint触发点：**

| 触发时机 | 检查点名称 | 内容 |
|----------|------------|------|
| Run启动 | `run_start` | Package/Instance摘要、初始state、入口stage |
| Stage进入 | `stage_enter` | 当前state |
| 能力调用前 | `before_capability` | state + policy裁决 + context摘要 |
| 能力调用后 | `after_capability` | state + evidence索引 + trace引用 |
| Gate完成后 | `after_gate` | state + validation报告 |
| 错误发生 | `on_error` | state + 错误信息 + 最近事件hash |
| 恢复动作前 | `before_recovery` | state + recovery plan |
| 恢复动作后 | `after_recovery` | state + recovery result |

**手动Checkpoint触发点：**

| 触发时机 | 说明 |
|----------|------|
| 用户显式checkpoint | 用户主动创建快照 |
| Stage声明checkpoint | Stage配置中指定需要checkpoint |
| 关键gate完成后 | 审批通过后自动创建 |

**恢复流程：**

1. 从checkpoint目录加载state projection、artifact/evidence索引和event hash。
2. 校验checkpoint绑定的PackageLock、InstanceLock与当前Run一致。
3. 生成recovery plan，声明要恢复的state、artifact、evidence和审批要求。
4. 对需要人工确认的恢复动作创建approval request。
5. 写入recovery事件并重建state投影。
6. 从恢复后的当前Stage继续调度。

#### 4.2.7 next-action机制

引擎在阻断、等待审批、等待输入、等待恢复或阶段推进点输出 `next-action.json`，告知Agent客户端下一步可执行动作：

```json
{
  "schema_version": 1,
  "run_id": "R20260612-001",
  "next_action": {
    "type": "capability",
    "stage": "design",
    "capability": "codeagentcli.execute",
    "adapter_id": "codeagentcli",
    "operation": "execute",
    "expected_outputs": {
      "evidence": ["design_doc", "validation_report"],
      "gates": ["design_review_passed"]
    },
    "allowed_actions": [
      "invoke-adapter",
      "submit-artifact",
      "record-gate",
      "approve",
      "status",
      "next",
      "pause",
      "cancel"
    ]
  }
}
```

Agent客户端根据 `next-action` 决定下一步操作，实现Runtime Kernel与具体交互界面的解耦。

### 4.3 运行时目录设计

#### 4.3.1 目录初始化

当用户首次在项目中启动Harness Workflow时，引擎执行初始化：

1. 在项目根目录下创建 `.harness/` 目录
2. 判断Workflow是否关联了产业自定义SDD流程
3. 如有自定义 → 使用产业自定义的 rules/changes/specs 目录结构
4. 如无自定义 → 使用通用SDD流程目录结构
5. 创建顶层索引文件 index.md
6. 创建 rules/（规范）、changes/（增量）、specs/（全量）、runs/（运行记录）、evo/（经验）五大目录区

**SDD目录定制判断逻辑：**

```
启动Workflow
    │
    ▼
Workflow是否声明custom_sdd_layout？
    ├── 是 → 使用产业自定义目录结构
    └── 否 → 使用通用SDD流程目录结构
         ├── rules/design/、rules/code/、rules/preference/
         ├── changes/{us-id}-{us-name}/ + changes/archive/
         └── specs/arch/、specs/references/、specs/spec.md、specs/design.md
```

#### 4.3.2 Run实例目录

每次启动Workflow实例时创建run目录：

```text
.harness/runs/
└── {run-id}/                    # 例：R20260612-001
    ├── latest.json              # 指向最新run（多run场景）
    ├── config.yaml              # Workflow配置快照
    ├── state.json               # 运行状态
    ├── task-graph.json          # Task DAG结构
    ├── next-action.json         # 下一步动作
    ├── artifacts/               # 过程产物
    │   ├── proposal.md
    │   ├── delta-spec.md
    │   ├── delta-design.md
    │   └── tasks.md
    ├── gates/                   # 审批记录
    │   └── proposal_approved.json
    ├── reviews/                 # 评审记录
    │   └── spec_compliance.json
    ├── ckp/                     # 检查点
    │   ├── auto/
    │   └── manual/
    └── logs/                    # 运行日志
        ├── runtime.log
        └── agent.log
```

### 4.4 日志模块设计（汪涛 / 架构设计）

#### 4.4.1 设计原则

日志模块不只承担排障输出，还承担运行事实记录、证据索引、Trace关联、数据湖同步和运营分析输入。为避免同一事实在多套日志中不一致，Runtime采用分层日志模型：

```text
events.jsonl     # 权威事实账本
state.json       # 从事件投影出的当前状态缓存
evidence/        # Gate验收依据
traces/          # 外部LLM/Agent Trace引用
reports/         # 校验、审计、恢复报告
runtime.log      # 面向数据湖和人类阅读的镜像日志
```

核心原则：

1. `events.jsonl` 是运行事实的唯一权威来源，`runtime.log` 是镜像，不反向驱动Runtime。
2. 所有状态变化、能力调用、审批、证据、检查点、恢复动作必须先进入事件链。
3. Evidence保存结构化结果和payload hash，日志只保存引用和摘要。
4. Trace用于诊断和复盘，不替代Evidence，也不作为Gate通过依据。
5. 数据湖同步读取本地事件、证据和报告后生成运营数据，不直接修改本地Run事实。

#### 4.4.2 事件账本格式

`events.jsonl` 每行一条JSON事件，事件之间通过hash形成链式引用：

| 字段 | 说明 |
|------|------|
| event_id | 事件唯一ID |
| run_id | Run实例ID |
| package_hash | PackageLock摘要 |
| instance_hash | InstanceLock摘要 |
| type | 事件类型 |
| timestamp | ISO 8601时间戳 |
| actor | 事件产生方，例如runtime、agent、human、adapter |
| payload | 事件载荷 |
| payload_hash | payload规范化后的hash |
| prev_event_hash | 前一事件hash |
| event_hash | 当前事件hash |

示例：

```json
{
  "event_id": "evt_000042",
  "run_id": "R20260612-001",
  "type": "adapter.invoked",
  "timestamp": "2026-06-15T10:20:30.000Z",
  "actor": "runtime",
  "payload": {
    "stage": "design",
    "capability": "codeagentcli.execute",
    "adapter_id": "codeagentcli",
    "operation": "execute",
    "status": "success",
    "normalized_result_ref": "evidence/ev_000042.json"
  },
  "payload_hash": "sha256:...",
  "prev_event_hash": "sha256:...",
  "event_hash": "sha256:..."
}
```

#### 4.4.3 事件类型定义

| 类型 | 内容字段 | 说明 |
|------|----------|------|
| run.started | package_ref, instance_ref, request_hash | Run启动 |
| run.completed | status, duration_ms, report_ref | Run完成 |
| run.failed | error_code, message, recovery_ref | Run失败 |
| stage.entered | stage_id, previous_stage | 进入阶段 |
| stage.completed | stage_id, validation_report_ref | 阶段完成 |
| stage.blocked | stage_id, reason, missing_evidence | 阶段阻断 |
| policy.decided | capability, effect, enforceability | 策略裁决 |
| approval.requested | approval_id, subject, reason | 发起审批 |
| approval.decided | approval_id, decision, decided_by | 审批决策 |
| adapter.invoked | adapter_id, operation, capability, status | Adapter调用 |
| evidence.recorded | evidence_id, kind, subject, payload_hash | 证据生成 |
| gate.evaluated | gate_id, status, evidence_refs | Gate评估 |
| checkpoint.created | checkpoint_id, trigger, event_hash | 检查点创建 |
| recovery.planned | recovery_id, strategy, checkpoint_ref | 恢复计划生成 |
| recovery.applied | recovery_id, status, report_ref | 恢复动作执行 |
| trace.linked | trace_id, provider, ref, scope | Trace引用关联 |
| evolution.candidate | candidate_id, kind, source_run | 经验候选沉淀 |
| error.raised | scope, error_code, message | 错误事件 |
| metric.recorded | scope, name, value, unit | 性能或运营指标 |

#### 4.4.4 Evidence日志设计

Evidence是Gate验收的正式依据，存放在 `.harness/runs/{run-id}/evidence/`。

EvidenceRecord字段：

| 字段 | 说明 |
|------|------|
| evidence_id | 证据ID |
| kind | 证据类型，例如 `adapter_result`、`test_report`、`design_doc` |
| subject | 证据主题 |
| producer_event_hash | 产生该证据的事件hash |
| payload | 结构化证据内容 |
| payload_hash | 证据载荷hash |
| refs | 外部引用，例如artifact路径、trace id、commit sha |
| metrics | 可聚合指标 |
| created_at | 创建时间 |

`codeagentcli.execute` 的结果应归一化为 `codeagentcli_execute` Evidence，保留 `prompt_hash`、`plugin_dir_hash`、`exit_code`、`duration_ms` 等字段，不把原始prompt、Secret或完整环境变量写入Evidence。

#### 4.4.5 Trace日志设计

Trace目录用于保存外部执行链路引用：

```text
.harness/runs/{run-id}/traces/
  trace-index.json
  codeagentcli/
  llm-router/
  mcp/
```

Trace记录包括：

| 字段 | 说明 |
|------|------|
| trace_id | Trace引用ID |
| provider | 来源，例如codeagentcli、llm-router、mcp |
| external_ref | 外部系统引用或查询ID |
| scope | 对应Run、Stage、Capability或Evidence |
| summary | 摘要 |
| captured_at | 捕获时间 |

Trace只用于诊断、回放和运营分析，不直接决定Gate是否通过。Gate只能依赖Evidence、Approval和Validation Report。

#### 4.4.6 runtime.log镜像格式

为兼容数据湖和现有日志采集链路，Runtime可以从事件账本生成结构化 `runtime.log`。每条日志包含：

| 字段 | 说明 |
|------|------|
| timestamp | 时间戳 |
| run_id | Run实例ID |
| workflow_id | Workflow/Package ID |
| stage_id | 阶段ID，可为空 |
| level | info、warn、error |
| type | 镜像日志类型 |
| event_hash | 对应权威事件hash |
| data | 适合上报的数据摘要 |

镜像日志类型：

| 类型 | 来源事件 | 说明 |
|------|----------|------|
| workflow_status_change | run.started/run.completed/run.failed | Run状态变化 |
| stage_status_change | stage.entered/stage.completed/stage.blocked | Stage状态变化 |
| adapter_result | adapter.invoked/evidence.recorded | Adapter执行结果摘要 |
| artifact_created | evidence.recorded | 产物或证据生成 |
| gate_result | gate.evaluated | Gate评估结果 |
| approval_result | approval.decided | 人工审批结果 |
| error | error.raised/run.failed | 错误摘要 |
| performance | metric.recorded/adapter.invoked | 性能指标 |
| recovery | recovery.planned/recovery.applied | 恢复动作 |
| evolution | evolution.candidate | 经验候选 |

#### 4.4.7 日志输出通道

| 通道 | 用途 |
|------|------|
| 事件账本 | 写入 `.harness/runs/{run-id}/events.jsonl`，作为权威事实 |
| 状态投影 | 写入 `.harness/runs/{run-id}/state.json`，用于快速读取 |
| Evidence目录 | 写入 `.harness/runs/{run-id}/evidence/`，作为Gate验收依据 |
| Trace目录 | 写入 `.harness/runs/{run-id}/traces/`，作为诊断引用 |
| Report目录 | 写入 `.harness/runs/{run-id}/reports/`，保存验证、审计、恢复报告 |
| runtime.log | 由事件生成，供数据湖和人类排障读取 |
| 标准输出 | 控制台实时展示当前状态、next-action和错误摘要 |
| 数据湖上报 | 日志同步器批量同步事件镜像、Evidence摘要、Trace索引和指标 |

#### 4.4.8 数据湖同步规则

日志同步器负责把本地Run事实转换为数据湖可分析数据：

1. 按Run读取 `events.jsonl`，校验事件链完整性。
2. 读取Evidence摘要、Validation Report、Recovery Report和Trace索引。
3. 生成批次同步包，包含组织、项目、Workflow、Run、Stage、Capability、耗时、错误、Gate结果、恢复结果和演进候选。
4. 上报成功后写入本地sync checkpoint，避免重复上传。
5. 数据湖只保存运营和分析视图，不回写覆盖本地Run事实。

同步包建议字段：

| 字段 | 说明 |
|------|------|
| org_id/project_id | 组织与项目 |
| package_id/package_version | 运行包 |
| run_id/session_id | 运行与会话 |
| actor | 执行人或触发方 |
| stage_summary | 阶段状态摘要 |
| capability_summary | 能力调用摘要 |
| gate_summary | Gate通过率和失败原因 |
| evidence_summary | 证据类型、数量、hash摘要 |
| trace_summary | Trace来源和引用数量 |
| recovery_summary | 恢复次数、策略和结果 |
| metrics | duration、token、cost、error_count等指标 |

#### 4.4.9 保留与脱敏

日志保留与脱敏策略：

| 对象 | 保留策略 | 脱敏策略 |
|------|----------|----------|
| events.jsonl | 默认随项目保留，可按团队策略归档 | 不写Secret，敏感输入写hash |
| evidence/ | 随Run保留，归档时保留payload hash | 产物路径可保留，敏感内容写摘要 |
| traces/ | 可按TTL清理，仅保留索引 | 外部原文不默认复制入仓 |
| runtime.log | 可轮转、压缩、上传后清理 | 只保留事件摘要 |
| 数据湖 | 按平台治理策略保留 | 组织级脱敏、权限隔离 |

### 4.5 单实例运行约束设计

#### 4.5.1 运行锁机制

通过 `.harness/lock.json` 实现单实例约束：

| 字段 | 说明 |
|------|------|
| active_run_id | 当前运行中的Workflow实例ID（无则为null） |
| session_id | 持有锁的Session ID |
| acquired_at | 获取锁的时间 |

#### 4.5.2 锁操作流程

```
启动Workflow实例
    │
    ▼
检查lock.json
    │
    ├── active_run_id存在且session_id不同
    │   └── 拒绝启动，提示"当前Session已有运行中的实例"
    │
    └── active_run_id为空或session_id相同
        ├── 写入lock.json（active_run_id=新实例ID, session_id=当前Session）
        └── 启动Workflow

Workflow实例结束（完成/失败/取消）
    │
    ▼
清除lock.json（active_run_id=null）
```

### 4.6 实例管理器设计

#### 4.6.1 实例生命周期操作

| 操作 | 输入 | 处理流程 | 输出 |
|------|------|----------|------|
| 启动 | workflow_id, us_id, us_name | 1.检查运行锁 2.创建run目录 3.初始化config/state/task-graph 4.启动调度器 | run_id |
| 中断 | run_id | 1.暂停当前Task 2.创建checkpoint 3.更新state为paused | checkpoint_id |
| 取消 | run_id | 1.终止当前Task 2.更新state为cancelled 3.释放运行锁 | — |
| 恢复 | run_id, checkpoint_id(可选) | 1.从最新/指定checkpoint恢复state 2.获取运行锁 3.继续调度 | — |
| 监控 | run_id | 读取state.json，展示当前Stage/Task状态 | 状态信息 |

#### 4.6.2 多Run支持

同一需求可多次运行（暂停后恢复、取消后重开、换Workflow重跑），通过 `{run-id}` 目录隔离：

```text
.harness/runs/
└── req/
    └── {us-id}-{us-name}/
        ├── latest.json          # 指向最近一次run
        ├── R20260612-001/       # 第一次运行
        └── R20260612-002/       # 第二次运行（重跑或换workflow）
```

`latest.json` 结构：

```json
{
  "latest_run_id": "R20260612-002",
  "active_run_id": "R20260612-002",
  "updated_at": "2026-06-12T14:00:00Z"
}
```

---

## 附录A：关键接口定义

### A.1 SDD流程编排服务 ↔ AgentCenter

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/v1/skills | 查询Skill列表 |
| GET | /api/v1/agents | 查询Agent列表 |
| GET | /api/v1/mcps | 查询MCP列表 |
| GET | /api/v1/skills/{id} | 获取Skill详情 |
| GET | /api/v1/agents/{id} | 获取Agent详情 |

### A.2 Agent客户端 ↔ SDD流程编排服务

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/v1/plugins?org={org_id}&user={user_id} | 查询可同步Plugin |
| GET | /api/v1/plugins/{id}/package | 下载Plugin包 |
| GET | /api/v1/workflows?org={org_id}&user={user_id} | 查询Workflow列表 |

### A.3 Agent Plugin（客户端内置） → 本地日志（运行日志写入）

| 协议 | 说明 |
|------|------|
| 本地文件写入 | 结构化日志写入 `.harness/runs/{run-id}/logs/runtime.log`（JSON格式） |

### A.4 日志同步机制 → 数据湖

| 方法 | 说明 |
|------|------|
| 定时/定量采集 | 采集本地日志，批量同步至数据湖（含作业数据、自优化建议及用户接纳情况） |

> SDD流程编排服务从数据湖读取运营数据，不再直接接收日志同步。

---

## 附录B：state.json 完整结构

```json
{
  "schema_version": 1,
  "run_id": "R20260612-001",
  "workflow_id": "plm-harness-req-e2e",
  "workflow_version": "1.0.0",
  "us_id": "US-456",
  "us_name": "checkout-refactor",
  "status": "running",
  "current_stage": "spec",
  "current_task": "write-delta-spec",
  "started_at": "2026-06-12T10:00:00Z",
  "updated_at": "2026-06-12T10:15:00Z",
  "stages": {
    "proposal": {
      "status": "completed",
      "started_at": "2026-06-12T10:00:00Z",
      "completed_at": "2026-06-12T10:10:00Z"
    },
    "spec": {
      "status": "running",
      "started_at": "2026-06-12T10:10:00Z"
    },
    "design": {
      "status": "pending"
    },
    "task": {
      "status": "pending"
    },
    "validation": {
      "status": "pending"
    }
  },
  "tasks": {
    "write-proposal": {
      "status": "completed",
      "attempt": 1,
      "started_at": "2026-06-12T10:00:00Z",
      "completed_at": "2026-06-12T10:05:00Z"
    },
    "approve-proposal": {
      "status": "completed",
      "attempt": 1,
      "started_at": "2026-06-12T10:05:00Z",
      "completed_at": "2026-06-12T10:10:00Z",
      "gate_result": "approved"
    },
    "write-delta-spec": {
      "status": "running",
      "attempt": 1,
      "started_at": "2026-06-12T10:12:00Z"
    },
    "review-spec": {
      "status": "pending"
    }
  },
  "artifacts": {
    "proposal": {
      "status": "done",
      "path": "artifacts/proposal.md",
      "stage": "proposal",
      "task": "write-proposal"
    }
  },
  "gates": {
    "proposal_approved": {
      "status": "done",
      "approved_by": "user",
      "updated_at": "2026-06-12T10:10:00Z"
    }
  },
  "reviews": {},
  "errors": []
}
```

---

## 附录C：config.yaml 完整结构

```yaml
schema_version: 1
run:
  id: R20260612-001
  us_id: US-456
  us_name: checkout-refactor
  mode: standard
  created_at: "2026-06-12T10:00:00Z"

workflow:
  id: plm-harness-req-e2e
  version: 1.0.0
  description: 复杂需求端到端开发流程

stages:
  - id: proposal
    description: 需求提案
    tasks:
      - write-proposal
      - approve-proposal

  - id: spec
    description: 规格说明
    tasks:
      - write-delta-spec
      - review-spec

  - id: design
    description: 技术设计
    tasks:
      - write-delta-design
      - approve-design

  - id: task
    description: 任务分解与开发
    tasks:
      - decompose-tasks
      - implement

  - id: validation
    description: 一致性验证
    tasks:
      - validate-consistency

tasks:
  - id: write-proposal
    stage: proposal
    description: 生成需求提案
    need_confirm: false
    command:
      type: skill
      ref: enterprise-spec-proposal
    previous_tasks: []
    dependencies:
      - type: skill
        ref: enterprise-spec-proposal
        required: true
    constraints:
      - expression: spec_base_initialized
        required: true

  - id: approve-proposal
    stage: proposal
    description: 审批需求提案
    need_confirm: true
    command:
      type: instruction
      prompt: "请确认需求提案内容是否满足要求"
    previous_tasks:
      - write-proposal
    constraints:
      - expression: proposal_approved
        required: true
```
