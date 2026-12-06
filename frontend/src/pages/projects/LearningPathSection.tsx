import {
	ArrowDownIcon,
	ArrowUpIcon,
	ExternalLinkIcon,
	FileUpIcon,
	PlusIcon,
	RefreshCwIcon,
	SearchIcon,
	Trash2Icon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type {
	LearningPathApplyResult,
	LearningPathDraft,
	LearningPathStep,
} from '@/domain/guided-learning-path';
import type { LearningProject, Resource } from '@/domain/learning';
import {
	useAddLearningPathLink,
	useApplyLearningPath,
	useCreateLearningPathDraft,
	useGenerateLearningPathSteps,
	useImportLearningPathUrl,
	useLearningPathDrafts,
	useLearningPathExecution,
	useRemoveLearningPathCandidate,
	useSetLearningPathSources,
	useUpdateLearningPathDraft,
	useUpdateLearningPathSteps,
	useUploadLearningPathFile,
} from '@/hooks/use-guided-learning-path';
import { useLearningResourcesByProject } from '@/hooks/use-learning-data';
import { LearningPathExecutionView } from '@/pages/projects/LearningPathExecutionView';

type SearchProvider = 'bing' | 'google' | 'baidu';
const EMPTY_DRAFTS: LearningPathDraft[] = [];
const READABLE_FILE = /\.(pdf|txt|md|markdown)$/i;

const SEARCH_PROVIDERS: Record<SearchProvider, { label: string; url: (query: string) => string }> = {
	bing: { label: 'Bing', url: (query) => `https://www.bing.com/search?q=${encodeURIComponent(query)}` },
	google: { label: 'Google', url: (query) => `https://www.google.com/search?q=${encodeURIComponent(query)}` },
	baidu: { label: '百度', url: (query) => `https://www.baidu.com/s?wd=${encodeURIComponent(query)}` },
};

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : '操作失败，请重试。';
}

function formatBytes(size: number): string {
	if (size < 1024) return `${size} B`;
	if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
	return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function readableResources(resources: Resource[]): Resource[] {
	return resources.filter((resource) => resource.file && READABLE_FILE.test(resource.file.name));
}

export function LearningPathSection({ project }: { project: LearningProject }) {
	const [draftId, setDraftId] = useState<string | null>(null);
	const [error, setError] = useState('');
	const [goal, setGoal] = useState('');
	const [timeframe, setTimeframe] = useState('4 周');
	const [studyEffort, setStudyEffort] = useState('每周 5 小时');
	const [provider, setProvider] = useState<SearchProvider>('bing');
	const [url, setUrl] = useState('');
	const [linkTitle, setLinkTitle] = useState('');
	const [selectedResourceIds, setSelectedResourceIds] = useState<string[]>([]);
	const [selectedCandidateIds, setSelectedCandidateIds] = useState<string[]>([]);
	const [stepDrafts, setStepDrafts] = useState<LearningPathStep[]>([]);
	const [regenerateOpen, setRegenerateOpen] = useState(false);
	const [applyOpen, setApplyOpen] = useState(false);
	const [applyVersion, setApplyVersion] = useState<number | null>(null);
	const [applyResult, setApplyResult] = useState<LearningPathApplyResult | null>(null);
	const [applyError, setApplyError] = useState('');
	const draftsQuery = useLearningPathDrafts(project.id);
	const resourcesQuery = useLearningResourcesByProject(project.id);
	const drafts = draftsQuery.data ?? EMPTY_DRAFTS;
	const draft = drafts.find((item) => item.id === draftId) ?? null;
	const executionQuery = useLearningPathExecution(draft);
	const resources = readableResources(resourcesQuery.data ?? []);
	const availableCandidates = draft?.candidates ?? [];
	const validatedCandidates = availableCandidates.filter((item) => item.status === 'validated');
	const activeDraftId = draft?.id;
	const activeDraftGoal = draft?.goal;
	const activeDraftTimeframe = draft?.timeframe;
	const activeDraftStudyEffort = draft?.studyEffort;
	const activeDraftVersion = draft?.version;
	const createMutation = useCreateLearningPathDraft();
	const updateMutation = useUpdateLearningPathDraft();
	const setSourcesMutation = useSetLearningPathSources();
	const generateMutation = useGenerateLearningPathSteps();
	const applyMutation = useApplyLearningPath();
	const updateStepsMutation = useUpdateLearningPathSteps();
	const addLinkMutation = useAddLearningPathLink();
	const importUrlMutation = useImportLearningPathUrl();
	const uploadMutation = useUploadLearningPathFile();
	const removeMutation = useRemoveLearningPathCandidate();
	const busy =
		createMutation.isPending ||
		applyMutation.isPending ||
		updateMutation.isPending ||
		setSourcesMutation.isPending ||
		generateMutation.isPending ||
		updateStepsMutation.isPending ||
		addLinkMutation.isPending ||
		importUrlMutation.isPending ||
		uploadMutation.isPending ||
		removeMutation.isPending;

	useEffect(() => {
		if (draftId === null && drafts[0]) setDraftId(drafts[0].id);
	}, [draftId, drafts]);

	useEffect(() => {
		if (!activeDraftId) return;
		setGoal(activeDraftGoal ?? '');
		setTimeframe(activeDraftTimeframe ?? '');
		setStudyEffort(activeDraftStudyEffort ?? '');
		setSelectedResourceIds(draft?.selectedResourceIds ?? []);
		setSelectedCandidateIds(draft?.selectedCandidateIds ?? []);
		setStepDrafts(draft?.steps ?? []);
	}, [
		activeDraftGoal,
		activeDraftId,
		activeDraftStudyEffort,
		activeDraftTimeframe,
		activeDraftVersion,
		draft?.selectedCandidateIds,
		draft?.selectedResourceIds,
		draft?.steps,
	]);

	const selectedProvider = SEARCH_PROVIDERS[provider];
	const applied = draft?.appliedResult ?? applyResult;
	const locked = Boolean(draft && (draft.status !== 'draft' || applied));
	const plannedStepCount = stepDrafts.filter((step) => step.plannedDate !== null).length;
	const evidenceCount = selectedResourceIds.length + selectedCandidateIds.length;

	useEffect(() => {
		if (draft?.appliedResult) setApplyResult(draft.appliedResult);
	}, [draft?.appliedResult]);

	const acceptDraft = (next: LearningPathDraft) => {
		setDraftId(next.id);
		setGoal(next.goal);
		setTimeframe(next.timeframe);
		setStudyEffort(next.studyEffort);
		setSelectedResourceIds(next.selectedResourceIds);
		setSelectedCandidateIds(next.selectedCandidateIds);
		setStepDrafts(next.steps);
		setApplyResult(next.appliedResult ?? null);
		setError('');
	};

	const createDraft = async () => {
		setError('');
		try {
			const created = await createMutation.mutateAsync({
				projectId: project.id,
				goal,
				timeframe,
				studyEffort,
			});
			acceptDraft(created);
			toast.success('学习目标已保存为草稿');
		} catch (cause) {
			setError(errorMessage(cause));
		}
	};

	const saveDraft = async () => {
		if (!draft) return;
		setError('');
		try {
			acceptDraft(await updateMutation.mutateAsync({ draft, patch: { goal, timeframe, studyEffort } }));
			toast.success('草稿已保存');
		} catch (cause) {
			setError(errorMessage(cause));
		}
	};

	const runCandidateAction = async (
		action: () => Promise<LearningPathDraft>,
		success: string,
	): Promise<boolean> => {
		setError('');
		try {
			acceptDraft(await action());
			toast.success(success);
			return true;
		} catch (cause) {
			setError(errorMessage(cause));
			return false;
		}
	};

	const saveSources = async () => {
		if (!draft) return;
		setError('');
		try {
			acceptDraft(
				await setSourcesMutation.mutateAsync({
					draft,
					resourceIds: selectedResourceIds,
					candidateIds: selectedCandidateIds,
				}),
			);
			toast.success('生成证据已保存');
		} catch (cause) {
			setError(errorMessage(cause));
		}
	};

	const generate = async () => {
		if (!draft) return;
		setError('');
		setRegenerateOpen(false);
		try {
			acceptDraft(await generateMutation.mutateAsync({ draft }));
			toast.success('学习路径已生成；请审核后保存');
		} catch (cause) {
			setError(errorMessage(cause));
		}
	};

	const requestGenerate = () => {
		if (draft?.steps.length) {
			setRegenerateOpen(true);
			return;
		}
		void generate();
	};

	const saveSteps = async () => {
		if (!draft) return;
		setError('');
		try {
			acceptDraft(
				await updateStepsMutation.mutateAsync({
					draft,
					steps: stepDrafts.map((step) => ({
						id: step.id,
						title: step.title,
						objective: step.objective,
						estimatedMinutes: step.estimatedMinutes,
						plannedDate: step.plannedDate,
						prerequisiteIds: step.prerequisiteIds,
					})),
				}),
			);
			toast.success('步骤已保存');
		} catch (cause) {
			setError(errorMessage(cause));
		}
	};

	const openApply = () => {
		if (!draft || draft.status !== 'draft' || draft.stepsStale || draft.steps.length === 0) return;
		setApplyVersion(draft.version);
		setApplyError('');
		setApplyOpen(true);
	};

	const confirmApply = async () => {
		if (!draft) return;
		const version = applyVersion ?? draft.version;
		setApplyOpen(false);
		setApplyError('');
		try {
			const result = await applyMutation.mutateAsync({ draft: { ...draft, version } });
			setApplyResult(result);
			toast.success('学习路径已应用');
			await draftsQuery.refetch();
		} catch (cause) {
			const code = (cause as { code?: string }).code;
			if (code === 'learning_path_draft_conflict') {
				setApplyError('草稿已变化，已重新读取。请重新审核当前版本后再确认。');
				void draftsQuery.refetch();
			} else if (code === 'learning_path_draft_already_applied') {
				setApplyError('该草稿已应用过，正在读取已保存的结果。');
				void draftsQuery.refetch();
			} else if (code === 'learning_path_steps_stale') {
				setApplyError('步骤需要重新生成或审核后才能应用。');
			} else if (code === 'learning_path_draft_applied') {
				setApplyError('已应用的学习路径不能再修改。');
			} else if (code === 'not_found') {
				setApplyError('项目或草稿已不可用，请返回项目查看。');
				void draftsQuery.refetch();
			} else {
				setApplyError(errorMessage(cause) || '应用失败，请稍后重试。');
			}
		}
	};

	const moveStep = (index: number, delta: number) => {
		setStepDrafts((current) => {
			const target = index + delta;
			if (target < 0 || target >= current.length) return current;
			const next = [...current];
			const [item] = next.splice(index, 1);
			if (!item) return current;
			next.splice(target, 0, item);
			return next;
		});
	};

	const updateStep = (index: number, patch: Partial<LearningPathStep>) => {
		setStepDrafts((current) =>
			current.map((step, stepIndex) => (stepIndex === index ? { ...step, ...patch } : step)),
		);
	};

	const toggle = (values: string[], id: string, checked: boolean) =>
		checked ? [...values.filter((item) => item !== id), id] : values.filter((item) => item !== id);

	const saveLink = () => {
		if (!draft) return;
		void runCandidateAction(
			() => addLinkMutation.mutateAsync({ draft, url, title: linkTitle }),
			'外部链接已加入草稿',
		).then((succeeded) => {
			if (succeeded) {
				setUrl('');
				setLinkTitle('');
			}
		});
	};

	const importUrl = () => {
		if (!draft) return;
		void runCandidateAction(() => importUrlMutation.mutateAsync({ draft, url }), '公开文件已验证并加入草稿').then((succeeded) => {
			if (succeeded) setUrl('');
		});
	};

	const uploadFile = (file?: File) => {
		if (!draft || !file) return;
		if (file.size > 10 * 1024 * 1024) {
			setError('文件不能超过 10 MB。');
			return;
		}
		void runCandidateAction(() => uploadMutation.mutateAsync({ draft, file }), '文件已验证并加入草稿');
	};

	const removeCandidate = (candidateId: string) => {
		if (!draft) return;
		void runCandidateAction(
			() => removeMutation.mutateAsync({ draft, candidateId }),
			'候选来源已移除',
		);
	};

	if (draftsQuery.isLoading) return <p className="text-sm text-muted-foreground">正在读取学习路径草稿…</p>;

	const canSaveSteps = stepDrafts.length > 0 && stepDrafts.every(
		(step) => step.title.trim() && step.objective.trim() && step.estimatedMinutes >= 5,
	);

	return (
		<div className="space-y-4" data-testid="learning-path-section">
			<Card>
				<CardHeader>
					<div className="flex flex-wrap items-start justify-between gap-3">
						<div>
							<CardTitle>规划学习路径</CardTitle>
							<CardDescription className="mt-1">
								先明确目标，再搜集你认可的资料。当前只保存草稿，不会新增项目资料、知识点、任务或计划。
							</CardDescription>
						</div>
						<div className="flex items-center gap-2">
							{drafts.length > 0 && (
								<Select
									value={draft?.id ?? ''}
									onValueChange={(id) => {
										const next = drafts.find((item) => item.id === id);
										if (next) acceptDraft(next);
									}}
								>
									<SelectTrigger aria-label="选择学习路径草稿" className="w-56"><SelectValue placeholder="选择草稿" /></SelectTrigger>
									<SelectContent>{drafts.map((item) => <SelectItem key={item.id} value={item.id}>{item.goal}</SelectItem>)}</SelectContent>
								</Select>
							)}
							<Button variant="outline" onClick={() => { setDraftId(''); setGoal(''); setTimeframe('4 周'); setStudyEffort('每周 5 小时'); setStepDrafts([]); setApplyResult(null); setApplyVersion(null); setApplyError(''); setApplyOpen(false); setError(''); }}>
								<PlusIcon /> 新草稿
							</Button>
							<Button variant="ghost" size="icon" aria-label="刷新草稿" onClick={() => void draftsQuery.refetch()}><RefreshCwIcon /></Button>
						</div>
					</div>
				</CardHeader>
				<CardContent className="space-y-4">
					{(error || draftsQuery.error) && <Alert variant="destructive"><AlertTitle>操作没有完成</AlertTitle><AlertDescription>{error || errorMessage(draftsQuery.error)}</AlertDescription></Alert>}
					<div className="grid gap-4 md:grid-cols-3">
						<div className="space-y-2 md:col-span-3">
							<Label htmlFor="learning-path-goal">你想学会什么？</Label>
							<Textarea id="learning-path-goal" value={goal} disabled={locked} onChange={(event) => setGoal(event.target.value)} maxLength={500} placeholder="例如：四周内掌握线性代数的特征值与对角化，并能完成基础题" />
						</div>
						<div className="space-y-2"><Label htmlFor="learning-path-time">时间范围</Label><Input id="learning-path-time" value={timeframe} disabled={locked} onChange={(event) => setTimeframe(event.target.value)} maxLength={80} placeholder="例如：4 周" /></div>
						<div className="space-y-2"><Label htmlFor="learning-path-effort">每周投入</Label><Input id="learning-path-effort" value={studyEffort} disabled={locked} onChange={(event) => setStudyEffort(event.target.value)} maxLength={80} placeholder="例如：每周 5 小时" /></div>
						<div className="flex items-end gap-2">
							{draft ? <Button onClick={() => void saveDraft()} disabled={busy || locked || !goal.trim()}>保存目标</Button> : <Button onClick={() => void createDraft()} disabled={busy || !goal.trim()}>保存并生成搜索建议</Button>}
							{draft && <span className="pb-2 text-xs text-muted-foreground">草稿版本 {draft.version}</span>}
						</div>
					</div>
					{draft && (
						<div className="rounded-lg border bg-muted/20 p-4">
							<p className="text-sm font-medium">建议搜索词</p>
							<p className="mt-1 text-xs text-muted-foreground">由当前学习目标生成。打开搜索网站后由你自行查看、登录和挑选；OpenTutor 不读取搜索结果页。</p>
							{draft.querySuggestions.length ? (
								<ul className="mt-3 space-y-2">
									{draft.querySuggestions.map((query, index) => (
										<li key={`${index}-${query}`} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-background px-3 py-2 text-sm">
											<span>{query}</span>
											<a className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline" href={selectedProvider.url(query)} target="_blank" rel="noopener noreferrer">
												<SearchIcon className="size-3.5" /> 在 {selectedProvider.label} 搜索 <ExternalLinkIcon className="size-3.5" />
												<span className="sr-only">（新标签页）</span>
											</a>
										</li>
									))}
								</ul>
							) : <p className="mt-2 text-sm text-muted-foreground">暂无搜索建议，请先保存学习目标。</p>}
							<div className="mt-3 flex flex-wrap items-center gap-2">
								<Label htmlFor="search-provider" className="text-xs">搜索网站</Label>
								<Select value={provider} onValueChange={(value) => setProvider(value as SearchProvider)}>
									<SelectTrigger id="search-provider" className="w-36"><SelectValue /></SelectTrigger>
									<SelectContent><SelectItem value="bing">Bing</SelectItem><SelectItem value="google">Google</SelectItem><SelectItem value="baidu">百度</SelectItem></SelectContent>
								</Select>
							</div>
						</div>
					)}
				</CardContent>
			</Card>

			{draft && applied ? (
				<Card data-testid="learning-path-applied">
					<CardHeader><CardTitle>学习路径已应用</CardTitle><CardDescription>以下正式项目记录由服务端确认创建；刷新页面后仍可从这里进入。</CardDescription></CardHeader>
					<CardContent className="space-y-3">
						<p className="text-sm">应用版本：{applied.version} · 章节 1 个 · 知识点 {Object.keys(applied.nodeIds).length} 个 · 任务 {Object.keys(applied.taskIds).length} 个 · 计划安排 {Object.keys(applied.planEntryIds).length} 个</p>
						<div className="flex flex-wrap gap-2">
							{applied.resourceIds.length > 0 ? <Link className="text-sm underline" to={`/projects/${project.id}/resources`}>查看项目资料（{applied.resourceIds.length}）</Link> : null}
							{Object.keys(applied.nodeIds).length > 0 ? <Link className="text-sm underline" to={`/projects/${project.id}/knowledge`}>查看知识结构</Link> : null}
							{Object.keys(applied.taskIds).length > 0 ? <Link className="text-sm underline" to={`/projects/${project.id}/tasks`}>查看任务</Link> : null}
							{Object.keys(applied.planEntryIds).length > 0 ? <Link className="text-sm underline" to="/plan">查看学习计划</Link> : null}
						</div>
						<p className="text-xs text-muted-foreground">应用后不能通过撤销草稿删除这些正式记录；如需清理，请到对应项目页面处理。</p>
					</CardContent>
				</Card>
			) : null}

			{draft && applied ? (
				executionQuery.isLoading ? (
					<p className="text-sm text-muted-foreground">正在读取执行进度…</p>
				) : executionQuery.isError ? (
					<Alert variant="destructive" data-testid="learning-path-execution-error">
						<AlertTitle>执行进度读取失败</AlertTitle>
						<AlertDescription className="space-y-2">
							<p>{errorMessage(executionQuery.error)}</p>
							<Button
								variant="outline"
								size="sm"
								onClick={() => void executionQuery.refetch()}
							>
								重试
							</Button>
						</AlertDescription>
					</Alert>
				) : executionQuery.data ? (
					<LearningPathExecutionView
						execution={executionQuery.data}
						projectId={project.id}
					/>
				) : null
			) : null}

			{draft && !applied ? (
				<Card>
					<CardHeader><CardTitle>确认应用学习路径</CardTitle><CardDescription>应用会创建正式项目记录；请先核对下方数量。</CardDescription></CardHeader>
					<CardContent className="space-y-3">
						<ul className="space-y-1 text-sm">
							<li>将导入资料：{evidenceCount} 份（项目资料与已验证候选）</li>
							<li>将创建章节：1 个 · 知识点：{stepDrafts.length} 个 · 任务：{stepDrafts.length} 个</li>
							<li>计划安排：{plannedStepCount} 个；未填写日期的 {stepDrafts.length - plannedStepCount} 个任务不会进入日历</li>
						</ul>
						<Alert>
							<AlertTitle>应用后创建正式记录</AlertTitle>
							<AlertDescription>应用不能通过删除草稿撤销；资料、知识点、任务和计划会出现在项目对应页面。</AlertDescription>
						</Alert>
						{draft.status === 'applying' ? <p className="text-sm text-amber-700 dark:text-amber-300">正在应用，请稍候…</p> : null}
						{draft.stepsStale ? <p className="text-sm text-destructive">步骤已过期，请先重新生成或审核后再应用。</p> : null}
						{applyError ? (
							<Alert variant="destructive" data-testid="learning-path-apply-error">
								<AlertTitle>应用没有完成</AlertTitle>
								<AlertDescription className="space-y-2">
									<p>{applyError}</p>
									<Button variant="outline" size="sm" onClick={() => void confirmApply()} disabled={applyMutation.isPending}>重试应用</Button>
								</AlertDescription>
							</Alert>
						) : null}
						<Button onClick={openApply} disabled={busy || draft.stepsStale || stepDrafts.length === 0 || draft.status !== 'draft'} data-testid="learning-path-apply">
							{applyMutation.isPending ? '正在应用…' : '确认应用'}
						</Button>
					</CardContent>
				</Card>
			) : null}

			{draft && !applied && (
				<Card>
					<CardHeader><CardTitle>选择生成证据</CardTitle><CardDescription>只把项目内可读资料和已验证候选交给模型；外链只保存为外链，不能作为生成证据。</CardDescription></CardHeader>
					<CardContent className="space-y-4">
						<div className="space-y-2">
							<p className="text-sm font-medium">项目资料</p>
							{resourcesQuery.isLoading ? <p className="text-xs text-muted-foreground">正在读取项目资料…</p> : resources.length === 0 ? <p className="text-xs text-muted-foreground">项目里没有可读的 PDF/TXT/Markdown。</p> : (
								<div className="space-y-2">{resources.map((resource) => (
									<label key={resource.id} className="flex items-center gap-2 text-sm">
										<Checkbox disabled={locked} checked={selectedResourceIds.includes(resource.id)} onCheckedChange={(checked) => setSelectedResourceIds((current) => toggle(current, resource.id, checked === true))} />
										<span className="min-w-0 break-words">{resource.title}{resource.file ? ` · ${resource.file.name}` : ''}</span>
									</label>
								))}</div>
							)}
						</div>
						<div className="space-y-2">
							<p className="text-sm font-medium">已验证候选</p>
							{validatedCandidates.length === 0 ? <p className="text-xs text-muted-foreground">还没有已验证候选。先在下方把公开链接或文件带回草稿。</p> : (
								<div className="space-y-2">{validatedCandidates.map((candidate) => (
									<label key={candidate.id} className="flex items-center gap-2 text-sm">
										<Checkbox disabled={locked} checked={selectedCandidateIds.includes(candidate.id)} onCheckedChange={(checked) => setSelectedCandidateIds((current) => toggle(current, candidate.id, checked === true))} />
										<span className="min-w-0 break-words">{candidate.title || candidate.filename}</span>
									</label>
								))}</div>
							)}
							{availableCandidates.some((item) => item.status === 'link_pending') ? <p className="text-xs text-muted-foreground">待验证外链只能作为外链保存，不能勾选为证据。</p> : null}
						</div>
						<div className="flex flex-wrap items-center gap-2">
							<Button variant="outline" onClick={() => void saveSources()} disabled={busy || locked}>保存证据选择</Button>
							<Button onClick={requestGenerate} disabled={busy || locked || selectedResourceIds.length + selectedCandidateIds.length === 0}>生成学习路径</Button>
							{draft.stepsStale ? <span className="text-xs text-amber-700 dark:text-amber-300">目标/证据已变化，重新生成会替换当前步骤。</span> : null}
						</div>
					</CardContent>
				</Card>
			)}

			{draft && (
				<Card>
					<CardHeader><CardTitle>把选好的资料带回草稿</CardTitle><CardDescription>公开链接可作为外链保存；公开 PDF/TXT/Markdown 可验证后保存为草稿候选。也可以上传你已下载的文件。</CardDescription></CardHeader>
					<CardContent className="space-y-4">
						<div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
							<div className="space-y-2"><Label htmlFor="candidate-url">公开链接</Label><Input id="candidate-url" type="url" value={url} disabled={locked} onChange={(event) => setUrl(event.target.value)} placeholder="https://…" /></div>
							<div className="space-y-2"><Label htmlFor="candidate-title">标题（选填）</Label><Input id="candidate-title" value={linkTitle} disabled={locked} onChange={(event) => setLinkTitle(event.target.value)} maxLength={200} placeholder="资料标题" /></div>
							<div className="flex flex-wrap items-end gap-2"><Button variant="outline" disabled={busy || locked || !url.trim()} onClick={saveLink}>保存为外链</Button><Button disabled={busy || locked || !url.trim()} onClick={importUrl}>验证并导入文件</Button></div>
						</div>
						<div className="flex flex-wrap items-center gap-3 rounded-md border border-dashed p-3">
							<FileUpIcon className="size-4 text-muted-foreground" />
							<div className="flex-1 text-sm"><p>上传 PDF、UTF-8 TXT 或 Markdown</p><p className="text-xs text-muted-foreground">最大 10 MB；先验证并保存在草稿中，尚未导入正式资料库。</p></div>
							<Input aria-label="上传学习资料候选" type="file" accept=".pdf,.txt,.md,.markdown,application/pdf,text/plain,text/markdown" className="max-w-xs" disabled={busy || locked} onChange={(event) => { uploadFile(event.target.files?.[0]); event.currentTarget.value = ''; }} />
						</div>
						<div>
							<div className="mb-2 flex items-center justify-between gap-2"><h3 className="text-sm font-medium">草稿候选</h3><span className="text-xs text-muted-foreground">{draft.candidates.length} 项</span></div>
							{draft.candidates.length === 0 ? <div className="rounded-md border border-dashed p-5 text-center text-sm text-muted-foreground">还没有候选资料。你可以先在外部搜索，再把公开链接或下载文件带回来。</div> :
								<ul className="space-y-2">{draft.candidates.map((candidate) => (
									<li key={candidate.id} className="flex flex-wrap items-start justify-between gap-3 rounded-md border p-3">
										<div className="min-w-0 flex-1">
											<p className="break-words text-sm font-medium">{candidate.title || candidate.filename || '未命名候选'}</p>
											<p className="mt-1 break-all text-xs text-muted-foreground">
												{candidate.sourceUrl ? (
													<a href={candidate.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{candidate.sourceUrl}<span className="sr-only">（新标签页）</span></a>
												) : candidate.filename || '本地上传'}
												{candidate.sizeBytes > 0 ? ` · ${formatBytes(candidate.sizeBytes)}` : ''}
											</p>
											<p className="mt-1 text-xs">{candidate.status === 'validated' ? `已验证可读 · ${candidate.contentType ?? '文件'}` : '外链已保存，尚未读取正文'}</p>
										</div>
										<Button variant="ghost" size="icon" aria-label={`移除候选 ${candidate.title}`} disabled={busy || locked} onClick={() => removeCandidate(candidate.id)}><Trash2Icon /></Button>
									</li>
								))}</ul>}
						</div>
						<Alert>
							<AlertTitle>当前是资料搜集草稿</AlertTitle>
							<AlertDescription>尚未生成学习步骤，也不会新增项目资源、知识点、任务或计划。受登录保护或付费墙限制的资料，请在原网站自行登录后下载支持格式文件再上传。</AlertDescription>
						</Alert>
					</CardContent>
				</Card>
			)}

			{draft && stepDrafts.length > 0 && (
				<Card>
					<CardHeader><CardTitle>审核学习路径步骤</CardTitle><CardDescription>只保存到草稿；修改标题、目标、投入、日期、先修或顺序后点击保存。来源引用只读。</CardDescription></CardHeader>
					<CardContent className="space-y-3">
						{draft.stepsStale ? <Alert><AlertTitle>步骤需要重新生成</AlertTitle><AlertDescription>目标、时间、投入或证据已变化。点击“生成学习路径”会替换当前步骤；取消则保留。</AlertDescription></Alert> : null}
						{stepDrafts.map((step, index) => (
							<div key={step.id} className="space-y-3 rounded-lg border p-3" data-testid={`learning-path-step-${step.id}`}>
								<div className="flex flex-wrap items-center justify-between gap-2">
									<span className="text-xs text-muted-foreground">步骤 {index + 1} · {step.id}</span>
									<div className="flex gap-1">
										<Button variant="ghost" size="icon" aria-label={`上移步骤 ${index + 1}`} disabled={busy || locked || index === 0} onClick={() => moveStep(index, -1)}><ArrowUpIcon /></Button>
										<Button variant="ghost" size="icon" aria-label={`下移步骤 ${index + 1}`} disabled={busy || locked || index === stepDrafts.length - 1} onClick={() => moveStep(index, 1)}><ArrowDownIcon /></Button>
									</div>
								</div>
								<div className="grid gap-3 md:grid-cols-2">
									<div className="space-y-2 md:col-span-2"><Label htmlFor={`step-title-${step.id}`}>标题</Label><Input id={`step-title-${step.id}`} value={step.title} disabled={locked} onChange={(event) => updateStep(index, { title: event.target.value })} maxLength={200} /></div>
									<div className="space-y-2 md:col-span-2"><Label htmlFor={`step-objective-${step.id}`}>学习目标</Label><Textarea id={`step-objective-${step.id}`} value={step.objective} disabled={locked} onChange={(event) => updateStep(index, { objective: event.target.value })} maxLength={2000} rows={3} /></div>
									<div className="space-y-2"><Label htmlFor={`step-minutes-${step.id}`}>预计分钟</Label><Input id={`step-minutes-${step.id}`} type="number" disabled={locked} min={5} max={600} value={step.estimatedMinutes} onChange={(event) => updateStep(index, { estimatedMinutes: Number(event.target.value) })} /></div>
									<div className="space-y-2"><Label htmlFor={`step-date-${step.id}`}>计划日期</Label><Input id={`step-date-${step.id}`} type="date" disabled={locked} value={step.plannedDate ?? ''} onChange={(event) => updateStep(index, { plannedDate: event.target.value || null })} /></div>
									<div className="space-y-2 md:col-span-2">
										<Label htmlFor={`step-prereq-${step.id}`}>先修（只能选择更早步骤或已有知识点）</Label>
										<select id={`step-prereq-${step.id}`} multiple disabled={locked} size={Math.min(3, Math.max(1, index + 1))} className="w-full rounded-md border bg-background px-2 py-1 text-sm" value={step.prerequisiteIds} onChange={(event) => updateStep(index, { prerequisiteIds: Array.from(event.currentTarget.selectedOptions, (option) => option.value) })}>
											{stepDrafts.slice(0, index).map((previous) => <option key={previous.id} value={previous.id}>{previous.title || previous.id}</option>)}
											{step.prerequisiteIds.filter((id) => !stepDrafts.slice(0, index).some((previous) => previous.id === id)).map((id) => <option key={id} value={id}>已有知识点 {id}</option>)}
										</select>
									</div>
								</div>
								<div className="space-y-1 text-xs text-muted-foreground">
									{step.sources.map((source) => (
										<p key={`${source.kind}:${source.id}:${source.paragraphId}`} className="break-words">
											来源：{source.sourceName} · {source.paragraphId}{typeof source.page === 'number' ? ` · 第 ${source.page} 页` : ''}（只读）
										</p>
									))}
								</div>
							</div>
						))}
						<div className="flex flex-wrap items-center gap-2">
							<Button onClick={() => void saveSteps()} disabled={busy || locked || !canSaveSteps}>保存步骤</Button>
							<Button variant="outline" onClick={requestGenerate} disabled={busy || locked}>重新生成</Button>
							<span className="text-xs text-muted-foreground">步骤顺序与字段会随草稿刷新恢复。</span>
						</div>
					</CardContent>
				</Card>
			)}

			<ConfirmDialog
				open={applyOpen}
				onOpenChange={setApplyOpen}
				title="确认应用学习路径"
				description={`将把项目「${project.name}」中的「${goal}」版本 ${applyVersion ?? draft?.version ?? ''} 应用为正式项目资料、章节、知识点、任务和计划：${stepDrafts.length} 个步骤，其中 ${plannedStepCount} 个有日期。应用后不能通过撤销草稿删除这些记录。`}
				confirmLabel="确认应用"
				onConfirm={confirmApply}
				pending={applyMutation.isPending}
			/>

			<ConfirmDialog
				open={regenerateOpen}
				onOpenChange={setRegenerateOpen}
				title="重新生成会替换当前步骤"
				description="当前已生成的步骤和你的编辑将被新的模型结果替换。取消会保留当前步骤。"
				confirmLabel="重新生成并替换"
				onConfirm={generate}
				pending={generateMutation.isPending}
			/>
		</div>
	);
}
