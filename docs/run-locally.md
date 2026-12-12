# 在本机运行和检查

本文使用仓库根目录作为工作目录。需要 Node.js 20.9 或更新版本，推荐 Node.js 22 LTS。

## 启动访客模式

1. 运行 `npm ci`。安装后会自动生成 Prisma Client。
2. 复制 `.env.example` 为 `.env`。PowerShell 使用 `Copy-Item .env.example .env`，Linux 和 macOS 使用 `cp .env.example .env`。
3. 运行 `npm run dev`。
4. 打开 `http://localhost:3000/`。

访客模式的题库、刷题、简历编辑、模拟面试和求职记录保存在浏览器内。浏览这些功能不需要启动 MySQL 或 Redis。AI 简历分析需要后端模型密钥，模型请求可能产生费用。

## 启用本机账号服务

1. 准备 MySQL，并创建一个空数据库。
2. 将 `.env` 的 `DATABASE_URL` 改为实际连接地址。直接运行 Next.js 时使用 `localhost` 或数据库主机地址。模板中的 `db` 只适用于 Compose 内部网络。
3. 配置 `JWT_SECRET`。需要 Redis 时设置 `REDIS_URL`。
4. 运行 `npx prisma migrate deploy`。
5. 重启 `npm run dev`，然后在页面注册账号。

简历按浏览器账号保存，不上传到 MySQL。登录后的刷题、收藏、岗位和面试记录由 API 同步。[数据边界说明](architecture.md)解释切换账号和同步失败时的行为。

## 用 Compose 启动

1. 编辑 `.env` 中的 MySQL 密码、`DATABASE_URL` 和 `JWT_SECRET`。
2. 保留 Compose 内部连接地址 `db:3306` 和 `redis:6379`。
3. 运行 `docker compose up -d --build`。
4. 运行 `docker compose ps`。
5. 打开 `http://localhost:3000/`，或请求 `http://localhost:3000/api/health`。

应用容器先执行数据库迁移。迁移失败时应用不会启动。健康接口只证明 Next.js HTTP 服务能响应，数据库登录、同步和模型调用还需要分别验证。

## 运行质量检查

```bash
	npm run test
	npm run lint
	npm run build
```

测试和构建不调用模型服务，也不要求 MySQL 或 Redis。`npm run build` 会生成 `.next`。构建后运行 `npm run start` 可启动生产模式。
