# 我的导航 (PutX)

个人常用网址导航网站，含登录认证与管理后台。

## 功能特性

- 🏠 前台浏览：分类页签 / 关键词搜索 / 访问计数排序 / 深浅主题 / 卡片自适应网格（两侧 60px）
- 🖱️ 拖拽排序（登录后）："全部"页签拖拽 = 全局排序，分类页签拖拽 = 分类内排序，两者独立持久化；拖拽即切换"手动排序"
- ⚙️ 管理后台：网站 / 分类增删改查，登录保护
- 🔐 多用户体系：管理员后台创建/删除用户、重置密码、禁用启用；JWT + bcrypt 认证；失败锁定策略（错 5 次锁 10 分钟，指数递增，超 10 次锁 1 天）
- 🔒 网站可见性：默认私有仅创建者可见，可指定可见用户列表或设为公开（游客仅见公开网站）
- 🧪 自动化测试 61 条全部通过（node:test + supertest）

## 技术栈

| 层 | 技术 |
|----|------|
| 前端 | React 18 + TypeScript + Tailwind CSS + Vite + React Router |
| 后端 | Node.js + Express |
| 数据库 | SQLite（Node 内置 `node:sqlite`，零原生依赖） |

## 目录结构

```
daohang/
├── server/                # 后端
│   ├── src/
│   │   ├── index.js       # 启动入口
│   │   ├── app.js         # Express 应用（供测试导入）
│   │   ├── db.js          # SQLite 初始化 + 种子数据
│   │   ├── schema.sql     # 表结构 DDL
│   │   └── seed.sql       # 预置分类与网站
│   ├── test/              # 测试用例（node:test + supertest）
│   └── data/              # SQLite 数据文件（运行时生成，不入库）
└── client/                # 前端
    └── src/
        ├── api/           # axios 封装 + 接口函数
        ├── types/         # TS 类型（与 API 契约对齐）
        ├── store/         # 主题等前端状态
        └── pages/         # 页面（前台/登录/初始化/后台）
```

## 快速开始

```bash
# 后端（端口 3001）
cd server
npm install
npm run dev

# 前端（端口 5173，已配置 /api 代理）
cd client
npm install
npm run dev
```

打开 http://localhost:5173 → 首次访问创建管理员账号 → 开始使用。

## Docker 部署（前端 + 后端镜像）

### 一键打包（三包：前端镜像 + 后端镜像 + 扩展 zip）

```bash
# Windows
scripts\build-all.bat
# Linux/macOS
bash scripts/build-all.sh
```

### 单独构建与启动

```bash
# 构建镜像（前端 putx/frontend + 后端 putx/backend）
docker compose build

# 启动（前端 :80，/api 自动代理到后端）
docker compose up -d
```

- **首次使用**：打开 `http://localhost` 创建管理员账号
- **日志**：两服务统一 `json-file` 驱动，**3 个文件 × 100MB** 自动轮转（`docker compose logs -f backend/frontend`）
- **数据**：SQLite 持久化于 `./data/`（容器重建不丢失）
- **环境变量**：`cp .env.example .env` 后修改 `JWT_SECRET`（生产必须）
- **扩展安装**：`chrome://extensions` → 开发者模式 → 将 `release/PutX-extension.zip` 拖入页面（或解压后「加载已解压的扩展程序」），扩展设置页改后端地址为部署域名

### 国内网络镜像加速（Docker Hub 不可达时）

实测可用镜像源：`dockerproxy.net`、`docker.1ms.run`。在 Docker Desktop → Settings → Docker Engine 添加：

```json
{ "registry-mirrors": ["https://dockerproxy.net", "https://docker.1ms.run"] }
```

保存并重启 Docker Desktop 后，`docker compose build` 即可正常拉取基础镜像。

## Chrome 扩展（新标签页，共用后端）

1. **构建**：`cd client && npm run build:extension`（产物在 `client/dist-extension/`）
2. **安装**：Chrome 打开 `chrome://extensions` → 开启「开发者模式」→「加载已解压的扩展程序」→ 选择 `client/dist-extension`
3. **使用**：新开标签页即显示 PutX.cn 导航（布局交互与网站一致，数据实时共用）；点击工具栏图标打开网站前台
4. **配置**：扩展右键「选项」→ 修改后端 API 地址（默认 `http://localhost:3001`）与网站前台地址
5. **注意**：Manifest 默认 `host_permissions` 仅允许 `localhost:3001`；若后端部署到远程，需在 `client/extension/manifest.json` 补充对应域名后重新构建

## 生产部署注意事项

1. **必须设置环境变量 `JWT_SECRET`**（长随机字符串），否则使用开发默认密钥存在安全风险：
   ```bash
   export JWT_SECRET=$(openssl rand -hex 32)  # 或写入环境变量
   node src/index.js
   ```
   - `TOKEN_TTL`（可选，默认 `24h`）：access token 有效期。
   - `REFRESH_TTL`（可选，默认 `7d`）：refresh token 有效期；access token 过期后前端自动用它换取新 token，每次刷新会同时返回新的 refresh token 并由前端保存，有效期从刷新时刻重新计算（无状态不落库，旧 refresh token 在自然过期前仍有效）。
   - `REFRESH_SECRET`（可选，默认 `${JWT_SECRET}:refresh`）：refresh token 独立签名密钥，与 access token 隔离。
   - 说明：登出为无状态，服务端不维护 refresh token 黑名单；踢下线 / 禁用 / 改密通过 `token_version` 立即失效。
2. **CORS 白名单**：生产环境应将 `app.use(cors())` 改为 `app.use(cors({ origin: '你的前端域名' }))`。
3. **favicon**：默认使用 Google s2 服务，部分网络环境不可达时前端自动回退为首字母占位块（可后续改为可配置 provider）。
4. 前端构建产物在 `client/dist/`，可由 Nginx 等静态服务器托管并将 `/api` 反向代理到后端 3001 端口。

## 测试

```bash
cd server && npm test
```
