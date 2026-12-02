/**
 * 开发专用实验预览宿主（/dev/exploration）。
 *
 * 三个实验读取同一套 JSON DSL，由同一个 Runtime 与 Renderer 驱动；
 * 这里没有实验专属的计算或渲染分支。仅存在于开发构建。
 */

import { useEffect, useMemo, useState } from 'react';

import biology from '../../../../fixtures/exploration/documents/biology-membrane.json';
import mathematics from '../../../../fixtures/exploration/documents/mathematics-quadratic.json';
import physics from '../../../../fixtures/exploration/documents/physics-projectile.json';
import { ExperimentRenderer } from '@/components/exploration/ExperimentRenderer';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDisplayValue } from '@/runtime/exploration/format';
import { ExplorationRuntime, type RuntimeOutput } from '@/runtime/exploration/simulation';
import type { ExplorationDocument, Metadata } from '@/runtime/exploration/types';
import { validateDocument } from '@/runtime/exploration/validator';

type RawDocument = Record<string, unknown>;

interface PreviewExperiment {
	readonly id: string;
	readonly label: string;
	readonly description: string;
	readonly raw: RawDocument;
}

const EXPERIMENTS: readonly PreviewExperiment[] = [
	{
		id: 'mathematics',
		label: '数学 · 二次函数',
		description: '修改 a、b、c 与 x，观察函数值与图像。',
		raw: mathematics as RawDocument,
	},
	{
		id: 'physics',
		label: '物理 · 匀加速运动',
		description: '修改重力，逐步/连续运行模拟，观察位置、速度与历史曲线。',
		raw: physics as RawDocument,
	},
	{
		id: 'biology',
		label: '生物 · 膜运输',
		description: '修改通透性与浓度差，观察声明式模型的输出与假设。',
		raw: biology as RawDocument,
	},
];

const SOURCE_STATUS_LABELS: Readonly<Record<Metadata['sourceStatus'], string>> = {
	none: '未绑定外部来源',
	template: '维护模板',
	user: '用户提供',
	ai_unverified: 'AI 生成 / 待核验',
};

function useRuntimeOutput(runtime: ExplorationRuntime): {
	output: RuntimeOutput;
	playing: boolean;
} {
	const [output, setOutput] = useState<RuntimeOutput>(() => runtime.getOutput());
	const [playing, setPlaying] = useState<boolean>(() => runtime.isPlaying());

	useEffect(() => {
		setOutput(runtime.getOutput());
		setPlaying(runtime.isPlaying());
		const unsubscribe = runtime.subscribe((next) => {
			setOutput(next);
			setPlaying(runtime.isPlaying());
		});
		return () => {
			unsubscribe();
			runtime.pause();
		};
	}, [runtime]);

	return { output, playing };
}

function BulletSection({ title, items }: { title: string; items: readonly string[] }) {
	return (
		<section>
			<h4 className="mb-1 text-sm font-medium">{title}</h4>
			<ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
				{items.map((item) => (
					<li key={item}>{item}</li>
				))}
			</ul>
		</section>
	);
}

function ScenarioPanel({ document }: { document: ExplorationDocument }) {
	const metadata = document.metadata;
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>实验说明</CardTitle>
			</CardHeader>
			<CardContent className="space-y-4">
				<p className="text-sm text-muted-foreground">{metadata.summary}</p>
				<BulletSection title="假设" items={metadata.assumptions} />
				<BulletSection title="限制" items={metadata.limitations} />
				<p className="text-xs text-muted-foreground">
					来源状态：{SOURCE_STATUS_LABELS[metadata.sourceStatus]}
				</p>
			</CardContent>
		</Card>
	);
}

function RuntimeToolbar({
	document,
	runtime,
	output,
	playing,
}: {
	document: ExplorationDocument;
	runtime: ExplorationRuntime;
	output: RuntimeOutput;
	playing: boolean;
}) {
	const simulation = document.simulation;
	const blocked = output.status !== 'ok';
	return (
		<div
			role="toolbar"
			aria-label="模拟控制"
			className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2"
		>
			<span className="text-sm font-medium" data-testid="exploration-status">
				{output.status}
			</span>
			<span className="text-sm text-muted-foreground" data-testid="exploration-step-index">
				步 {output.stepIndex}
			</span>
			<span className="text-sm text-muted-foreground" data-testid="exploration-time">
				t = {formatDisplayValue(output.time, 2)} s
			</span>
			<div className="ml-auto flex flex-wrap gap-2">
				<Button
					size="sm"
					variant="outline"
					data-testid="exploration-step"
					disabled={simulation === null || blocked}
					onClick={() => runtime.step()}
				>
					单步
				</Button>
				<Button
					size="sm"
					variant="outline"
					data-testid="exploration-play"
					disabled={simulation === null || blocked}
					onClick={() => {
						if (runtime.isPlaying()) runtime.pause();
						else runtime.play();
					}}
				>
					{playing ? '暂停' : '播放'}
				</Button>
				<Button
					size="sm"
					variant="ghost"
					data-testid="exploration-reset"
					onClick={() => runtime.reset()}
				>
					重置
				</Button>
			</div>
		</div>
	);
}

function ExperimentSurface({ document }: { document: ExplorationDocument }) {
	// 预览用较小的每帧步数，让播放/暂停在真实浏览器里可观察；契约允许 ≤50。
	const runtime = useMemo(() => new ExplorationRuntime(document, { maxStepsPerFrame: 2 }), [document]);
	const { output, playing } = useRuntimeOutput(runtime);

	return (
		<div className="space-y-4">
			<RuntimeToolbar
				document={document}
				runtime={runtime}
				output={output}
				playing={playing}
			/>
			<div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
				<div className="min-w-0">
					<ExperimentRenderer document={document} runtime={runtime} />
				</div>
				<aside className="min-w-0">
					<ScenarioPanel document={document} />
				</aside>
			</div>
		</div>
	);
}

export function ExplorationPreviewPage() {
	const [selectedId, setSelectedId] = useState<string>('mathematics');
	const selected = EXPERIMENTS.find((experiment) => experiment.id === selectedId) ?? EXPERIMENTS[0]!;
	const validation = useMemo(() => validateDocument(selected.raw), [selected.raw]);

	return (
		<div
			data-testid="exploration-preview-scroll"
			className="flex min-h-0 flex-1 flex-col overflow-y-auto"
		>
			<header className="sticky top-0 z-10 border-b bg-background px-6 py-3">
				<div className="flex flex-wrap items-center gap-3">
					<div className="min-w-0 flex-1">
						<h1 className="font-heading text-base font-medium">交互实验预览 / Exploration Lab</h1>
						<p className="text-xs text-muted-foreground">
							仅开发环境可访问 · 同一套 DSL Runtime 驱动三个实验
						</p>
					</div>
					<nav className="flex flex-wrap gap-1" aria-label="实验选择">
						{EXPERIMENTS.map((experiment) => (
							<Button
								key={experiment.id}
								size="sm"
								variant={experiment.id === selected.id ? 'default' : 'ghost'}
								aria-pressed={experiment.id === selected.id}
								data-testid={`experiment-${experiment.id}`}
								onClick={() => setSelectedId(experiment.id)}
							>
								{experiment.label}
							</Button>
						))}
					</nav>
				</div>
				<p className="mt-1 text-xs text-muted-foreground">{selected.description}</p>
			</header>

			<main className="flex flex-col gap-4 px-6 py-4">
				{!validation.valid || validation.document === null ? (
					<Alert variant="destructive">
						<AlertTitle>实验文档无效</AlertTitle>
						<AlertDescription>
							{validation.diagnostics
								.map((diagnostic) => `${diagnostic.code} @ ${diagnostic.path}`)
								.join('；')}
						</AlertDescription>
					</Alert>
				) : (
					<ExperimentSurface
						key={selected.id}
						document={validation.document as unknown as ExplorationDocument}
					/>
				)}
			</main>
		</div>
	);
}
