import { type FormEvent, useEffect, useState } from 'react';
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
import type { Resource, ResourceType } from '@/domain/learning';
import {
	useCreateResource,
	useLearningProjects,
	useUpdateResource,
} from '@/hooks/use-learning-data';
import { externalUrl } from '@/lib/external-url';
import { resourceTypeLabels } from '@/lib/labels';

const TYPE_OPTIONS: ResourceType[] = ['document', 'paper', 'video', 'web', 'note'];

/**
 * 默认空数组的**稳定引用**。
 *
 * 如果写成 `defaultProjectIds = []`，每次渲染都会得到一个新数组，
 * 依赖它的初始化 effect 会反复触发，进而 setState 造成无限重渲染。
 */
const EMPTY_PROJECT_IDS: string[] = [];

interface ResourceFormState {
	title: string;
	type: ResourceType;
	category: string;
	sourceName: string;
	sourceUrl: string;
	sourceChapter: string;
	sourcePage: string;
	sourceExcerpt: string;
	keywords: string;
	projectIds: string[];
}

function emptyState(): ResourceFormState {
	return {
		title: '',
		type: 'document',
		category: '',
		sourceName: '',
		sourceUrl: '',
		sourceChapter: '',
		sourcePage: '',
		sourceExcerpt: '',
		keywords: '',
		projectIds: [],
	};
}

function stateFrom(resource: Resource): ResourceFormState {
	return {
		title: resource.title,
		type: resource.type,
		category: resource.category,
		sourceName: resource.sourceName,
		sourceUrl: resource.sourceUrl ?? '',
		sourceChapter: resource.sourceLocation?.chapter ?? '',
		sourcePage: resource.sourceLocation?.page === undefined ? '' : String(resource.sourceLocation.page),
		sourceExcerpt: resource.sourceExcerpt ?? '',
		keywords: resource.keywords.join('、'),
		projectIds: [...resource.projectIds],
	};
}

interface ResourceFormDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** 传入时是编辑模式；为空时是新建。 */
	resource?: Resource | null;
	/** 新建时的默认关联项目（例如从项目详情页创建）。 */
	defaultProjectIds?: string[];
}

/**
 * 资源表单。
 *
 * 两条产品约束体现在这里：
 *
 * - **没有"模型摘要"输入项**：真实资源由用户创建，系统还没有为它生成摘要，
 *   所以 `summaryBasis` 保持 `none`，详情页显示"暂无摘要"，不伪造模型产出；
 * - **来源章节/页码可以不填**，留空即表示"没有可靠来源信息"，不会被补全。
 */
export function ResourceFormDialog({
	open,
	onOpenChange,
	resource = null,
	defaultProjectIds = EMPTY_PROJECT_IDS,
}: ResourceFormDialogProps) {
	const { data: projects = [] } = useLearningProjects();
	const createResource = useCreateResource();
	const updateResource = useUpdateResource();
	const [form, setForm] = useState<ResourceFormState>(emptyState);
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	useEffect(() => {
		if (!open) {
			return;
		}
		setError(null);
		setForm(
			resource ? stateFrom(resource) : { ...emptyState(), projectIds: [...defaultProjectIds] },
		);
	}, [open, resource, defaultProjectIds]);

	const isEditing = resource !== null;

	function update<K extends keyof ResourceFormState>(key: K, value: ResourceFormState[K]): void {
		setForm((current) => ({ ...current, [key]: value }));
	}

	function toggleProject(projectId: string): void {
		setForm((current) => ({
			...current,
			projectIds: current.projectIds.includes(projectId)
				? current.projectIds.filter((id) => id !== projectId)
				: [...current.projectIds, projectId],
		}));
	}

	async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
		event.preventDefault();
		if (!form.title.trim()) {
			setError('资源名称不能为空');
			return;
		}
		const sourceUrl = form.sourceUrl.trim() ? externalUrl(form.sourceUrl) : undefined;
		if (sourceUrl === null) {
			setError('请输入有效的外部网址，例如 https://example.com');
			return;
		}
		setPending(true);
		setError(null);
		const page = form.sourcePage.trim() ? Number(form.sourcePage) : undefined;
		const payload = {
			title: form.title,
			type: form.type,
			category: form.category,
			sourceName: form.sourceName,
			sourceUrl,
			sourceChapter: form.sourceChapter.trim() || undefined,
			sourcePage: page,
			sourceExcerpt: form.sourceExcerpt.trim() || undefined,
			keywords: form.keywords
				.split(/[、,，\s]+/)
				.map((keyword) => keyword.trim())
				.filter(Boolean),
			projectIds: form.projectIds,
		};
		try {
			if (resource) {
				await updateResource.mutateAsync({ resourceId: resource.id, patch: payload });
				toast.success('资源已更新');
			} else {
				await createResource.mutateAsync(payload);
				toast.success('资源已创建');
			}
			onOpenChange(false);
		} catch (cause) {
			setError(describeApiError(cause) ?? '保存失败，请重试。');
		} finally {
			setPending(false);
		}
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>{isEditing ? '编辑资源' : '新建资源'}</DialogTitle>
					<DialogDescription>
						资源可以不属于任何项目，也可以关联多个项目；关联关系随时可以修改。
					</DialogDescription>
				</DialogHeader>
				<form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="resource-title">资源名称</FieldLabel>
							<Input
								id="resource-title"
								value={form.title}
								onChange={(event) => update('title', event.target.value)}
								placeholder="例如：《线性代数及其应用》第 2 章"
							/>
						</Field>

						<Field>
							<FieldLabel htmlFor="resource-type">类型</FieldLabel>
							<Select
								value={form.type}
								onValueChange={(value) => update('type', value as ResourceType)}
							>
								<SelectTrigger id="resource-type">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{TYPE_OPTIONS.map((type) => (
										<SelectItem key={type} value={type}>
											{resourceTypeLabels[type]}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</Field>

						<Field>
							<FieldLabel htmlFor="resource-category">分类</FieldLabel>
							<Input
								id="resource-category"
								value={form.category}
								onChange={(event) => update('category', event.target.value)}
								placeholder="例如：教材、论文、课程"
							/>
						</Field>

						<Field>
							<FieldLabel htmlFor="resource-source">来源名称</FieldLabel>
							<Input
								id="resource-source"
								value={form.sourceName}
								onChange={(event) => update('sourceName', event.target.value)}
								placeholder="例如：书名、站点名"
							/>
						</Field>

						<Field>
							<FieldLabel htmlFor="resource-url">来源链接</FieldLabel>
							<Input
								id="resource-url"
								value={form.sourceUrl}
								onChange={(event) => update('sourceUrl', event.target.value)}
								placeholder="https://…（可选）"
							/>
						</Field>

						<div className="grid grid-cols-2 gap-3">
							<Field>
								<FieldLabel htmlFor="resource-chapter">章节</FieldLabel>
								<Input
									id="resource-chapter"
									value={form.sourceChapter}
									onChange={(event) => update('sourceChapter', event.target.value)}
									placeholder="没有可靠信息就留空"
								/>
							</Field>
							<Field>
								<FieldLabel htmlFor="resource-page">页码</FieldLabel>
								<Input
									id="resource-page"
									type="number"
									min={1}
									value={form.sourcePage}
									onChange={(event) => update('sourcePage', event.target.value)}
									placeholder="留空表示没有"
								/>
							</Field>
						</div>

						<Field>
							<FieldLabel htmlFor="resource-keywords">关键词</FieldLabel>
							<Input
								id="resource-keywords"
								value={form.keywords}
								onChange={(event) => update('keywords', event.target.value)}
								placeholder="用逗号或顿号分隔"
							/>
						</Field>

						<Field>
							<FieldLabel htmlFor="resource-excerpt">原文摘录</FieldLabel>
							<Textarea
								id="resource-excerpt"
								value={form.sourceExcerpt}
								onChange={(event) => update('sourceExcerpt', event.target.value)}
								placeholder="从原文复制的片段（可选）"
								rows={3}
							/>
							<FieldDescription>
								模型摘要由系统生成，这里不提供输入，避免把人工内容说成模型产出。
							</FieldDescription>
						</Field>

						<Field>
							<FieldLabel>关联项目</FieldLabel>
							{projects.length === 0 ? (
								<FieldDescription>还没有学习项目，可以先创建资源，之后再关联。</FieldDescription>
							) : (
								<div className="flex flex-col gap-2">
									{projects.map((project) => (
										<label
											key={project.id}
											className="flex items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												className="size-4"
												checked={form.projectIds.includes(project.id)}
												onChange={() => toggleProject(project.id)}
											/>
											<span>{project.name}</span>
										</label>
									))}
								</div>
							)}
						</Field>
					</FieldGroup>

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
							{pending ? '正在保存…' : isEditing ? '保存修改' : '创建资源'}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
