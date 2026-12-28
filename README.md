# 标准 VLESS over WebSocket 节点服务

一套业务代码，可部署到任意支持 Node.js + HTTP/WebSocket 长连接的免费托管平台。

## 接口

- `GET /` → `ok`（健康检查）
- `WS /ws` → VLESS over WebSocket（VLESS 版本 0，TCP + UDP，UUID 校验）
- `GET /sub` → 两条 VLESS 链接整体 base64 编码的订阅

## 配置（换平台只填域名，不改业务代码）

编辑 `nodes.json` 中的 `us.host` / `sg.host`（以及按需修改 `port`、`name`），或设置环境变量：

| 环境变量 | 说明 | 默认 |
| --- | --- | --- |
| `PORT` | 监听端口 | `8080` |
| `VLESS_UUID` | 节点 UUID | `1207a9f6-53f1-4a7c-ae47-437c0881e23c` |
| `NODE_US_HOST` / `NODE_US_PORT` / `NODE_US_NAME` | 美国加利福尼亚机房域名/端口/备注 | `nodes.json` |
| `NODE_SG_HOST` / `NODE_SG_PORT` / `NODE_SG_NAME` | 新加坡机房域名/端口/备注 | `nodes.json` |

默认中文备注：`美国加利福尼亚机房`、`新加坡机房`。

两个平台各自部署同一仓库后，把拿到的公开域名回填到 `nodes.json` 并提交，平台自动重新部署，`/sub` 即输出两条完整节点链接。

## 订阅链接格式

```
vless://<UUID>@<host>:<port>?encryption=none&security=tls&type=ws&host=<host>&path=%2Fws#<URL 编码的中文备注>
```
