# 安全取回探针结果（0.4）

日期：2026-12-05。探针：`.scratch/guided-learning-path/safe_fetch_probe.py`。不是产品代码，不写数据库，不创建资源。

## 执行

```text
cd backend
PYTHONIOENCODING=utf-8 uv run python ../.scratch/guided-learning-path/safe_fetch_probe.py
22/22 passed
```

探针启动本地 HTTP 服务，并对地址校验、DNS、重定向、流式大小、格式与超时做独立检查。

## 通过项

- 拒绝 `file://`、`ftp://` 等非 HTTP(S) scheme。
- 拒绝 URL 内嵌用户名/密码。
- 拒绝非 80/443 端口。
- 拒绝 `localhost`、`127.0.0.1`、`10/8`、`192.168/16`、`169.254/16`、`0.0.0.0`、IPv6 `::1`、IPv4-mapped IPv6 和十进制 IPv4 表示。
- DNS 返回私网地址时拒绝。
- 本地 Markdown 文件成功读取，返回文件名、MIME、大小和 SHA-256。
- 同源重定向成功；每一跳重新校验。
- 重定向到 `10.0.0.1` 被拒。
- 超过 10 MB 被拒。
- 非 UTF-8 文本被拒。
- HTML 被拒（标记为不可导入）。
- PDF MIME/扩展名与 `%PDF-` 内容不一致时被拒。
- 超时被拒。
- 重定向循环/超过 5 跳被拒。

## 探针暴露的待解决项（实现前必须处理）

1. **DNS 校验与连接之间的 TOCTOU/rebinding**：探针先解析并检查地址，`httpx` 连接时会再次解析；恶意 DNS 可能在两次之间切换。产品实现必须连接已校验 IP，或连接后检查 peer address。
2. **超时是逐次操作，不是总截止时间**：慢速滴流可能在每次读取都未超时的情况下拖很久。需要总 deadline。
3. **文件名未清洗**：探针只读取 `Content-Disposition`，尚未做路径分隔符、控制字符和长度清洗。导入前必须只保留安全 basename。
4. **HTML 识别只检查 MIME 和前 512 字节**：足以做可行性，不足以替代正式内容类型/解码策略。
5. **未测试真实公网 HTTPS/TLS**：本地测试通过 `allowed_private_hosts` 仅用于探针；产品代码不得存在这个绕过。
6. **未验证提示注入**：探针不调用模型。正式实现必须把网页正文当不可信数据，不能据此授予工具或写入权限。

## 结论

安全取回的核心边界可验证，0.4 的原型已完成；正式实现仍需处理 DNS 固定、总超时和文件名清洗，否则不能声称 SSRF 防护完整。
