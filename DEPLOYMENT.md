# 正式部署

前端由新的 GitHub Pages 仓库托管。在现有腾讯云 CloudBase 环境添加专用 HTTP 云函数、路由和文档型数据库集合。函数负责保存并校验成绩。

## 当前部署

- [公开游戏](https://kuaileyuanbao-code.github.io/butter-challenge/)和[源码仓库](https://github.com/kuaileyuanbao-code/butter-challenge)。前端改动推到 `main` 后，运行 **Publish Butter Challenge** 工作流发布。
- 后端为现有环境中的 `butter-api`，通过 `/butter` 对外提供接口。[服务健康检查](https://kuaileyuanbao-1-d3fyvgay17a93790-1440479997.ap-shanghai.app.tcloudbase.com/butter/api/health)。
- [管理后台](https://kuaileyuanbao-code.github.io/butter-challenge/admin.html)使用 `butter-api` 的 `ADMIN_TOKEN` 鉴权。可在腾讯云控制台查看该函数的环境变量。
- 截至 2026-12-01，现有环境的免费体验有效至 2027-06-05，超量后付费关闭。默认网关域名由腾讯云提供用于测试，长期运营可按需更换。[腾讯云 HTTP 访问服务说明](https://cloud.tencent.com/document/product/876/130728)。

## 费用和账号

可以复用圣诞树所在环境。两个游戏使用不同的集合、函数和路径，共享该环境的用量额度。本机仍可用 SQLite 免费试玩。

资源和资格依据 [腾讯云 CloudBase 资源点及免费体验](https://cloud.tencent.com/document/product/876/127357)、[CloudBase 新手指引](https://cloud.tencent.com/document/product/876/56375) 和 [GitHub Pages 使用限制](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)。

## 现有 CloudBase 环境

1. 在文档型数据库创建 `butter_players`、`butter_runs`、`butter_scores`、`butter_best`、`butter_limits` 和 `butter_admin_log`。六个集合都设为仅管理端读写。
2. 创建新 HTTP 云函数 `butter-api`，运行时选 Node.js 20.19，端口 9000，建议超时 15 秒。上传项目根目录的 `butter-cloudbase.zip`，依赖已随包附带。需要重新打包时运行 `npm ci` 和 `python scripts/package-cloudbase.py`。
3. 配置下面的函数环境变量。两个密钥只在服务端使用。
4. 在 HTTP 网关为新函数添加 `/butter` 路由并开启路径透传。游戏服务自行处理鉴权和跨域。保留现有 `/api` 路由。
5. 依次验证 `/butter/api/health` 和 `/butter/api/home`。第一个接口实际读取六个集合。然后验证昵称创建、完整玩一局、排行榜读写和后台鉴权。

| 环境变量 | 值 |
| --- | --- |
| `STORAGE_BACKEND` | `cloudbase` |
| `CLOUDBASE_ENV_ID` | 现有 CloudBase 环境 ID |
| `CLOUDBASE_APIKEY` | 环境的服务端 API Key |
| `ADMIN_TOKEN` | 黄油挑战独立的随机管理密钥，建议使用 32 字节随机值转 Base64URL |
| `CORS_ORIGINS` | GitHub Pages 站点来源，例如 `https://your-account.github.io` |
| `API_PREFIX` | `/butter` |

如需给文档查询添加组合索引，可在相应集合使用下表。集合的 `_id` 自带索引。

| 集合 | 索引字段与顺序 |
| --- | --- |
| `butter_players` | `credential` 升序，以及 `created_at` 降序、`id` 升序 |
| `butter_runs` | `has_started` 升序 |
| `butter_scores` | `player_id`、`stage`、`removed`、`key`、`run_id` 升序，以及 `removed` 升序、`achieved` 降序、`run_id`、`stage` 升序 |
| `butter_best` | `stage`、`key` 升序 |
| `butter_limits` | `period` 升序 |

参考 [文档库查询与索引](https://docs.cloudbase.net/recipes/optimize-database-query-performance)、[HTTP 网关域名与限制](https://docs.cloudbase.net/service/introduce)。

### 云托管或自有服务器

仓库提供 `Dockerfile` 作为另一个入口。使用 PostgreSQL 时配置 `DATABASE_URL`、`CORS_ORIGINS` 与 `ADMIN_TOKEN`，映射容器的 9000 端口。容器也可同源提供完整网站，若通过 HTTPS 反向代理托管，把实际站点来源加入 `CORS_ORIGINS`。

## GitHub Pages

1. 将本项目源码推到新的专用仓库，在仓库 Settings → Pages 选择 GitHub Actions。免费 Pages 适用于公开仓库。
2. 在 Settings → Secrets and variables → Actions → Variables 添加公开变量 `PUBLIC_API_URL`，值为上一步已验证的 HTTPS 接口基址，保留所需网关前缀，末尾不加 `/api`。GitHub 仓库仅需要公开 API 地址。
3. 手动运行 **Publish Butter Challenge**。工作流先跑测试并读取后端健康检查，再构建和发布 `dist/`，所有网页资源均可在仓库子路径加载。
4. 用桌面和来自中国大陆的手机分别打开分享网址。在微信打开、一台手机流量和另一台设备 Wi-Fi 上各做一次，确认同一排行榜可读写。如果 Pages 在目标网络不稳定，可把同一 `dist/` 上传到确认为可用的国内 HTTPS 托管，并相应更新后端允许来源。

## 排行、校验和备份

- 服务端给每位玩家签发随机凭证，仅保存凭证摘要；同名玩家使用不同 ID。改名只更新这一玩家自己的展示名。
- 服务端以会话约束关卡顺序，按固定步长亲自回放倾斜输入。操作覆盖必须完整，同时将回放用时与服务端实测时间对照。成绩以百分秒保存，包含较长的请求耗时以避免靠停表获利，短网络往返开销有小幅容差。
- 重复完成请求返回原成绩；同玩家在每项只显示最快成绩。同用时按达成时间、玩家 ID 排序。总成绩从同一次会话的三个已验证分关相加。
- 竞技防护级别为轻量。自动化输入仍可产生物理上成立的回放，服务端可以拦截不可能的覆盖、过快、顺序错误、过期、越权和重复写入。
- 管理页下载 JSON 业务备份，包含玩家显示数据、挑战、成绩和管理事件。需要恢复原登录身份时，使用受保护的数据库备份保存凭证摘要。

