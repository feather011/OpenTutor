import { UploadIcon } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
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
	DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
	useDomainAvailability,
	useImportResource,
	useLearningProjects,
	useUpdateResource,
} from '@/hooks/use-learning-data';

const MAX_FILE_BYTES = 10 * 1024 * 1024;

export function ResourceImportButton({ projectId }: { projectId?: string }) {
	const navigate = useNavigate();
	const availability = useDomainAvailability('resources');
	const upload = useImportResource();
	const update = useUpdateResource();
	const projects = useLearningProjects();
	const [open, setOpen] = useState(false);
	const [file, setFile] = useState<File | null>(null);
	const [selectedProjects, setSelectedProjects] = useState<string[]>([]);
	const [error, setError] = useState<string | null>(null);
	const fileInputId = useId();

	function changeOpen(next: boolean) {
		if (upload.isPending || update.isPending) return;
		setOpen(next);
		if (!next) {
			setFile(null);
			setSelectedProjects([]);
			setError(null);
		}
	}

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!file || availability !== 'api' || upload.isPending || update.isPending) return;
		if (!/\.(pdf|txt|md)$/i.test(file.name)) {
			setError('请选择 PDF、TXT 或 Markdown 文件。');
			return;
		}
		if (file.size === 0 || file.size > MAX_FILE_BYTES) {
			setError('请选择非空且不超过 10 MB 的文件。');
			return;
		}
		setError(null);
		const targetProjects = projectId ? [projectId] : selectedProjects;
		try {
			const resource = await upload.mutateAsync({ file, projectId: targetProjects[0] });
			if (targetProjects.length > 1) {
				try {
					await update.mutateAsync({
						resourceId: resource.id,
						patch: { projectIds: targetProjects },
					});
				} catch {
					toast.error('资料已导入，但部分项目关联失败，请在资料详情中调整。');
				}
			}
			setFile(null);
			setSelectedProjects([]);
			setOpen(false);
			toast.success('资料已导入');
			void navigate('/library/' + encodeURIComponent(resource.id));
		} catch (cause) {
			setError(describeApiError(cause) ?? '导入失败，请重试。');
		}
	}

	return (
		<Dialog open={open} onOpenChange={changeOpen}>
			<DialogTrigger asChild>
				<Button variant="outline" size={projectId ? 'sm' : 'default'}>
					<UploadIcon />
					导入资料
				</Button>
			</DialogTrigger>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>导入资料</DialogTitle>
					<DialogDescription>
						{availability === 'api'
							? '支持 PDF、TXT 和 Markdown，单个文件最多 10 MB。'
							: '导入文件需要连接真实数据服务。'}
					</DialogDescription>
				</DialogHeader>
				{availability === 'api' && (
					<form className="grid gap-4" onSubmit={(event) => void submit(event)}>
						<div className="grid gap-2">
							<Label htmlFor={fileInputId}>选择文件</Label>
							<Input
								id={fileInputId}
								type="file"
								accept=".pdf,.txt,.md"
								disabled={upload.isPending}
								onChange={(event) => {
									setFile(event.target.files?.[0] ?? null);
									setError(null);
								}}
							/>
						</div>
						{!projectId ? (
							<fieldset className="grid gap-2">
								<legend className="text-sm font-medium">关联项目</legend>
								<p className="text-xs text-text-tertiary">
									可以多选；不选则只保存到资料库，之后再关联。
								</p>
								{(projects.data ?? []).map((project) => (
									<label key={project.id} className="flex items-center gap-2 text-sm">
										<input
											type="checkbox"
											aria-label={`关联项目 ${project.name}`}
											checked={selectedProjects.includes(project.id)}
											disabled={upload.isPending}
											onChange={(event) =>
												setSelectedProjects((current) =>
													event.target.checked
														? [...current, project.id]
														: current.filter((id) => id !== project.id),
												)
											}
										/>
										{project.name}
									</label>
								))}
							</fieldset>
						) : null}
						{error && (
							<p role="alert" className="text-sm text-destructive">{error}</p>
						)}
						<DialogFooter>
							<Button type="button" variant="outline" onClick={() => changeOpen(false)} disabled={upload.isPending || update.isPending}>
								取消
							</Button>
							<Button type="submit" disabled={!file || upload.isPending || update.isPending}>
								{upload.isPending || update.isPending ? '导入中…' : '导入'}
							</Button>
						</DialogFooter>
					</form>
				)}
			</DialogContent>
		</Dialog>
	);
}
