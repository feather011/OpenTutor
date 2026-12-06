export interface LearningPathCandidate {
	id: string;
	kind: 'link' | 'upload' | 'url_file';
	title: string;
	sourceUrl: string | null;
	resolvedUrl: string | null;
	filename: string | null;
	contentType: string | null;
	sizeBytes: number;
	sha256: string | null;
	status: 'link_pending' | 'validated';
	createdAt: string;
}

export interface LearningPathSource {
	kind: 'resource' | 'candidate';
	id: string;
	paragraphId: string;
	sourceName: string;
	page?: number | null;
}

export interface LearningPathStep {
	id: string;
	title: string;
	objective: string;
	estimatedMinutes: number;
	plannedDate: string | null;
	prerequisiteIds: string[];
	sources: LearningPathSource[];
}

export interface LearningPathApplyResult {
	draftId: string;
	version: number;
	chapterId: string;
	resourceIds: string[];
	nodeIds: Record<string, string>;
	taskIds: Record<string, string>;
	planEntryIds: Record<string, string>;
	artifactIds: string[];
}

export interface LearningPathDraft {
	id: string;
	projectId: string;
	goal: string;
	timeframe: string;
	studyEffort: string;
	querySuggestions: string[];
	selectedResourceIds: string[];
	selectedCandidateIds: string[];
	steps: LearningPathStep[];
	stepsStale: boolean;
	candidates: LearningPathCandidate[];
	status: 'draft' | 'applying' | 'applied';
	appliedVersion?: number | null;
	appliedAt?: string | null;
	appliedResult?: LearningPathApplyResult | null;
	version: number;
	createdAt: string;
	updatedAt: string;
}

export interface LearningPathDraftInput {
	projectId: string;
	goal: string;
	timeframe: string;
	studyEffort: string;
}

export type LearningPathExecutionEntityState =
	| 'available'
	| 'deleted'
	| 'moved'
	| 'out-of-project'
	| 'removed';

export interface LearningPathExecutionNode {
	id: string;
	state: 'available' | 'deleted' | 'moved';
	title: string;
	objective: string;
	chapterId: string | null;
	chapterTitle: string | null;
}

export interface LearningPathExecutionTask {
	id: string;
	state: 'available' | 'deleted';
	title: string;
	status: 'todo' | 'in-progress' | 'done' | null;
	completedAt: string | null;
}

export interface LearningPathExecutionPlan {
	id: string | null;
	state: 'available' | 'removed';
	plannedDate: string | null;
}

export interface LearningPathExecutionResource {
	id: string;
	state: 'available' | 'deleted' | 'out-of-project';
	title: string;
}

export interface LearningPathExecutionAssessment {
	id: string;
	title: string;
	score: number;
	maxScore: number;
	percent: number;
	completedAt: string;
	coveredNodeCount: number;
	shared: boolean;
}

export interface LearningPathExecutionPracticeItem {
	id: string;
	prompt: string;
	attemptCount: number;
	correctAttemptCount: number;
	lastAnsweredAt: string;
	lastCorrect: boolean;
}

export interface LearningPathExecutionPractice {
	itemCount: number;
	attemptCount: number;
	correctAttemptCount: number;
	lastAnsweredAt: string | null;
	lastCorrect: boolean | null;
	items: LearningPathExecutionPracticeItem[];
}

export interface LearningPathExecutionMastery {
	level: 'learning' | 'familiar' | 'mastered';
	percent: number;
	basis: string;
	display: 'node' | 'aggregate-with-shared';
}

export interface LearningPathExecutionEvidence {
	state: 'recorded' | 'not-assessed' | 'node-missing';
	mastery: LearningPathExecutionMastery | null;
	assessments: LearningPathExecutionAssessment[];
	practice: LearningPathExecutionPractice;
}

export interface LearningPathExecutionStep {
	stepId: string;
	position: number;
	title: string;
	objective: string;
	estimatedMinutes: number;
	originalPlannedDate: string | null;
	currentPlannedDate: string | null;
	node: LearningPathExecutionNode | null;
	task: LearningPathExecutionTask | null;
	planEntry: LearningPathExecutionPlan | null;
	resources: LearningPathExecutionResource[];
	evidence: LearningPathExecutionEvidence;
}

export interface LearningPathExecutionSuggestion {
	code: string;
	stepId: string;
	reason: string;
}

export interface LearningPathExecution {
	draftId: string;
	projectId: string;
	goal: string;
	appliedVersion: number | null;
	appliedAt: string | null;
	steps: LearningPathExecutionStep[];
	suggestions: LearningPathExecutionSuggestion[];
}
