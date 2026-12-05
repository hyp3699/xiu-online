# Altare 部署（分支 `altare`）

本分支是 main 的 Altare App Hosting 适配版，只改两处，VPS 部署不受影响：

- `server/server.mjs`：监听地址/端口自动适配。Altare 会注入 `ALTARE=1` 和 `PORT`，
  此时监听 `0.0.0.0:$PORT`；没注入时仍是 `127.0.0.1:18301`。端口可以自己定：
  设 `XIU_PORT` 就优先用它（写错、写空会自动回落到 18301，不会起不来）。
- `server/server.mjs`：`ALTARE=1` 时本进程直接提供 `web/` 静态文件（VPS 上由 nginx
  提供）。前端 API 是相对路径 `api/`，域名根目录部署时正好对上 `/api/*`，不用改客户端。

## 控制台步骤

1. console.altare.gg 注册（免费，不用绑卡）。
2. Apps → New app → GitHub repository → 连 GitHub → 选 `hyp3699/xiu-online`，
   分支选 `altare`。
3. Build and run 核对：Root directory 填 `server`（package.json 在 server/ 子目录），
   Runtime 选 Node.js 22 或 24，Start 用 `npm start`。
4. 健康检查路径填 `/health`（返回 `{ok:true}`）。
5. 建完拿到 `https://xxx.go.altare.global`，直接打开就是游戏。push 到 `altare`
   默认自动重新部署。

## 端口自己怎么定

- App Hosting：不用设，自动用平台注入的 `PORT`。注意平台只把流量发到 `$PORT`，
  这里设 `XIU_PORT` 改了监听端口反而收不到流量，别设。
- 想固定端口：用 Sandbox 或通用 Node.js 服务器模板。控制台 Network 里会显示
  分配给这台服务器的端口（只有一个），在 Startup 变量里设 `XIU_PORT` 为那个数，
  再设 `XIU_HOST=0.0.0.0` 就行。

## 注意

- 存档是 `server/data/xiu-online.sqlite3`。部署后这个文件是否保留，Altare 文档没写死，
  正式服先别搬，先当测试服跑；确认保留后再说。可用 `XIU_DATA_DIR` / `XIU_DB_PATH`
  指到持久位置（如果平台提供）。
- main 分支不动，VPS 的 systemd + nginx 部署继续用 main。
