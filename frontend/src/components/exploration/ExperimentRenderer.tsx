/**
 * 受控实验渲染器：场景布局 + Runtime 订阅 + 注册表分派。
 */

import { useEffect, useState, type CSSProperties } from 'react';

import {
	EXPLORATION_COMPONENT_REGISTRY,
	UnknownComponent,
} from '@/components/exploration/ExperimentBodies';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Card, CardContent } from '@/components/ui/card';
import type { ExplorationRuntime, RuntimeOutput } from '@/runtime/exploration/simulation';
import type { ExplorationDocument, Scene } from '@/runtime/exploration/types';

function SceneBody({
	document,
	output,
	runtime,
	scene,
}: {
	document: ExplorationDocument;
	output: RuntimeOutput;
	runtime: ExplorationRuntime;
	scene: Scene;
}) {
	const layout = scene.layout;
	const grid = layout.type === 'grid' ? layout : null;
	const columns = grid?.columns ?? 1;
	const style: CSSProperties = grid
		? {
				display: 'grid',
				gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
				gap: `${grid.gap}px`,
			}
		: { display: 'flex', flexDirection: 'column', gap: '1rem' };
	return (
		<div
			data-layout={layout.type}
			data-columns={grid?.columns}
			data-gap={grid?.gap}
			style={style}
		>
			{scene.components.map((component) => {
				const Body = EXPLORATION_COMPONENT_REGISTRY[component.type];
				const cellStyle = grid ? { gridColumn: `span ${component.span}` } : undefined;
				return (
					<Card
						key={component.id}
						size="sm"
						data-exploration-component={component.type}
						data-component-id={component.id}
						data-span={component.span}
						style={cellStyle}
						className="min-w-0"
					>
						<CardContent>
							{Body === undefined ? (
								<UnknownComponent type={component.type} />
							) : (
								<Body component={component} document={document} output={output} runtime={runtime} />
							)}
						</CardContent>
					</Card>
				);
			})}
		</div>
	);
}

export interface ExperimentRendererProps {
	readonly document: ExplorationDocument;
	readonly runtime: ExplorationRuntime;
	readonly sceneId?: string;
}

export function ExperimentRenderer({ document, runtime, sceneId }: ExperimentRendererProps) {
	const [output, setOutput] = useState<RuntimeOutput>(() => runtime.getOutput());

	useEffect(() => {
		setOutput(runtime.getOutput());
		return runtime.subscribe(setOutput);
	}, [runtime]);

	const scene =
		sceneId === undefined
			? (document.scenes ?? [])[0]
			: (document.scenes ?? []).find((candidate) => candidate.id === sceneId);

	return (
		<div className="space-y-4">
			{output.status === 'calculation_error' ? (
				<Alert variant="destructive">
					<AlertTitle>计算错误</AlertTitle>
					<AlertDescription>
						{output.errors.map((error) => `${error.code}${error.path ? ` @ ${error.path}` : ''}`).join('；')}
					</AlertDescription>
				</Alert>
			) : null}
			{output.status === 'unsupported_engine' ? (
				<Alert variant="destructive">
					<AlertTitle>不支持的引擎版本</AlertTitle>
					<AlertDescription>当前实验文档需要不受支持的引擎版本。</AlertDescription>
				</Alert>
			) : null}
			{scene === undefined ? (
				<p className="text-sm text-muted-foreground">该实验没有可显示的场景。</p>
			) : (
				<section className="space-y-3" aria-label={scene.title ?? document.metadata.title}>
					{scene.title ? <h3 className="text-base font-medium">{scene.title}</h3> : null}
					<SceneBody document={document} output={output} runtime={runtime} scene={scene} />
				</section>
			)}
		</div>
	);
}
