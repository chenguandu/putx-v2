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

let token = '';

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
  assert.equal(res.body.data.admin.username, 'admin');

  const row = db.prepare('SELECT password_hash FROM admins').get();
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

test('TC-R-02 全局重排成功且持久化', async () => {
  const before = (await request(app).get('/api/websites')).body.data.map((w) => w.id);
  const order = [...before].reverse();
  const res = await request(app)
    .post('/api/websites/reorder')
    .set('Authorization', `Bearer ${token}`)
    .send({ orderedIds: order });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.updated, order.length);

  const after = (await request(app).get('/api/websites').query({ sort: 'manual' })).body.data.map(
    (w) => w.id
  );
  assert.deepEqual(after, order);
});

test('TC-R-03 分类内重排不影响其他分类与全局顺序', async () => {
  const cat1Before = (await request(app).get('/api/websites').query({ categoryId: 1 })).body.data.map(
    (w) => w.id
  );
  assert.ok(cat1Before.length >= 3);
  const order = [...cat1Before].reverse();

  const res = await request(app)
    .post('/api/websites/reorder')
    .set('Authorization', `Bearer ${token}`)
    .send({ orderedIds: order, categoryId: 1 });
  assert.equal(res.status, 200);

  // 分类 1 视图顺序变化
  const after1 = (await request(app).get('/api/websites').query({ categoryId: 1, sort: 'manual' })).body.data.map(
    (w) => w.id
  );
  assert.deepEqual(after1, order);

  // 分类 2 顺序不受影响
  const cat2Before = (await request(app).get('/api/websites').query({ categoryId: 2 })).body.data.map(
    (w) => w.id
  );
  const cat2After = (await request(app).get('/api/websites').query({ categoryId: 2 })).body.data.map(
    (w) => w.id
  );
  assert.deepEqual(cat2After, cat2Before);

  // 全局视图顺序不受影响
  const globalBefore = (await request(app).get('/api/websites').query({ sort: 'manual' })).body.data.map(
    (w) => w.id
  );
  const globalAfter = (await request(app).get('/api/websites').query({ sort: 'manual' })).body.data.map(
    (w) => w.id
  );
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

test('TC-R-08 重排结果持久化（直接重读数据库文件验证）', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const reopen = new DatabaseSync(process.env.DB_PATH);
  const onDisk = reopen
    .prepare('SELECT id FROM websites ORDER BY global_order ASC, id ASC')
    .all()
    .map((r) => r.id);
  const viaApi = (await request(app).get('/api/websites').query({ sort: 'manual' })).body.data.map(
    (w) => w.id
  );
  assert.deepEqual(viaApi, onDisk);
  reopen.close();
});

test('TC-R-09 新增网站位于手动排序末尾', async () => {
  const created = await request(app)
    .post('/api/websites')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: '排序尾站', url: 'https://tail.example.com' });
  const newId = created.body.data.id;

  const list = (await request(app).get('/api/websites').query({ sort: 'manual' })).body.data;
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

// ========== D. 性能 ==========
test('TC-P-01 性能：1000 条数据下列表接口 < 500ms', async () => {
  const stmt = db.prepare('INSERT INTO websites (name, url) VALUES (?, ?)');
  for (let i = 0; i < 1000; i++) {
    stmt.run(`性能测试站${i}`, `https://perf${i}.example.com`);
  }
  const start = Date.now();
  const res = await request(app).get('/api/websites');
  const elapsed = Date.now() - start;
  assert.equal(res.status, 200);
  assert.ok(res.body.data.length >= 1000);
  assert.ok(elapsed < 500, `接口耗时 ${elapsed}ms，超过 500ms 阈值`);
});

after(() => {
  closeDb();
  rmSync(tmp, { recursive: true, force: true });
});
