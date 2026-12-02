import { Trash2Icon } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { describeApiError } from '@/api/domain/learning';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type {
	Assessment,
	AssessmentKind,
	AssessmentQuestionDraft,
	KnowledgeNode,
	QuestionKind,
} from '@/domain/learning';
import {
	useAssessmentDetail,
	useCreateAssessment,
	useLearningKnowledgeNodesByProject,
	useUpdateAssessment,
} from '@/hooks/use-learning-data';
import { assessmentKindLabels } from '@/lib/labels';

const KIND_OPTIONS: AssessmentKind[] = ['quiz', 'practice', 'project'];
const QUESTION_KIND_OPTIONS: QuestionKind[] = ['single-choice', 'true-false'];
const TRUE_FALSE_OPTIONS = ['正确', '错误'];

interface QuestionState {
	kind: QuestionKind;
	prompt: string;
	options: string[];
	correctIndex: number;
	points: string;
}

interface FormState {
	title: string;
	description: string;
	kind: AssessmentKind;
	nodeIds: string[];
	questions: QuestionState[];
}

function emptyQuestion(): QuestionState {
	return {
		kind: 'single-choice',
		prompt: '',
		options: ['', ''],
		correctIndex: 0,
		points: '1',
	};
}

function emptyState(nodeIds: string[] = []): FormState {
	return {
		title: '',
		description: '',
		kind: 'quiz',
		nodeIds,
		questions: [emptyQuestion()],
	};
}

const EMPTY_NODE_IDS: string[] = [];

interface AssessmentFormDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	projectId: string;
	/** 传入时是编辑模式（仅草稿）；为空时是新建。 */
	assessment?: Assessment | null;
	/** 新建时默认覆盖的知识点。 */
	defaultNodeIds?: string[];
}

/**
 * 评估表单（标题、类型、覆盖知识点、题目）。
 *
 * 只支持**可客观判定**的题型：单选与判断。题干、选项、正确答案与分值都在这里
 * 录入；判断题的选项由服务端固定，表单只让用户选对错。
 *
 * 编辑仅对草稿开放——已提交的评估是证据，不能被改写。
 */
export function AssessmentFormDialog({
	open,
	onOpenChange,
	projectId,
	assessment = null,
	defaultNodeIds = EMPTY_NODE_IDS,
}: AssessmentFormDialogProps) {
	const { data: nodes = [] } = useLearningKnowledgeNodesByProject(projectId);
	const detailQuery = useAssessmentDetail(assessment ? assessment.id : undefined);
	const createAssessment = useCreateAssessment();
	const updateAssessment = useUpdateAssessment();
	const [form, setForm] = useState<FormState>(() => emptyState(defaultNodeIds));
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	/**
	 * 题目是否被改动过。
	 *
	 * 作答视图不下发正确答案，所以编辑时无法回显原答案。如果只改标题也把
	 * 整个题目列表提交上去，正确答案会被静默重置成第一项——这不是"编辑"，
	 * 是数据损坏。因此只有真正改过题目才提交 `questions`。
	 */
	const [questionsDirty, setQuestionsDirty] = useState(false);

	const isEditing = assessment !== null;

	useEffect(() => {
		if (!open) {
			return;
		}
		setError(null);
		setQuestionsDirty(false);
		if (assessment) {
			const detail = detailQuery.data;
			setForm({
				title: assessment.title,
				description: assessment.description,
				kind: assessment.kind,
				nodeIds: [...assessment.knowledgeNodeIds],
				questions:
					detail && detail.assessment.id === assessment.id && detail.questions.length > 0
						? detail.questions.map((question) => ({
								kind: question.kind,
								prompt: question.prompt,
								options:
									question.kind === 'true-false'
										? [...TRUE_FALSE_OPTIONS]
										: [...question.options],
								correctIndex: 0,
								points: String(question.points),
							}))
						: [emptyQuestion()],
			});
			return;
		}
		setForm(emptyState(defaultNodeIds));
	}, [open, assessment, defaultNodeIds, detailQuery.data]);

	/** 编辑时把作答视图没有下发的正确答案按题干对回结果视图？——不：草稿本就没有作答，
	 * 正确答案只有服务端知道。编辑草稿题目时要求重新选择正确答案，避免猜。 */

	const toggleNode = (nodeId: string) => {
		setForm((current) => ({
			...current,
			nodeIds: current.nodeIds.includes(nodeId)
				? current.nodeIds.filter((id) => id !== nodeId)
				: [...current.nodeIds, nodeId],
		}));
	};

	const updateQuestion = (index: number, patch: Partial<QuestionState>) => {
		setQuestionsDirty(true);
		setForm((current) => ({
			...current,
			questions: current.questions.map((question, position) =>
				position === index ? { ...question, ...patch } : question,
			),
		}));
	};

	const addQuestion = () => {
		setQuestionsDirty(true);
		setForm((current) => ({ ...current, questions: [...current.questions, emptyQuestion()] }));
	};

	const removeQuestion = (index: number) => {
		setQuestionsDirty(true);
		setForm((current) => ({
			...current,
			questions: current.questions.filter((_, position) => position !== index),
		}));
	};

	const updateOption = (questionIndex: number, optionIndex: number, value: string) => {
		setQuestionsDirty(true);
		setForm((current) => ({
			...current,
			questions: current.questions.map((question, position) => {
				if (position !== questionIndex) {
					return question;
				}
				const options = question.options.map((option, index) =>
					index === optionIndex ? value : option,
				);
				return { ...question, options };
			}),
		}));
	};

	const addOption = (questionIndex: number) => {
		setQuestionsDirty(true);
		setForm((current) => ({
			...current,
			questions: current.questions.map((question, position) =>
				position === questionIndex
					? { ...question, options: [...question.options, ''] }
					: question,
			),
		}));
	};

	const removeOption = (questionIndex: number, optionIndex: number) => {
		setQuestionsDirty(true);
		setForm((current) => ({
			...current,
			questions: current.questions.map((question, position) => {
				if (position !== questionIndex || question.options.length <= 2) {
					return question;
				}
				const options = question.options.filter((_, index) => index !== optionIndex);
				const correctIndex =
					question.correctIndex >= options.length ? 0 : question.correctIndex;
				return { ...question, options, correctIndex };
			}),
		}));
	};

	const questionDrafts = useMemo<AssessmentQuestionDraft[]>(
		() =>
			form.questions.map((question) => ({
				kind: question.kind,
				prompt: question.prompt,
				options: question.kind === 'true-false' ? [] : question.options,
				correctIndex: question.correctIndex,
				points: Number(question.points),
			})),
		[form.questions],
	);

	async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
		event.preventDefault();
		if (!form.title.trim()) {
			setError('评估标题不能为空');
			return;
		}
		if (form.questions.length === 0) {
			setError('至少需要一道题目');
			return;
		}
		for (const [index, question] of form.questions.entries()) {
			if (!question.prompt.trim()) {
				setError(`第 ${index + 1} 题：题干不能为空`);
				return;
			}
			if (question.kind === 'single-choice' && question.options.some((option) => !option.trim())) {
				setError(`第 ${index + 1} 题：选项不能为空`);
				return;
			}
			const points = Number(question.points);
			if (!Number.isInteger(points) || points <= 0) {
				setError(`第 ${index + 1} 题：分值必须是正整数`);
				return;
			}
		}
		setPending(true);
		setError(null);
		try {
			if (assessment) {
				await updateAssessment.mutateAsync({
					assessmentId: assessment.id,
					patch: {
						title: form.title,
						description: form.description,
						kind: form.kind,
						knowledgeNodeIds: form.nodeIds,
						// 只有改过题目才提交；否则保留服务端的正确答案。
						...(questionsDirty ? { questions: questionDrafts } : {}),
					},
				});
				toast.success('评估已更新');
			} else {
				await createAssessment.mutateAsync({
					projectId,
					title: form.title,
					description: form.description,
					kind: form.kind,
					knowledgeNodeIds: form.nodeIds,
					questions: questionDrafts,
				});
				toast.success('评估已创建');
			}
			onOpenChange(false);
		} catch (cause) {
			setError(describeApiError(cause) ?? '保存失败，请重试。');
		} finally {
			setPending(false);
		}
	}

	const detailLoading = assessment !== null && detailQuery.isLoading;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>{isEditing ? '编辑评估' : '新建评估'}</DialogTitle>
					<DialogDescription>
						只支持可客观判定的题型（单选 / 判断）。提交后评估冻结，需要重新评估请新建。
					</DialogDescription>
				</DialogHeader>
				{isEditing && detailQuery.isLoading ? (
					<p className="py-6 text-sm text-text-tertiary">正在读取评估题目…</p>
				) : (
				<form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
					<FieldGroup>
						<div className="grid gap-3 sm:grid-cols-2">
							<Field>
								<FieldLabel htmlFor="assessment-title">评估标题</FieldLabel>
								<Input
									id="assessment-title"
									value={form.title}
									onChange={(event) =>
										setForm((current) => ({ ...current, title: event.target.value }))
									}
									placeholder="例如：第 2 章阶段自测"
								/>
							</Field>
							<Field>
								<FieldLabel htmlFor="assessment-kind">类型</FieldLabel>
								<Select
									value={form.kind}
									onValueChange={(value) =>
										setForm((current) => ({
											...current,
											kind: value as AssessmentKind,
										}))
									}
								>
									<SelectTrigger id="assessment-kind">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{KIND_OPTIONS.map((kind) => (
											<SelectItem key={kind} value={kind}>
												{assessmentKindLabels[kind]}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</Field>
						</div>

						<Field>
							<FieldLabel htmlFor="assessment-description">说明</FieldLabel>
							<Textarea
								id="assessment-description"
								value={form.description}
								onChange={(event) =>
									setForm((current) => ({
										...current,
										description: event.target.value,
									}))
								}
								rows={2}
								placeholder="这次评估覆盖什么（可选）"
							/>
						</Field>

						<Field>
							<FieldLabel>覆盖的知识点</FieldLabel>
							{nodes.length === 0 ? (
								<Empty className="py-4" data-testid="assessment-nodes-empty">
									<EmptyHeader>
										<EmptyTitle>这个项目还没有知识点</EmptyTitle>
										<EmptyDescription>
											评估覆盖知识点后，结果才会形成学习证据并更新掌握度。
										</EmptyDescription>
									</EmptyHeader>
								</Empty>
							) : (
								<div className="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-lg border p-2">
									{nodes.map((node: KnowledgeNode) => (
										<label
											key={node.id}
											className="flex items-center gap-2 text-sm"
										>
											<Checkbox
												checked={form.nodeIds.includes(node.id)}
												onCheckedChange={() => toggleNode(node.id)}
												aria-label={`覆盖知识点「${node.title}」`}
											/>
											{node.title}
										</label>
									))}
								</div>
							)}
							<FieldDescription>
								不选知识点时，评估结果不会更新任何掌握度。
							</FieldDescription>
						</Field>
					</FieldGroup>

					<div className="flex flex-col gap-3">
						<div className="flex items-center justify-between">
							<span className="text-sm font-medium">题目</span>
							<Button type="button" variant="outline" size="sm" onClick={addQuestion}>
								添加题目
							</Button>
						</div>
						{isEditing ? (
							<FieldDescription>
								编辑已有题目时不会回显原正确答案（作答视图不下发它）。
								只有改动题目后才会提交题目列表，需要重新选择每题的正确选项。
							</FieldDescription>
						) : null}

						{detailLoading ? (
							<p className="text-sm text-text-tertiary">正在读取题目…</p>
						) : null}

						{form.questions.map((question, questionIndex) => (
							<div
								key={questionIndex}
								className="flex flex-col gap-3 rounded-xl border p-3"
								data-testid="assessment-question-editor"
							>
								<div className="flex items-center justify-between gap-2">
									<span className="text-xs text-text-tertiary">
										第 {questionIndex + 1} 题
									</span>
									<Button
										type="button"
										variant="ghost"
										size="icon-xs"
										className="text-text-tertiary hover:text-destructive"
										aria-label={`删除第 ${questionIndex + 1} 题`}
										onClick={() => removeQuestion(questionIndex)}
									>
										<Trash2Icon className="size-3.5" aria-hidden />
									</Button>
								</div>

								<Input
									value={question.prompt}
									onChange={(event) =>
										updateQuestion(questionIndex, { prompt: event.target.value })
									}
									placeholder="题干"
									aria-label={`第 ${questionIndex + 1} 题题干`}
								/>

								<div className="grid gap-3 sm:grid-cols-2">
									<Field>
										<FieldLabel htmlFor={`question-kind-${questionIndex}`}>
											题型
										</FieldLabel>
										<Select
											value={question.kind}
											onValueChange={(value) =>
												updateQuestion(questionIndex, {
													kind: value as QuestionKind,
													options:
														value === 'true-false'
															? [...TRUE_FALSE_OPTIONS]
															: ['', ''],
													correctIndex: 0,
												})
											}
										>
											<SelectTrigger id={`question-kind-${questionIndex}`}>
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												{QUESTION_KIND_OPTIONS.map((kind) => (
													<SelectItem key={kind} value={kind}>
														{kind === 'single-choice' ? '单选' : '判断'}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									</Field>
									<Field>
										<FieldLabel htmlFor={`question-points-${questionIndex}`}>
											分值
										</FieldLabel>
										<Input
											id={`question-points-${questionIndex}`}
											type="number"
											min={1}
											value={question.points}
											onChange={(event) =>
												updateQuestion(questionIndex, {
													points: event.target.value,
												})
											}
										/>
									</Field>
								</div>

								<div className="flex flex-col gap-1.5">
									<span className="text-xs font-medium text-text-tertiary">
										选项（选中为正确答案）
									</span>
									{question.options.map((option, optionIndex) => (
										<div key={optionIndex} className="flex items-center gap-2">
											<input
												type="radio"
												name={`correct-${questionIndex}`}
												checked={question.correctIndex === optionIndex}
												onChange={() =>
													updateQuestion(questionIndex, {
														correctIndex: optionIndex,
													})
												}
												aria-label={`第 ${questionIndex + 1} 题第 ${optionIndex + 1} 项为正确答案`}
											/>
											<Input
												value={option}
												disabled={question.kind === 'true-false'}
												onChange={(event) =>
													updateOption(
														questionIndex,
														optionIndex,
														event.target.value,
													)
												}
												placeholder={`选项 ${optionIndex + 1}`}
												aria-label={`第 ${questionIndex + 1} 题选项 ${optionIndex + 1}`}
											/>
											{question.kind === 'single-choice' &&
											question.options.length > 2 ? (
												<Button
													type="button"
													variant="ghost"
													size="icon-xs"
													className="text-text-tertiary hover:text-destructive"
													aria-label={`删除第 ${questionIndex + 1} 题选项 ${optionIndex + 1}`}
													onClick={() =>
														removeOption(questionIndex, optionIndex)
													}
												>
													<Trash2Icon className="size-3.5" aria-hidden />
												</Button>
											) : null}
										</div>
									))}
									{question.kind === 'single-choice' ? (
										<Button
											type="button"
											variant="ghost"
											size="sm"
											className="self-start"
											onClick={() => addOption(questionIndex)}
										>
											添加选项
										</Button>
									) : null}
								</div>
							</div>
						))}
					</div>

					{error ? (
						<p role="alert" className="text-sm text-destructive">
							{error}
						</p>
					) : null}

					<DialogFooter>
						<Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
							取消
						</Button>
						<Button type="submit" disabled={pending}>
							{pending ? '正在保存…' : isEditing ? '保存修改' : '创建评估'}
						</Button>
					</DialogFooter>
				</form>
				)}
			</DialogContent>
		</Dialog>
	);
}
