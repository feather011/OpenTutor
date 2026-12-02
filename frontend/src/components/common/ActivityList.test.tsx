// @vitest-environment jsdom
/**
 * 活动列表的展示语义。
 *
 * 关键一条：项目被删除后，活动仍要可读——用发生时的项目名快照渲染，
 * 但**不渲染链接**（链接会指向不存在的项目页）。
 */

import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';

import { ActivityList } from '@/components/common/ActivityList';
import type { ActivityEvent, LearningProject } from '@/domain/learning';

const PROJECT: LearningProject = {
	id: 'p-1',
	name: '线性代数',
	goal: '',
	description: '',
	subject: '数学',
	status: 'active',
	createdAt: '2026-10-20T00:00:00.000Z',
	updatedAt: '2026-10-20T00:00:00.000Z',
	progress: {
		percent: 0,
		basis: 'mock',
		updatedAt: '2026-10-20T00:00:00.000Z',
		evidenceCount: 0,
		summary: '',
	},
	resourceIds: [],
	knowledgeNodeIds: [],
	taskIds: [],
	assessmentIds: [],
	mentorSessionIds: [],
	relationsAvailability: {
		resourceIds: 'available',
		knowledgeNodeIds: 'available',
		taskIds: 'unavailable',
		assessmentIds: 'available',
		mentorSessionIds: 'unavailable',
	},
};

function activity(overrides: Partial<ActivityEvent> = {}): ActivityEvent {
	return {
		id: 'act-1',
		projectId: 'p-1',
		projectName: '线性代数',
		kind: 'task',
		title: '完成了任务「读第 2 章」',
		detail: '任务已标记为完成',
		occurredAt: '2026-11-22T00:00:00.000Z',
		...overrides,
	};
}

function renderList(activities: ActivityEvent[], projects: LearningProject[] = [PROJECT]) {
	return render(
		<MemoryRouter>
			<ActivityList activities={activities} projects={projects} />
		</MemoryRouter>,
	);
}

afterEach(() => {
	cleanup();
});

describe('活动列表', () => {
	it('项目仍在时整行可点击，并显示项目名', () => {
		renderList([activity()]);

		expect(screen.getByText('完成了任务「读第 2 章」')).toBeTruthy();
		expect(screen.getByText(/线性代数 · 任务已标记为完成/)).toBeTruthy();
		const link = screen.getByRole('link');
		expect(link.getAttribute('href')).toBe('/projects/p-1');
	});

	it('项目已删除时用快照名展示，且不渲染链接', () => {
		renderList([activity({ projectName: '已删除的项目' })], []);

		expect(screen.getByText(/已删除的项目 · 任务已标记为完成/)).toBeTruthy();
		expect(screen.queryByRole('link')).toBeNull();
		expect(screen.queryByText(/p-1/)).toBeNull();
	});

	it('没有项目上下文的操作（projectId 为空）也不渲染链接', () => {
		renderList([activity({ projectId: null, projectName: '' })], []);

		expect(screen.getByText(/未归属项目/)).toBeTruthy();
		expect(screen.queryByRole('link')).toBeNull();
	});

	it('结果描述会跟在说明后面（例如评估得分）', () => {
		renderList([
			activity({
				kind: 'assessment',
				title: '完成了评估「阶段自测」',
				detail: '作答已提交，结果已记录为学习证据',
				outcome: '得分 2 / 2',
			}),
		]);

		expect(screen.getByText(/得分 2 \/ 2/)).toBeTruthy();
		expect(screen.getByText('评估')).toBeTruthy();
	});

	it('新领域（项目 / 知识结构）有对应的分类标签', () => {
		renderList([
			activity({ id: 'a1', kind: 'project', title: '创建了项目「线性代数」' }),
			activity({ id: 'a2', kind: 'knowledge', title: '创建了知识点「向量」' }),
		]);

		expect(screen.getByText('项目')).toBeTruthy();
		expect(screen.getByText('知识结构')).toBeTruthy();
	});

	it('空列表给出空状态', () => {
		renderList([]);

		expect(screen.getByText('还没有学习活动')).toBeTruthy();
	});
});
