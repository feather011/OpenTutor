import { ExternalLinkIcon, Globe2Icon, RefreshCwIcon } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import { ApiRequestError, describeApiError } from '@/api/domain/learning';
import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Resource, WebPreview } from '@/domain/learning';
import {
	useCancelWebPreview,
	useConfirmWebPreview,
	useCreateWebPreview,
	useDomainAvailability,
	useLearningProjects,
	useWebPreview,
	useWebPreviews,
} from '@/hooks/use-learning-data';

function shortDate(value: string): string {
	const parsed = new Date(value);
	return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

export function WebResourceImportButton({ projectId }: { projectId?: string }) {
	const urlId = useId();
	const projectFieldId = useId();
	const availability = useDomainAvailability('resources');
	const projects = useLearningProjects();
	const create = useCreateWebPreview();
	const confirm = useConfirmWebPreview();
	const cancel = useCancelWebPreview();
	const [open, setOpen] = useState(false);
	const [url, setUrl] = useState('');
	const [project, setProject] = useState(projectId ?? '');
	const [active, setActive] = useState<WebPreview | null>(null);
	const [expanded, setExpanded] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [capacityReached, setCapacityReached] = useState(false);
	const [confirmed, setConfirmed] = useState<Resource | null>(null);
	const previews = useWebPreviews(undefined, open && availability === 'api');
	const detail = useWebPreview(active?.candidateId, Boolean(active) && expanded);
	const busy = create.isPending || confirm.isPending || cancel.isPending;

	function projectLabel(value: string | undefined | null): string {
		if (!value) return '仅保存到资料库';
		return projects.data?.find((item) => item.id === value)?.name ?? '该项目';
	}

	function changeProject(value: string) {
		setProject(value);
		setActive(null);
		setExpanded(false);
		setError(null);
		setCapacityReached(false);
		setConfirmed(null);
	}

	function changeOpen(next: boolean) {
		if (busy) return;
		setOpen(next);
		if (!next) {
			setProject(projectId ?? '');
			setActive(null);
			setExpanded(false);
			setUrl('');
			setError(null);
			setCapacityReached(false);
			setConfirmed(null);
		}
	}

	async function requestPreview(value: string) {
		const trimmed = value.trim();
		if (!trimmed) {
			setError('请先填写网页地址。');
			return;
		}
		setError(null);
		setCapacityReached(false);
		setConfirmed(null);
		setExpanded(false);
		try {
			const preview = await create.mutateAsync({
				url: trimmed,
				projectId: project || undefined,
			});
			setActive(preview);
			setUrl(trimmed);
		} catch (cause) {
			if (
				cause instanceof ApiRequestError &&
				cause.code === 'web_preview_capacity_reached'
			) {
				setCapacityReached(true);
				setError('未完成的网页预览已达上限，请先确认或取消一个。');
				return;
			}
			setError(describeApiError(cause) ?? '网页预览失败，请稍后重试。');
		}
	}

	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		void requestPreview(url);
	}

	async function confirmActive() {
		if (!active) return;
		setError(null);
		try {
			const resource = await confirm.mutateAsync(active.candidateId);
			setConfirmed(resource);
			setActive(null);
			setExpanded(false);
			setUrl('');
			toast.success('网页快照已保存');
		} catch (cause) {
			setError(describeApiError(cause) ?? '保存网页快照失败，请稍后重试。');
		}
	}

	async function cancelPreview(candidateId: string) {
		setError(null);
		try {
			await cancel.mutateAsync(candidateId);
			if (active?.candidateId === candidateId) {
				setActive(null);
				setExpanded(false);
			}
		} catch (cause) {
			setError(describeApiError(cause) ?? '取消网页预览失败，请稍后重试。');
		}
	}

	function reopen(item: WebPreview) {
		setProject(item.projectId ?? '');
		setActive(item);
		setExpanded(false);
		setError(null);
		setCapacityReached(false);
		setConfirmed(null);
	}

	const pending = previews.data ?? [];
	const readingProject = confirmed?.projectIds[0];

	return (
		<Dialog open={open} onOpenChange={changeOpen}>
			<DialogTrigger asChild>
				<Button variant="outline" size={projectId ? 'sm' : 'default'}>
					<Globe2Icon />
					添加网页
				</Button>
			</DialogTrigger>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>添加网页</DialogTitle>
					<DialogDescription>
						{availability === 'api'
							? '抓取并提取一篇公开网页的正文，确认后保存为不可变快照。'
							: '添加网页需要连接真实数据服务。'}
					</DialogDescription>
				</DialogHeader>

				{availability === 'api' && (
					<div className="grid gap-4">
						{confirmed ? (
							<div className="grid gap-3 rounded-xl border border-border/70 bg-muted/30 p-4">
								<p className="text-sm font-medium">已保存为网页快照</p>
								<p className="text-sm text-muted-foreground">
									{confirmed.title} · {confirmed.sourceName}
								</p>
								<div className="flex flex-wrap gap-2">
									{readingProject ? (
										<Button asChild size="sm">
											<Link
												to={`/read/${confirmed.id}?projectId=${encodeURIComponent(readingProject)}`}
											>
												开始阅读
											</Link>
										</Button>
									) : (
										<Button asChild size="sm">
											<Link to={`/library/${confirmed.id}`}>查看资料</Link>
										</Button>
									)}
									{confirmed.sourceUrl ? (
										<Button asChild variant="outline" size="sm">
											<a
												href={confirmed.sourceUrl}
												target="_blank"
												rel="noopener noreferrer"
											>
												打开原网页
												<ExternalLinkIcon />
											</a>
										</Button>
									) : null}
									<Button variant="ghost" size="sm" onClick={() => changeOpen(false)}>
										完成
									</Button>
								</div>
							</div>
						) : (
							<form className="grid gap-3" onSubmit={submit}>
								<div className="grid gap-2">
									<Label htmlFor={urlId}>网页地址</Label>
									<Input
										id={urlId}
										value={url}
										onChange={(event) => {
											setUrl(event.target.value);
											setError(null);
										}}
										placeholder="https://example.org/article"
										disabled={busy}
									/>
								</div>
								{!projectId ? (
									<div className="grid gap-2">
										<Label htmlFor={projectFieldId}>关联项目</Label>
										<select
											id={projectFieldId}
											className="h-9 rounded-md border border-input bg-background px-3 text-sm"
											value={project}
											disabled={busy}
											onChange={(event) => changeProject(event.target.value)}
										>
											<option value="">不关联项目，仅保存到资料库</option>
											{(projects.data ?? []).map((item) => (
												<option key={item.id} value={item.id}>
													{item.name}
												</option>
											))}
										</select>
									</div>
								) : null}
								<Button type="submit" size="sm" disabled={busy || !url.trim()}>
									{create.isPending ? '正在获取并提取…' : '获取预览'}
								</Button>
							</form>
						)}

						{error ? (
							<p role="alert" className="text-sm text-destructive">
								{error}
							</p>
						) : null}

						{active ? (
							<section className="grid gap-3 rounded-xl border border-border/70 p-4">
								<div className="flex flex-wrap items-baseline justify-between gap-2">
									<h3 data-testid="web-preview-title" className="text-sm font-semibold">
										{active.title}
									</h3>
									<span className="text-xs text-text-tertiary">{active.sourceName}</span>
								</div>
								<p
									data-testid="web-preview-project"
									className="text-xs text-text-tertiary"
								>
									保存后会关联到：{projectLabel(active.projectId)}
								</p>
								<p className="whitespace-pre-wrap text-sm text-muted-foreground">
									{active.excerpt}
								</p>
								<p className="text-xs text-text-tertiary">
									{active.paragraphCount} 个段落 · {active.textChars} 个字符 · 有效期至{' '}
									{shortDate(active.expiresAt)}
								</p>
								{active.truncated ? (
									<p className="text-xs text-amber-700">
										正文达到提取上限，已保存部分内容。
									</p>
								) : null}
								<div className="flex flex-wrap gap-2">
									<Button
										type="button"
										variant="outline"
										size="sm"
										onClick={() => setExpanded((value) => !value)}
									>
										{expanded ? '收起完整内容' : '查看完整提取内容'}
									</Button>
									<Button
										type="button"
										size="sm"
										disabled={busy}
										onClick={() => void confirmActive()}
									>
										{confirm.isPending ? '正在保存…' : '保存为资料'}
									</Button>
									<Button
										type="button"
										variant="outline"
										size="sm"
										disabled={busy}
										onClick={() => {
											setExpanded(false);
											void requestPreview(active.requestedUrl);
										}}
									>
										<RefreshCwIcon />
										重新获取
									</Button>
									<Button
										type="button"
										variant="ghost"
										size="sm"
										disabled={busy}
										onClick={() => void cancelPreview(active.candidateId)}
									>
										取消预览
									</Button>
								</div>
								{expanded ? (
									<pre
										data-testid="web-preview-full-text"
										className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-muted/40 p-3 text-sm"
									>
										{detail.isLoading
											? '正在读取完整提取内容…'
											: (detail.data?.text ?? '未能读取完整内容。')}
									</pre>
								) : null}
							</section>
						) : null}

						<section className="grid gap-2">
							<h3 className="text-sm font-medium">未完成的预览</h3>
							{previews.isError && previews.data && previews.data.length > 0 ? (
								<div
									data-testid="web-preview-list-stale"
									className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300/70 bg-amber-50/60 px-3 py-2 text-xs text-amber-800"
								>
									<span>列表刷新失败，下面可能不是最新候选。</span>
									<Button
										type="button"
										variant="outline"
										size="sm"
										onClick={() => void previews.refetch()}
									>
										重试
									</Button>
								</div>
							) : null}
							{previews.isError && !previews.data ? (
								<div
									data-testid="web-preview-list-error"
									role="alert"
									className="grid gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
								>
									<span>未能读取未完成的预览，请重试。</span>
									<Button
										type="button"
										variant="outline"
										size="sm"
										onClick={() => void previews.refetch()}
									>
										重试
									</Button>
								</div>
							) : previews.isError && pending.length === 0 ? (
								<div
									data-testid="web-preview-list-empty-unknown"
									className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300/70 bg-amber-50/60 px-3 py-2 text-xs text-amber-800"
								>
									<span>列表刷新失败；上次读取时为空，当前状态无法确认。</span>
									<Button
										type="button"
										variant="outline"
										size="sm"
										onClick={() => void previews.refetch()}
									>
										重试
									</Button>
								</div>
							) : previews.isLoading && !previews.data ? (
								<p className="text-sm text-text-tertiary">正在读取…</p>
							) : pending.length === 0 ? (
								<p className="text-sm text-text-tertiary">没有未完成的网页预览。</p>
							) : (
								<ul data-testid="web-preview-list" className="grid gap-2">
									{pending.map((item) => (
										<li
											key={item.candidateId}
											className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 px-3 py-2 text-sm"
										>
											<span className="min-w-0">
												<span className="block truncate font-medium">{item.title}</span>
												<span className="text-xs text-text-tertiary">
													{item.sourceName} · {projectLabel(item.projectId)} · 有效期至{' '}
													{shortDate(item.expiresAt)}
												</span>
											</span>
											<span className="flex gap-2">
												<Button
													type="button"
													variant="outline"
													size="sm"
													disabled={busy}
													onClick={() => reopen(item)}
												>
													继续查看
												</Button>
												<Button
													type="button"
													variant="ghost"
													size="sm"
													disabled={busy}
													onClick={() => void cancelPreview(item.candidateId)}
												>
													取消
												</Button>
											</span>
										</li>
									))}
								</ul>
							)}
							{capacityReached ? (
								<p className="text-xs text-amber-700">
									请在上方继续处理一个已有预览，或取消后再获取新的网页。
								</p>
							) : null}
						</section>
					</div>
				)}
				<DialogFooter>
					<Button variant="outline" onClick={() => changeOpen(false)} disabled={busy}>
						关闭
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
