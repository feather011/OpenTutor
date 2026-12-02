import path from 'path';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import svgr from 'vite-plugin-svgr';

/**
 * 开发代理目标（后端地址）。
 *
 * 默认与后端 `OT_PORT` 的默认值一致（`backend/app/core/config.py` 的 `DEFAULT_PORT`）。
 * 端口冲突时**不要改这里**，用环境变量 `OT_API_TARGET` 覆盖，
 * 并让后端用同一个端口启动——两边端口必须一致。
 */
const DEFAULT_API_TARGET = 'http://127.0.0.1:8020';

export default defineConfig(({ mode }) => {
	// `loadEnv` 第三个参数传空串，才能读到 `OT_API_TARGET`：
	// 它不是 `VITE_` 前缀的变量，本来就不会进入客户端代码，只在构建配置里用。
	const env = loadEnv(mode, path.resolve(__dirname, '.'), '');
	const apiTarget = process.env.OT_API_TARGET || env.OT_API_TARGET || DEFAULT_API_TARGET;

	return {
		plugins: [react(), tailwindcss(), svgr()],
		resolve: {
			alias: {
				'@': path.resolve(__dirname, './src'),
			},
		},
		server: {
			/**
			 * 开发服务器把 `/api` 转发给 FastAPI。
			 *
			 * - **不改写路径**：客户端请求的是 `/api/projects`，后端路由也是
			 *   `/api/projects`（后端业务前缀 `OT_API_PREFIX` 默认 `/api`），
			 *   所以这里不需要 `rewrite`；
			 * - **不引入跨域**：前端永远请求同源的 `/api`，由开发服务器代为转发，
			 *   浏览器看不到跨域，也不需要后端放开 CORS；
			 * - **不硬编码生产地址**：目标地址来自环境变量，默认值只指向本机回环；
			 * - **请求头与 Cookie 原样透传**：会话 Cookie（`opentutor_session`）与
			 *   开发身份头 `X-User-ID` 都由代理完整转发给后端。默认的 `session`
			 *   身份模式下业务请求**不带** `X-User-ID`，只靠 Cookie 认证。
			 */
			proxy: {
				'/api': {
					target: apiTarget,
					changeOrigin: true,
				},
			},
		},
	};
});
