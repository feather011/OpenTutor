import {
	ArrowDownIcon,
	ArrowUpIcon,
	BookOpenIcon,
	CheckIcon,
	PencilIcon,
	PlusIcon,
	RefreshCwIcon,
	Trash2Icon,
	XIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { getResourceSegment } from '@/api/domain/learning';
import { Markdown } from '@/components/markdown';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { LearningProject, Resource } from '@/domain/learning';
import type {
	BookPracticeDraft,
	LearningBook,
	LearningBookChapterSummary,
	LearningBookCitation,
	LearningBookPreviewView,
} from '@/domain/learning-book';
import {
	loadLearningBookPosition,
	loadLearningBookScroll,
	saveLearningBookPosition,
	saveLearningBookScroll,
	useAddLearningBookChapter,
	useConfirmBookPractice,
	useConfirmLearningBookOutline,
	useConfirmLearningBookPreview,
	useCreateBookPractice,
	useCreateLearningBook,
	useDeleteLearningBook,
	useDeleteLearningBookChapter,
	useDiscardLearningBookPreview,
	useGenerateLearningBookChapter,
	useGenerateLearningBookOutline,
	useLearningBook,
	useLearningBookChapter,
	useRenameLearningBookChapter,
	useReorderLearningBookChapters,
	useSession,
	useUpdateLearningBookChapter,
} from '@/hooks/use-learning-book';
import { useLearningResourcesByProject } from '@/hooks/use-learning-data';

function requestId(): string {
	if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
		return crypto.randomUUID();
	}
	return `request-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function errorText(error: unknown): string | null {
	if (!error) {
		return null;
	}
	return error instanceof Error ? error.message : '操作失败，请稍后重试。';
}

type CitationVerification =
	| { status: 'checking' }
	| { status: 'available'; text: string; sourceName: string }
	| { status: 'changed'; text: string; sourceName: string }
	| { status: 'unavailable'; reason: string };

async function textMatchesCitation(
	text: string,
	expectedHash: string,
	fallbackQuote: string,
): Promise<boolean> {
	if (expectedHash && globalThis.crypto?.subtle) {
		const digest = await globalThis.crypto.subtle.digest(
			'SHA-256',
			new TextEncoder().encode(text),
		);
		const hash = Array.from(new Uint8Array(digest))
			.map((value) => value.toString(16).padStart(2, '0'))
			.join('');
		return hash === expectedHash;
	}
	return text === fallbackQuote;
}

function CitationItem({
	citation,
	projectId,
	testPrefix,
}: {
	citation: LearningBookCitation;
	projectId: string;
	testPrefix: string;
}) {
	const citationFingerprint = JSON.stringify([
		citation.resourceId,
		citation.paragraphId,
		citation.textSha256,
		citation.status,
		citation.available,
		citation.sourceName,
		citation.quote,
	]);
	const [verification, setVerification] = useState<{
		fingerprint: string;
		result: CitationVerification;
	} | null>(null);
	const requestRef = useRef(0);
	useEffect(() => {
		// New server citation data invalidates any local verification and any
		// in-flight request that started against the previous hash/status.
		requestRef.current += 1;
	}, [citationFingerprint]);
	const effective =
		verification?.fingerprint === citationFingerprint ? verification.result : null;
	const canInspect = citation.status === 'available' || citation.status === 'changed';
	const statusKind = effective?.status ?? citation.status;
	const openHref = `/read/${citation.resourceId}?projectId=${encodeURIComponent(projectId)}&paragraph=${encodeURIComponent(citation.paragraphId)}`;

	async function verify() {
		const sequence = requestRef.current + 1;
		requestRef.current = sequence;
		const fingerprintAtRequest = citationFingerprint;
		setVerification({
			fingerprint: fingerprintAtRequest,
			result: { status: 'checking' },
		});
		try {
			const segment = await getResourceSegment(
				citation.resourceId,
				citation.paragraphId,
				projectId,
			);
			if (requestRef.current !== sequence) {
				return;
			}
			const matches = await textMatchesCitation(
				segment.text,
				citation.textSha256,
				citation.quote,
			);
			if (requestRef.current !== sequence) {
				return;
			}
			setVerification((current) => {
				if (current && current.fingerprint !== fingerprintAtRequest) {
					return current;
				}
				return {
					fingerprint: fingerprintAtRequest,
					result: {
						status: matches ? 'available' : 'changed',
						text: segment.text,
						sourceName: segment.sourceName,
					},
				};
			});
		} catch {
			if (requestRef.current !== sequence) {
				return;
			}
			setVerification((current) => {
				if (current && current.fingerprint !== fingerprintAtRequest) {
					return current;
				}
				return {
					fingerprint: fingerprintAtRequest,
					result: {
						status: 'unavailable',
						reason: '资料已移出、删除，或当前段落无法读取；不能继续视为已核验。',
					},
				};
			});
		}
	}

	const statusLabel =
		statusKind === 'checking'
			? '核验中'
			: statusKind === 'available'
				? '已核验'
				: statusKind === 'changed'
					? '与生成时不同'
					: '不可用';
	const sourceName =
		effective && effective.status !== 'checking' && effective.status !== 'unavailable'
			? effective.sourceName || '当前来源'
			: effective?.status === 'unavailable'
				? '来源不可用'
				: citation.sourceName || '来源不可用';
	const showOldQuote = effective === null && Boolean(citation.quote);
	const currentText =
		effective && (effective.status === 'available' || effective.status === 'changed')
			? effective.text
			: null;

	return (
		<li
			className="rounded-md border p-3 text-sm"
			data-testid={`learning-book-citation-${citation.paragraphId}`}
		>
			<div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
				<span>{sourceName}</span>
				{citation.page !== null && <span>第 {citation.page} 页</span>}
				<span
					className={
						statusKind === 'available' ? 'text-emerald-600' : 'text-amber-600'
					}
					data-testid={`${testPrefix}-status-${citation.paragraphId}`}
				>
					{statusLabel}
				</span>
			</div>
			{showOldQuote ? (
				<blockquote className="mt-2 border-l-2 pl-3">{citation.quote}</blockquote>
			) : effective === null ? (
				<p className="mt-2 text-muted-foreground">
					{citation.reason ??
						'原文暂不可核验；章节正文仍保留，但不应当作已核验引文。'}
				</p>
			) : null}
			{canInspect && (
				<div className="mt-2 flex flex-wrap items-center gap-2">
					<Button
						size="sm"
						variant="outline"
						onClick={verify}
						disabled={effective?.status === 'checking'}
						data-testid={`${testPrefix}-verify-${citation.paragraphId}`}
					>
						{statusKind === 'changed' ? '查看当前段落' : '重新核验'}
					</Button>
					<Link
						className="text-xs underline underline-offset-2"
						to={openHref}
						data-testid={`${testPrefix}-open-${citation.paragraphId}`}
					>
						打开资料段落
					</Link>
				</div>
			)}
			{effective?.status === 'checking' && (
				<p className="mt-2 text-xs text-muted-foreground">正在读取当前段落…</p>
			)}
			{effective?.status === 'unavailable' && (
				<p
					className="mt-2 text-xs text-destructive"
					data-testid={`${testPrefix}-current-error-${citation.paragraphId}`}
				>
					{effective.reason}
				</p>
			)}
			{currentText !== null && (
				<div
					className="mt-2 rounded-md bg-muted/40 p-2"
					data-testid={`${testPrefix}-current-${citation.paragraphId}`}
				>
					<p className="text-xs font-medium">
						{effective?.status === 'changed'
							? '当前段落（与生成时不同）'
							: '当前段落（与生成时一致）'}
					</p>
					<blockquote className="mt-1 border-l-2 pl-3">{currentText}</blockquote>
				</div>
			)}
		</li>
	);
}

function CitationList({
	citations,
	projectId,
	testId = 'learning-book-citations',
}: {
	citations: LearningBookCitation[];
	projectId: string;
	testId?: string;
}) {
	if (!citations.length) {
		return <p className="text-sm text-muted-foreground">本章没有引用。</p>;
	}
	return (
		<ul className="space-y-2" data-testid={testId}>
			{citations.map((citation) => (
				<CitationItem
					key={`${citation.resourceId}-${citation.paragraphId}`}
					citation={citation}
					projectId={projectId}
					testPrefix={testId}
				/>
			))}
		</ul>
	);
}

function PreviewPanel({
	bookId,
	chapterId,
	chapterVersion,
	preview,
	projectId,
}: {
	bookId: string;
	chapterId: string;
	chapterVersion: number;
	preview: LearningBookPreviewView;
	projectId: string;
}) {
	const confirm = useConfirmLearningBookPreview(projectId, bookId);
	const discard = useDiscardLearningBookPreview(projectId, bookId);
	const busy = confirm.isPending || discard.isPending;
	return (
		<Card data-testid="learning-book-preview">
			<CardHeader>
				<CardTitle className="text-base">待审阅的生成结果</CardTitle>
				<CardDescription>
					{preview.staleBased
						? '该预览基于旧章节版本，只能查看，不能确认；请放弃后重新生成。'
						: '确认后才会替换当前章节正文。'}
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3">
				<div className="rounded-md bg-muted/40 p-3 text-sm" data-testid="learning-book-preview-content">
					<Markdown>{preview.content}</Markdown>
				</div>
				<CitationList
					citations={preview.citations}
					projectId={projectId}
					testId="learning-book-preview-citations"
				/>
				{preview.staleBased && (
					<p className="text-sm text-amber-600" data-testid="learning-book-preview-stale">
						章节已在别处修改，旧预览不可确认。
					</p>
				)}
				{errorText(confirm.error ?? discard.error) && (
					<p className="text-sm text-destructive" data-testid="learning-book-preview-error">
						{errorText(confirm.error ?? discard.error)}
					</p>
				)}
				<div className="flex flex-wrap gap-2">
					<Button
						size="sm"
						disabled={busy || preview.staleBased}
						onClick={() =>
							confirm.mutate({
								chapterId,
								previewId: preview.id,
								expectedChapterVersion: chapterVersion,
							})
						}
						data-testid="learning-book-preview-confirm"
					>
						<CheckIcon className="size-4" /> 确认替换
					</Button>
					<Button
						size="sm"
						variant="outline"
						disabled={busy}
						onClick={() =>
							discard.mutate({ chapterId, previewId: preview.id })
						}
						data-testid="learning-book-preview-discard"
					>
						<XIcon className="size-4" /> 放弃
					</Button>
				</div>
			</CardContent>
		</Card>
	);
}

function PracticePanel({
	book,
	chapterId,
	projectId,
}: {
	book: LearningBook;
	chapterId: string;
	projectId: string;
}) {
	const create = useCreateBookPractice(projectId, book.id);
	const confirm = useConfirmBookPractice();
	const [draft, setDraft] = useState<BookPracticeDraft | null>(null);
	const busy = create.isPending || confirm.isPending;
	const error = errorText(create.error ?? confirm.error);

	return (
		<div className="rounded-md border p-3" data-testid="learning-book-practice">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div>
					<h3 className="text-sm font-medium">章节练习</h3>
					<p className="text-xs text-muted-foreground">
						只使用本章已核验的原文引用；确认后创建一份独立评估。
					</p>
				</div>
				<Button
					size="sm"
					variant="outline"
					disabled={busy}
					onClick={() =>
						create.mutate(
							{ chapterId, clientRequestId: requestId() },
							{ onSuccess: setDraft },
						)
					}
					data-testid="learning-book-create-practice"
				>
					{create.isPending ? '出题中…' : '生成章节练习'}
				</Button>
			</div>
			{error && (
				<p className="mt-2 text-sm text-destructive" data-testid="learning-book-practice-error">
					{error}
				</p>
			)}
			{draft && (
				<div className="mt-3 space-y-3" data-testid="learning-book-practice-draft">
					<h4 className="text-sm font-medium">{draft.title}</h4>
					<ol className="space-y-3">
						{draft.questions.map((question, index) => (
							<li key={`${draft.id}-${index}`} className="rounded-md bg-muted/40 p-3 text-sm">
								<p className="font-medium">{question.prompt}</p>
								<ul className="mt-2 space-y-1">
									{question.options.map((option, optionIndex) => (
										<li
											key={option}
											className={
												draft.status === 'pending' &&
												optionIndex === question.correctIndex
													? 'text-emerald-700'
													: ''
											}
										>
											{String.fromCharCode(65 + optionIndex)}. {option}
											{draft.status === 'pending' &&
												optionIndex === question.correctIndex && '（答案预览）'}
										</li>
									))}
								</ul>
								{draft.status === 'pending' && question.explanation && (
									<p className="mt-2 text-xs text-muted-foreground">
										{question.explanation}
									</p>
								)}
							</li>
						))}
					</ol>
					{draft.status === 'pending' ? (
						<Button
							size="sm"
							disabled={busy}
							onClick={() =>
								confirm.mutate(draft, { onSuccess: setDraft })
							}
							data-testid="learning-book-confirm-practice"
						>
							{confirm.isPending ? '创建评估中…' : '确认练习并创建评估'}
						</Button>
					) : (
						draft.assessmentId && (
							<Button asChild size="sm" data-testid="learning-book-open-assessment">
								<Link to={`/assessments/${draft.assessmentId}`}>打开评估作答</Link>
							</Button>
						)
					)}
				</div>
			)}
		</div>
	);
}

function ChapterReader({
	book,
	chapterId,
	projectId,
}: {
	book: LearningBook;
	chapterId: string;
	projectId: string;
}) {
	const chapterQuery = useLearningBookChapter(book.id, projectId, chapterId);
	const update = useUpdateLearningBookChapter(projectId, book.id);
	const generate = useGenerateLearningBookChapter(projectId, book.id);
	const userId = useSession();
	const scrollRef = useRef<HTMLDivElement | null>(null);
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState('');
	const chapter = chapterQuery.data;
	const error = errorText(chapterQuery.error);
	useEffect(() => {
		if (chapter) {
			setDraft(chapter.content);
			setEditing(false);
		}
	}, [chapter]);
	useEffect(() => {
		const element = scrollRef.current;
		if (!element || !chapter) {
			return;
		}
		const saved = loadLearningBookScroll(userId, projectId, book.id, chapter.id);
		if (saved !== null) {
			element.scrollTop = saved;
		}
	}, [book.id, chapter, projectId, userId]);

	if (chapterQuery.isLoading) {
		return <p className="text-sm text-muted-foreground">正在读取章节…</p>;
	}
	if (error || !chapter) {
		return <Alert variant="destructive"><AlertDescription>{error ?? '章节不存在'}</AlertDescription></Alert>;
	}
	const preview = chapter.pendingPreview;
	return (
		<Card data-testid="learning-book-reader">
			<CardHeader className="gap-2">
				<div className="flex flex-wrap items-start justify-between gap-2">
					<div>
						<CardTitle>{chapter.title}</CardTitle>
						<CardDescription>
							版本 {chapter.version} · {chapter.status === 'ready' ? '已保存正文' : '仅大纲'}
						</CardDescription>
					</div>
					<div className="flex flex-wrap gap-2">
						<Button
							size="sm"
							variant="outline"
							disabled={Boolean(preview) || generate.isPending}
							onClick={() =>
								generate.mutate({
									chapterId: chapter.id,
									clientRequestId: requestId(),
									expectedChapterVersion: chapter.version,
								})
							}
							data-testid="learning-book-generate-chapter"
						>
							<RefreshCwIcon className="size-4" />
							{generate.isPending ? '生成中…' : preview ? '有待审预览' : '生成本章'}
						</Button>
						{!editing ? (
							<Button
								size="sm"
								variant="outline"
								onClick={() => {
									setDraft(chapter.content);
									setEditing(true);
								}}
								data-testid="learning-book-edit"
							>
								<PencilIcon className="size-4" /> 编辑
							</Button>
						) : (
							<>
								<Button
									size="sm"
									disabled={update.isPending}
									onClick={() =>
										update.mutate({
											chapterId: chapter.id,
											title: chapter.title,
											content: draft,
											expectedChapterVersion: chapter.version,
										})
									}
									data-testid="learning-book-save"
								>
									保存
								</Button>
								<Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
									取消
								</Button>
							</>
						)}
					</div>
				</div>
			</CardHeader>
			<CardContent>
				<div
					ref={scrollRef}
					onScroll={(event) =>
						saveLearningBookScroll(
							userId,
							projectId,
							book.id,
							chapter.id,
							event.currentTarget.scrollTop,
						)
					}
					className="max-h-[70vh] space-y-4 overflow-y-auto pr-1"
					data-testid="learning-book-scroll"
				>
				{chapter.activeRun && (
					<p className="text-sm text-muted-foreground" data-testid="learning-book-active-run">
						章节正在生成；刷新后仍会恢复这个状态。
					</p>
				)}
				{errorText(generate.error ?? update.error) && (
					<p className="text-sm text-destructive" data-testid="learning-book-chapter-error">
						{errorText(generate.error ?? update.error)}
					</p>
				)}
				{editing ? (
					<Textarea
						value={draft}
						onChange={(event) => setDraft(event.target.value)}
						rows={12}
						data-testid="learning-book-content-input"
					/>
				) : chapter.content ? (
					<div
						className="text-sm leading-7"
						data-testid="learning-book-content"
					>
						<Markdown>{chapter.content}</Markdown>
					</div>
				) : (
					<p className="text-sm text-muted-foreground">
						本章还没有正文。生成结果会先进入待审预览，不会直接覆盖。
					</p>
				)}
				{preview && (
					<PreviewPanel
						bookId={book.id}
						chapterId={chapter.id}
						chapterVersion={chapter.version}
						preview={preview}
						projectId={projectId}
					/>
				)}
				<div>
					<h3 className="mb-2 text-sm font-medium">原文引用</h3>
					<CitationList
						citations={chapter.citations}
						projectId={projectId}
						testId="learning-book-chapter-citations"
					/>
				</div>
				<PracticePanel book={book} chapterId={chapter.id} projectId={projectId} />
				</div>
			</CardContent>
		</Card>
	);
}

function OutlineEditor({
	book,
	projectId,
	confirmed = false,
}: {
	book: LearningBook;
	projectId: string;
	confirmed?: boolean;
}) {
	const generate = useGenerateLearningBookOutline(projectId, book.id);
	const add = useAddLearningBookChapter(projectId, book.id);
	const rename = useRenameLearningBookChapter(projectId, book.id);
	const reorder = useReorderLearningBookChapters(projectId, book.id);
	const remove = useDeleteLearningBookChapter(projectId, book.id);
	const confirm = useConfirmLearningBookOutline(projectId, book.id);
	const [titleDrafts, setTitleDrafts] = useState<Record<string, string>>({});
	const [newTitle, setNewTitle] = useState('');
	const [armedDelete, setArmedDelete] = useState<string | null>(null);
	const busy =
		generate.isPending || add.isPending || rename.isPending || reorder.isPending || remove.isPending || confirm.isPending;
	const error = errorText(
		generate.error ?? add.error ?? rename.error ?? reorder.error ?? remove.error ?? confirm.error,
	);

	function move(chapter: LearningBookChapterSummary, direction: -1 | 1) {
		const ids = book.chapters.map((item) => item.id);
		const index = ids.indexOf(chapter.id);
		const target = index + direction;
		if (target < 0 || target >= ids.length) {
			return;
		}
		[ids[index], ids[target]] = [ids[target], ids[index]];
		reorder.mutate({ chapterIds: ids, expectedOutlineVersion: book.outlineVersion });
	}

	return (
		<Card data-testid="learning-book-outline">
			<CardHeader>
				<CardTitle className="text-base">{confirmed ? '章节结构' : '大纲草稿'}</CardTitle>
				<CardDescription>
					{confirmed
						? '可新增空章、改标题和排序；已有正文或待审预览的章节不能删除。'
						: '生成后可增删空章、改标题和排序；确认前可反复调整。'}
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-4">
				{book.outlineStale && (
					<p className="text-sm text-amber-600" data-testid="learning-book-outline-stale">
						所选资料已变化，请重新生成或确认前检查大纲。
					</p>
				)}
				<div className="space-y-2">
					{book.chapters.map((chapter, index) => (
						<div
							key={chapter.id}
							className="flex flex-wrap items-center gap-2 rounded-md border p-2"
							data-testid={`learning-book-outline-chapter-${chapter.id}`}
						>
							<span className="w-6 text-xs text-muted-foreground">{index + 1}</span>
							<Input
								value={titleDrafts[chapter.id] ?? chapter.title}
								onChange={(event) =>
									setTitleDrafts((current) => ({
										...current,
										[chapter.id]: event.target.value,
									}))
								}
								onBlur={(event) => {
									const next = event.target.value.trim();
									if (next && next !== chapter.title) {
										rename.mutate({
											chapterId: chapter.id,
											title: next,
											expectedOutlineVersion: book.outlineVersion,
										});
									}
									setTitleDrafts((current) => {
										const copy = { ...current };
										delete copy[chapter.id];
										return copy;
									});
								}}
								aria-label={`章节 ${index + 1} 标题`}
								className="min-w-40 flex-1"
								data-testid={`learning-book-outline-title-${chapter.id}`}
							/>
							<Button
								size="icon"
								variant="ghost"
								disabled={busy || index === 0}
								onClick={() => move(chapter, -1)}
								aria-label="上移"
							>
								<ArrowUpIcon className="size-4" />
							</Button>
							<Button
								size="icon"
								variant="ghost"
								disabled={busy || index === book.chapters.length - 1}
								onClick={() => move(chapter, 1)}
								aria-label="下移"
							>
								<ArrowDownIcon className="size-4" />
							</Button>
							<Button
								size="sm"
								variant={armedDelete === chapter.id ? 'destructive' : 'ghost'}
								disabled={busy || chapter.hasContent}
								onClick={() => {
									if (armedDelete === chapter.id) {
										remove.mutate({
											chapterId: chapter.id,
											expectedOutlineVersion: book.outlineVersion,
										});
										setArmedDelete(null);
									} else {
										setArmedDelete(chapter.id);
									}
								}}
								data-testid={`learning-book-delete-chapter-${chapter.id}`}
							>
								{armedDelete === chapter.id ? '确认删除' : <Trash2Icon className="size-4" />}
							</Button>
						</div>
					))}
				</div>
				<div className="flex flex-wrap gap-2">
					<Input
						value={newTitle}
						onChange={(event) => setNewTitle(event.target.value)}
						placeholder="新空章标题"
						className="max-w-60"
						data-testid="learning-book-new-chapter-title"
					/>
					<Button
						variant="outline"
						disabled={busy || !newTitle.trim()}
						onClick={() => {
							add.mutate({
								title: newTitle.trim(),
								position: book.chapters.length,
								expectedOutlineVersion: book.outlineVersion,
							});
							setNewTitle('');
						}}
						data-testid="learning-book-add-chapter"
					>
						<PlusIcon className="size-4" /> 新增空章
					</Button>
				</div>
				{error && <p className="text-sm text-destructive" data-testid="learning-book-outline-error">{error}</p>}
				{!confirmed && (
					<>
						<div className="flex flex-wrap gap-2">
							<Button
								disabled={busy}
								onClick={() =>
									generate.mutate({
										clientRequestId: requestId(),
										expectedOutlineVersion: book.outlineVersion,
									})
								}
								data-testid="learning-book-generate-outline"
							>
								{generate.isPending
									? '生成中…'
									: book.chapters.length
										? '重新生成大纲'
										: '生成大纲'}
							</Button>
							<Button
								variant="secondary"
								disabled={busy || !book.chapters.length}
								onClick={() =>
									confirm.mutate({ expectedOutlineVersion: book.outlineVersion })
								}
								data-testid="learning-book-confirm-outline"
							>
								确认大纲
							</Button>
						</div>
						<p className="text-xs text-muted-foreground">
							重新生成会调用模型，可能产生费用；已有正文时不会覆盖。
						</p>
					</>
				)}
			</CardContent>
		</Card>
	);
}

export function LearningBookSection({ project }: { project: LearningProject }) {
	const userId = useSession();
	const bookQuery = useLearningBook(project.id);
	const resourcesQuery = useLearningResourcesByProject(project.id);
	const create = useCreateLearningBook(project.id);
	const remove = useDeleteLearningBook(project.id, bookQuery.data?.id ?? null);
	const [goal, setGoal] = useState('');
	const [selected, setSelected] = useState<string[]>([]);
	const [activeChapterId, setActiveChapterId] = useState<string | null>(null);
	const [armedDelete, setArmedDelete] = useState(false);
	const book = bookQuery.data ?? null;
	const resources: Resource[] = useMemo(
		() => resourcesQuery.data ?? [],
		[resourcesQuery.data],
	);

	useEffect(() => {
		if (!book) {
			setActiveChapterId(null);
			return;
		}
		const exists = book.chapters.some((chapter) => chapter.id === activeChapterId);
		if (exists) {
			return;
		}
		const saved = loadLearningBookPosition(userId, project.id, book.id);
		const next =
			book.chapters.find((chapter) => chapter.id === saved)?.id ??
			book.chapters.find((chapter) => chapter.hasContent)?.id ??
			book.chapters[0]?.id ??
			null;
		setActiveChapterId(next);
	}, [activeChapterId, book, project.id, userId]);

	function selectChapter(chapterId: string) {
		setActiveChapterId(chapterId);
		if (book) {
			saveLearningBookPosition(userId, project.id, book.id, chapterId);
		}
	}

	if (bookQuery.isLoading) {
		return <p className="text-sm text-muted-foreground">正在读取学习书…</p>;
	}
	if (bookQuery.error) {
		return (
			<Alert variant="destructive">
				<AlertTitle>学习书读取失败</AlertTitle>
				<AlertDescription>{errorText(bookQuery.error)}</AlertDescription>
			</Alert>
		);
	}

	if (!book) {
		return (
			<Card data-testid="learning-book-empty">
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						<BookOpenIcon className="size-5" /> 创建学习书
					</CardTitle>
					<CardDescription>
						学习书把选定资料整理为可审阅的大纲与章节。生成内容先进入待审预览，不会自动成为学习证据。
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-4">
					<div className="space-y-2">
						<Label htmlFor="learning-book-goal">学习目标</Label>
						<Input
							id="learning-book-goal"
							value={goal}
							onChange={(event) => setGoal(event.target.value)}
							placeholder="例如：理解一元二次方程的判别式"
							data-testid="learning-book-goal"
						/>
					</div>
					<div className="space-y-2">
						<Label>选择资料</Label>
						{resources.length === 0 ? (
							<p className="text-sm text-muted-foreground">
								项目还没有资料；可以先创建学习书，之后再选择来源。
							</p>
						) : (
							<div className="space-y-2">
								{resources.map((resource) => (
									<label
										key={resource.id}
										className="flex items-center gap-2 text-sm"
									>
										<Checkbox
											checked={selected.includes(resource.id)}
											onCheckedChange={(checked) =>
												setSelected((current) =>
													checked
														? [...current, resource.id]
														: current.filter((id) => id !== resource.id),
												)
											}
										/>
										{resource.title}
									</label>
								))}
							</div>
						)}
					</div>
					{errorText(create.error) && (
						<p className="text-sm text-destructive" data-testid="learning-book-create-error">
							{errorText(create.error)}
						</p>
					)}
					<Button
						disabled={create.isPending || !goal.trim()}
						onClick={() =>
							create.mutate({
								projectId: project.id,
								goal: goal.trim(),
								selectedResourceIds: selected,
							})
						}
						data-testid="learning-book-create"
					>
						{create.isPending ? '创建中…' : '创建学习书'}
					</Button>
				</CardContent>
			</Card>
		);
	}

	const activeChapter = book.chapters.find((chapter) => chapter.id === activeChapterId);
	return (
		<div className="space-y-4" data-testid="learning-book-section">
			<Card>
				<CardHeader className="gap-2">
					<div className="flex flex-wrap items-start justify-between gap-2">
						<div>
							<CardTitle>{book.goal}</CardTitle>
							<CardDescription>
								{book.status === 'confirmed' ? '大纲已确认' : '大纲草稿'} ·{' '}
								{book.selectedResourceIds.length} 份资料 · 版本 {book.outlineVersion}
							</CardDescription>
						</div>
						<Button
							size="sm"
							variant={armedDelete ? 'destructive' : 'outline'}
							disabled={remove.isPending}
							onClick={() => {
								if (armedDelete) {
									remove.mutate();
									setArmedDelete(false);
								} else {
									setArmedDelete(true);
								}
							}}
							data-testid="learning-book-delete"
						>
							{armedDelete ? '确认删除学习书' : '删除学习书'}
						</Button>
					</div>
				</CardHeader>
				<CardContent className="space-y-3">
					{book.activeRun && (
						<p className="text-sm text-muted-foreground" data-testid="learning-book-book-run">
							正在生成{book.activeRun.kind === 'outline' ? '大纲' : '章节'}；刷新后会恢复该状态。
						</p>
					)}
					{book.pendingPreviews.length > 0 && (
						<p className="text-sm text-amber-600" data-testid="learning-book-pending-count">
							{book.pendingPreviews.length} 个待审预览
						</p>
					)}
					{errorText(remove.error) && (
						<p className="text-sm text-destructive">{errorText(remove.error)}</p>
					)}
				</CardContent>
			</Card>

			{book.status === 'outline_draft' ? (
				<OutlineEditor book={book} projectId={project.id} />
			) : (
				<div className="space-y-4">
					<OutlineEditor book={book} projectId={project.id} confirmed />
				<div className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
					<Card className="self-start">
						<CardHeader>
							<CardTitle className="text-base">章节</CardTitle>
						</CardHeader>
						<CardContent className="space-y-1">
							{book.chapters.map((chapter) => (
								<button
									key={chapter.id}
									type="button"
									onClick={() => selectChapter(chapter.id)}
									className={`w-full rounded-md px-3 py-2 text-left text-sm ${
										chapter.id === activeChapterId
											? 'bg-muted font-medium'
											: 'hover:bg-muted/60'
									}`}
									data-testid={`learning-book-chapter-${chapter.id}`}
								>
									{chapter.title}
									{chapter.hasContent && (
										<span className="ml-2 text-xs text-emerald-600">已写</span>
									)}
								</button>
							))}
						</CardContent>
					</Card>
					{activeChapter ? (
						<ChapterReader
							book={book}
							chapterId={activeChapter.id}
							projectId={project.id}
						/>
					) : (
						<p className="text-sm text-muted-foreground">请选择一个章节。</p>
					)}
				</div>
				</div>
			)}
		</div>
	);
}
