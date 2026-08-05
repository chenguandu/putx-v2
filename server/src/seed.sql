-- 预置种子数据：仅在分类表与网站表均为空时导入（见 db.js 判断）
-- global_order 与插入顺序一致（= id）；种子网站默认公开（is_public=1），无归属（owner_id=NULL）

INSERT OR IGNORE INTO categories (name, sort_order) VALUES
    ('开发工具', 1),
    ('设计灵感', 2),
    ('新闻资讯', 3),
    ('常用工具', 4),
    ('学习资源', 5);

INSERT INTO websites (name, url, category_id, visit_count, sort_order, global_order, is_public) VALUES
    ('GitHub',        'https://github.com',                  1, 0, 1, 1, 1),
    ('MDN',           'https://developer.mozilla.org',       1, 0, 2, 2, 1),
    ('Vite',          'https://vitejs.dev',                  1, 0, 3, 3, 1),
    ('Figma',         'https://www.figma.com',               2, 0, 1, 4, 1),
    ('Dribbble',      'https://dribbble.com',                2, 0, 2, 5, 1),
    ('少数派',         'https://sspai.com',                   3, 0, 1, 6, 1),
    ('Hacker News',   'https://news.ycombinator.com',        3, 0, 2, 7, 1),
    ('百度',           'https://www.baidu.com',               4, 0, 1, 8, 1),
    ('W3Schools',     'https://www.w3schools.com',           5, 0, 1, 9, 1);
