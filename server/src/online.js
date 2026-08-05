// ===== 在线用户追踪（服务端内存，单实例前提；重启即清空） =====
// 判定规则：最近活跃时间在窗口内（默认 10 分钟，env ONLINE_WINDOW_MINUTES 可配）即视为在线
const ONLINE_WINDOW_MS = Number(process.env.ONLINE_WINDOW_MINUTES || 10) * 60 * 1000;
const TOUCH_THROTTLE_MS = 60 * 1000; // 每用户最多 60s 写一次，避免请求放大

const online = new Map(); // userId → { username, lastActiveAt }

/** 上报活跃（认证请求时调用；节流写入） */
export function touchOnline(user) {
  const now = Date.now();
  const cur = online.get(user.id);
  if (!cur || now - cur.lastActiveAt > TOUCH_THROTTLE_MS) {
    online.set(user.id, { username: user.username, lastActiveAt: now });
  }
}

/** 在线用户列表（窗口内活跃；按最近活跃排序） */
export function listOnline() {
  const now = Date.now();
  const rows = [];
  for (const [id, rec] of online) {
    if (now - rec.lastActiveAt <= ONLINE_WINDOW_MS) {
      rows.push({
        userId: id,
        username: rec.username,
        lastActiveAt: new Date(rec.lastActiveAt).toISOString(),
        activeSeconds: Math.round((now - rec.lastActiveAt) / 1000),
      });
    }
  }
  rows.sort((a, b) => a.activeSeconds - b.activeSeconds);
  return rows;
}

/** 移除在线记录（踢下线 / 删除用户时调用） */
export function removeOnline(userId) {
  online.delete(userId);
}
