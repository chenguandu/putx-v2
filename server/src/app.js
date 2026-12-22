import express from 'express';
import cors from 'cors';
import { db } from './db.js';
import authRouter from './routes/auth.js';
import usersRouter from './routes/users.js';
import websitesRouter from './routes/websites.js';
import categoriesRouter from './routes/categories.js';
import { ApiError } from './utils/errors.js';

export const app = express();

// 允许跨域读取自定义响应头（公开接口携带无效 token 时返回 X-Auth-Status: invalid）
app.use(cors({ exposedHeaders: ['X-Auth-Status'] }));
app.use(express.json());

// 健康检查
app.get('/api/health', (_req, res) => {
  res.json({ code: 0, message: 'ok', data: { status: 'up' } });
});

// 业务路由
app.use('/api/auth', authRouter);
app.use('/api/users', usersRouter);
app.use('/api/websites', websitesRouter);
app.use('/api/categories', categoriesRouter);

// 统一 404
app.use('/api', (_req, res) => {
  res.status(404).json({ code: 40400, message: '接口不存在', data: null });
});

// 统一错误处理：ApiError → 契约错误码；其余 → 500（不泄露内部信息）
app.use((err, _req, res, _next) => {
  if (err instanceof ApiError) {
    return res
      .status(err.status)
      .json({ code: err.code, message: err.message, data: err.data ?? null });
  }
  console.error('[server error]', err);
  res.status(500).json({ code: 50000, message: '服务器内部错误', data: null });
});

export { db };
