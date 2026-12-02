// @vitest-environment jsdom
/**
 * 从资源侧管理「关联知识点」。
 *
 * 关系只有一条写路径（节点侧的 `resourceIds`），因此对话框按差集只对
 * 真正变化的节点发请求；候选也只包含资源已挂项目下的知识点。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ResourceNodesDialog } from '@/components/knowledge/ResourceNodesDialog';
import type { KnowledgeNode, Resource } from '@/domain/learning';

const mocks = vi.hoisted(() => ({
	updateNode: vi.fn(),
	knowledgeAvailability: 'mock' as 'mock' | 'api' | 'not-implemented',
	resourcesAvailability: 'mock' as 'mock' | 'api' | 'not-implemented',
}));

vi.mock('sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/hooks/use-learning-data', () => ({
	useUpdateKnowledgeNode: () => ({ mutateAsync: mocks.updateNode, isPending: false }),
	useDomainAvailability: (domain: string) =>
		domain === 'knowledge' ? mocks.knowledgeAvailability : mocks.resourcesAvailability,
}));

class ResizeObserverStub {
	observe(): void {}
	unobserve(): void {}
	disconnect(): void {}
}

const RESOURCE: Resource = {
	id: 'r-1',
	title: '线性代数教材',
	type: 'document',
	category: '教材',
	sourceName: 'MIT OCW',
	updatedAt: '2026-10-20T00:00:00.000Z',
	projectIds: ['p-1'],
	modelSummary: '',
	summaryBasis: 'none',
	keywords: [],
};

function node(overrides: Partial<KnowledgeNode> = {}): KnowledgeNode {
	return {
		id: 'n-1',
		chapterId: 'ch-1',
		projectId: 'p-1',
		title: '向量',
		objective: '',
		position: 0,
		prerequisiteIds: [],
		resourceIds: [],
		...overrides,
	};
}

const NODES = [
	node({ id: 'n-1', title: '未关联的节点' }),
	node({ id: 'n-2', title: '已关联的节点', resourceIds: ['r-1'] }),
	node({ id: 'n-3', title: '别的项目的节点', projectId: 'p-2' }),
];

function renderDialog(resource: Resource = RESOURCE) {
	return render(
		<ResourceNodesDialog
			open
			onOpenChange={() => {}}
			resource={resource}
			nodes={NODES}
		/>,
	);
}

beforeEach(() => {
	vi.stubGlobal('ResizeObserver', ResizeObserverStub);
	mocks.updateNode.mockReset();
	mocks.knowledgeAvailability = 'mock';
	mocks.resourcesAvailability = 'mock';
});

afterEach(() => {
	cleanup();
});

describe('资源 → 知识点关联', () => {
	it('候选只包含资源已挂项目下的知识点', () => {
		renderDialog();

		expect(screen.getByText('未关联的节点')).toBeTruthy();
		expect(screen.getByText('已关联的节点')).toBeTruthy();
		expect(screen.queryByText('别的项目的节点')).toBeNull();
	});

	it('保存时只对发生变化的节点发请求', async () => {
		mocks.updateNode.mockResolvedValue(node());
		renderDialog();

		fireEvent.click(screen.getByRole('checkbox', { name: '关联知识点「未关联的节点」' }));
		fireEvent.click(screen.getByRole('checkbox', { name: '关联知识点「已关联的节点」' }));
		fireEvent.click(screen.getByRole('button', { name: '保存关联' }));

		await waitFor(() => expect(mocks.updateNode).toHaveBeenCalledTimes(2));
		expect(mocks.updateNode).toHaveBeenCalledWith({
			nodeId: 'n-1',
			patch: { resourceIds: ['r-1'] },
		});
		expect(mocks.updateNode).toHaveBeenCalledWith({
			nodeId: 'n-2',
			patch: { resourceIds: [] },
		});
	});

	it('资源没有归属任何项目时说明原因，而不是给一个空选择框', () => {
		renderDialog({ ...RESOURCE, projectIds: [] });

		expect(screen.getByTestId('resource-nodes-no-project')).toBeTruthy();
		expect(screen.getByText(/这份资料还没有归属任何学习项目/)).toBeTruthy();
	});
});

describe('数据源不一致', () => {
	it('知识结构与资源来自不同数据源时说明原因，不给出误导性的空候选', () => {
		mocks.knowledgeAvailability = 'api';
		mocks.resourcesAvailability = 'mock';
		renderDialog();

		expect(screen.getByTestId('knowledge-resource-source-mismatch')).toBeTruthy();
		expect(screen.getByText(/不能建立关联/)).toBeTruthy();
		expect(screen.queryByText('未关联的节点')).toBeNull();
		expect((screen.getByRole('button', { name: '保存关联' }) as HTMLButtonElement).disabled).toBe(
			true,
		);
	});
});
