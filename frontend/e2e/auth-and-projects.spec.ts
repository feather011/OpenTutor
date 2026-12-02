import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * 登录与学习项目的端到端回归。
 *
 * 这些用例覆盖的正是"单元测试通过、真实浏览器却失败"的那条路径：
 * 登录后 **第二次 `/api/auth/me` 的失败不会把登录判为失败**，以及
 * 创建的项目真的落库、归属当前账号、换账号后不可见。
 *
 * 前置条件见 `playwright.config.ts`。用例共享后端与账号，因此串行执行。
 */

const BOB = { username: 'bob', password: 'bob-password' } as const;
const DEMO = { username: 'demo', password: 'dev-password' } as const;

/** 本文件创建的项目 id：用例结束（无论成功失败）统一删除，避免污染开发库。 */
const createdProjects: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(BOB, { projectIds: createdProjects.splice(0) });
});

async function login(page: Page, account: { username: string; password: string }): Promise<void> {
	await page.goto('/login');
	await page.locator('#username').fill(account.username);
	await page.locator('#password').fill(account.password);
	await page.getByRole('button', { name: '登录' }).click();
}

test('bob 登录后可以真实创建学习项目，且数据按账号隔离', async ({ page }) => {
	const projectName = `E2E 项目 ${Date.now()}`;

	// 1. 登录，身份由服务端确认
	await login(page, BOB);
	await expect(page).toHaveURL(/\/$/);
	await expect(page.locator('a[href="/login"]')).toHaveCount(0);

	const me = await page.request.get('/api/auth/me');
	expect(me.ok()).toBeTruthy();
	expect((await me.json()).username).toBe(BOB.username);

	// 2. 真实创建：走表单，不绕过界面
	await page.goto('/projects');
	await page.getByRole('button', { name: '新建项目' }).click();
	await page.locator('[role=dialog] input').first().fill(projectName);
	await page.getByRole('button', { name: '创建项目' }).click();

	await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
	await expect(page.getByText(projectName).first()).toBeVisible();

	// 3. 落库且归属当前账号（用同一个会话查后端）
	const listResponse = await page.request.get('/api/projects');
	expect(listResponse.ok()).toBeTruthy();
	const projects = (await listResponse.json()) as Array<{ id: string; name: string }>;
	const created = projects.find((project) => project.name === projectName);
	expect(created, '新建的项目应当出现在当前账号的列表里').toBeTruthy();
	if (created) {
		createdProjects.push(created.id);
	}

	// 4. 刷新后仍然存在（持久化 + 会话恢复）
	await page.reload();
	await expect(page.getByText(projectName).first()).toBeVisible();
	await expect(page.locator('a[href="/login"]')).toHaveCount(0);

	// 5. 换账号：同一份数据不可见
	await page.getByRole('button', { name: '退出' }).click();
	await expect(page.locator('a[href="/login"]')).toBeVisible();

	await login(page, DEMO);
	await page.goto('/projects');
	await expect(page.getByText(projectName)).toHaveCount(0);
});

test('密码错误时显示凭据错误文案，不建立身份', async ({ page }) => {
	await login(page, { username: BOB.username, password: 'definitely-wrong' });

	await expect(page.getByRole('alert')).toContainText('账号或密码不正确');
	await expect(page).toHaveURL(/\/login$/);
});

test('未登录访问项目页时给出登录入口', async ({ page }) => {
	await page.goto('/projects');

	await expect(page.locator('a[href="/login"]')).toBeVisible();
});
