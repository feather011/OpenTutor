import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { describeApiError } from '@/api/domain/learning';
import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import {
	Field,
	FieldDescription,
	FieldError,
	FieldGroup,
	FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { LearningProject, ProjectStatus } from '@/domain/learning';
import { checkProjectName, normalizeProjectName } from '@/domain/project-rules';
import { useCreateLearningProject, useUpdateLearningProject } from '@/hooks/use-learning-data';
import { projectStatusLabels } from '@/lib/labels';

/** 常用的学习领域。领域本身是自由文本，这里给出一组常用项降低输入成本。 */
const SUBJECT_OPTIONS = [
	'数学',
	'机器学习',
	'计算机科学',
	'基础设施',
	'语言',
	'自然科学',
	'社会科学',
	'工程实践',
];

const STATUS_OPTIONS: ProjectStatus[] = ['active', 'paused', 'completed'];

const GOAL_MAX_LENGTH = 200;
const DESCRIPTION_MAX_LENGTH = 500;

export type ProjectFormDialogProps = {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** 传入即为编辑模式；不传为创建模式。 */
	project?: LearningProject;
	/** 提交成功后的回调，调用方通常用它跳转。 */
	onSuccess?: (project: LearningProject) => void;
};

/**
 * 创建 / 编辑学习项目的表单对话框。
 *
 * 名称是唯一必填项——项目可以在目标还没想清楚时先建起来，事后随时补充。
 * 所有写操作都走仓储层，页面拿不到演示数据集。
 */
export function ProjectFormDialog({
	open,
	onOpenChange,
	project,
	onSuccess,
}: ProjectFormDialogProps) {
	const isEdit = Boolean(project);
	const createProject = useCreateLearningProject();
	const updateProject = useUpdateLearningProject();

	const [name, setName] = useState('');
	const [subject, setSubject] = useState(SUBJECT_OPTIONS[0]);
	const [goal, setGoal] = useState('');
	const [description, setDescription] = useState('');
	const [status, setStatus] = useState<ProjectStatus>('active');
	const [nameError, setNameError] = useState<string | null>(null);

	// 每次打开时用当前数据重置表单：编辑模式取项目现值，创建模式清空。
	useEffect(() => {
		if (!open) {
			return;
		}
		setName(project?.name ?? '');
		setSubject(project?.subject ?? SUBJECT_OPTIONS[0]);
		setGoal(project?.goal ?? '');
		setDescription(project?.description ?? '');
		setStatus(project?.status ?? 'active');
		setNameError(null);
	}, [open, project]);

	const subjectOptions =
		project?.subject && !SUBJECT_OPTIONS.includes(project.subject)
			? [project.subject, ...SUBJECT_OPTIONS]
			: SUBJECT_OPTIONS;

	const pending = createProject.isPending || updateProject.isPending;

	/**
	 * 调用方的 `onSuccess` 回调出错，**不能**被当成"保存失败"。
	 *
	 * 保存已经成功，如果回调抛错却弹一句「保存失败，请重试」，用户会同时看到
	 * "项目已创建"和"保存失败"两条互相矛盾的提示。回调的错误在这里就地记录，
	 * 不往上抛。
	 */
	const notifySuccess = (saved: LearningProject) => {
		try {
			onSuccess?.(saved);
		} catch (callbackError) {
			console.error('项目表单的 onSuccess 回调抛错：', callbackError);
		}
	};

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();

		// 名称规则来自领域层（`@/domain/project-rules`），与后端一致：
		// 长度按 Unicode 码点计、上限 200，裁剪后不能为空。
		// 表单**不自己维护**另一套上限——曾经这里写死 60，与后端的 200 冲突，
		// 导致 61～200 个字符的合法名称根本存不进去。
		//
		// 判定用的是**用户输入的原文**：后端量的是它收到的那份载荷（表单提交前
		// 会裁剪首尾空白），因此表单最多比后端**更严**一点（首尾空白占的那几个
		// 字符也算进长度），绝不会比后端更松——不会出现"表单放行、后端拒绝"。
		const nameViolation = checkProjectName(name);
		if (nameViolation) {
			setNameError(nameViolation.message);
			return;
		}
		setNameError(null);

		const draft = {
			name: normalizeProjectName(name),
			subject,
			goal: goal.trim(),
			description: description.trim(),
			status,
		};

		try {
			if (project) {
				const updated = await updateProject.mutateAsync({
					projectId: project.id,
					patch: draft,
				});
				if (!updated) {
					// 项目不存在或不属于当前用户（404）。数据层把 404 映射成
					// `undefined`（"没有结果"），这里必须给出可见反馈，
					// 否则用户点了保存却什么也没发生。
					toast.error('LearningProject 不存在');
					return;
				}
				toast.success('项目已更新');
				onOpenChange(false);
				notifySuccess(updated);
				return;
			}

			const created = await createProject.mutateAsync(draft);
			toast.success('项目已创建');
			onOpenChange(false);
			notifySuccess(created);
		} catch (error) {
			// 已知错误（后端业务错误、传输层失败）用它自带的措辞；
			// 来路不明的异常只给一句通用提示，不把异常文本抛给用户。
			const known = describeApiError(error);
			if (!known) {
				// 兜底提示必须留痕：否则线上出了问题既没有提示也没有日志，无从定位。
				console.error('保存学习项目失败：', error);
			}
			toast.error(known ?? '保存失败，请重试');
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-lg" data-testid="project-form-dialog">
				<DialogHeader>
					<DialogTitle>{isEdit ? '编辑学习项目' : '新建学习项目'}</DialogTitle>
					<DialogDescription>
						项目是学习的容器：资源、知识结构、任务、评估与导师会话都挂在项目下面。
					</DialogDescription>
				</DialogHeader>

				<form onSubmit={handleSubmit} className="flex flex-col gap-4">
					<FieldGroup>
						<Field data-invalid={Boolean(nameError)}>
							<FieldLabel htmlFor="project-name">项目名称</FieldLabel>
							{/*
							 * 这里**不能**加 `maxLength`：浏览器按 UTF-16 码元计数，
							 * 而后端按 Unicode 码点计数。200 个 emoji 在后端合法，
							 * 却被浏览器截成 100 个。长度校验交给领域层
							 * （`checkProjectName`），那里按码点计。
							 */}
							<Input
								id="project-name"
								value={name}
								onChange={(event) => setName(event.target.value)}
								placeholder="例如：线性代数与建模实践"
								autoComplete="off"
								aria-invalid={Boolean(nameError)}
								data-testid="project-name-input"
							/>
							{nameError ? (
								<FieldError>{nameError}</FieldError>
							) : (
								<FieldDescription>必填。名称会出现在侧边栏、任务列表与导师对话里。</FieldDescription>
							)}
						</Field>

						<Field>
							<FieldLabel htmlFor="project-subject">学习领域</FieldLabel>
							<Select value={subject} onValueChange={setSubject}>
								<SelectTrigger id="project-subject" className="w-full">
									<SelectValue placeholder="选择学习领域" />
								</SelectTrigger>
								<SelectContent>
									{subjectOptions.map((option) => (
										<SelectItem key={option} value={option}>
											{option}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</Field>

						<Field>
							<FieldLabel htmlFor="project-goal">学习目标</FieldLabel>
							<Textarea
								id="project-goal"
								value={goal}
								onChange={(event) => setGoal(event.target.value)}
								placeholder="这个项目要达成什么？例如：把线性代数工具真正用进建模流程。"
								rows={3}
								maxLength={GOAL_MAX_LENGTH}
							/>
							<FieldDescription>
								可以稍后补充。目标会显示在项目卡片与概览页，帮助判断下一步做什么。
							</FieldDescription>
						</Field>

						<Field>
							<FieldLabel htmlFor="project-description">项目描述</FieldLabel>
							<Textarea
								id="project-description"
								value={description}
								onChange={(event) => setDescription(event.target.value)}
								placeholder="补充背景、范围或验收标准（可选）。"
								rows={3}
								maxLength={DESCRIPTION_MAX_LENGTH}
							/>
						</Field>

						<Field>
							<FieldLabel htmlFor="project-status">项目状态</FieldLabel>
							<Select
								value={status}
								onValueChange={(value) => setStatus(value as ProjectStatus)}
							>
								<SelectTrigger id="project-status" className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{STATUS_OPTIONS.map((option) => (
										<SelectItem key={option} value={option}>
											{projectStatusLabels[option]}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							<FieldDescription>暂停的项目仍保留记录，只是不再计入待办。</FieldDescription>
						</Field>
					</FieldGroup>

					<DialogFooter>
						<Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
							取消
						</Button>
						<Button type="submit" disabled={pending} data-testid="project-form-submit">
							{pending ? '保存中…' : isEdit ? '保存修改' : '创建项目'}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
