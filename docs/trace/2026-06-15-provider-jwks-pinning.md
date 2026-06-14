# Provider JWKS Pinning

## 目标

远程 JWKS URL 可以拉取和刷新后，还需要一个显式 pinning 约束，避免 provider 从正确 URL 拉到未被预期接受的 key material。本轮为 `trust provider-add --public-key-jwks-url` 增加 public key hash pin。

这块能力属于可信治理主线：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

## 本轮完成

- CLI 新增 `--public-key-pin-sha256 <hash>`。
- Runtime 远程 JWKS 拉取后，先选出目标 JWK，再按 canonical JWK 字符串计算 sha256。
- 如果传入的 pin hash 与实际 selected JWK hash 不一致，provider-add 会失败。
- pin hash 校验通过后，key record 的 `public_key_source.pin_hash` 会持久化。
- provider trust bundle summary 会展示 `public_key_source.pin_hash`。
- pinning 不改变 PEM / inline JWK / inline JWKS 的既有兼容路径。

## 验证

已通过：

```text
node --check src/runtime/kernel.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "remote JWKS"
```

端到端断言覆盖：

- CLI 能解析 `--public-key-pin-sha256`。
- 正确 pin hash 允许远程 JWKS key 写入 trust bundle。
- 错误 pin hash 会阻断 provider-add，并返回 `JWKS public key pin hash mismatch`。
- 通过正确 pin 刷新后的 key 能完成 Ed25519 remote receipt 验签。
- key record 保存 `public_key_source.pin_hash`。

## 后续缺口

1. JWKS missing kid finding。
2. JWKS stale cache / refresh failure finding。
3. pin policy 与团队规则集联动。
4. X.509 证书链验证。
5. Receipt 在线重新验证入口。
6. 透明日志 inclusion proof。
