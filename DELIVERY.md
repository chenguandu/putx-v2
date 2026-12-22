# 交付说明 · 我的导航 (daohang)

> 交付版本：v1.0.0 ｜ 交付日期：2026-08-04 ｜ 交付方：DevCrew 虚拟研发团队

---

## 一、项目概览

个人常用网址导航网站，含管理员认证与管理后台：

- **前台**：公开浏览，分类页签 / 关键词搜索 / 访问计数排序 / 深浅主题
- **管理后台**：登录后维护网站与分类（增删改查）
- **首次启动**：创建管理员账号完成初始化，未登录不可写数据

## 二、技术栈

| 层 | 技术 | 说明 |
|---|---|---|
| 前端 | React 18 + TypeScript + Tailwind CSS | Vite 5 构建，React Router 6 |
| 后端 | Node.js + Express | Node ≥ 22.5（内置 node:sqlite） |
| 数据库 | SQLite | `node:sqlite` 内置模块，零原生依赖 |
| 认证 | JWT + bcrypt | 24h 有效期，密码哈希存储 |

## 三、验收标准对照（AC-1 ~ AC-15 全部达成）

| 编号 | 验收标准 | 状态 | 验证方式 |
|---|---|---|---|
| AC-11 | 首次打开自动进入创建管理员页，成功后自动登录 | ✅ | TC-A-01/TC-A-09 |
| AC-12 | 初始化后不再显示初始化页 | ✅ | TC-A-02/TC-A-10 |
| AC-13 | 未登录访问后台接口返回 401，前端跳转登录页 | ✅ | TC-A-06/TC-S-03 |
| AC-14 | 密码加密哈希存储，登录失败统一提示 | ✅ | TC-S-01/TC-S-02 |
| AC-15 | 登录状态持久化，刷新不掉线 | ✅ | localStorage token |
| AC-1 | 后台新增网站 → 前台可见，刷新仍在 | ✅ | TC-W-01 + SQLite 持久化 |
| AC-2 | 同一 URL 不可重复添加 | ✅ | TC-W-02（UNIQUE + 409） |
| AC-3 | 新增分类后立即在表单下拉中可选 | ✅ | 分类/网站页面共享接口实时刷新 |
| AC-4 | 删除分类后其下网站归入"未分类" | ✅ | TC-C-04（外键 SET NULL） |
| AC-5 | 搜索实时过滤，支持名称与网址匹配 | ✅ | TC-W-08（前端防抖 300ms） |
| AC-6 | 点击卡片新标签页打开网址 | ✅ | window.open noopener |
| AC-7 | 每次打开访问次数 +1，排序更新 | ✅ | TC-W-11 |
| AC-8 | 主题切换即时生效且刷新后保持 | ✅ | useTheme + localStorage |
| AC-9 | 表单校验（必填、URL 格式），错误提示 | ✅ | 前后端双重校验 |
| AC-10 | 全站响应式，手机/桌面可用 | ✅ | Tailwind 响应式网格 |

## 四、源码结构

```
daohang/
├── server/                      # 后端（Node + Express + SQLite）
│   ├── src/
│   │   ├── index.js             # 启动入口（端口 3001）
│   │   ├── app.js               # Express 应用（统一 404 / 错误处理）
│   │   ├── config.js            # JWT_SECRET / TOKEN_TTL / REFRESH_SECRET / REFRESH_TTL 配置
│   │   ├── db.js                # SQLite 初始化 + 种子导入
│   │   ├── schema.sql           # ★ 数据库脚本（表结构 DDL + 索引 + 触发器）
│   │   ├── seed.sql             # ★ 数据库脚本（预置 5 分类 / 9 网站）
│   │   ├── middleware/auth.js   # JWT 认证中间件
│   │   ├── routes/
│   │   │   ├── auth.js          # setup / status / login / logout / me
│   │   │   ├── websites.js      # 网站 CRUD + visit 计数
│   │   │   └── categories.js    # 分类 CRUD
│   │   └── utils/               # 错误码 / 校验器 / favicon
│   ├── test/api.test.js         # ★ 自动化测试（29 条，node:test + supertest）
│   └── .env.example             # 环境变量示例
└── client/                      # 前端（React + TS + Tailwind + Vite）
    └── src/
        ├── api/                 # axios 封装 + 类型化接口（对齐契约）
        ├── types/               # 数据模型类型
        ├── store/               # 主题 / Toast
        ├── hooks/               # useDebounce
        ├── components/          # Modal / ToastHost / Favicon / WebsiteCard
        └── pages/               # Home / Setup / Login / admin/*
```

## 五、数据库脚本

- **建表脚本**：`server/src/schema.sql`（admins / categories / websites 三表 + 2 索引 + updated_at 触发器）
- **种子脚本**：`server/src/seed.sql`（首次启动自动导入，幂等）
- 数据库文件：`server/data/daohang.db`（运行时自动生成，已加入 .gitignore）

## 六、测试报告摘要

```
node --test test/api.test.js
tests 29 · pass 29 · fail 0
A 认证模块 10/10 ✅  B 网站模块 11/11 ✅  C 分类模块 4/4 ✅  D 安全与性能 4/4 ✅
```
覆盖：初始化流程、登录防枚举、越权防护、SQL 注入、URL 唯一性、分类联动、1000 条数据性能（接口 <500ms）。

## 七、部署说明

### 本地开发
```bash
# 后端
cd server && npm install && npm run dev      # → http://localhost:3001
# 前端（另一终端）
cd client && npm install && npm run dev      # → http://localhost:5173
```

### 生产部署（3 项必做）
1. **设置 `JWT_SECRET`** 环境变量（长随机串），否则使用开发默认密钥；
2. **CORS 白名单**：`app.use(cors({ origin: '你的前端域名' }))`；
3. **静态托管**：`client/dist/` 由 Nginx 托管，`/api` 反向代理至 3001 端口。

## 八、已知限制（后续版本可选优化）

- favicon 默认走 Google s2 服务，部分网络不可达时前端回退首字母占位块（可配置 provider）
- 无状态 JWT 登出不即时吊销（单管理员场景可接受）
- 分类网站数使用子查询计数（数据量小无影响）
