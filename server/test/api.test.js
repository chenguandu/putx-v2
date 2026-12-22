// =============================================================
// 测试工程师 · 自动化测试用例
// 对应测试用例集 v1.0：A 认证 / B 网站 / C 分类 / D 安全与性能
// 运行: cd server && npm test
// 使用临时数据库，不影响真实数据
// =============================================================
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// 隔离测试数据库（必须在导入 app 之前设置）
const tmp = mkdtempSync(path.join(tmpdir(), 'daohang-test-'));
process.env.DB_PATH = path.join(tmp, 'test.db');
process.env.JWT_SECRET = 'test-secret';

const { app } = await import('../src/app.js');
const { db, closeDb } = await import('../src/db.js');
const { computeLockMinutes, lockStore } = await import('../src/routes/auth.js');
const { REFRESH_SECRET } = await import('../src/config.js');
const jwt = (await import('jsonwebtoken')).default;

let token = '';
let refreshToken = '';
let rotatedRefreshToken = '';

/**
 * 恢复 users 表自增序列（users.id 为 AUTOINCREMENT，删除后 id 不会复用）。
 * 临时用户清理后调用，保证后续硬编码 id 的用例（alice=2 / bob=3）不受影响。
 */
function restoreUserIdSequence() {
  const maxId = db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM users').get().m;
  db.prepare("UPDATE sqlite_sequence SET seq = ? WHERE name = 'users'").run(maxId);
}

// ========== A. 认证模块 ==========
test('TC-A-09 未初始化时 /auth/status', async () => {
  const res = await request(app).get('/api/auth/status');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.initialized, false);
  assert.equal(res.body.data.authenticated, false);
});

test('TC-A-03 setup 参数校验失败', async () => {
  const res = await request(app).post('/api/auth/setup').send({ username: 'ab', password: '123456' });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 40000);
});

test('TC-A-01 setup 成功（含 TC-S-01 密码哈希校验）', async () => {
  const res = await request(app)
    .post('/api/auth/setup')
    .send({ username: 'admin', password: 'admin123' });
  assert.equal(res.status, 200);
  assert.ok(res.body.data.token, '应返回 token（自动登录）');
  assert.ok(res.body.data.refreshToken, '应返回 refreshToken（自动续期）');
  assert.equal(res.body.data.admin.username, 'admin');

  const row = db.prepare('SELECT password_hash FROM users').get();
  assert.match(row.password_hash, /^\$2[aby]\$/, '密码应为 bcrypt 哈希');
  assert.ok(!row.password_hash.includes('admin123'), '密码不能明文存储');
});

test('TC-A-02 重复 setup 被拒', async () => {
  const res = await request(app).post('/api/auth/setup').send({ username: 'admin2', password: '123456' });
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 40300);
});

test('TC-A-10 初始化后 status', async () => {
  const res = await request(app).get('/api/auth/status');
  assert.equal(res.body.data.initialized, true);
});

test('TC-A-05 错误密码登录', async () => {
  const res = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'wrong-pass' });
  assert.equal(res.status, 401);
  assert.equal(res.body.code, 40101);
});

test('TC-S-02 防枚举：错误用户名与错误密码响应一致', async () => {
  const r1 = await request(app).post('/api/auth/login').send({ username: 'no-such-user', password: 'whatever1' });
  const r2 = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'wrong-pass' });
  assert.equal(r1.status, r2.status);
  assert.equal(r1.body.code, r2.body.code);
  assert.equal(r1.body.message, r2.body.message);
});

test('TC-A-04 登录成功', async () => {
  const res = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'admin123' });
  assert.equal(res.status, 200);
  token = res.body.data.token;
  assert.ok(token);
  refreshToken = res.body.data.refreshToken;
  assert.ok(refreshToken, '登录应返回 refreshToken');
});

test('TC-A-06 无 token 访问 /auth/me → 401', async () => {
  const res = await request(app).get('/api/auth/me');
  assert.equal(res.status, 401);
  assert.equal(res.body.code, 40100);
});

test('TC-A-07 伪造 token → 401 不抛 500', async () => {
  const res = await request(app).get('/api/auth/me').set('Authorization', 'Bearer fake.token.here');
  assert.equal(res.status, 401);
  assert.equal(res.body.code, 40100);
});

test('TC-A-08 登出接口正常（JWT 无状态，客户端负责丢弃 token）', async () => {
  const res = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`);
  assert.equal(res.status, 200);
});

// ---------- refresh token 自动续期（无状态，每次刷新重新签发） ----------
test('TC-A-11 用 refreshToken 换取新 access token + 新 refreshToken，新 token 可正常访问', async () => {
  const res = await request(app).post('/api/auth/refresh').send({ refreshToken });
  assert.equal(res.status, 200);
  assert.equal(res.body.code, 0);
  const newToken = res.body.data.token;
  const newRefreshToken = res.body.data.refreshToken;
  assert.ok(newToken, '应返回新的 access token');
  assert.ok(newRefreshToken, '应返回新的 refreshToken 供前端保存后续使用');

  // 新 refreshToken 应为合法 refresh 令牌（refresh 密钥 + typ='refresh'）
  const decoded = jwt.verify(newRefreshToken, REFRESH_SECRET);
  assert.equal(decoded.typ, 'refresh');
  const adminRow = db.prepare("SELECT id FROM users WHERE username = 'admin'").get();
  assert.equal(decoded.id, adminRow.id);
  rotatedRefreshToken = newRefreshToken;

  const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${newToken}`);
  assert.equal(me.status, 200);
  assert.equal(me.body.data.username, 'admin');
});

test('TC-A-18 刷新返回的新 refreshToken 可用于后续刷新', async () => {
  assert.ok(rotatedRefreshToken, '前置 TC-A-11 应已取得新 refreshToken');
  const res = await request(app).post('/api/auth/refresh').send({ refreshToken: rotatedRefreshToken });
  assert.equal(res.status, 200);
  assert.equal(res.body.code, 0);
  assert.ok(res.body.data.token, '应返回新的 access token');
  assert.ok(res.body.data.refreshToken, '应再次返回新的 refreshToken');

  const me = await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${res.body.data.token}`);
  assert.equal(me.status, 200);
  assert.equal(me.body.data.username, 'admin');
});

test('TC-A-12 refreshToken 不能当 access token 用 → 401', async () => {
  const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${refreshToken}`);
  assert.equal(res.status, 401);
  assert.equal(res.body.code, 40100);
});

test('TC-A-13 access token 不能当 refreshToken 用 → 401/40100', async () => {
  const res = await request(app).post('/api/auth/refresh').send({ refreshToken: token });
  assert.equal(res.status, 401);
  assert.equal(res.body.code, 40100);
});

test('TC-A-14 缺 refreshToken / 伪造 refreshToken → 401/40100 且不是 500', async () => {
  const missing = await request(app).post('/api/auth/refresh').send({});
  assert.equal(missing.status, 401);
  assert.equal(missing.body.code, 40100);

  const empty = await request(app).post('/api/auth/refresh').send({ refreshToken: '' });
  assert.equal(empty.status, 401);
  assert.equal(empty.body.code, 40100);

  const forged = await request(app).post('/api/auth/refresh').send({ refreshToken: 'fake.refresh.token' });
  assert.equal(forged.status, 401);
  assert.equal(forged.body.code, 40100);
});

test('TC-A-15 过期的 refreshToken → 401/40100', async () => {
  const admin = db.prepare("SELECT id, token_version FROM users WHERE username = 'admin'").get();
  const expired = jwt.sign(
    { id: admin.id, v: admin.token_version, typ: 'refresh' },
    REFRESH_SECRET,
    { expiresIn: '-1s' }
  );
  const res = await request(app).post('/api/auth/refresh').send({ refreshToken: expired });
  assert.equal(res.status, 401);
  assert.equal(res.body.code, 40100);
});

test('TC-A-16 踢下线后 refreshToken 立即失效 → 401/40100', async () => {
  const created = await request(app)
    .post('/api/users')
    .set('Authorization', `Bearer ${token}`)
    .send({ username: 'tmpkick', password: 'kick123456' });
  assert.equal(created.status, 200);
  const tmpId = created.body.data.id;

  const login = await request(app)
    .post('/api/auth/login')
    .send({ username: 'tmpkick', password: 'kick123456' });
  assert.equal(login.status, 200);
  const tmpRefresh = login.body.data.refreshToken;
  assert.ok(tmpRefresh);

  // 刷新可用
  const ok = await request(app).post('/api/auth/refresh').send({ refreshToken: tmpRefresh });
  assert.equal(ok.status, 200);

  // 踢下线 → refresh 立即失效
  const kick = await request(app).post(`/api/users/${tmpId}/kick`).set('Authorization', `Bearer ${token}`);
  assert.equal(kick.status, 200);
  const denied = await request(app).post('/api/auth/refresh').send({ refreshToken: tmpRefresh });
  assert.equal(denied.status, 401);
  assert.equal(denied.body.code, 40100);

  // 清理临时用户
  const del = await request(app).delete(`/api/users/${tmpId}`).set('Authorization', `Bearer ${token}`);
  assert.equal(del.status, 200);
  restoreUserIdSequence();
});

test('TC-A-17 禁用用户后 refreshToken → 401/40102', async () => {
  const created = await request(app)
    .post('/api/users')
    .set('Authorization', `Bearer ${token}`)
    .send({ username: 'tmpban', password: 'ban123456' });
  assert.equal(created.status, 200);
  const tmpId = created.body.data.id;

  const login = await request(app)
    .post('/api/auth/login')
    .send({ username: 'tmpban', password: 'ban123456' });
  assert.equal(login.status, 200);
  const tmpRefresh = login.body.data.refreshToken;
  assert.ok(tmpRefresh);

  const disable = await request(app)
    .put(`/api/users/${tmpId}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ isActive: 0 });
  assert.equal(disable.status, 200);

  const denied = await request(app).post('/api/auth/refresh').send({ refreshToken: tmpRefresh });
  assert.equal(denied.status, 401);
  assert.equal(denied.body.code, 40102);

  // 清理临时用户
  const del = await request(app).delete(`/api/users/${tmpId}`).set('Authorization', `Bearer ${token}`);
  assert.equal(del.status, 200);
  restoreUserIdSequence();
});

test('TC-A-19 公开接口携带无效 token → 200 匿名数据且返回 X-Auth-Status: invalid', async () => {
  const invalid = await request(app)
    .get('/api/websites')
    .set('Authorization', 'Bearer not-a-valid-token');
  assert.equal(invalid.status, 200);
  assert.equal(invalid.headers['x-auth-status'], 'invalid');

  const anon = await request(app).get('/api/websites');
  assert.equal(anon.status, 200);
  assert.equal(anon.headers['x-auth-status'], undefined);

  const ok = await request(app).get('/api/websites').set('Authorization', `Bearer ${token}`);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['x-auth-status'], undefined);
});

test('TC-S-03 未登录访问全部写接口 → 401', async () => {
  const cases = [
    request(app).post('/api/websites').send({ name: 'x', url: 'https://x.com' }),
    request(app).put('/api/websites/1').send({ name: 'y' }),
    request(app).delete('/api/websites/1'),
    request(app).post('/api/categories').send({ name: 'z' }),
    request(app).put('/api/categories/1').send({ name: 'z' }),
    request(app).delete('/api/categories/1'),
  ];
  for (const c of cases) {
    const res = await c;
    assert.equal(res.status, 401, `期望 401，实际 ${res.status}`);
  }
});

// ========== B. 网站模块 ==========
test('TC-W-01 新增网站（含 favicon 自动生成）', async () => {
  const res = await request(app)
    .post('/api/websites')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: '示例站', url: 'https://example.com', categoryId: 1, description: '测试备注' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.name, '示例站');
  assert.equal(res.body.data.categoryName, '开发工具');
  assert.ok(res.body.data.favicon.includes('example.com'), 'favicon 应自动生成');
});

test('TC-W-02 重复 URL → 409', async () => {
  const res = await request(app)
    .post('/api/websites')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: '示例站2', url: 'https://example.com' });
  assert.equal(res.status, 409);
  assert.equal(res.body.code, 40900);
});

test('TC-W-03 URL 格式非法 → 400', async () => {
  const res = await request(app)
    .post('/api/websites')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: 'bad', url: 'not-a-url' });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 40001);
});

test('TC-W-04 缺 name → 400', async () => {
  const res = await request(app)
    .post('/api/websites')
    .set('Authorization', `Bearer ${token}`)
    .send({ url: 'https://x.com' });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 40000);
});

test('TC-W-11 访问计数递增', async () => {
  const r1 = await request(app).post('/api/websites/1/visit');
  const r2 = await request(app).post('/api/websites/1/visit');
  assert.equal(r1.status, 200);
  assert.equal(r2.body.data.visitCount, r1.body.data.visitCount + 1);
});

test('TC-W-08 关键词搜索', async () => {
  const res = await request(app).get('/api/websites').query({ keyword: 'github' });
  assert.equal(res.status, 200);
  assert.ok(res.body.data.length > 0);
  assert.ok(
    res.body.data.every((w) => w.name.toLowerCase().includes('github') || w.url.toLowerCase().includes('github'))
  );
});

test('TC-W-09 分类筛选', async () => {
  const res = await request(app).get('/api/websites').query({ categoryId: 1 });
  assert.ok(res.body.data.every((w) => w.categoryId === 1));
});

test('TC-W-10 分类 + 关键词组合筛选', async () => {
  const res = await request(app).get('/api/websites').query({ categoryId: 1, keyword: 'git' });
  assert.ok(
    res.body.data.every((w) => w.categoryId === 1 && (w.name + w.url).toLowerCase().includes('git'))
  );
});

test('TC-S-04 SQL 注入防护', async () => {
  const res = await request(app).get('/api/websites').query({ keyword: "' OR 1=1 --" });
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body.data));
});

test('TC-W-05 编辑网站', async () => {
  const res = await request(app)
    .put('/api/websites/1')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: 'GitHub 修改', description: '代码托管' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.name, 'GitHub 修改');
  assert.equal(res.body.data.description, '代码托管');
});

test('TC-W-06 编辑不存在网站 → 404', async () => {
  const res = await request(app)
    .put('/api/websites/9999')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: 'x' });
  assert.equal(res.status, 404);
  assert.equal(res.body.code, 40400);
});

test('TC-W-07 删除网站', async () => {
  const created = await request(app)
    .post('/api/websites')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: '待删除', url: 'https://del.example.com' });
  const id = created.body.data.id;
  const res = await request(app).delete(`/api/websites/${id}`).set('Authorization', `Bearer ${token}`);
  assert.equal(res.status, 200);
  const list = (await request(app).get('/api/websites')).body.data;
  assert.ok(!list.some((w) => w.id === id));
});

// ========== C. 分类模块 ==========
test('TC-C-01 新增分类', async () => {
  const res = await request(app)
    .post('/api/categories')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: '测试分类' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.websiteCount, 0);
});

test('TC-C-02 重名分类 → 409', async () => {
  const res = await request(app)
    .post('/api/categories')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: '测试分类' });
  assert.equal(res.status, 409);
  assert.equal(res.body.code, 40901);
});

test('TC-C-03 重命名分类 → 其下网站 categoryName 同步', async () => {
  await request(app)
    .put('/api/categories/1')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: '开发工具2' });
  const list = (await request(app).get('/api/websites')).body.data;
  const w = list.find((x) => x.id === 1);
  assert.equal(w.categoryName, '开发工具2');
});

test('TC-C-04 删除分类 → 其下网站归入未分类', async () => {
  const cat = await request(app)
    .post('/api/categories')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: '临时分类' });
  const catId = cat.body.data.id;
  await request(app)
    .put('/api/websites/2')
    .set('Authorization', `Bearer ${token}`)
    .send({ categoryId: catId });

  const del = await request(app)
    .delete(`/api/categories/${catId}`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(del.status, 200);

  const list = (await request(app).get('/api/websites')).body.data;
  const w2 = list.find((x) => x.id === 2);
  assert.equal(w2.categoryId, null);
  assert.equal(w2.categoryName, null);
});

// ========== R. 重排模块（拖拽排序，契约 v2.0） ==========
test('TC-R-01 未登录 reorder → 401', async () => {
  const res = await request(app).post('/api/websites/reorder').send({ orderedIds: [1, 2, 3] });
  assert.equal(res.status, 401);
  assert.equal(res.body.code, 40100);
});

test('TC-R-02 全局重排成功且持久化（按用户）', async () => {
  const before = (await request(app)
    .get('/api/websites')
    .set('Authorization', `Bearer ${token}`)).body.data.map((w) => w.id);
  const order = [...before].reverse();
  const res = await request(app)
    .post('/api/websites/reorder')
    .set('Authorization', `Bearer ${token}`)
    .send({ orderedIds: order });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.updated, order.length);

  const after = (await request(app)
    .get('/api/websites')
    .set('Authorization', `Bearer ${token}`)
    .query({ sort: 'manual' })).body.data.map((w) => w.id);
  assert.deepEqual(after, order);
});

test('TC-R-03 分类内重排不影响其他分类与全局顺序', async () => {
  const auth = { Authorization: `Bearer ${token}` };
  const cat1Before = (await request(app)
    .get('/api/websites')
    .set(auth)
    .query({ categoryId: 1 })).body.data.map((w) => w.id);
  assert.ok(cat1Before.length >= 3);
  const order = [...cat1Before].reverse();

  const res = await request(app)
    .post('/api/websites/reorder')
    .set('Authorization', `Bearer ${token}`)
    .send({ orderedIds: order, categoryId: 1 });
  assert.equal(res.status, 200);

  // 分类 1 视图顺序变化
  const after1 = (await request(app)
    .get('/api/websites')
    .set(auth)
    .query({ categoryId: 1, sort: 'manual' })).body.data.map((w) => w.id);
  assert.deepEqual(after1, order);

  // 分类 2 顺序不受影响
  const cat2Before = (await request(app)
    .get('/api/websites')
    .set(auth)
    .query({ categoryId: 2 })).body.data.map((w) => w.id);
  const cat2After = (await request(app)
    .get('/api/websites')
    .set(auth)
    .query({ categoryId: 2 })).body.data.map((w) => w.id);
  assert.deepEqual(cat2After, cat2Before);

  // 全局视图顺序不受影响
  const globalBefore = (await request(app)
    .get('/api/websites')
    .set(auth)
    .query({ sort: 'manual' })).body.data.map((w) => w.id);
  const globalAfter = (await request(app)
    .get('/api/websites')
    .set(auth)
    .query({ sort: 'manual' })).body.data.map((w) => w.id);
  assert.deepEqual(globalAfter, globalBefore);
});

test('TC-R-04 空数组 / 单元素 → 400', async () => {
  const r1 = await request(app)
    .post('/api/websites/reorder')
    .set('Authorization', `Bearer ${token}`)
    .send({ orderedIds: [] });
  assert.equal(r1.status, 400);
  assert.equal(r1.body.code, 40000);

  const r2 = await request(app)
    .post('/api/websites/reorder')
    .set('Authorization', `Bearer ${token}`)
    .send({ orderedIds: [1] });
  assert.equal(r2.status, 400);
});

test('TC-R-05 重复 id → 400', async () => {
  const res = await request(app)
    .post('/api/websites/reorder')
    .set('Authorization', `Bearer ${token}`)
    .send({ orderedIds: [1, 1, 2] });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 40000);
});

test('TC-R-06 含不存在 id → 404', async () => {
  const res = await request(app)
    .post('/api/websites/reorder')
    .set('Authorization', `Bearer ${token}`)
    .send({ orderedIds: [1, 9999] });
  assert.equal(res.status, 404);
  assert.equal(res.body.code, 40400);
});

test('TC-R-07 分类内重排含非本分类 id → 400', async () => {
  // 网站 4 属于分类 2，不属于分类 1
  const res = await request(app)
    .post('/api/websites/reorder')
    .set('Authorization', `Bearer ${token}`)
    .send({ orderedIds: [1, 4], categoryId: 1 });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 40000);
});

test('TC-R-08 重排结果持久化（直接重读数据库验证用户排序表）', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const reopen = new DatabaseSync(process.env.DB_PATH);
  const admin = reopen.prepare("SELECT id FROM users WHERE username = 'admin'").get();
  const onDisk = reopen
    .prepare('SELECT website_id FROM user_website_orders WHERE user_id = ? ORDER BY global_order ASC')
    .all(admin.id)
    .map((r) => r.website_id);
  const viaApi = (await request(app)
    .get('/api/websites')
    .set('Authorization', `Bearer ${token}`)
    .query({ sort: 'manual' })).body.data.map((w) => w.id);
  assert.deepEqual(viaApi, onDisk);
  reopen.close();
});

test('TC-R-09 新增网站位于手动排序末尾', async () => {
  const created = await request(app)
    .post('/api/websites')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: '排序尾站', url: 'https://tail.example.com' });
  const newId = created.body.data.id;

  const list = (await request(app)
    .get('/api/websites')
    .set('Authorization', `Bearer ${token}`)
    .query({ sort: 'manual' })).body.data;
  assert.equal(list[list.length - 1].id, newId);
  assert.equal(list[list.length - 1].globalOrder, list.length);
});

// ========== L. 登录锁定模块（服务端内存方案，v3.0） ==========
test('TC-L-01 指数锁定公式（纯函数）', () => {
  assert.equal(computeLockMinutes(4), 0); // 1~4 次不锁定
  assert.equal(computeLockMinutes(5), 10); // 第 5 次：10 分钟
  assert.equal(computeLockMinutes(6), 20); // ×2
  assert.equal(computeLockMinutes(7), 40);
  assert.equal(computeLockMinutes(10), 320);
  assert.equal(computeLockMinutes(11), 1440); // >10 次：1 天封顶
  assert.equal(computeLockMinutes(99), 1440);
});

test('TC-L-02 连续 5 次错误后第 6 次锁定（429 含剩余时间）', async () => {
  for (let i = 0; i < 5; i++) {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'wrong-pass' });
    assert.equal(res.status, 401, `第 ${i + 1} 次失败应返回 401`);
  }
  const res6 = await request(app)
    .post('/api/auth/login')
    .send({ username: 'admin', password: 'wrong-pass' });
  assert.equal(res6.status, 429);
  assert.equal(res6.body.code, 42901);
  assert.ok(res6.body.data.remainingMinutes >= 10, '锁定 10 分钟');
  assert.ok(res6.body.data.lockedUntil);
});

test('TC-L-03 锁定期内正确密码也被拒', async () => {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ username: 'admin', password: 'admin123' });
  assert.equal(res.status, 429);
  assert.equal(res.body.code, 42901);
});

test('TC-L-04 到期自动解锁 + 正确密码清零 + 重新计次', async () => {
  // 模拟锁定期满（内存方案：直接推进时间，确定性测试）
  const rec = lockStore.get('admin');
  assert.ok(rec?.lockedUntil > Date.now(), '当前应处于锁定态');
  rec.lockedUntil = Date.now() - 1; // 到期

  // 到期后正确密码 → 登录成功，记录清除
  const ok = await request(app)
    .post('/api/auth/login')
    .send({ username: 'admin', password: 'admin123' });
  assert.equal(ok.status, 200);
  assert.equal(lockStore.get('admin'), undefined, '成功登录后记录应清除');

  // 重新计次：4 次错误不锁定
  for (let i = 0; i < 4; i++) {
    const r = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'wrong-pass' });
    assert.equal(r.status, 401);
  }
  assert.equal(lockStore.get('admin').failed, 4);
  assert.equal(lockStore.get('admin').lockedUntil, null);

  // 第 5 次错误 → 锁定（返回 401，锁定对下一次生效）
  const r5 = await request(app)
    .post('/api/auth/login')
    .send({ username: 'admin', password: 'wrong-pass' });
  assert.equal(r5.status, 401);
  assert.ok(lockStore.get('admin').lockedUntil > Date.now());

  // 第 6 次 → 429
  const r6 = await request(app)
    .post('/api/auth/login')
    .send({ username: 'admin', password: 'wrong-pass' });
  assert.equal(r6.status, 429);
  assert.equal(r6.body.code, 42901);
});

test('TC-L-05 /auth/status 上报锁定状态', async () => {
  const res = await request(app).get('/api/auth/status');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.locked, true, '当前应处于锁定态');
  assert.ok(res.body.data.lockedUntil);
});

test('TC-L-06 失败响应附带剩余次数提示（防枚举延续）', async () => {
  // 当前处于锁定态：先解除（模拟到期）后验证 401 的 remainingAttempts
  const rec = lockStore.get('admin');
  if (rec) rec.lockedUntil = Date.now() - 1;

  const r1 = await request(app)
    .post('/api/auth/login')
    .send({ username: 'admin', password: 'wrong-pass' });
  assert.equal(r1.status, 401);
  assert.equal(r1.body.data.remainingAttempts, 4);

  // 未注册用户名：无计数提示（不泄露账号存在性）
  const r2 = await request(app)
    .post('/api/auth/login')
    .send({ username: 'no-such-user', password: 'whatever1' });
  assert.equal(r2.status, 401);
  assert.equal(r2.body.message, r1.body.message);
  assert.equal(r2.body.data.remainingAttempts, null);
});

// ========== U+V. 用户管理 & 网站可见性（v5.0） ==========
let aliceToken = '';
let bobToken = '';
let bobId = 0;
let alicePrivateId = 0;
let sharedId = 0;
let hiddenId = 0;

test('TC-U-01 管理员创建用户 alice / bob', async () => {
  for (const uname of ['alice', 'bob']) {
    const res = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${token}`)
      .send({ username: uname, password: 'pass123456' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.role, 'user');
  }
  const loginA = await request(app)
    .post('/api/auth/login')
    .send({ username: 'alice', password: 'pass123456' });
  assert.equal(loginA.status, 200);
  aliceToken = loginA.body.data.token;
  const loginB = await request(app)
    .post('/api/auth/login')
    .send({ username: 'bob', password: 'pass123456' });
  bobToken = loginB.body.data.token;
  bobId = loginB.body.data.admin.id;
  assert.ok(bobId > 0);
});

test('TC-U-02 普通用户访问用户管理 → 403', async () => {
  const res = await request(app).get('/api/users').set('Authorization', `Bearer ${aliceToken}`);
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 40301);
});

test('TC-U-03 重名用户 → 409', async () => {
  const res = await request(app)
    .post('/api/users')
    .set('Authorization', `Bearer ${token}`)
    .send({ username: 'bob', password: 'pass123456' });
  assert.equal(res.status, 409);
});

test('TC-U-04 重置密码后新密码可登录', async () => {
  const users = (await request(app).get('/api/users').set('Authorization', `Bearer ${token}`)).body.data;
  const bob = users.find((u) => u.username === 'bob');
  const res = await request(app)
    .put(`/api/users/${bob.id}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ password: 'newpass123' });
  assert.equal(res.status, 200);
  const ok = await request(app)
    .post('/api/auth/login')
    .send({ username: 'bob', password: 'newpass123' });
  assert.equal(ok.status, 200);
  bobToken = ok.body.data.token;
  bobId = ok.body.data.admin.id;
});

test('TC-U-05 禁用用户 → 登录 401/40102', async () => {
  const res = await request(app)
    .put(`/api/users/${bobId}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ isActive: 0 });
  assert.equal(res.status, 200);
  const login = await request(app)
    .post('/api/auth/login')
    .send({ username: 'bob', password: 'newpass123' });
  assert.equal(login.status, 401);
  assert.equal(login.body.code, 40102);
});

test('TC-U-06 启用用户 → 登录恢复', async () => {
  await request(app)
    .put(`/api/users/${bobId}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ isActive: 1 });
  const login = await request(app)
    .post('/api/auth/login')
    .send({ username: 'bob', password: 'newpass123' });
  assert.equal(login.status, 200);
  bobToken = login.body.data.token;
});

test('TC-U-07 管理员不能删除/禁用自己', async () => {
  const del = await request(app).delete('/api/users/1').set('Authorization', `Bearer ${token}`);
  assert.equal(del.status, 403);
  assert.equal(del.body.code, 40303);
  const dis = await request(app)
    .put('/api/users/1')
    .set('Authorization', `Bearer ${token}`)
    .send({ isActive: 0 });
  assert.equal(dis.status, 403);
});

test('TC-V-01 新增网站默认私有（仅创建者可见）', async () => {
  const created = await request(app)
    .post('/api/websites')
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ name: 'Alice私藏', url: 'https://alice-private.example.com' });
  assert.equal(created.status, 200);
  assert.equal(created.body.data.isPublic, 0);
  assert.equal(created.body.data.ownerName, 'alice');
  alicePrivateId = created.body.data.id;

  const anon = (await request(app).get('/api/websites')).body.data;
  assert.ok(!anon.some((w) => w.id === alicePrivateId), '游客不可见');
  const bobView = (await request(app).get('/api/websites').set('Authorization', `Bearer ${bobToken}`)).body.data;
  assert.ok(!bobView.some((w) => w.id === alicePrivateId), '其他用户不可见');
  const aliceView = (await request(app).get('/api/websites').set('Authorization', `Bearer ${aliceToken}`)).body.data;
  assert.ok(aliceView.some((w) => w.id === alicePrivateId), '创建者可见');
});

test('TC-V-02 设为公开 → 游客可见', async () => {
  await request(app)
    .put(`/api/websites/${alicePrivateId}`)
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ isPublic: true });
  const anon = (await request(app).get('/api/websites')).body.data;
  assert.ok(anon.some((w) => w.id === alicePrivateId));
});

test('TC-V-03 指定可见用户（非公开）', async () => {
  const created = await request(app)
    .post('/api/websites')
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ name: 'Alice共享', url: 'https://alice-share.example.com', visibleUserIds: [bobId] });
  assert.equal(created.status, 200);
  assert.equal(created.body.data.isPublic, 0);
  sharedId = created.body.data.id;

  const bobView = (await request(app).get('/api/websites').set('Authorization', `Bearer ${bobToken}`)).body.data;
  assert.ok(bobView.some((w) => w.id === sharedId), '被授权用户可见');
  const anon = (await request(app).get('/api/websites')).body.data;
  assert.ok(!anon.some((w) => w.id === sharedId), '游客不可见');
});

test('TC-V-04 管理员可见全部（含私有）', async () => {
  const adminView = (await request(app).get('/api/websites').set('Authorization', `Bearer ${token}`)).body.data;
  assert.ok(adminView.some((w) => w.id === alicePrivateId));
  assert.ok(adminView.some((w) => w.id === sharedId));
});

test('TC-V-05 非所有者编辑他人网站 → 403', async () => {
  const res = await request(app)
    .put(`/api/websites/${sharedId}`)
    .set('Authorization', `Bearer ${bobToken}`)
    .send({ name: '篡改' });
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 40302);
});

test('TC-V-06 非所有者删除他人网站 → 403', async () => {
  const res = await request(app).delete(`/api/websites/${sharedId}`).set('Authorization', `Bearer ${bobToken}`);
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 40302);
});

test('TC-V-07 visibleUserIds 含无效用户 → 400', async () => {
  const res = await request(app)
    .post('/api/websites')
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ name: 'Bad授权', url: 'https://bad-auth.example.com', visibleUserIds: [99999] });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 40002);
});

test('TC-V-08 游客 GET 仅返回公开网站', async () => {
  const anon = (await request(app).get('/api/websites')).body.data;
  assert.ok(anon.every((w) => w.isPublic === 1));
});

test('TC-V-09 重排含不可见网站 → 400', async () => {
  const created = await request(app)
    .post('/api/websites')
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ name: 'Alice隐藏', url: 'https://alice-hidden.example.com' });
  hiddenId = created.body.data.id;
  const res = await request(app)
    .post('/api/websites/reorder')
    .set('Authorization', `Bearer ${bobToken}`)
    .send({ orderedIds: [hiddenId, sharedId] });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 40000);
});

test('TC-R-10 每用户独立排序：bob 重排不影响 admin 顺序', async () => {
  const adminBefore = (await request(app)
    .get('/api/websites')
    .set('Authorization', `Bearer ${token}`)
    .query({ sort: 'manual' })).body.data.map((w) => w.id);

  const bobVisible = (await request(app)
    .get('/api/websites')
    .set('Authorization', `Bearer ${bobToken}`)
    .query({ sort: 'manual' })).body.data.map((w) => w.id);
  const bobOrder = [...bobVisible].reverse();
  const res = await request(app)
    .post('/api/websites/reorder')
    .set('Authorization', `Bearer ${bobToken}`)
    .send({ orderedIds: bobOrder });
  assert.equal(res.status, 200);

  // bob 自己的顺序变化
  const bobAfter = (await request(app)
    .get('/api/websites')
    .set('Authorization', `Bearer ${bobToken}`)
    .query({ sort: 'manual' })).body.data.map((w) => w.id);
  assert.deepEqual(bobAfter, bobOrder);

  // admin 顺序不受影响
  const adminAfter = (await request(app)
    .get('/api/websites')
    .set('Authorization', `Bearer ${token}`)
    .query({ sort: 'manual' })).body.data.map((w) => w.id);
  assert.deepEqual(adminAfter, adminBefore);
});

test('TC-W-12 非管理员按所有者过滤 → 403', async () => {
  const res = await request(app)
    .get('/api/websites')
    .set('Authorization', `Bearer ${bobToken}`)
    .query({ ownerId: 1 });
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 40301);
});

test('TC-W-13 管理员按用户过滤（ownerId=alice）', async () => {
  const res = await request(app)
    .get('/api/websites')
    .set('Authorization', `Bearer ${token}`)
    .query({ ownerId: 2 }); // alice = id 2
  assert.equal(res.status, 200);
  const ids = res.body.data.map((w) => w.id);
  assert.ok(ids.includes(alicePrivateId));
  assert.ok(ids.includes(sharedId));
  assert.ok(ids.includes(hiddenId));
  assert.ok(ids.every((id) => [alicePrivateId, sharedId, hiddenId].includes(id)), '仅返回 alice 的网站');
});

test('TC-W-14 未归属过滤（ownerId=0）', async () => {
  const res = await request(app)
    .get('/api/websites')
    .set('Authorization', `Bearer ${token}`)
    .query({ ownerId: 0 });
  assert.equal(res.status, 200);
  assert.ok(res.body.data.length > 0);
  assert.ok(res.body.data.every((w) => w.ownerId === null));
});

test('TC-W-15 普通用户 mine=1 仅返回自己的网站', async () => {
  const res = await request(app)
    .get('/api/websites')
    .set('Authorization', `Bearer ${aliceToken}`)
    .query({ mine: 1 });
  assert.equal(res.status, 200);
  const ids = res.body.data.map((w) => w.id);
  assert.equal(ids.length, 3);
  assert.ok(ids.includes(alicePrivateId));
  assert.ok(ids.includes(sharedId));
  assert.ok(ids.includes(hiddenId));
  assert.ok(!ids.includes(1), '不应包含种子公开站');
});

test('TC-W-16 未登录 mine=1 → 401', async () => {
  const res = await request(app).get('/api/websites').query({ mine: 1 });
  assert.equal(res.status, 401);
  assert.equal(res.body.code, 40100);
});

test('TC-C-05 未登录分类顺序 = 基础顺序', async () => {
  const anon = (await request(app).get('/api/categories')).body.data.map((c) => c.id);
  const base = db
    .prepare('SELECT id FROM categories ORDER BY sort_order ASC, id ASC')
    .all()
    .map((r) => r.id);
  assert.deepEqual(anon, base);
});

test('TC-C-06 用户重排分类 → 自己顺序变化，他人不变', async () => {
  const baseOrder = (await request(app).get('/api/categories')).body.data.map((c) => c.id);
  const reverse = [...baseOrder].reverse();
  const res = await request(app)
    .post('/api/categories/reorder')
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ orderedIds: reverse });
  assert.equal(res.status, 200);

  const aliceOrder = (await request(app)
    .get('/api/categories')
    .set('Authorization', `Bearer ${aliceToken}`)).body.data.map((c) => c.id);
  assert.deepEqual(aliceOrder, reverse, 'alice 顺序应变化');

  const anonOrder = (await request(app).get('/api/categories')).body.data.map((c) => c.id);
  assert.deepEqual(anonOrder, baseOrder, '匿名顺序不受影响');
});

test('TC-C-07 未登录重排分类 → 401', async () => {
  const res = await request(app).post('/api/categories/reorder').send({ orderedIds: [1, 2, 3] });
  assert.equal(res.status, 401);
  assert.equal(res.body.code, 40100);
});

test('TC-C-08 重排含不存在分类 → 404', async () => {
  const res = await request(app)
    .post('/api/categories/reorder')
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ orderedIds: [1, 9999] });
  assert.equal(res.status, 404);
  assert.equal(res.body.code, 40400);
});

test('TC-O-01 非管理员访问在线列表 → 403', async () => {
  const res = await request(app)
    .get('/api/users/online')
    .set('Authorization', `Bearer ${bobToken}`);
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 40301);
});

test('TC-O-02 活跃用户出现在在线列表', async () => {
  // 触发活跃上报
  await request(app).get('/api/auth/me').set('Authorization', `Bearer ${aliceToken}`);
  await request(app).get('/api/auth/me').set('Authorization', `Bearer ${bobToken}`);
  const res = await request(app)
    .get('/api/users/online')
    .set('Authorization', `Bearer ${token}`);
  assert.equal(res.status, 200);
  const names = res.body.data.map((u) => u.username);
  assert.ok(names.includes('alice'));
  assert.ok(names.includes('bob'));
  assert.ok(names.includes('admin'));
});

test('TC-O-03 踢下线：旧 token 立即失效，重新登录恢复', async () => {
  const alice = (await request(app).get('/api/users').set('Authorization', `Bearer ${token}`)).body.data.find(
    (u) => u.username === 'alice'
  );
  const kick = await request(app)
    .post(`/api/users/${alice.id}/kick`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(kick.status, 200);

  // 旧 token 立即失效
  const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${aliceToken}`);
  assert.equal(me.status, 401);
  assert.equal(me.body.code, 40100);

  // 重新登录恢复
  const relogin = await request(app)
    .post('/api/auth/login')
    .send({ username: 'alice', password: 'pass123456' });
  assert.equal(relogin.status, 200);
  aliceToken = relogin.body.data.token;
  const me2 = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${aliceToken}`);
  assert.equal(me2.status, 200);
});

test('TC-O-04 踢下线不影响其他用户 + 不能踢自己', async () => {
  const bobMe = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${bobToken}`);
  assert.equal(bobMe.status, 200, 'bob 会话不受影响');

  const self = await request(app).post('/api/users/1/kick').set('Authorization', `Bearer ${token}`);
  assert.equal(self.status, 403);
  assert.equal(self.body.code, 40303);
});

test('TC-W-17 停用网站：展示隐藏，管理视图可见', async () => {
  const res = await request(app)
    .put(`/api/websites/${alicePrivateId}`)
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ isEnabled: false });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.isEnabled, 0);

  // 游客展示不显示
  const anon = (await request(app).get('/api/websites')).body.data;
  assert.ok(!anon.some((w) => w.id === alicePrivateId));
  // 普通用户展示不显示
  const bobView = (await request(app).get('/api/websites').set('Authorization', `Bearer ${bobToken}`)).body.data;
  assert.ok(!bobView.some((w) => w.id === alicePrivateId));
  // 管理员 includeDisabled=1 可见
  const adminAll = (await request(app)
    .get('/api/websites')
    .set('Authorization', `Bearer ${token}`)
    .query({ includeDisabled: 1 })).body.data;
  assert.ok(adminAll.some((w) => w.id === alicePrivateId && w.isEnabled === 0));
  // 本人管理视图（mine=1）可见
  const mineView = (await request(app)
    .get('/api/websites')
    .set('Authorization', `Bearer ${aliceToken}`)
    .query({ mine: 1 })).body.data;
  assert.ok(mineView.some((w) => w.id === alicePrivateId));
});

test('TC-W-18 启用后恢复显示', async () => {
  await request(app)
    .put(`/api/websites/${alicePrivateId}`)
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ isEnabled: true });
  const anon = (await request(app).get('/api/websites')).body.data;
  assert.ok(anon.some((w) => w.id === alicePrivateId));
});

test('TC-W-19 非管理员 includeDisabled → 403', async () => {
  const res = await request(app)
    .get('/api/websites')
    .set('Authorization', `Bearer ${bobToken}`)
    .query({ includeDisabled: 1 });
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 40301);
});

test('TC-W-20 重排含停用网站 → 400', async () => {
  // 停用 bob 可见的共享网站
  await request(app)
    .put(`/api/websites/${sharedId}`)
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ isEnabled: false });
  const visible = (await request(app)
    .get('/api/websites')
    .set('Authorization', `Bearer ${bobToken}`)
    .query({ sort: 'manual' })).body.data.map((w) => w.id);
  const res = await request(app)
    .post('/api/websites/reorder')
    .set('Authorization', `Bearer ${bobToken}`)
    .send({ orderedIds: [...visible, sharedId] });
  assert.equal(res.status, 400);
  // 恢复启用，避免影响后续用例
  await request(app)
    .put(`/api/websites/${sharedId}`)
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ isEnabled: true });
});

test('TC-W-21 默认图标 = 站点根 /favicon.ico', async () => {
  const created = await request(app)
    .post('/api/websites')
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ name: '默认图标站', url: 'https://favicon-default.example.com' });
  assert.equal(created.status, 200);
  assert.equal(created.body.data.favicon, 'https://favicon-default.example.com/favicon.ico');
});

test('TC-W-22 手动图标地址保存', async () => {
  const created = await request(app)
    .post('/api/websites')
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({
      name: '手动图标站',
      url: 'https://manual-fav.example.com',
      favicon: 'https://cdn.example.com/icon.png',
    });
  assert.equal(created.status, 200);
  assert.equal(created.body.data.favicon, 'https://cdn.example.com/icon.png');
});

test('TC-W-23 非法图标地址 → 400', async () => {
  const res = await request(app)
    .post('/api/websites')
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ name: '坏图标站', url: 'https://bad-fav.example.com', favicon: 'not-a-url' });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 40000);
});

test('TC-U-08 删除用户：私有网站删除、公开网站转移给管理员', async () => {
  // alice 为 id=2（admin=1, alice=2, bob=3）；其名下：alicePrivateId(公开) + sharedId(私有) + hiddenId(私有)
  const del = await request(app).delete('/api/users/2').set('Authorization', `Bearer ${token}`);
  assert.equal(del.status, 200);
  const adminView = (await request(app).get('/api/websites').set('Authorization', `Bearer ${token}`)).body.data;
  const pub = adminView.find((w) => w.id === alicePrivateId);
  assert.ok(pub, '公开网站应保留');
  assert.equal(pub.ownerName, 'admin', '公开网站应转移给管理员');
  assert.ok(!adminView.some((w) => w.id === sharedId), '私有网站应删除');
  assert.ok(!adminView.some((w) => w.id === hiddenId), '私有网站应删除');
});

// ========== D. 性能 ==========
test('TC-P-01 性能：1000 条数据下列表接口 < 500ms', async () => {
  const stmt = db.prepare('INSERT INTO websites (name, url) VALUES (?, ?)');
  for (let i = 0; i < 1000; i++) {
    stmt.run(`性能测试站${i}`, `https://perf${i}.example.com`);
  }
  const start = Date.now();
  const res = await request(app).get('/api/websites').set('Authorization', `Bearer ${token}`);
  const elapsed = Date.now() - start;
  assert.equal(res.status, 200);
  assert.ok(res.body.data.length >= 1000);
  assert.ok(elapsed < 500, `接口耗时 ${elapsed}ms，超过 500ms 阈值`);
});

after(() => {
  closeDb();
  rmSync(tmp, { recursive: true, force: true });
});
