// @vitest-environment jsdom
/**
 * `SourceNotice` 的来源标注回归测试。
 *
 * 盯住的是几条硬规则（四态：`mock` / `api` / `not-implemented` / `error`）：
 *
 * - Mock 来源显示「演示数据」，并逐字展示页面级原文案；
 * - API 来源**不得**出现「演示数据」字样；
 * - **尚无后端接口**的领域显示「尚未接入后端」，**不得**显示成「真实数据」；
 * - 取数失败时按错误类型区分「尚未接入后端」（`ApiNotImplementedError`）与
 *   「未能载入」（其它错误）；
 * - 混合模式下逐领域标注，且 API 来源的领域不能被写成「演示数据」，
 *   同时**不再**渲染「全部为演示数据」时才成立的那句原文案。
 *
 * 数据源在模块加载时解析并冻结，因此用例必须先改环境变量、重置模块注册表，
 * 再动态 import 组件（与 `test-support` 的做法一致）。
 *
 * 注意 `ApiNotImplementedError` 的**类身份**：判定用的是 `instanceof`，
 * 而组件内部引用的是重置模块注册表之后重新加载的那一份类。因此错误实例
 * 必须与组件**同批**动态 import，否则 `instanceof` 不成立，会被判成普通错误。
 */

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadNotice(env: { mode?: string; domains?: string }) {
	vi.stubEnv('VITE_OT_DATA_SOURCE', env.mode ?? '');
	vi.stubEnv('VITE_OT_HYBRID_DOMAINS', env.domains ?? '');
	vi.resetModules();
	// 组件与错误类必须来自**同一次**模块加载，否则 `instanceof` 判不成立。
	const [notice, api] = await Promise.all([
		import('./SourceNotice'),
		import('@/api/domain/learning'),
	]);
	return {
		SourceNotice: notice.SourceNotice,
		ApiNotImplementedError: api.ApiNotImplementedError,
	};
}

const DOMAINS = [
	{ domain: 'projects' as const, name: '项目' },
	{ domain: 'experiments' as const, name: '学习实验室' },
];

const MOCK_DESCRIPTION = '项目进度与证据条数来自演示数据集，不是真实测量结果。';

afterEach(() => {
	cleanup();
});

describe('SourceNotice', () => {
	it('mock 模式：标「演示数据」，并逐字展示原文案', async () => {
		const { SourceNotice } = await loadNotice({ mode: 'mock' });
		render(<SourceNotice domains={DOMAINS} mockDescription={MOCK_DESCRIPTION} />);

		expect(screen.getByText('演示数据')).toBeTruthy();
		expect(screen.getByText(MOCK_DESCRIPTION)).toBeTruthy();
		expect(screen.queryByText('真实数据')).toBeNull();
	});

	it('api 模式：全部领域都有后端接口时标「真实数据」，且不出现「演示数据」字样', async () => {
		const { SourceNotice } = await loadNotice({ mode: 'api' });
		render(
			<SourceNotice
				domains={[{ domain: 'projects', name: '项目' }]}
				mockDescription={MOCK_DESCRIPTION}
			/>,
		);

		expect(screen.getByText('真实数据')).toBeTruthy();
		expect(screen.getByText('数据来自 OpenTutor 后端，是真实记录。')).toBeTruthy();
		expect(screen.queryByText('演示数据')).toBeNull();
		expect(screen.queryByText(MOCK_DESCRIPTION)).toBeNull();
	});

	it('api 模式：说明文案可以覆盖', async () => {
		const { SourceNotice } = await loadNotice({ mode: 'api' });
		render(
			<SourceNotice
				domains={[{ domain: 'projects', name: '项目' }]}
				mockDescription={MOCK_DESCRIPTION}
				apiDescription="自定义说明"
			/>,
		);

		expect(screen.getByText('自定义说明')).toBeTruthy();
	});

	it('api 模式：尚无后端接口的领域标「尚未接入后端」，不被说成「真实数据」', async () => {
		const { SourceNotice } = await loadNotice({ mode: 'api' });
		render(<SourceNotice domains={DOMAINS} mockDescription={MOCK_DESCRIPTION} />);

		// 徽标不是「真实数据」——experiments 根本没有后端接口。
		expect(screen.getByText('部分数据不可用')).toBeTruthy();
		expect(screen.queryByText('真实数据')).toBeNull();
		const notice = screen.getByTestId('source-notice');
		expect(notice.textContent).toContain('项目：真实数据');
		expect(notice.textContent).toContain('学习实验室：尚未接入后端');
		expect(notice.textContent).toContain('尚未接入后端的领域当前无法提供数据。');
	});

	it('api 模式：全部领域都没有后端接口时，逐字给出「尚未接入后端」的说明', async () => {
		const { SourceNotice } = await loadNotice({ mode: 'api' });
		render(
			<SourceNotice
				domains={[{ domain: 'experiments', name: '学习实验室' }]}
				mockDescription={MOCK_DESCRIPTION}
			/>,
		);

		expect(screen.getByText('尚未接入后端')).toBeTruthy();
		expect(screen.getByText('该领域尚未接入真实后端，当前无法提供数据。')).toBeTruthy();
		expect(screen.queryByText('真实数据')).toBeNull();
	});

	it('hybrid 模式：标「部分演示数据」，并逐领域说明来源', async () => {
		const { SourceNotice } = await loadNotice({ mode: 'hybrid', domains: 'projects' });
		render(<SourceNotice domains={DOMAINS} mockDescription={MOCK_DESCRIPTION} />);

		expect(screen.getByText('部分演示数据')).toBeTruthy();
		const notice = screen.getByTestId('source-notice');
		expect(notice.textContent).toContain('项目：真实数据 · 学习实验室：演示数据');
		// 混合模式下不再展示「全部为演示数据」时才成立的那句原文案。
		expect(screen.queryByText(MOCK_DESCRIPTION)).toBeNull();
		expect(notice.textContent).toContain(
			'其中标为「演示数据」的部分用于展示信息结构，不是真实测量结果。',
		);
	});

	it('取数失败时标「未能载入」，不显示成「真实数据」', async () => {
		const { SourceNotice } = await loadNotice({ mode: 'mock' });
		render(
			<SourceNotice
				domains={[{ domain: 'projects', name: '项目', error: new Error('boom') }]}
				mockDescription={MOCK_DESCRIPTION}
			/>,
		);

		expect(screen.getByText('未能载入')).toBeTruthy();
		expect(screen.getByText('数据加载失败，请重试。')).toBeTruthy();
		expect(screen.queryByText('演示数据')).toBeNull();
	});

	it('取数失败且原因是「尚未接入后端」时标「尚未接入后端」，不是「未能载入」', async () => {
		const { SourceNotice, ApiNotImplementedError } = await loadNotice({ mode: 'mock' });
		render(
			<SourceNotice
				domains={[
					{ domain: 'projects', name: '项目', error: new ApiNotImplementedError('tasks') },
				]}
				mockDescription={MOCK_DESCRIPTION}
			/>,
		);

		// 错误优先于可用性：mock 可用性被覆盖成「尚未接入后端」。
		expect(screen.getByText('尚未接入后端')).toBeTruthy();
		expect(screen.getByText('该领域尚未接入真实后端，当前无法提供数据。')).toBeTruthy();
		expect(screen.queryByText('未能载入')).toBeNull();
		expect(screen.queryByText('演示数据')).toBeNull();
	});

	/**
	 * 回归：把 `isError`（布尔）误当成 `error`（异常）传进来时，
	 * 不得凭空出现「未能载入」——mock 模式必须仍然是「演示数据」。
	 */
	it('误传布尔型 isError 时不显示「未能载入」，仍按可用性标注', async () => {
		const { SourceNotice } = await loadNotice({ mode: 'mock' });
		render(
			<SourceNotice
				// 类型已收窄成 `Error | null`，这里必须强制断言才能把布尔塞进去——
				// 这正是要在编译期挡掉的那类误用。
				domains={[{ domain: 'projects', name: '项目', error: false as unknown as Error }]}
				mockDescription={MOCK_DESCRIPTION}
			/>,
		);

		expect(screen.getByText('演示数据')).toBeTruthy();
		expect(screen.getByText(MOCK_DESCRIPTION)).toBeTruthy();
		expect(screen.queryByText('未能载入')).toBeNull();
	});
});
