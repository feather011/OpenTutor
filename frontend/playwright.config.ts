import { defineConfig, devices } from '@playwright/test';

/**
 * 端到端测试配置。
 *
 * **前置条件**：后端与前端开发服务器已经在运行（测试不会自己拉起服务）：
 *
 * ```bash
 * cd backend  && uv run uvicorn app.main:app --host 127.0.0.1 --port 8020
 * cd frontend && VITE_OT_DATA_SOURCE=hybrid VITE_OT_HYBRID_DOMAINS=projects,resources,tasks,knowledge,assessments,activities \
 *   VITE_OT_AUTH_MODE=session OT_API_TARGET=http://127.0.0.1:8020 npm run dev -- --port 5180
 * ```
 *
 * 地址可用 `OT_E2E_BASE_URL` 覆盖（默认 `http://127.0.0.1:5180`）。
 *
 * `workers: 1`：用例共享同一个后端与两个账号，并行会互相干扰。
 */
const baseURL = process.env.OT_E2E_BASE_URL ?? 'http://127.0.0.1:5180';

export default defineConfig({
	testDir: './e2e',
	fullyParallel: false,
	workers: 1,
	retries: 0,
	reporter: [['list']],
	use: {
		baseURL,
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure',
	},
	projects: [
		{
			name: 'chromium',
			// 用系统安装的 Chrome，而不是 Playwright 自带的 Chromium：
			// 少一次二进制下载，也更接近用户实际使用的浏览器。
			use: { ...devices['Desktop Chrome'], channel: 'chrome' },
		},
	],
});
