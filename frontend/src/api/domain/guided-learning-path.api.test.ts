import { afterEach, describe, expect, it, vi } from 'vitest';

import { getLearningPathExecution } from '@/api/domain/guided-learning-path.api';

const PAYLOAD = {
	draftId: 'd-1',
	projectId: 'p-1',
	goal: '掌握特征值',
	appliedVersion: 3,
	appliedAt: '2026-12-06T00:00:00.000Z',
	steps: [
		{
			stepId: 'step-1',
			position: 0,
			title: '阅读第一段',
			objective: '理解特征向量。',
			estimatedMinutes: 30,
			originalPlannedDate: '2026-12-06',
			currentPlannedDate: '2026-12-13',
			node: {
				id: 'node-1',
				state: 'available',
				title: '阅读第一段',
				objective: '理解特征向量。',
				chapterId: 'c-1',
				chapterTitle: '学习路径',
			},
			task: {
				id: 'task-1',
				state: 'available',
				title: '阅读第一段',
				status: 'done',
				completedAt: '2026-12-06T10:00:00.000Z',
			},
			planEntry: { id: 'plan-1', state: 'available', plannedDate: '2026-12-13' },
			resources: [{ id: 'r-1', state: 'available', title: '笔记' }],
			evidence: {
				state: 'recorded',
				mastery: {
					level: 'familiar',
					percent: 80,
					basis: 'recorded',
					display: 'aggregate-with-shared',
				},
				assessments: [
					{
						id: 'a-1',
						title: '阶段自测',
						score: 8,
						maxScore: 10,
						percent: 80,
						completedAt: '2026-12-06T10:00:00.000Z',
						coveredNodeCount: 2,
						shared: true,
					},
				],
				practice: {
					itemCount: 1,
					attemptCount: 2,
					correctAttemptCount: 1,
					lastAnsweredAt: '2026-12-06T11:00:00.000Z',
					lastCorrect: true,
					items: [
						{
							id: 'qb-1',
							prompt: '特征向量方向会怎样？',
							attemptCount: 2,
							correctAttemptCount: 1,
							lastAnsweredAt: '2026-12-06T11:00:00.000Z',
							lastCorrect: true,
						},
					],
				},
			},
		},
	],
	suggestions: [
		{ code: 'completed-without-evidence', stepId: 'step-1', reason: '尚未评估' },
	],
};

function respond(body: unknown, status = 200) {
	const fetchMock = vi.fn().mockResolvedValue(
		new Response(JSON.stringify(body), {
			status,
			headers: { 'content-type': 'application/json' },
		}),
	);
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('getLearningPathExecution', () => {
	it('requests the draft execution endpoint with today and parses the snapshot', async () => {
		const fetchMock = respond(PAYLOAD);

		const execution = await getLearningPathExecution('d-1', '2026-12-06');

		const [url] = fetchMock.mock.calls[0] as [string];
		expect(url).toContain('/learning-path/drafts/d-1/execution');
		expect(url).toContain('today=2026-12-06');
		expect(execution.steps[0]?.originalPlannedDate).toBe('2026-12-06');
		expect(execution.steps[0]?.currentPlannedDate).toBe('2026-12-13');
		expect(execution.steps[0]?.evidence.mastery?.display).toBe(
			'aggregate-with-shared',
		);
		expect(execution.steps[0]?.evidence.practice.attemptCount).toBe(2);
		expect(execution.steps[0]?.evidence.practice.items[0]?.id).toBe('qb-1');
		expect(execution.suggestions[0]?.code).toBe('completed-without-evidence');
	});

	it('rejects an unknown evidence state instead of showing partial data', async () => {
		respond({
			...PAYLOAD,
			steps: [
				{
					...PAYLOAD.steps[0],
					evidence: { ...PAYLOAD.steps[0]?.evidence, state: 'maybe' },
				},
			],
		});

		await expect(getLearningPathExecution('d-1')).rejects.toThrow(
			'执行视图证据字段无效',
		);
	});
});
