// 应用配置（代码审查员建议 #1：密钥必须来自环境变量）
export const JWT_SECRET =
  process.env.JWT_SECRET || 'dev-secret-do-not-use-in-production';
export const TOKEN_TTL = process.env.TOKEN_TTL || '24h';

// ===== Refresh Token（无状态自动续期：每次刷新重新签发，有效期 7 天，不入库） =====
// 独立密钥：与 access token 隔离，中间件用 JWT_SECRET 验签会自动拒绝 refresh token
export const REFRESH_SECRET = process.env.REFRESH_SECRET || `${JWT_SECRET}:refresh`;
export const REFRESH_TTL = process.env.REFRESH_TTL || '7d';

// 登录锁定策略（指数级，服务端内存方案）
export const LOCK_START_AT = 5; // 第 5 次失败开始锁定
export const LOCK_BASE_MINUTES = Number(process.env.LOCK_BASE_MINUTES || 10); // 第 5 次：10 分钟
export const LOCK_DAILY_MINUTES = Number(process.env.LOCK_DAILY_MINUTES || 1440); // 超过 10 次：1 天

if (!process.env.JWT_SECRET) {
  console.warn('⚠️ [config] 未设置 JWT_SECRET 环境变量，使用开发默认密钥（生产环境必须配置）');
}
