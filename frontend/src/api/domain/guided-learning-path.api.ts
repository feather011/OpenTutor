import { invalidResponse, isRecord, requestJson } from '@/api/http';
import type {
	LearningPathCandidate,
	LearningPathApplyResult,
	LearningPathDraft,
	LearningPathDraftInput,
	LearningPathExecution,
	LearningPathExecutionAssessment,
	LearningPathExecutionEvidence,
	LearningPathExecutionNode,
	LearningPathExecutionPlan,
	LearningPathExecutionPractice,
	LearningPathExecutionPracticeItem,
	LearningPathExecutionResource,
	LearningPathExecutionStep,
	LearningPathExecutionSuggestion,
	LearningPathExecutionTask,
	LearningPathSource,
	LearningPathStep,
} from '@/domain/guided-learning-path';

function parseCandidate(value: unknown): LearningPathCandidate {
	if (!isRecord(value)) throw invalidResponse('学习路径候选不是对象');
	const kind = value.kind;
	const status = value.status;
	if (
		typeof value.id !== 'string' ||
		(kind !== 'link' && kind !== 'upload' && kind !== 'url_file') ||
		typeof value.title !== 'string' ||
		(status !== 'link_pending' && status !== 'validated') ||
		typeof value.sizeBytes !== 'number' ||
		typeof value.createdAt !== 'string'
	) {
		throw invalidResponse('学习路径候选字段无效');
	}
	return {
		id: value.id,
		kind,
		title: value.title,
		sourceUrl: optionalString(value.sourceUrl),
		resolvedUrl: optionalString(value.resolvedUrl),
		filename: optionalString(value.filename),
		contentType: optionalString(value.contentType),
		sizeBytes: value.sizeBytes,
		sha256: optionalString(value.sha256),
		status,
		createdAt: value.createdAt,
	};
}

function parseSource(value: unknown): LearningPathSource {
	if (!isRecord(value)) throw invalidResponse('学习路径来源不是对象');
	if (
		(value.kind !== 'resource' && value.kind !== 'candidate') ||
		typeof value.id !== 'string' ||
		typeof value.paragraphId !== 'string' ||
		typeof value.sourceName !== 'string'
	) {
		throw invalidResponse('学习路径来源字段无效');
	}
	return {
		kind: value.kind,
		id: value.id,
		paragraphId: value.paragraphId,
		sourceName: value.sourceName,
		page: typeof value.page === 'number' ? value.page : null,
	};
}

function parseStep(value: unknown): LearningPathStep {
	if (!isRecord(value)) throw invalidResponse('学习路径步骤不是对象');
	if (
		typeof value.id !== 'string' ||
		typeof value.title !== 'string' ||
		typeof value.objective !== 'string' ||
		typeof value.estimatedMinutes !== 'number' ||
		!Array.isArray(value.prerequisiteIds) ||
		!value.prerequisiteIds.every((item) => typeof item === 'string') ||
		!Array.isArray(value.sources)
	) {
		throw invalidResponse('学习路径步骤字段无效');
	}
	return {
		id: value.id,
		title: value.title,
		objective: value.objective,
		estimatedMinutes: value.estimatedMinutes,
		plannedDate: typeof value.plannedDate === 'string' ? value.plannedDate : null,
		prerequisiteIds: value.prerequisiteIds,
		sources: value.sources.map(parseSource),
	};
}

function parseApplyResult(value: unknown): LearningPathApplyResult {
	if (!isRecord(value)) throw invalidResponse('应用结果不是对象');
	if (
		typeof value.draftId !== 'string' ||
		typeof value.version !== 'number' ||
		typeof value.chapterId !== 'string' ||
		!Array.isArray(value.resourceIds) ||
		!value.resourceIds.every((item) => typeof item === 'string') ||
		!isRecord(value.nodeIds) ||
		!isRecord(value.taskIds) ||
		!isRecord(value.planEntryIds) ||
		!Array.isArray(value.artifactIds) ||
		!value.artifactIds.every((item) => typeof item === 'string')
	) {
		throw invalidResponse('应用结果字段无效');
	}
	const stringMap = (raw: Record<string, unknown>) =>
		Object.fromEntries(Object.entries(raw).map(([key, item]) => [key, String(item)]));
	return {
		draftId: value.draftId,
		version: value.version,
		chapterId: value.chapterId,
		resourceIds: value.resourceIds,
		nodeIds: stringMap(value.nodeIds),
		taskIds: stringMap(value.taskIds),
		planEntryIds: stringMap(value.planEntryIds),
		artifactIds: value.artifactIds,
	};
}

function parseDraft(value: unknown): LearningPathDraft {
	if (!isRecord(value)) throw invalidResponse('学习路径草稿不是对象');
	if (
		typeof value.id !== 'string' ||
		typeof value.projectId !== 'string' ||
		typeof value.goal !== 'string' ||
		typeof value.timeframe !== 'string' ||
		typeof value.studyEffort !== 'string' ||
		!Array.isArray(value.querySuggestions) ||
		!value.querySuggestions.every((item) => typeof item === 'string') ||
		!Array.isArray(value.selectedResourceIds) ||
		!value.selectedResourceIds.every((item) => typeof item === 'string') ||
		!Array.isArray(value.selectedCandidateIds) ||
		!value.selectedCandidateIds.every((item) => typeof item === 'string') ||
		!Array.isArray(value.steps) ||
		typeof value.stepsStale !== 'boolean' ||
		!Array.isArray(value.candidates) ||
		(value.status !== 'draft' && value.status !== 'applying' && value.status !== 'applied') ||
		typeof value.version !== 'number' ||
		typeof value.createdAt !== 'string' ||
		typeof value.updatedAt !== 'string'
	) {
		throw invalidResponse('学习路径草稿字段无效');
	}
	return {
		id: value.id,
		projectId: value.projectId,
		goal: value.goal,
		timeframe: value.timeframe,
		studyEffort: value.studyEffort,
		querySuggestions: value.querySuggestions,
		selectedResourceIds: value.selectedResourceIds,
		selectedCandidateIds: value.selectedCandidateIds,
		steps: value.steps.map(parseStep),
		stepsStale: value.stepsStale,
		candidates: value.candidates.map(parseCandidate),
		status: value.status,
		appliedVersion: typeof value.appliedVersion === 'number' ? value.appliedVersion : null,
		appliedAt: typeof value.appliedAt === 'string' ? value.appliedAt : null,
		appliedResult: isRecord(value.appliedResult) ? parseApplyResult(value.appliedResult) : null,
		version: value.version,
		createdAt: value.createdAt,
		updatedAt: value.updatedAt,
	};
}

function optionalString(value: unknown): string | null {
	return typeof value === 'string' ? value : null;
}

const base = '/learning-path/drafts';

export async function listLearningPathDrafts(projectId: string): Promise<LearningPathDraft[]> {
	const raw = await requestJson({
		method: 'GET',
		path: base,
		query: { projectId },
	});
	if (!Array.isArray(raw)) throw invalidResponse('学习路径草稿列表不是数组');
	return raw.map(parseDraft);
}

export async function createLearningPathDraft(input: LearningPathDraftInput) {
	return parseDraft(
		await requestJson({ method: 'POST', path: base, body: input }),
	);
}

export async function updateLearningPathDraft(
	draft: LearningPathDraft,
	patch: Pick<LearningPathDraft, 'goal' | 'timeframe' | 'studyEffort'>,
) {
	return parseDraft(
		await requestJson({
			method: 'PATCH',
			path: `${base}/${encodeURIComponent(draft.id)}`,
			body: { ...patch, version: draft.version },
		}),
	);
}

export async function applyLearningPathDraft(draft: LearningPathDraft) {
	return parseApplyResult(
		await requestJson({
			method: 'POST',
			path: `${base}/${encodeURIComponent(draft.id)}/apply`,
			body: { version: draft.version },
		}),
	);
}

export async function setLearningPathSources(
	draft: LearningPathDraft,
	resourceIds: string[],
	candidateIds: string[],
) {
	return parseDraft(
		await requestJson({
			method: 'PUT',
			path: `${base}/${encodeURIComponent(draft.id)}/sources`,
			body: { resourceIds, candidateIds, version: draft.version },
		}),
	);
}

export async function generateLearningPathSteps(draft: LearningPathDraft) {
	return parseDraft(
		await requestJson({
			method: 'POST',
			path: `${base}/${encodeURIComponent(draft.id)}/generate`,
			body: { version: draft.version },
		}),
	);
}

export async function updateLearningPathSteps(
	draft: LearningPathDraft,
	steps: Array<Omit<LearningPathStep, 'sources'>>,
) {
	return parseDraft(
		await requestJson({
			method: 'PUT',
			path: `${base}/${encodeURIComponent(draft.id)}/steps`,
			body: { version: draft.version, steps },
		}),
	);
}

export async function addLearningPathLink(
	draft: LearningPathDraft,
	url: string,
	title = '',
) {
	return parseDraft(
		await requestJson({
			method: 'POST',
			path: `${base}/${encodeURIComponent(draft.id)}/candidates/links`,
			body: { url, title, version: draft.version },
		}),
	);
}

export async function importLearningPathUrl(draft: LearningPathDraft, url: string) {
	return parseDraft(
		await requestJson({
			method: 'POST',
			path: `${base}/${encodeURIComponent(draft.id)}/candidates/imports`,
			body: { url, version: draft.version },
		}),
	);
}

export async function uploadLearningPathFile(draft: LearningPathDraft, file: File) {
	const raw = await requestJson({
		method: 'POST',
		path: `${base}/${encodeURIComponent(draft.id)}/candidates/files`,
		query: { filename: file.name, version: String(draft.version) },
		binaryBody: file,
		contentType: 'application/octet-stream',
		extraHeaders: { 'X-File-Content-Type': file.type || 'application/octet-stream' },
	});
	return parseDraft(raw);
}

export async function removeLearningPathCandidate(
	draft: LearningPathDraft,
	candidateId: string,
) {
	return parseDraft(
		await requestJson({
			method: 'DELETE',
			path: `${base}/${encodeURIComponent(draft.id)}/candidates/${encodeURIComponent(candidateId)}`,
			query: { version: String(draft.version) },
		}),
	);
}

function parseExecutionNode(value: unknown): LearningPathExecutionNode | null {
	if (value === null || value === undefined) return null;
	if (!isRecord(value)) throw invalidResponse('执行视图知识点不是对象');
	if (
		typeof value.id !== 'string' ||
		(value.state !== 'available' && value.state !== 'deleted' && value.state !== 'moved') ||
		typeof value.title !== 'string' ||
		typeof value.objective !== 'string'
	) {
		throw invalidResponse('执行视图知识点字段无效');
	}
	return {
		id: value.id,
		state: value.state,
		title: value.title,
		objective: value.objective,
		chapterId: optionalString(value.chapterId),
		chapterTitle: optionalString(value.chapterTitle),
	};
}

function parseExecutionTask(value: unknown): LearningPathExecutionTask | null {
	if (value === null || value === undefined) return null;
	if (!isRecord(value)) throw invalidResponse('执行视图任务不是对象');
	if (
		typeof value.id !== 'string' ||
		(value.state !== 'available' && value.state !== 'deleted') ||
		typeof value.title !== 'string' ||
		(value.status !== null && value.status !== undefined &&
			value.status !== 'todo' && value.status !== 'in-progress' && value.status !== 'done')
	) {
		throw invalidResponse('执行视图任务字段无效');
	}
	return {
		id: value.id,
		state: value.state,
		title: value.title,
		status: value.status ?? null,
		completedAt: optionalString(value.completedAt),
	};
}

function parseExecutionPlan(value: unknown): LearningPathExecutionPlan | null {
	if (value === null || value === undefined) return null;
	if (!isRecord(value)) throw invalidResponse('执行视图计划不是对象');
	if (
		(value.state !== 'available' && value.state !== 'removed') ||
		(value.id !== null && typeof value.id !== 'string')
	) {
		throw invalidResponse('执行视图计划字段无效');
	}
	return {
		id: value.id ?? null,
		state: value.state,
		plannedDate: optionalString(value.plannedDate),
	};
}

function parseExecutionResource(value: unknown): LearningPathExecutionResource {
	if (!isRecord(value)) throw invalidResponse('执行视图资料不是对象');
	if (
		typeof value.id !== 'string' ||
		(value.state !== 'available' && value.state !== 'deleted' && value.state !== 'out-of-project') ||
		typeof value.title !== 'string'
	) {
		throw invalidResponse('执行视图资料字段无效');
	}
	return { id: value.id, state: value.state, title: value.title };
}

function parseExecutionAssessment(value: unknown): LearningPathExecutionAssessment {
	if (!isRecord(value)) throw invalidResponse('执行视图评估不是对象');
	if (
		typeof value.id !== 'string' ||
		typeof value.title !== 'string' ||
		typeof value.score !== 'number' ||
		typeof value.maxScore !== 'number' ||
		typeof value.percent !== 'number' ||
		typeof value.completedAt !== 'string' ||
		typeof value.coveredNodeCount !== 'number' ||
		typeof value.shared !== 'boolean'
	) {
		throw invalidResponse('执行视图评估字段无效');
	}
	return {
		id: value.id,
		title: value.title,
		score: value.score,
		maxScore: value.maxScore,
		percent: value.percent,
		completedAt: value.completedAt,
		coveredNodeCount: value.coveredNodeCount,
		shared: value.shared,
	};
}

function parseExecutionPracticeItem(value: unknown): LearningPathExecutionPracticeItem {
	if (!isRecord(value)) throw invalidResponse('执行视图练习题目不是对象');
	if (
		typeof value.id !== 'string' ||
		typeof value.prompt !== 'string' ||
		typeof value.attemptCount !== 'number' ||
		typeof value.correctAttemptCount !== 'number' ||
		typeof value.lastAnsweredAt !== 'string' ||
		typeof value.lastCorrect !== 'boolean'
	) {
		throw invalidResponse('执行视图练习题目字段无效');
	}
	return {
		id: value.id,
		prompt: value.prompt,
		attemptCount: value.attemptCount,
		correctAttemptCount: value.correctAttemptCount,
		lastAnsweredAt: value.lastAnsweredAt,
		lastCorrect: value.lastCorrect,
	};
}

function parseExecutionPractice(value: unknown): LearningPathExecutionPractice {
	if (!isRecord(value)) throw invalidResponse('执行视图练习记录不是对象');
	if (
		typeof value.itemCount !== 'number' ||
		typeof value.attemptCount !== 'number' ||
		typeof value.correctAttemptCount !== 'number' ||
		(value.lastCorrect !== null && value.lastCorrect !== undefined &&
			typeof value.lastCorrect !== 'boolean') ||
		!Array.isArray(value.items)
	) {
		throw invalidResponse('执行视图练习记录字段无效');
	}
	return {
		itemCount: value.itemCount,
		attemptCount: value.attemptCount,
		correctAttemptCount: value.correctAttemptCount,
		lastAnsweredAt: optionalString(value.lastAnsweredAt),
		lastCorrect: typeof value.lastCorrect === 'boolean' ? value.lastCorrect : null,
		items: value.items.map(parseExecutionPracticeItem),
	};
}

function parseExecutionEvidence(value: unknown): LearningPathExecutionEvidence {
	if (!isRecord(value)) throw invalidResponse('执行视图证据不是对象');
	if (
		(value.state !== 'recorded' && value.state !== 'not-assessed' && value.state !== 'node-missing') ||
		!Array.isArray(value.assessments)
	) {
		throw invalidResponse('执行视图证据字段无效');
	}
	let mastery: LearningPathExecutionEvidence['mastery'] = null;
	if (value.mastery !== null && value.mastery !== undefined) {
		if (
			!isRecord(value.mastery) ||
			(value.mastery.level !== 'learning' &&
				value.mastery.level !== 'familiar' &&
				value.mastery.level !== 'mastered') ||
			typeof value.mastery.percent !== 'number' ||
			typeof value.mastery.basis !== 'string' ||
			(value.mastery.display !== 'node' && value.mastery.display !== 'aggregate-with-shared')
		) {
			throw invalidResponse('执行视图掌握度字段无效');
		}
		mastery = {
			level: value.mastery.level,
			percent: value.mastery.percent,
			basis: value.mastery.basis,
			display: value.mastery.display,
		};
	}
	return {
		state: value.state,
		mastery,
		assessments: value.assessments.map(parseExecutionAssessment),
		practice: parseExecutionPractice(value.practice),
	};
}

function parseExecutionStep(value: unknown): LearningPathExecutionStep {
	if (!isRecord(value)) throw invalidResponse('执行视图步骤不是对象');
	if (
		typeof value.stepId !== 'string' ||
		typeof value.position !== 'number' ||
		typeof value.title !== 'string' ||
		typeof value.objective !== 'string' ||
		typeof value.estimatedMinutes !== 'number' ||
		!Array.isArray(value.resources)
	) {
		throw invalidResponse('执行视图步骤字段无效');
	}
	return {
		stepId: value.stepId,
		position: value.position,
		title: value.title,
		objective: value.objective,
		estimatedMinutes: value.estimatedMinutes,
		originalPlannedDate: optionalString(value.originalPlannedDate),
		currentPlannedDate: optionalString(value.currentPlannedDate),
		node: parseExecutionNode(value.node),
		task: parseExecutionTask(value.task),
		planEntry: parseExecutionPlan(value.planEntry),
		resources: value.resources.map(parseExecutionResource),
		evidence: parseExecutionEvidence(value.evidence),
	};
}

function parseExecutionSuggestion(value: unknown): LearningPathExecutionSuggestion {
	if (!isRecord(value)) throw invalidResponse('执行视图建议不是对象');
	if (
		typeof value.code !== 'string' ||
		typeof value.stepId !== 'string' ||
		typeof value.reason !== 'string'
	) {
		throw invalidResponse('执行视图建议字段无效');
	}
	return { code: value.code, stepId: value.stepId, reason: value.reason };
}

function parseExecution(value: unknown): LearningPathExecution {
	if (!isRecord(value)) throw invalidResponse('执行视图不是对象');
	if (
		typeof value.draftId !== 'string' ||
		typeof value.projectId !== 'string' ||
		typeof value.goal !== 'string' ||
		!Array.isArray(value.steps) ||
		!Array.isArray(value.suggestions)
	) {
		throw invalidResponse('执行视图字段无效');
	}
	return {
		draftId: value.draftId,
		projectId: value.projectId,
		goal: value.goal,
		appliedVersion: typeof value.appliedVersion === 'number' ? value.appliedVersion : null,
		appliedAt: optionalString(value.appliedAt),
		steps: value.steps.map(parseExecutionStep),
		suggestions: value.suggestions.map(parseExecutionSuggestion),
	};
}

export async function getLearningPathExecution(
	draftId: string,
	today?: string,
): Promise<LearningPathExecution> {
	return parseExecution(
		await requestJson({
			method: 'GET',
			path: `${base}/${encodeURIComponent(draftId)}/execution`,
			query: today ? { today } : undefined,
		}),
	);
}
