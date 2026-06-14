# Provider X.509 Certificate Chain

更新时间：2026-06-15
分支：`wt/runtime-kernel-dev`

## 目标

本轮把 Provider Trust 的证书链校验接入 Runtime 控制平面。

核心变化：

- `trust provider-add` 可以通过 X.509 证书链建立 provider key trust material。
- Runtime 校验证书链 issuer / signature / 有效期 / root fingerprint / leaf host。
- leaf certificate 的 SPKI public key 进入现有 provider key ring，继续复用 Ed25519 remote receipt 验签链路。
- X.509 verification 写入独立治理账本。
- Governance Audit Report、Workbench snapshot 和 Provider 管理页展示 X.509 摘要与 coverage。
- trust bundle、verification ledger、Workbench snapshot 不持久化 PEM、证书文件路径、Subject / SAN 原文。

## Runtime

新增 `trust provider-add` 入参：

```text
certificateChain
trustedRootCertificate
trustedRootSha256
certificateHost
```

证书链校验规则：

```text
leaf -> issuer -> root
```

校验内容：

- 每张证书的 issuer 关系。
- 每张证书的签名。
- 每张证书的有效期。
- leaf 证书 host 匹配。
- root certificate SHA-256 fingerprint 与显式 trust anchor 一致。

成功后，Runtime 从 leaf certificate 导出 SPKI public key，写入 provider key ring。

## 持久化

Provider trust bundle：

```text
.harness/governance/anchor-providers.json
```

X.509 verification ledger：

```text
.harness/governance/anchor-provider-x509-verifications.jsonl
```

`public_key_source.kind` 新增：

```text
x509_certificate_chain
```

source 摘要包含：

- `certificate_chain_hash`
- `certificate_count`
- `certificate_host_hash`
- `leaf_subject_hash`
- `leaf_issuer_hash`
- `leaf_serial_number`
- `leaf_fingerprint_sha256`
- `leaf_subject_alt_name_hash`
- `root_subject_hash`
- `root_fingerprint_sha256`
- `trusted_root_fingerprint_sha256`
- `spki_public_key_hash`
- `valid_from`
- `valid_until`
- `verified_at`
- `verification.status`

source 不包含：

- PEM / DER 原文。
- 证书文件路径。
- Subject 原文。
- SAN 原文。
- 私钥。

## CLI

新增命令参数：

```text
node scripts/harness-next.mjs trust provider-add \
  --root <repo> \
  --provider-id <provider> \
  --endpoint-origin <origin> \
  --signer <signer> \
  --algorithm ed25519-remote-receipt \
  --key-id <key> \
  --x509-chain-file <leaf-or-chain.pem> \
  --x509-root-ca-file <root.pem> \
  --x509-trust-anchor-sha256 <root-fingerprint> \
  --x509-certificate-host <expected-host>
```

CLI 读取 PEM 文件内容传给 Runtime；返回 JSON 不回显 PEM。

## Governance Audit

Governance Audit Report 新增：

```text
anchor_provider_x509_verifications
```

coverage 新增：

```text
anchor_provider_x509_key_count
anchor_provider_x509_verified_key_count
anchor_provider_x509_failed_key_count
anchor_provider_x509_verification_count
anchor_provider_x509_verification_event_count
anchor_provider_x509_verification_failed_count
```

finding 新增：

```text
x509_certificate_chain_invalid
anchor_provider_x509_log_invalid
```

`evaluateAnchorProviderTrust()` 会在 receipt 验签时重新检查 X.509 source 状态与有效期。证书链失效时，provider trust 返回 `untrusted`。

## Workbench

Provider 管理视图新增：

```text
Provider X.509 Verification
```

展示内容：

- verification ledger 状态。
- verification 总数、verified 数、failed 数。
- 最近 verification 的 provider、key、chain hash、leaf fingerprint、root fingerprint、有效期和 public key hash。
- Provider key 行展示 X.509 source 状态、chain hash、leaf fingerprint 和证书有效期。

Workbench 不展示 PEM、证书文件路径、Subject / SAN 原文。

## 验证

已覆盖：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "X.509|x509"
node --test test/workbench.test.mjs --test-name-pattern "app shell|provider trust"
npm test
codeagentcli plugin validate .
Workbench browser smoke: title=Harness_Next Workbench, Provider X.509 Verification / Provider Pin Policy / Provider 管理 / 治理审计可见
```

端到端断言：

- X.509 certificate chain 可建立 provider key trust material。
- leaf SPKI public key 可验证 remote receipt Ed25519 signature。
- wrong host 会被 `x509.leaf_host_mismatch` 阻断。
- Governance Audit coverage 暴露 X.509 key / verification 计数。
- verification ledger hash chain 可被 Workbench / Audit 读取。
- trust bundle 与 verification ledger 不包含 `BEGIN CERTIFICATE`、证书文件路径或 `anchor.example.test` 原文。

## 后续

1. Receipt 在线重新验证入口与透明日志 inclusion proof。
2. Trace 图谱接入 provider X.509 / pin policy / refresh recovery 链路。
3. Evolution 从连续 provider trust failure 中生成治理候选。
