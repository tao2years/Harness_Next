# 架构债务

## 后续必须处理

- MCP mutation hook 覆盖需要实测。
- Shell 内部副作用只能部分控制，需要后续更强 sandbox 或 wrapper。
- `.claude-plugin/plugin.json` 若保留，需要自动同步，避免与 `.cac-plugin` 漂移。
- legacy Harness importer 需要设计完整映射。
- Workbench UI 需要严格保持 Spec authoring surface 边界。
- automatic rollback 需要 destructive action approval。
- automatic delivery 需要显式 workflow 授权。
