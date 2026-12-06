import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import * as pathApi from '@/api/domain/guided-learning-path.api';
import { useSession } from '@/auth/session';
import type {
	LearningPathDraft,
	LearningPathDraftInput,
	LearningPathStep,
} from '@/domain/guided-learning-path';

const draftPrefix = (userId: string | null) => ['guided-learning-path', userId ?? ''] as const;
const draftKey = (userId: string | null, projectId: string) =>
	[...draftPrefix(userId), projectId] as const;

export function useLearningPathDrafts(projectId: string) {
	const userId = useSession();
	return useQuery({
		queryKey: draftKey(userId, projectId),
		queryFn: () => pathApi.listLearningPathDrafts(projectId),
		enabled: Boolean(userId && projectId),
		staleTime: 0,
	});
}

function usePathMutation<TInput>(mutationFn: (input: TInput) => Promise<LearningPathDraft>) {
	const userId = useSession();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn,
		onSuccess: (draft) => {
			queryClient.setQueryData<LearningPathDraft[]>(draftKey(userId, draft.projectId), (current) => [
				draft,
				...(current ?? []).filter((item) => item.id !== draft.id),
			]);
			void queryClient.invalidateQueries({ queryKey: draftPrefix(userId) });
		},
	});
}

export function useCreateLearningPathDraft() {
	return usePathMutation((input: LearningPathDraftInput) => pathApi.createLearningPathDraft(input));
}

export function useUpdateLearningPathDraft() {
	return usePathMutation(({ draft, patch }: {
		draft: LearningPathDraft;
		patch: Pick<LearningPathDraft, 'goal' | 'timeframe' | 'studyEffort'>;
	}) => pathApi.updateLearningPathDraft(draft, patch));
}

export function useApplyLearningPath() {
	const userId = useSession();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ draft }: { draft: LearningPathDraft }) =>
			pathApi.applyLearningPathDraft(draft),
		onSuccess: () => {
			// The result is rendered from the mutation/local snapshot; the draft
			// query must reload so refresh also sees appliedResult.
			void queryClient.invalidateQueries({ queryKey: draftPrefix(userId) });
			void queryClient.invalidateQueries();
		},
	});
}

export function useSetLearningPathSources() {
	return usePathMutation(({ draft, resourceIds, candidateIds }: {
		draft: LearningPathDraft;
		resourceIds: string[];
		candidateIds: string[];
	}) => pathApi.setLearningPathSources(draft, resourceIds, candidateIds));
}

export function useGenerateLearningPathSteps() {
	return usePathMutation(({ draft }: { draft: LearningPathDraft }) =>
		pathApi.generateLearningPathSteps(draft),
	);
}

export function useUpdateLearningPathSteps() {
	return usePathMutation(({ draft, steps }: { draft: LearningPathDraft; steps: Array<Omit<LearningPathStep, 'sources'>> }) =>
		pathApi.updateLearningPathSteps(draft, steps),
	);
}

export function useAddLearningPathLink() {
	return usePathMutation(({ draft, url, title }: { draft: LearningPathDraft; url: string; title: string }) =>
		pathApi.addLearningPathLink(draft, url, title),
	);
}

export function useImportLearningPathUrl() {
	return usePathMutation(({ draft, url }: { draft: LearningPathDraft; url: string }) =>
		pathApi.importLearningPathUrl(draft, url),
	);
}

export function useUploadLearningPathFile() {
	return usePathMutation(({ draft, file }: { draft: LearningPathDraft; file: File }) =>
		pathApi.uploadLearningPathFile(draft, file),
	);
}

export function useRemoveLearningPathCandidate() {
	return usePathMutation(({ draft, candidateId }: { draft: LearningPathDraft; candidateId: string }) =>
		pathApi.removeLearningPathCandidate(draft, candidateId),
	);
}

export function useLearningPathExecution(draft: LearningPathDraft | null | undefined) {
	const userId = useSession();
	return useQuery({
		queryKey: [
			...draftPrefix(userId),
			'execution',
			draft?.id ?? '',
			draft?.appliedVersion ?? 0,
		],
		queryFn: () => pathApi.getLearningPathExecution(draft!.id),
		enabled: Boolean(userId && draft && draft.status === 'applied'),
		staleTime: 0,
	});
}
