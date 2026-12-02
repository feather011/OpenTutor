/**
 * `source.ts` 的配置解析测试。
 *
 * 覆盖两层：
 *
 * 1. **纯函数层**：`parseDataSourceMode` / `parseHybridDomains` /
 *    `resolveSourceFor` 的取值与报错；
 * 2. **模块层**：配置在**模块加载时**解析并冻结，因此用 `vi.resetModules()`
 *    + 动态 import 模拟"改环境变量后重启前端"。
 */

import { describe, expect, it, vi } from 'vitest';

import {
	DataSourceConfigError,
	DEFAULT_DATA_SOURCE_MODE,
	DATA_DOMAINS,
	DATA_SOURCE_MODES,
	ENV_DATA_SOURCE,
	ENV_HYBRID_DOMAINS,
	parseDataSourceMode,
	parseHybridDomains,
	resolveSourceFor,
} from './source';
import type { DataDomain, DataSourceMode } from './source';
import { loadSource } from './test-support';

type SourceModule = typeof import('./source');

/**
 * 断言"模块加载时抛出的配置错误"。
 *
 * 这些用例走 `vi.resetModules()` + 动态 import：模块被重新求值后，抛出的
 * `DataSourceConfigError` **类对象**与文件顶部静态 import 的那个不是同一个，
 * `instanceof` 必然失败（这正是配置错误"不等到第一次取数"的原因）。
 * 因此这里按错误 `name` 与消息内容断言——语义等价，但不受类身份影响。
 */
async function expectConfigError(
	loading: Promise<unknown>,
	expectedMessage: RegExp,
): Promise<void> {
	const error = await loading.then(
		() => undefined,
		(reason: unknown) => reason,
	);

	expect(error).toBeInstanceOf(Error);
	expect((error as Error).name).toBe('DataSourceConfigError');
	expect((error as Error).message).toMatch(expectedMessage);
}

/* ---------------------------- 模式名解析 ---------------------------- */

describe('parseDataSourceMode', () => {
	it('未配置时使用默认模式 mock', () => {
		expect(parseDataSourceMode(undefined)).toBe('mock');
		expect(DEFAULT_DATA_SOURCE_MODE).toBe('mock');
	});

	it('空白配置等同于未配置', () => {
		expect(parseDataSourceMode('')).toBe('mock');
		expect(parseDataSourceMode('   ')).toBe('mock');
	});

	it('接受三种合法模式', () => {
		expect(parseDataSourceMode('mock')).toBe('mock');
		expect(parseDataSourceMode('api')).toBe('api');
		expect(parseDataSourceMode('hybrid')).toBe('hybrid');
	});

	it('大小写不敏感、前后空白被忽略', () => {
		expect(parseDataSourceMode('API')).toBe('api');
		expect(parseDataSourceMode('  Hybrid  ')).toBe('hybrid');
		expect(parseDataSourceMode('MOCK')).toBe('mock');
	});

	it('非法模式报错，不回落默认模式', () => {
		expect(() => parseDataSourceMode('postgres')).toThrow(DataSourceConfigError);
		expect(() => parseDataSourceMode('mocks')).toThrow(DataSourceConfigError);
		expect(() => parseDataSourceMode('real')).toThrow(/不是合法的数据源模式/);
	});

	it('报错信息里带上环境变量名与合法取值', () => {
		expect(() => parseDataSourceMode('postgres')).toThrow(ENV_DATA_SOURCE);
		expect(() => parseDataSourceMode('postgres')).toThrow(
			DATA_SOURCE_MODES.join(' / '),
		);
	});

	it('报错信息里带上写错的那个取值', () => {
		expect(() => parseDataSourceMode('postgres')).toThrow(/"postgres"/);
	});

	it('模式名用未裁剪的原始取值报错，能看出多余空白', () => {
		// 原始值带空白时错误信息里也是原始值——用户才能看出自己多敲了空格。
		expect(() => parseDataSourceMode(' postgres ')).toThrow(/" postgres "/);
	});
});

/* --------------------------- 领域列表解析 --------------------------- */

describe('parseHybridDomains', () => {
	it('未配置或空白时得到空列表', () => {
		expect(parseHybridDomains(undefined)).toEqual([]);
		expect(parseHybridDomains('')).toEqual([]);
		expect(parseHybridDomains('   ')).toEqual([]);
	});

	it('逗号分隔，忽略每项前后的空白', () => {
		expect(parseHybridDomains('projects')).toEqual(['projects']);
		expect(parseHybridDomains('projects,resources')).toEqual(['projects', 'resources']);
		expect(parseHybridDomains('  projects ,  resources  ')).toEqual([
			'projects',
			'resources',
		]);
	});

	it('忽略空项，允许结尾多写一个逗号', () => {
		expect(parseHybridDomains('projects,,resources')).toEqual(['projects', 'resources']);
		expect(parseHybridDomains('projects,')).toEqual(['projects']);
		expect(parseHybridDomains(',projects')).toEqual(['projects']);
	});

	it('重复领域只保留一次', () => {
		expect(parseHybridDomains('projects,projects,resources')).toEqual([
			'projects',
			'resources',
		]);
	});

	it('未知领域报错，而不是悄悄跳过', () => {
		expect(() => parseHybridDomains('project')).toThrow(DataSourceConfigError);
		expect(() => parseHybridDomains('projects,project')).toThrow(/不是合法的领域标识/);
	});

	it('领域名大小写敏感（与词表完全一致才合法）', () => {
		expect(() => parseHybridDomains('Projects')).toThrow(DataSourceConfigError);
	});

	it('报错信息里带上环境变量名与合法领域', () => {
		expect(() => parseHybridDomains('project')).toThrow(ENV_HYBRID_DOMAINS);
		expect(() => parseHybridDomains('project')).toThrow(DATA_DOMAINS.join(' / '));
	});

	it('报错信息里带上写错的那个领域名', () => {
		expect(() => parseHybridDomains('project')).toThrow(/"project"/);
	});

	it('领域名用裁剪后的取值报错，空白不影响定位', () => {
		expect(() => parseHybridDomains(' project ')).toThrow(/"project"/);
	});
});

/* --------------------------- 分派规则本身 --------------------------- */

describe('resolveSourceFor', () => {
	it('mock 模式一律走 mock', () => {
		for (const domain of DATA_DOMAINS) {
			expect(resolveSourceFor(domain, 'mock', ['projects'])).toBe('mock');
		}
	});

	it('api 模式一律走 api，没有任何回落分支', () => {
		for (const domain of DATA_DOMAINS) {
			expect(resolveSourceFor(domain, 'api', [])).toBe('api');
			expect(resolveSourceFor(domain, 'api', DATA_DOMAINS)).toBe('api');
		}
	});

	it('hybrid 模式按领域列表分流', () => {
		const domains: DataDomain[] = ['projects', 'resources'];
		expect(resolveSourceFor('projects', 'hybrid', domains)).toBe('api');
		expect(resolveSourceFor('resources', 'hybrid', domains)).toBe('api');
		expect(resolveSourceFor('tasks', 'hybrid', domains)).toBe('mock');
		expect(resolveSourceFor('profile', 'hybrid', domains)).toBe('mock');
	});

	it('hybrid 领域列表为空时全部走 mock', () => {
		for (const domain of DATA_DOMAINS) {
			expect(resolveSourceFor(domain, 'hybrid', [])).toBe('mock');
		}
	});

	it('三种模式覆盖全部合法取值', () => {
		const modes: DataSourceMode[] = [...DATA_SOURCE_MODES];
		expect(modes).toEqual(['mock', 'api', 'hybrid']);
	});
});

/* ----------------------------- 模块级配置 ---------------------------- */

describe('模块加载时的配置解析', () => {
	it('未配置时：模式 mock，领域列表为空', async () => {
		const source = await loadSource<SourceModule>({});

		expect(source.getDataSourceMode()).toBe('mock');
		expect(source.getHybridDomains()).toEqual([]);
		expect(source.resolveSource('projects')).toBe('mock');
		expect(source.resolveSource('resources')).toBe('mock');
	});

	it('api 模式：所有领域都解析为 api', async () => {
		const source = await loadSource<SourceModule>({ mode: 'api' });

		expect(source.getDataSourceMode()).toBe('api');
		for (const domain of DATA_DOMAINS) {
			expect(source.resolveSource(domain)).toBe('api');
		}
	});

	it('hybrid 模式：只有列出的领域走 api', async () => {
		const source = await loadSource<SourceModule>({
			mode: 'hybrid',
			domains: 'projects,resources',
		});

		expect(source.getDataSourceMode()).toBe('hybrid');
		expect(source.getHybridDomains()).toEqual(['projects', 'resources']);
		expect(source.resolveSource('projects')).toBe('api');
		expect(source.resolveSource('resources')).toBe('api');
		expect(source.resolveSource('tasks')).toBe('mock');
		expect(source.resolveSource('studyPlan')).toBe('mock');
	});

	it('非法模式在模块加载时就报错，不等到第一次取数', async () => {
		await expectConfigError(
			loadSource<SourceModule>({ mode: 'postgres' }),
			/不是合法的数据源模式/,
		);
	});

	it('非法领域名在模块加载时就报错', async () => {
		await expectConfigError(
			loadSource<SourceModule>({ mode: 'hybrid', domains: 'projects,project' }),
			/不是合法的领域标识/,
		);
	});

	it('非法领域名即使当前不是 hybrid 模式也要报错', async () => {
		await expectConfigError(
			loadSource<SourceModule>({ mode: 'mock', domains: 'project' }),
			/不是合法的领域标识/,
		);
	});

	it('配置快照与读取函数一致，且不可修改', async () => {
		const source = await loadSource<SourceModule>({
			mode: 'hybrid',
			domains: 'projects',
		});

		const config = source.getDataSourceConfig();
		expect(config.mode).toBe(source.getDataSourceMode());
		expect(config.hybridDomains).toEqual(source.getHybridDomains());
		expect(Object.isFrozen(config)).toBe(true);
		expect(Object.isFrozen(config.hybridDomains)).toBe(true);
		expect(() => {
			(config as { mode: string }).mode = 'api';
		}).toThrow();
	});

	it('同一份配置在模块内始终一致（加载后改环境变量不生效）', async () => {
		const source = await loadSource<SourceModule>({ mode: 'api' });

		// 加载**之后**再改环境变量：模块已经解析并冻结，不应该受影响。
		vi.stubEnv('VITE_OT_DATA_SOURCE', 'mock');

		expect(source.getDataSourceMode()).toBe('api');
		expect(source.resolveSource('projects')).toBe('api');
		expect(source.resolveSource('tasks')).toBe('api');
	});

	it('反过来也一样：加载成 mock 之后改成 api 不会生效', async () => {
		const source = await loadSource<SourceModule>({ mode: 'mock' });

		vi.stubEnv('VITE_OT_DATA_SOURCE', 'api');

		expect(source.getDataSourceMode()).toBe('mock');
		expect(source.resolveSource('projects')).toBe('mock');
	});

	it('hybrid 的领域列表同样在加载时冻结', async () => {
		const source = await loadSource<SourceModule>({
			mode: 'hybrid',
			domains: 'projects',
		});

		vi.stubEnv('VITE_OT_HYBRID_DOMAINS', 'projects,resources');

		expect(source.getHybridDomains()).toEqual(['projects']);
		expect(source.resolveSource('projects')).toBe('api');
		expect(source.resolveSource('resources')).toBe('mock');
	});
});

/* ------------------- 领域列表的不可变性（缺陷 1 回归） ------------------- */

describe('getHybridDomains() 暴露的是不可变视图', () => {
	it('返回的列表被冻结：push / splice 都改不动', async () => {
		const source = await loadSource<SourceModule>({
			mode: 'hybrid',
			domains: 'projects',
		});

		const domains = source.getHybridDomains();
		expect(Object.isFrozen(domains)).toBe(true);

		expect(() => {
			(domains as DataDomain[]).push('resources');
		}).toThrow(TypeError);
		expect(() => {
			(domains as DataDomain[]).splice(0, 1, 'resources');
		}).toThrow(TypeError);
		expect(domains).toEqual(['projects']);
	});

	it('调用方改动返回值不会改变分派结果（缺陷 1 回归）', async () => {
		const source = await loadSource<SourceModule>({
			mode: 'hybrid',
			domains: 'projects',
		});

		const domains = source.getHybridDomains();
		// 无论用什么方式尝试改，都必须失败。
		expect(() => {
			(domains as DataDomain[]).push('resources');
		}).toThrow(TypeError);
		expect(() => {
			(domains as unknown as { length: number }).length = 0;
		}).toThrow(TypeError);

		// 关键断言：分派结果没有因为调用方的改动而变化。
		expect(source.resolveSource('resources')).toBe('mock');
		expect(source.resolveSource('projects')).toBe('api');
		expect(source.getHybridDomains()).toEqual(['projects']);
		expect(source.getDataSourceConfig().hybridDomains).toEqual(['projects']);
	});

	it('配置快照里的领域列表与读取函数返回的是同一份冻结对象', async () => {
		const source = await loadSource<SourceModule>({
			mode: 'hybrid',
			domains: 'projects,resources',
		});

		expect(source.getDataSourceConfig().hybridDomains).toBe(source.getHybridDomains());
	});
});
