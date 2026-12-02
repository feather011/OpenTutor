/**
 * 身份模式配置解析。
 *
 * 对应 tasks 4.2b：取值必须与后端 `OT_AUTH_MODE` 对齐；**非法取值直接抛错，
 * 不静默回落**——一个拼错的模式名会让人以为在用会话认证，实际却在发开发身份头。
 */

import { describe, expect, it, vi } from 'vitest';

import {
	AUTH_MODES,
	DEFAULT_AUTH_MODE,
	ENV_AUTH_MODE,
	AuthModeConfigError,
	logAuthMode,
	parseAuthMode,
} from './mode';

describe('parseAuthMode', () => {
	it('未配置时是 session', () => {
		expect(parseAuthMode(undefined)).toBe('session');
		expect(DEFAULT_AUTH_MODE).toBe('session');
	});

	it('空白同样按未配置处理', () => {
		expect(parseAuthMode('   ')).toBe('session');
	});

	it('接受两种合法取值', () => {
		expect(parseAuthMode('session')).toBe('session');
		expect(parseAuthMode('header')).toBe('header');
	});

	it('取值大小写不敏感、前后空白被忽略', () => {
		expect(parseAuthMode('  HEADER  ')).toBe('header');
		expect(parseAuthMode('Session')).toBe('session');
	});

	it('非法取值抛错，并指出变量名与合法取值', () => {
		expect(() => parseAuthMode('jwt')).toThrow(AuthModeConfigError);
		expect(() => parseAuthMode('jwt')).toThrow(ENV_AUTH_MODE);
		for (const mode of AUTH_MODES) {
			expect(() => parseAuthMode('jwt')).toThrow(mode);
		}
	});

	it('非法取值提示要说明必须与后端配置一致', () => {
		expect(() => parseAuthMode('bearer')).toThrow(/OT_AUTH_MODE/);
	});
});

describe('logAuthMode', () => {
	it('启动日志写出当前模式与对齐要求', () => {
		const seen: string[] = [];

		logAuthMode((message) => seen.push(message));

		expect(seen).toHaveLength(1);
		expect(seen[0]).toContain('session');
		expect(seen[0]).toContain(ENV_AUTH_MODE);
		expect(seen[0]).toContain('OT_AUTH_MODE=session');
	});

	it('header 模式的日志明确声明这是开发模式', async () => {
		vi.stubEnv('VITE_OT_AUTH_MODE', 'header');
		vi.resetModules();
		const mod = await import('./mode');
		const seen: string[] = [];

		mod.logAuthMode((message) => seen.push(message));

		expect(seen[0]).toContain('header');
		expect(seen[0]).toContain('开发模式');
		expect(seen[0]).toContain('OT_AUTH_MODE=header');
	});
});
