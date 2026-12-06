// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MentorCitationList } from '@/components/mentor/MentorCitationList';
import type { MentorCitation } from '@/domain/learning';

const mocks = vi.hoisted(() => ({
	calls: [] as unknown[][],
	segment: {
		data: undefined as unknown,
		isLoading: false,
		isError: false,
		error: null as unknown,
	},
}));

vi.mock('@/hooks/use-learning-data', () => ({
	useResourceSegment: (...args: unknown[]) => {
		mocks.calls.push(args);
		return mocks.segment;
	},
}));

const CITATION: MentorCitation = {
	resourceId: 'r-1',
	paragraphId: 'p2',
	quote: '张量是多重线性映射。',
	sourceName: '精读笔记.md',
};

function renderList(citations: MentorCitation[] = [CITATION]) {
	return render(
		<MemoryRouter>
			<MentorCitationList citations={citations} projectId="p-1" />
		</MemoryRouter>,
	);
}

afterEach(cleanup);

beforeEach(() => {
	mocks.calls = [];
	mocks.segment = {
		data: undefined,
		isLoading: false,
		isError: false,
		error: null,
	};
});

describe('MentorCitationList', () => {
	it('没有引用时不渲染来源区', () => {
		renderList([]);
		expect(screen.queryByTestId('mentor-citations')).toBeNull();
	});

	it('来源列表默认整体收起，可展开并再次整体收起', () => {
		renderList();
		const sectionToggle = screen.getByRole('button', { name: /本轮用到的原文/ });
		expect(sectionToggle.getAttribute('aria-expanded')).toBe('false');
		expect(screen.queryByTestId('mentor-citation')).toBeNull();
		fireEvent.click(sectionToggle);
		expect(sectionToggle.getAttribute('aria-expanded')).toBe('true');
		expect(screen.getByText(/精读笔记\.md · 第 3 段/)).toBeTruthy();
		expect(screen.queryByText('张量是多重线性映射。')).toBeNull();
		fireEvent.click(screen.getByText(/精读笔记\.md · 第 3 段/));
		expect(screen.getByText('张量是多重线性映射。')).toBeTruthy();
		fireEvent.click(sectionToggle);
		expect(sectionToggle.getAttribute('aria-expanded')).toBe('false');
		expect(screen.queryByText('张量是多重线性映射。')).toBeNull();
	});

	it('外层已统一折叠时直接显示单条来源，不再重复整组开关', () => {
		render(
			<MemoryRouter>
				<MentorCitationList citations={[CITATION]} projectId="p-1" showDisclosure={false} />
			</MemoryRouter>,
		);
		expect(screen.queryByRole('button', { name: /本轮用到的原文/ })).toBeNull();
		const row = screen.getByText(/精读笔记\.md · 第 3 段/);
		expect(row).toBeTruthy();
		expect(screen.queryByText('张量是多重线性映射。')).toBeNull();
		fireEvent.click(row);
		expect(screen.getByText('张量是多重线性映射。')).toBeTruthy();
	});

	it('PDF 引用显示物理页，而不是段落序号', () => {
		renderList([{ ...CITATION, page: 2 }]);
		fireEvent.click(screen.getByRole('button', { name: /本轮用到的原文/ }));
		expect(screen.getByText(/精读笔记\.md · 第 2 页/)).toBeTruthy();
		expect(screen.queryByText(/第 3 段/)).toBeNull();
	});

	it('PDF 引用展开后按页显示当前原文', () => {
		mocks.segment = {
			...mocks.segment,
			data: {
				resourceId: 'r-1',
				resourceTitle: 'PDF',
				paragraphId: 'p2',
				text: '第二页正文',
				sourceName: 'reading.pdf',
				page: 2,
			},
		};
		renderList([{ ...CITATION, page: 2 }]);
		fireEvent.click(screen.getByRole('button', { name: /本轮用到的原文/ }));
		fireEvent.click(screen.getByText(/第 2 页/));
		expect(screen.getByText(/当前文件中的第 2 页/)).toBeTruthy();
	});

	it('展开后显示服务端当前的原文段落', () => {
		mocks.segment = {
			...mocks.segment,
			data: {
				resourceId: 'r-1',
				resourceTitle: '精读笔记',
				paragraphId: 'p2',
				text: '张量是多重线性映射。',
				sourceName: '精读笔记.md',
			},
		};
		renderList();
		fireEvent.click(screen.getByRole('button', { name: /本轮用到的原文/ }));
		fireEvent.click(screen.getByText(/精读笔记\.md · 第 3 段/));
		expect(screen.getByText(/当前文件中的第 3 段/)).toBeTruthy();
		expect(screen.queryByText(/引用与当前文件不再一致/)).toBeNull();
	});

	it('原文变化时明确提示引用已不一致', () => {
		mocks.segment = {
			...mocks.segment,
			data: {
				resourceId: 'r-1',
				resourceTitle: '精读笔记',
				paragraphId: 'p2',
				text: '这段文字已经被改写。',
				sourceName: '精读笔记.md',
			},
		};
		renderList();
		fireEvent.click(screen.getByRole('button', { name: /本轮用到的原文/ }));
		fireEvent.click(screen.getByText(/精读笔记\.md · 第 3 段/));
		expect(screen.getByText(/引用与当前文件不再一致/)).toBeTruthy();
	});

	it('展开时带上会话项目，引用只在项目内可核验', () => {
		mocks.segment = {
			...mocks.segment,
			data: {
				resourceId: 'r-1',
				resourceTitle: '精读笔记',
				paragraphId: 'p2',
				text: '张量是多重线性映射。',
				sourceName: '精读笔记.md',
			},
		};
		renderList();
		fireEvent.click(screen.getByRole('button', { name: /本轮用到的原文/ }));
		fireEvent.click(screen.getByText(/精读笔记\.md · 第 3 段/));
		const call = mocks.calls.at(-1);
		expect(call?.[0]).toBe('r-1');
		expect(call?.[1]).toBe('p2');
		expect(call?.[2]).toBe('p-1');
	});

	it('原文不可读时说明原因并保留资料入口', () => {
		mocks.segment = {
			...mocks.segment,
			isError: true,
			error: new Error('当前只支持 TXT 或 Markdown 原文'),
		};
		renderList();
		fireEvent.click(screen.getByRole('button', { name: /本轮用到的原文/ }));
		fireEvent.click(screen.getByText(/精读笔记\.md · 第 3 段/));
		expect(screen.getByText(/原文暂不可读/)).toBeTruthy();
		const link = screen.getByText('打开资料页 / 下载原文件');
		expect(link.getAttribute('href')).toBe('/library/r-1');
	});
});
