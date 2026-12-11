import { DownloadIcon, ExternalLinkIcon, SparklesIcon } from 'lucide-react';
import {
	type KeyboardEvent as ReactKeyboardEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { ApiRequestError } from '@/api/domain/errors';
import { describeApiError, downloadResourceFile, getResourceSegment } from '@/api/domain/learning';
import { useSession } from '@/auth/session';
import { QueryErrorState } from '@/components/common/QueryErrorState';
import { PageContainer } from '@/components/layout/PageContainer';
import { Markdown } from '@/components/markdown';
import { ReadingMentorPanel } from '@/components/mentor/ReadingMentorPanel';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import type { MentorCitation, MentorFocus, ResourceTextParagraph } from '@/domain/learning';
import {
	useCreateMentorSession,
	useDomainAvailability,
	useLearningResource,
	useMentorSession,
	useMentorSessions,
	useResourceText,
	useSetMentorSessionResources,
	useStartQuickPractice,
} from '@/hooks/use-learning-data';
import { buildReadingUnits, type ReadingUnit } from '@/lib/reading-markdown';
import { clearRecentReading, writeRecentReading } from '@/lib/reading-recent';
import { attributeSelection } from '@/lib/reading-selection';

const POSITION_PREFIX = 'opentutor.reading-position.v1';
const UNVERIFIABLE_SELECTION =
	'无法确认选文属于哪一段，请缩小到单个段落内的连续文字后重试。';

function detailsReason(error: unknown): string | undefined {
	if (!(error instanceof ApiRequestError)) return undefined;
	const details = error.details;
	if (typeof details === 'object' && details !== null && 'reason' in details) {
		const reason = (details as { reason?: unknown }).reason;
		return typeof reason === 'string' ? reason : undefined;
	}
	return undefined;
}

function readableDate(value: string | undefined): string {
	if (!value) return '';
	const parsed = new Date(value);
	return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

/** The reading page: original text on the left, project mentor on the right. */
export function ReadingPage() {
	const { resourceId = '' } = useParams();
	const [searchParams] = useSearchParams();
	const projectId = searchParams.get('projectId') ?? '';
	const sessionParam = searchParams.get('session') ?? undefined;
	const paragraphParam = searchParams.get('paragraph') ?? undefined;
	const navigate = useNavigate();
	const userId = useSession();
	const resourceQuery = useLearningResource(resourceId);
	const textQuery = useResourceText(resourceId, projectId || undefined);
	const sessions = useMentorSessions({ projectId: projectId || undefined });
	const createSession = useCreateMentorSession();
	const setResources = useSetMentorSessionResources();
	const startPractice = useStartQuickPractice();
	const resourceSource = useDomainAvailability('resources');

	const [sessionOverride, setSessionOverride] = useState<string | undefined>();
	const [sessionError, setSessionError] = useState<string | null>(null);
	const createAttempted = useRef(false);
	const sessionId = sessionParam ?? sessionOverride ?? sessions.data?.[0]?.id;
	const sessionQuery = useMentorSession(sessionId);

	const [selectionHint, setSelectionHint] = useState<string | null>(null);
	const [focus, setFocus] = useState<MentorFocus | null>(null);
	const [focusSnippet, setFocusSnippet] = useState('');
	const [highlightId, setHighlightId] = useState<string | null>(null);
	const [citationError, setCitationError] = useState<string | null>(null);
	const [practiceError, setPracticeError] = useState<string | null>(null);
	const practiceRequestId = useRef<string | null>(null);
	const readingIdentity = useRef(`${resourceId}:${projectId}`);
	const mountedRef = useRef(true);
	const [downloading, setDownloading] = useState(false);
	const [pdfPreview, setPdfPreview] = useState<{ identity: string; url: string } | null>(null);
	const [pdfLoading, setPdfLoading] = useState<string | null>(null);
	const [pdfError, setPdfError] = useState<{ identity: string; message: string } | null>(null);
	const [mobileView, setMobileView] = useState<'read' | 'mentor'>('read');
	const [pendingReadTarget, setPendingReadTarget] = useState<string | null>(null);
	const pendingComposerFocus = useRef(false);

	useEffect(() => () => {
		if (pdfPreview) URL.revokeObjectURL(pdfPreview.url);
	}, [pdfPreview]);

	const paneRef = useRef<HTMLDivElement>(null);
	const paragraphRefs = useRef<Record<string, HTMLDivElement | null>>({});
	const restoreCompleteRef = useRef(false);
	const highlightTimer = useRef<number | null>(null);

	const positionKey =
		userId && projectId && resourceId
			? `${POSITION_PREFIX}.${userId}.${projectId}.${resourceId}`
			: null;

	const readStoredPosition = useCallback((): {
		paragraphId?: string;
		scrollTop?: number;
	} | null => {
		if (!positionKey) return null;
		try {
			const raw = window.localStorage.getItem(positionKey);
			return raw ? (JSON.parse(raw) as { paragraphId?: string; scrollTop?: number }) : null;
		} catch {
			return null;
		}
	}, [positionKey]);

	const scrollToParagraph = useCallback((paragraphId: string, highlight = true) => {
		const element = paragraphRefs.current[paragraphId];
		if (!element) return;
		element.scrollIntoView({ block: 'center' });
		if (highlight) {
			setHighlightId(paragraphId);
			if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current);
			highlightTimer.current = window.setTimeout(() => setHighlightId(null), 3000);
		}
	}, []);

	// Resolve/create a project session without changing its resource selection.
	useEffect(() => {
		if (sessionParam || sessionOverride || !projectId || sessions.isLoading) return;
		const existing = sessions.data?.[0]?.id;
		if (existing) {
			setSessionOverride(existing);
			return;
		}
		if (createAttempted.current || createSession.isPending) return;
		createAttempted.current = true;
		void createSession
			.mutateAsync({ projectId })
			.then((created) => setSessionOverride(created.id))
			.catch((cause) => {
				setSessionError(describeApiError(cause) ?? '创建导师会话失败。');
			});
	}, [createSession, projectId, sessionOverride, sessionParam, sessions.data, sessions.isLoading]);

	// A citation can navigate from resource A to B while React reuses this
	// component. Reset per-resource view state so B can locate its own target.
	// Paragraph refs are deliberately left alone: the inline ref callbacks run
	// on every commit, and this effect runs after the new nodes have attached.
	// Clearing the map here would wipe the very nodes B just mounted.
	useEffect(() => {
		restoreCompleteRef.current = false;
		setSelectionHint(null);
		setFocus(null);
		setFocusSnippet('');
		setHighlightId(null);
		setMobileView('read');
		setPendingReadTarget(null);
		setPracticeError(null);
		practiceRequestId.current = null;
		readingIdentity.current = `${resourceId}:${projectId}`;
		if (highlightTimer.current !== null) {
			window.clearTimeout(highlightTimer.current);
			highlightTimer.current = null;
		}
	}, [paragraphParam, projectId, resourceId]);

	// Restore an explicit citation target first, then the stored position. A
	// cached resource can render its paragraphs immediately, but the target may
	// still mount a frame later; wait for the node instead of giving up.
	useEffect(() => {
		if (!textQuery.data || restoreCompleteRef.current || !positionKey) return;
		const stored = readStoredPosition();
		const target = paragraphParam ?? stored?.paragraphId;
		if (!target) {
			restoreCompleteRef.current = true;
			return;
		}
		let cancelled = false;
		let frames = 0;
		const locate = () => {
			if (cancelled) return;
			const pane = paneRef.current;
			if (!pane) return;
			const node = paragraphRefs.current[target];
			if (paragraphParam) {
				if (node) {
					scrollToParagraph(target, true);
					restoreCompleteRef.current = true;
				} else if (frames < 60) {
					frames += 1;
					window.requestAnimationFrame(locate);
				}
				return;
			}
			if (typeof stored?.scrollTop === 'number') {
				pane.scrollTop = stored.scrollTop;
				restoreCompleteRef.current = true;
				// Fonts and the surrounding layout can settle after the first
				// frame; make sure the saved paragraph is actually visible.
				window.requestAnimationFrame(() => {
					if (cancelled) return;
					const node = paragraphRefs.current[target];
					if (!node) return;
					const paneBox = pane.getBoundingClientRect();
					const box = node.getBoundingClientRect();
					if (box.bottom <= paneBox.top + 2 || box.top >= paneBox.bottom - 2) {
						node.scrollIntoView({ block: 'center' });
					}
				});
				return;
			}
			if (node) {
				node.scrollIntoView({ block: 'center' });
				restoreCompleteRef.current = true;
			} else if (frames < 60) {
				frames += 1;
				window.requestAnimationFrame(locate);
			}
		};
		window.requestAnimationFrame(locate);
		return () => {
			cancelled = true;
		};
	}, [paragraphParam, positionKey, readStoredPosition, scrollToParagraph, textQuery.data]);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current);
		};
	}, []);

	const savePosition = useCallback(
		(scrollTop?: number) => {
			if (!positionKey) return;
			const pane = paneRef.current;
			if (!pane) return;
			const paneTop = pane.getBoundingClientRect().top;
			const visible = Object.entries(paragraphRefs.current)
				.filter((entry): entry is [string, HTMLParagraphElement] => Boolean(entry[1]))
				.find(([, element]) => element.getBoundingClientRect().bottom > paneTop + 2);
			if (!visible) return;
			const top = scrollTop ?? pane.scrollTop;
			try {
				window.localStorage.setItem(
					positionKey,
					JSON.stringify({
						paragraphId: visible[0],
						scrollTop: top,
						updatedAt: new Date().toISOString(),
					}),
				);
			} catch {
				// localStorage is optional; reading still works without it.
			}
			writeRecentReading(userId, {
				resourceId,
				projectId,
				paragraphId: visible[0],
				scrollTop: top,
				updatedAt: new Date().toISOString(),
			});
		},
		[positionKey, projectId, resourceId, userId],
	);

	const handleScroll = () => {
		if (restoreCompleteRef.current) savePosition();
	};

	// On a narrow viewport the reading pane is hidden while the mentor view is
	// shown. Scrolling a hidden node does nothing, so wait until the read view
	// has rendered before locating the cited paragraph.
	useEffect(() => {
		if (mobileView !== 'read' || !pendingReadTarget) return;
		const target = pendingReadTarget;
		setPendingReadTarget(null);
		window.requestAnimationFrame(() => {
			scrollToParagraph(target, true);
			window.setTimeout(() => savePosition(), 0);
		});
	}, [mobileView, pendingReadTarget, savePosition, scrollToParagraph]);

	// Focus the composer only after the mentor view has actually rendered.
	useEffect(() => {
		if (mobileView !== 'mentor' || !pendingComposerFocus.current) return;
		pendingComposerFocus.current = false;
		const focus = () => {
			document.querySelector<HTMLElement>('[data-testid="reading-composer"]')?.focus();
		};
		window.requestAnimationFrame(() => {
			focus();
			if (document.activeElement?.getAttribute('data-testid') !== 'reading-composer') {
				window.requestAnimationFrame(focus);
			}
		});
	}, [focus, mobileView]);

	// A short note may never scroll; still remember it as the latest reading.
	useEffect(() => {
		if (!textQuery.data || !userId || !projectId) return;
		const first = textQuery.data.paragraphs[0]?.paragraphId;
		writeRecentReading(userId, {
			resourceId,
			projectId,
			paragraphId: first,
			scrollTop: 0,
			updatedAt: new Date().toISOString(),
		});
	}, [projectId, resourceId, textQuery.data, userId]);

	const readTextSelection = useCallback(
		(scope?: HTMLElement): { paragraphId: string; text: string } | { error: string } | null => {
			const pane = paneRef.current;
			const selected = window.getSelection();
			if (!pane || !selected || selected.isCollapsed || selected.rangeCount === 0) return null;
			const anchorNode =
				selected.anchorNode instanceof Element
					? selected.anchorNode
					: selected.anchorNode?.parentElement;
			const focusNode =
				selected.focusNode instanceof Element
					? selected.focusNode
					: selected.focusNode?.parentElement;
			const anchor = anchorNode?.closest<HTMLElement>('[data-reading-unit]');
			const focusElement = focusNode?.closest<HTMLElement>('[data-reading-unit]');
			if (!anchor || !focusElement || !pane.contains(anchor)) return null;
			if (scope && anchor !== scope) return null;
			if (anchor !== focusElement) {
				return { error: '请只在单个段落内选择文字。' } as const;
			}
			const text = selected.toString().trim();
			if (!text) return null;
			const paragraphIds = anchor.dataset.paragraphIds;
			const ids = paragraphIds ? (JSON.parse(paragraphIds) as string[]) : [];
			if (ids.length > 1) {
				const all = textQuery.data?.paragraphs ?? [];
				const ordered = ids
					.map((id) => all.find((paragraph) => paragraph.paragraphId === id))
					.filter((paragraph): paragraph is ResourceTextParagraph => paragraph !== undefined);
				if (ordered.length !== ids.length) {
					return { error: UNVERIFIABLE_SELECTION } as const;
				}
				const attribution = attributeSelection(anchor, selected.getRangeAt(0), ordered);
				if ('reason' in attribution) {
					return {
						error:
							attribution.reason === 'cross_paragraph'
								? '请只在单个段落内选择文字。'
								: UNVERIFIABLE_SELECTION,
					} as const;
				}
				return { paragraphId: attribution.paragraphId, text };
			}
			const paragraphId = anchor.dataset.paragraphId;
			return paragraphId ? { paragraphId, text } : null;
		},
		[textQuery.data],
	);

	const attachFocusSnippet = useCallback(
		(paragraphId: string, text: string) => {
			setFocus({ resourceId, paragraphId });
			setFocusSnippet(text);
			setSelectionHint(null);
			pendingComposerFocus.current = true;
			setMobileView('mentor');
		},
		[resourceId],
	);

	// The selected quote is a display-only composer attachment. The server still
	// resolves the paragraph and supplies the verified source evidence.
	const rejectSelection = useCallback((message: string) => {
		// A refused selection must not leave an earlier, unrelated focus visible:
		// the learner could send evidence they no longer see selected.
		setFocus(null);
		setFocusSnippet('');
		setSelectionHint(message);
	}, []);

	const enterMentorWithSelection = useCallback(() => {
		const selected = readTextSelection();
		if (!selected) return;
		if ('error' in selected) {
			rejectSelection(selected.error);
			return;
		}
		attachFocusSnippet(selected.paragraphId, selected.text);
	}, [attachFocusSnippet, readTextSelection, rejectSelection]);

	// Keyboard selection (Shift + arrows) is the same evidence as a mouse
	// selection. Attach only when Shift is released: attaching moves focus to the
	// composer, which would otherwise interrupt the selection mid-way.
	const handleKeyboardSelection = useCallback(
		(event: ReactKeyboardEvent<HTMLDivElement>) => {
			if (event.key !== 'Shift') return;
			enterMentorWithSelection();
		},
		[enterMentorWithSelection],
	);

	useEffect(() => {
		const updateSelectionHint = () => {
			const selected = readTextSelection();
			if (selected && 'error' in selected) setSelectionHint(selected.error);
			else if (selected) setSelectionHint(null);
		};
		document.addEventListener('selectionchange', updateSelectionHint);
		return () => document.removeEventListener('selectionchange', updateSelectionHint);
	}, [readTextSelection, textQuery.data]);

	const ensureSelected = async () => {
		if (!sessionId) throw new Error('导师会话尚未准备好。');
		const current = sessionQuery.data?.selectedResourceIds ?? [];
		if (current[0] === resourceId) return;
		await setResources.mutateAsync({
			sessionId,
			resourceIds: [resourceId, ...current.filter((id) => id !== resourceId)],
		});
	};

	const handleCitationJump = async (citation: MentorCitation) => {
		setCitationError(null);
		if (!projectId) return;
		try {
			const segment = await getResourceSegment(
				citation.resourceId,
				citation.paragraphId,
				projectId,
			);
			if (segment.text !== citation.quote) {
				setCitationError('引用与当前原文不一致，未跳转。');
				return;
			}
			if (citation.resourceId === resourceId) {
				if (mobileView === 'read') {
					scrollToParagraph(citation.paragraphId, true);
					window.setTimeout(() => savePosition(), 0);
				} else {
					setPendingReadTarget(citation.paragraphId);
					setMobileView('read');
				}
				return;
			}
			const params = new URLSearchParams({ projectId });
			if (sessionId) params.set('session', sessionId);
			params.set('paragraph', citation.paragraphId);
			navigate(`/read/${citation.resourceId}?${params.toString()}`);
		} catch (cause) {
			setCitationError(describeApiError(cause) ?? '引用已不可用，未跳转。');
		}
	};

	const handlePractice = async () => {
		if (startPractice.isPending || !projectId) return;
		setPracticeError(null);
		const requestIdentity = `${resourceId}:${projectId}`;
		const requestId =
			practiceRequestId.current ??
			(typeof crypto !== 'undefined' && 'randomUUID' in crypto
				? crypto.randomUUID()
				: `practice-${Date.now()}`);
		practiceRequestId.current = requestId;
		try {
			const result = await startPractice.mutateAsync({
				resourceId,
				projectId,
				clientRequestId: requestId,
			});
			// A slow response must not pull the learner away from the resource
			// they moved to while it was generating.
			if (!mountedRef.current || readingIdentity.current !== requestIdentity) return;
			practiceRequestId.current = null;
			navigate(`/assessments/${result.assessmentId}`);
		} catch (cause) {
			if (!mountedRef.current || readingIdentity.current !== requestIdentity) return;
			setPracticeError(describeApiError(cause) ?? '生成练习失败，请重试。');
		}
	};

	const handleDownload = async () => {
		if (downloading) return;
		setDownloading(true);
		try {
			const blob = await downloadResourceFile(resourceId);
			const url = URL.createObjectURL(blob);
			const link = document.createElement('a');
			link.href = url;
			link.download = resourceQuery.data?.file?.name ?? 'resource';
			document.body.appendChild(link);
			link.click();
			link.remove();
			window.setTimeout(() => URL.revokeObjectURL(url), 1000);
		} catch (cause) {
			setCitationError(describeApiError(cause) ?? '下载原文件失败。');
		} finally {
			setDownloading(false);
		}
	};

	const handlePdfPreview = async () => {
		if (pdfLoading === `${resourceId}:${projectId}`) return;
		if (pdfPreview?.identity === `${resourceId}:${projectId}`) {
			setPdfPreview(null);
			return;
		}
		const identity = `${resourceId}:${projectId}`;
		setPdfLoading(identity);
		setPdfError(null);
		try {
			const blob = await downloadResourceFile(resourceId);
			if (!mountedRef.current || readingIdentity.current !== identity) return;
			// 下载接口统一返回 octet-stream；预览需显式声明 PDF 类型。
			setPdfPreview({ identity, url: URL.createObjectURL(new Blob([blob], { type: 'application/pdf' })) });
		} catch (cause) {
			if (mountedRef.current && readingIdentity.current === identity) {
				setPdfError({ identity, message: describeApiError(cause) ?? 'PDF 原件预览失败。' });
			}
		} finally {
			if (mountedRef.current) setPdfLoading((current) => current === identity ? null : current);
		}
	};

	const resource = resourceQuery.data;
	const text = textQuery.data;
	const textError = textQuery.error;
	const notFound =
		resourceQuery.data === null ||
		(textError instanceof ApiRequestError && textError.status === 404);
	const unreadable =
		textError instanceof ApiRequestError && textError.code === 'resource_unreadable';
	const unreadableReason = detailsReason(textError);
	const practiceSupported = Boolean(
		resource?.file &&
			/\.(md|markdown|txt)$/i.test(resource.file.name) &&
			resourceSource === 'api' &&
			!unreadable,
	);
	const isWebSnapshot = resource?.type === 'web' || text?.kind === 'web';
	const isMarkdown = Boolean(resource?.file && /\.(md|markdown)$/i.test(resource.file.name));

	// Do not offer a dead "continue reading" entry for a resource that cannot
	// be read or no longer belongs to the project.
	useEffect(() => {
		if (notFound || unreadable) clearRecentReading(userId, resourceId);
	}, [notFound, resourceId, unreadable, userId]);

	const renderUnit = (unit: ReadingUnit) => {
		const ids = unit.paragraphs.map((paragraph) => paragraph.paragraphId);
		const highlighted = ids.some((id) => id === highlightId);
		return (
			<div
				key={ids[0]}
				ref={(element) => {
					for (const id of ids) paragraphRefs.current[id] = element;
				}}
				data-paragraph-id={ids[0]}
				data-paragraph-ids={ids.length > 1 ? JSON.stringify(ids) : undefined}
				data-reading-unit
				data-testid={highlighted ? 'reading-highlight' : 'reading-paragraph'}
				tabIndex={0}
				onKeyDown={(event) => {
					if (event.key !== 'Enter') return;
					event.preventDefault();
					const selected = readTextSelection(event.currentTarget);
					if (selected && 'error' in selected) {
						rejectSelection(selected.error);
						return;
					}
					if (selected) {
						attachFocusSnippet(selected.paragraphId, selected.text);
						return;
					}
					if (ids.length > 1) {
						// A grouped unit spans several server paragraphs; binding the whole
						// group to one id would claim evidence the learner did not select.
						rejectSelection('这一块包含多个原文段落，请先用鼠标或 Shift+方向键选中其中一段。');
						return;
					}
					const text = event.currentTarget.textContent?.trim() ?? '';
					if (!text) return;
					attachFocusSnippet(ids[0], text);
				}}
				className={
					highlighted
						? 'my-4 rounded bg-[var(--reading-highlight)] px-3 py-2 whitespace-pre-wrap text-[var(--reading-highlight-foreground)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
						: 'my-4 whitespace-pre-wrap focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
				}
			>
				{isMarkdown ? <Markdown>{unit.markdown}</Markdown> : unit.markdown}
			</div>
		);
	};

	const paragraphNode = (paragraph: ResourceTextParagraph) =>
		renderUnit({ paragraphs: [paragraph], markdown: paragraph.text });

	const content = useMemo(() => {
		if (!text) return null;
		if (text.kind === 'pdf') {
			const processed = text.coverage?.pagesProcessed ?? text.pageCount ?? 0;
			return Array.from({ length: processed }, (_, index) => {
				const page = index + 1;
				const pageParagraphs = text.paragraphs.filter((paragraph) => paragraph.page === page);
				return (
					<section key={page} data-page={page} className="mb-5">
						<h2 className="mb-2 border-b pb-1 text-sm font-semibold">PDF 第 {page} 页</h2>
						{pageParagraphs.length > 0 ? (
							pageParagraphs.map(paragraphNode)
						) : (
							<p className="text-sm text-text-tertiary">本页没有可提取的文本。</p>
						)}
					</section>
				);
			});
		}
		return isMarkdown
			? buildReadingUnits(text.paragraphs).map(renderUnit)
			: text.paragraphs.map(paragraphNode);
		// renderUnit/paragraphNode are intentionally inline; dependencies cover all inputs.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [attachFocusSnippet, highlightId, isMarkdown, readTextSelection, text]);

	if (resourceQuery.isLoading || (textQuery.isLoading && !notFound)) {
		return (
			<PageContainer title="沉浸阅读" description="正在读取原文。">
				<p className="text-sm text-text-tertiary">正在加载…</p>
			</PageContainer>
		);
	}

	if (notFound) {
		return (
			<PageContainer title="未找到资料" description="这份资料不在该项目中。">
				<Card data-testid="reading-not-found">
					<CardContent className="p-6 text-sm text-text-tertiary">
						资料可能已被删除，或已移出当前学习项目。
					</CardContent>
				</Card>
			</PageContainer>
		);
	}

	if (resourceQuery.isError) {
		return (
			<PageContainer title="沉浸阅读" description="资料读取失败。">
				<QueryErrorState error={resourceQuery.error} onRetry={() => void resourceQuery.refetch()} />
			</PageContainer>
		);
	}

	if (!resource) {
		return (
			<PageContainer title="未找到资料" description="这份资料不存在。">
				<Card data-testid="reading-not-found">
					<CardContent className="p-6 text-sm text-text-tertiary">资料不存在。</CardContent>
				</Card>
			</PageContainer>
		);
	}

	return (
		<PageContainer
			title={resource.title}
			description={
				resource.webSnapshot
					? `网页快照 · ${resource.sourceName} · 获取于 ${readableDate(resource.webSnapshot.fetchedAt)}`
					: resource.sourceName || '原文阅读'
			}
			actions={
				<span className="flex flex-wrap items-center gap-2">
					{resource.file && /\.pdf$/i.test(resource.file.name) ? (
						<Button variant="outline" size="sm" data-testid="reading-pdf-toggle" disabled={pdfLoading === `${resourceId}:${projectId}`} onClick={() => void handlePdfPreview()}>
							{pdfLoading === `${resourceId}:${projectId}` ? '加载 PDF…' : pdfPreview?.identity === `${resourceId}:${projectId}` ? '关闭 PDF 原件' : '查看 PDF 原件'}
						</Button>
					) : null}
					{practiceSupported ? (
						<Button
							size="sm"
							data-testid="reading-practice"
							onClick={() => void handlePractice()}
							disabled={startPractice.isPending}
						>
							<SparklesIcon />
							{startPractice.isPending ? '正在出题…' : '练两题'}
						</Button>
					) : null}
					{isWebSnapshot && resource.sourceUrl ? (
						<Button variant="outline" size="sm" asChild>
							<a
								href={resource.sourceUrl}
								target="_blank"
								rel="noopener noreferrer"
								data-testid="reading-source-link"
							>
								打开原网页
								<ExternalLinkIcon />
							</a>
						</Button>
					) : null}
					{resource.file ? (
						<Button
							variant="outline"
							size="sm"
							data-testid="reading-download"
							onClick={() => void handleDownload()}
							disabled={downloading}
						>
							<DownloadIcon />
							{downloading ? '下载中…' : '下载原件'}
						</Button>
					) : null}
					<Button variant="ghost" size="sm" asChild>
						<Link to={`/library/${resourceId}`}>资料详情</Link>
					</Button>
				</span>
			}
		>
			<div className="flex flex-col gap-3">
				<div className="flex gap-2 lg:hidden">
					<Button
						size="sm"
						variant={mobileView === 'read' ? 'default' : 'outline'}
						onClick={() => setMobileView('read')}
					>
						阅读
					</Button>
					<Button
						size="sm"
						variant={mobileView === 'mentor' ? 'default' : 'outline'}
						onClick={() => setMobileView('mentor')}
					>
						导师
					</Button>
				</div>

				<div className="flex min-h-0 flex-col gap-4 lg:grid lg:h-[calc(100svh-11rem)] lg:grid-cols-[minmax(0,1fr)_420px]">
					<div
						className={`${mobileView === 'read' ? 'flex' : 'hidden'} min-h-0 flex-col gap-2 lg:flex`}
					>
						{pdfError?.identity === `${resourceId}:${projectId}` ? <Alert variant="destructive"><AlertTitle>PDF 预览失败</AlertTitle><AlertDescription>{pdfError.message}</AlertDescription></Alert> : null}
						{pdfPreview?.identity === `${resourceId}:${projectId}` ? (
							<div className="shrink-0 space-y-1">
								<p className="text-xs text-muted-foreground">原文件排版预览；选段提问与引用定位仍使用下方提取的文字。</p>
								<iframe title="PDF 原件预览" data-testid="reading-pdf-preview" src={pdfPreview.url} className="h-[40vh] w-full rounded-md border" />
							</div>
						) : null}
						{isWebSnapshot && text?.webCoverage?.truncated ? (
							<p data-testid="reading-web-coverage" className="text-sm text-amber-700">
								网页快照仅保存了部分正文（
								{text.webCoverage.truncationReason === 'char_limit'
									? '字符上限'
									: '段落上限'}
								），后续内容未提取。
							</p>
						) : null}
						{text?.coverage?.truncated ? (
							<p data-testid="reading-coverage" className="text-sm text-amber-700">
								仅处理了 {text.coverage.pagesProcessed} / {text.coverage.pageCount} 页 （
								{text.coverage.truncationReason === 'char_limit' ? '字符上限' : '页数上限'}），
								后续内容未处理。
							</p>
						) : null}
						{text?.truncated ? (
							<p data-testid="reading-truncated" className="text-sm text-amber-700">
								原文超过单次可读段落上限，只显示了前面的段落；完整内容请下载原件。
							</p>
						) : null}
						{citationError ? (
							<Alert variant="destructive" data-testid="reading-citation-error">
								<AlertTitle>引用无法打开</AlertTitle>
								<AlertDescription>{citationError}</AlertDescription>
							</Alert>
						) : null}
						{practiceError ? (
							<Alert variant="destructive" data-testid="reading-practice-error">
								<AlertTitle>练习没能生成</AlertTitle>
								<AlertDescription>{practiceError}</AlertDescription>
							</Alert>
						) : null}
						{selectionHint ? (
							<p data-testid="reading-selection-hint" className="text-sm text-destructive">
								{selectionHint}
							</p>
						) : null}
						{unreadable ? (
							<Alert data-testid="reading-unreadable" variant="destructive">
								<AlertTitle>无法提取原文</AlertTitle>
								<AlertDescription>
									{textError instanceof Error ? textError.message : '这份资料没有可提取的文本。'}
									{unreadableReason === 'pdf_no_text' ? ' 这可能是扫描件；可以下载原件查看。' : ''}
								</AlertDescription>
							</Alert>
						) : textQuery.isError ? (
							<QueryErrorState error={textError} onRetry={() => void textQuery.refetch()} />
						) : (
							<div
								ref={paneRef}
								data-testid="reading-pane"
								onScroll={handleScroll}
								onPointerUp={enterMentorWithSelection}
								onKeyUp={handleKeyboardSelection}
								className="min-h-[320px] flex-1 overflow-y-auto rounded-md border bg-background p-4 text-[17px] leading-8 text-[var(--reading-text)] sm:p-6"
							>
								<div className="mx-auto max-w-[68ch]">{content}</div>
							</div>
						)}
					</div>

					<Card
						className={`${mobileView === 'mentor' ? 'flex' : 'hidden'} min-h-[420px] flex-col lg:flex lg:min-h-0`}
					>
						<CardContent className="flex min-h-0 flex-1 flex-col p-3">
							{sessionError ? (
								<p className="mb-2 text-sm text-destructive">{sessionError}</p>
							) : null}
							<ReadingMentorPanel
								sessionId={sessionId}
								projectId={projectId}
								resourceTitle={resource.title}
								focus={focus ?? undefined}
								focusSnippet={focusSnippet}
								onClearFocus={() => {
									setFocus(null);
									setFocusSnippet('');
								}}
								onBeforeSend={ensureSelected}
								onCitationJump={(citation) => void handleCitationJump(citation)}
								projectQuestionHref={
									projectId
										? `/mentor?project=${encodeURIComponent(projectId)}&scope=project`
										: undefined
								}
								disabled={Boolean(unreadable)}
							/>
						</CardContent>
					</Card>
				</div>
			</div>
		</PageContainer>
	);
}
