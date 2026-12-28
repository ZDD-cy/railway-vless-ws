# VLESS over WebSocket (Railway)

- `GET /` → `ok`
- `GET /sub` → base64 编码的 VLESS 节点订阅
- `WS /ws` → VLESS over WebSocket 入口（TCP + UDP）

环境变量：
- `PORT`：监听端口，默认 8080
- `VLESS_UUID`：节点 UUID（默认使用仓库内置 UUID）
- `SUB_HOST`：订阅中节点域名（可在提交时直接写入 NODES 列表）

部署后在 Railway 服务的 Settings 中设置 Target Port 为 8080，并绑定公开域名。
