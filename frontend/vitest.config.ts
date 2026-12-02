import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
	resolve: {
		alias: {
			'@': fileURLToPath(new URL('./src', import.meta.url)),
		},
	},
	test: {
		environment: 'node',
		// `*.test.tsx` 是组件级用例（jsdom 环境，用文件顶部的
		// `@vitest-environment jsdom` 声明切换）；其余用例是纯逻辑用例，
		// 跑在 node 环境里，不需要 DOM。
		include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
		restoreMocks: true,
		unstubEnvs: true,
		unstubGlobals: true,
		/**
		 * 固定数据源相关环境变量，把测试环境与开发机环境**解耦**。
		 *
		 * `source.ts` 在模块求值时就读这两个变量，配置非法会直接抛错。
		 * 如果测试进程继承了开发机或 CI 的 `VITE_OT_DATA_SOURCE`（比如误设成
		 * `postgres`），那么连**收集阶段**都会失败，整个测试文件一条用例都跑不到，
		 * 而且报错指向"配置错误"而不是"测试环境被污染"，排查成本很高。
		 *
		 * 置成空串 = "未配置"（`parseDataSourceMode('')` 与 `parseHybridDomains('')`
		 * 都按未配置处理），因此默认就是 `mock` 模式。
		 * 用例内部仍然可以用 `vi.stubEnv()` 自由改写。
		 */
		env: {
			VITE_OT_DATA_SOURCE: '',
			VITE_OT_HYBRID_DOMAINS: '',
			// 同理：身份模式在模块求值时解析一次，测试默认 `session`。
			VITE_OT_AUTH_MODE: '',
		},
	},
});
