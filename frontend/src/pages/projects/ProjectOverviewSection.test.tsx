// @vitest-environment jsdom
/**
 * 项目概览的活动展示：读的是**该项目**的活动，并逐领域标注来源。
 *
 * 这里只验证展示位置（第三条），活动列表本身的展示语义由
 * `ActivityList.test.tsx` 覆盖。
 */

import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DomainAvailability } from '@/api/domain/learning';
import type { LearningProject } from '@/domain/learning';
import { ProjectOverviewSection } from '@/pages/projects/project-sections';

type QueryState = {
	data: unknown;
	isLoading: boolean;
	isError: boolean;
	error: unknown;
	refetch: ReturnType<typeof vi.fn>;
};

function makeQuery(overrides: Partial<QueryState> = {}): QueryState {
	return {
		data: [],
		isLoading: false,
		isError: false,
		error: null,
		refetch: vi.fn(),
		...overrides,
	};
}

const mocks = vi.hoisted(() => ({
	tasks: makeQuery(),
	activities: makeQuery(),
	assessments: makeQuery(),
	resources: makeQuery(),
	nodes: makeQuery(),
	projects: makeQuery(),
	availability: 'api' as DomainAvailability,
}));

vi.mock('@/auth/session', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@/auth/session')>();
	return { ...actual, useSession: () => 'test-user' };
});

vi.mock('@/hooks/use-learning-data', () => ({
	useLearningTasksByProject: () => mocks.tasks,
	useLearningActivitiesByProject: () => mocks.activities,
	useLearningAssessmentsByProject: () => mocks.assessments,
	useLearningResourcesByProject: () => mocks.resources,
	useLearningKnowledgeNodesByProject: () => mocks.nodes,
	useLearningProjects: () => mocks.projects,
	// 活动故意配置成 mock：来源标注应当逐领域列出，而不是一句「真实数据」。
	useDomainAvailability: (domain: string) => (domain === 'activities' ? 'mock' : 'api'),
}));

const PROJECT: LearningProject = {
	id: 'p-1',
	name: '线性代数',
	goal: '掌握特征值',
	description: '',
	subject: '数学',
	status: 'active',
	createdAt: '2026-10-20T00:00:00.000Z',
	updatedAt: '2026-10-20T00:00:00.000Z',
	progress: {
		percent: 0,
		basis: 'estimated',
		updatedAt: '2026-10-20T00:00:00.000Z',
		evidenceCount: 0,
		summary: '暂无学习证据。',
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

function renderSection() {
	return render(
		<MemoryRouter>
			<ProjectOverviewSection project={PROJECT} />
		</MemoryRouter>,
	);
}

beforeEach(() => {
	mocks.tasks = makeQuery();
	mocks.activities = makeQuery();
	mocks.assessments = makeQuery();
	mocks.resources = makeQuery();
	mocks.nodes = makeQuery();
	mocks.projects = makeQuery({ data: [PROJECT] });
	mocks.availability = 'api';
});

afterEach(() => {
	cleanup();
});

describe('项目概览的活动', () => {
	it('展示该项目的活动并链接回项目', () => {
		mocks.activities = makeQuery({
			data: [
				{
					id: 'act-1',
					projectId: 'p-1',
					projectName: '线性代数',
					kind: 'task',
					title: '完成了任务「读第 2 章」',
					detail: '任务已标记为完成',
					occurredAt: '2026-11-22T00:00:00.000Z',
				},
			],
		});
		renderSection();

		const title = screen.getByText('完成了任务「读第 2 章」');
		expect(title.closest('a')?.getAttribute('href')).toBe('/projects/p-1');
	});

	it('加载中显示加载态，不提前断言「还没有活动」', () => {
		mocks.activities = makeQuery({ isLoading: true });
		renderSection();

		expect(screen.getByTestId('overview-activities-loading')).toBeTruthy();
		expect(screen.queryByText('这个项目还没有活动记录')).toBeNull();
	});

	it('活动领域失败时不显示成「还没有学习活动」', () => {
		mocks.activities = makeQuery({
			isError: true,
			error: new Error('boom'),
		});
		renderSection();

		expect(screen.queryByText('还没有学习活动')).toBeNull();
		expect(screen.getAllByTestId('query-error-state').length).toBeGreaterThan(0);
	});

	it('来源标注包含活动领域', () => {
		renderSection();

		const notice = screen.getByTestId('source-notice');
		expect(notice.textContent).toContain('活动：演示数据');
		expect(notice.textContent).toContain('项目：真实数据');
	});
});
