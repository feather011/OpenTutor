import { Loader2Icon, SparklesIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { ApiRequestError } from '@/api/domain/errors';
import { describeApiError } from '@/api/domain/learning';
import { MentorCitationList } from '@/components/mentor/MentorCitationList';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import type { MentorExerciseDraft } from '@/domain/learning';
import {
	useConfirmMentorExerciseDraft,
	useGenerateMentorExerciseDraft,
} from '@/hooks/use-learning-data';

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	sessionId: string;
	projectId: string;
}

function issueMessages(cause: unknown): string[] {
	if (cause instanceof ApiRequestError) {
		const details = cause.details;
		if (details && typeof details === 'object' && 'issues' in details) {
			const issues = (details as { issues?: unknown }).issues;
			if (Array.isArray(issues)) {
				return issues
					.filter((item): item is { message?: string } => typeof item === 'object')
					.map((item) => String(item.message ?? '生成内容不合要求'))
					.slice(0, 6);
			}
		}
	}
	return [];
}

/**
 * 生成练习 → 预览 → 确认。
 *
 * 草稿只是预览：确认之前不会出现评估。校验失败时列出具体问题，不保留半成品。
 */
export function MentorExerciseDialog({
	open,
	onOpenChange,
	sessionId,
	projectId,
}: Props) {
	const generate = useGenerateMentorExerciseDraft();
	const confirm = useConfirmMentorExerciseDraft();
	const [draft, setDraft] = useState<MentorExerciseDraft | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [issues, setIssues] = useState<string[]>([]);

	useEffect(() => {
		if (!open) {
			setDraft(null);
			setError(null);
			setIssues([]);
		}
	}, [open]);

	useEffect(() => {
		setDraft(null);
		setError(null);
		setIssues([]);
	}, [sessionId]);

	const runGenerate = async () => {
		setError(null);
		setIssues([]);
		try {
			setDraft(await generate.mutateAsync(sessionId));
		} catch (cause) {
			setError(describeApiError(cause) ?? '生成练习失败，请稍后重试。');
			setIssues(issueMessages(cause));
		}
	};

	const runConfirm = async () => {
		if (!draft) return;
		setError(null);
		setIssues([]);
		try {
			setDraft(await confirm.mutateAsync(draft.id));
		} catch (cause) {
			setError(describeApiError(cause) ?? '确认失败，请稍后重试。');
		}
	};

	const confirmed = draft?.status === 'confirmed' && Boolean(draft.assessmentId);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>生成练习</DialogTitle>
					<DialogDescription>
						根据本轮选中的资料生成两道单选题。确认前只是草稿，不会创建评估。
					</DialogDescription>
				</DialogHeader>

				{!draft && !generate.isPending ? (
					<div className="flex flex-col gap-3">
						<Button onClick={() => void runGenerate()} disabled={generate.isPending}>
							<SparklesIcon /> 开始生成
						</Button>
						{error ? (
							<Alert variant="destructive">
								<AlertTitle>没有生成草稿</AlertTitle>
								<AlertDescription>
									<p>{error}</p>
									{issues.length > 0 ? (
										<ul className="list-disc pl-5">
											{issues.map((issue) => (
												<li key={issue}>{issue}</li>
											))}
										</ul>
									) : null}
								</AlertDescription>
							</Alert>
						) : null}
					</div>
				) : null}

				{generate.isPending ? (
					<p className="flex items-center gap-2 text-sm text-text-tertiary">
						<Loader2Icon className="size-4 animate-spin" />
						正在阅读选中的资料并出题…
					</p>
				) : null}

				{draft ? (
					<div className="flex flex-col gap-4">
						<div className="flex flex-wrap items-center gap-2">
							<span className="font-medium">{draft.title}</span>
							<Badge variant={confirmed ? 'default' : 'secondary'}>
								{confirmed ? '已创建评估' : '草稿'}
							</Badge>
						</div>

						{draft.unreadable.length > 0 ? (
							<p className="text-xs text-text-tertiary">
								有 {draft.unreadable.length} 份资料无法阅读，已在出题时跳过。
							</p>
						) : null}
						{draft.unavailableResourceIds.length > 0 ? (
							<p className="text-xs text-destructive">
								有来源已失效，相关原文不再展示。
							</p>
						) : null}

						{draft.questions.map((question, index) => (
							<div key={`${draft.id}-${index}`} className="flex flex-col gap-2 rounded-lg border p-3">
								<p className="text-sm font-medium">
									第 {index + 1} 题 · {question.prompt}
								</p>
								<ul className="flex flex-col gap-1 text-sm">
									{question.options.map((option, optionIndex) => (
										<li
											key={`${index}-${optionIndex}`}
											className={
												optionIndex === question.correctIndex
													? 'font-medium text-foreground'
													: 'text-muted-foreground'
											}
										>
											{optionIndex === question.correctIndex ? '✓ ' : '· '}
											{option}
										</li>
									))}
								</ul>
								<p className="text-xs text-text-tertiary">解析：{question.explanation}</p>
								<MentorCitationList citations={question.citations} projectId={projectId} />
							</div>
						))}

						{error ? (
							<Alert variant="destructive">
								<AlertTitle>操作没有完成</AlertTitle>
								<AlertDescription>{error}</AlertDescription>
							</Alert>
						) : null}

						{confirmed && draft.assessmentId ? (
							<div className="flex items-center gap-2">
								<Button asChild>
									<Link to={`/assessments/${draft.assessmentId}`}>去作答</Link>
								</Button>
								<Button variant="ghost" onClick={() => onOpenChange(false)}>
									关闭
								</Button>
							</div>
						) : (
							<div className="flex items-center gap-2">
								<Button
									onClick={() => void runConfirm()}
									disabled={confirm.isPending}
								>
									{confirm.isPending ? '正在创建评估…' : '确认并创建评估'}
								</Button>
								<Button
									variant="outline"
									onClick={() => void runGenerate()}
									disabled={generate.isPending || confirm.isPending}
								>
									重新生成
								</Button>
							</div>
						)}
					</div>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
