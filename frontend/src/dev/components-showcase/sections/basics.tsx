import { InfoIcon, PlusIcon, TrashIcon } from 'lucide-react';
import { useState } from 'react';


import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupSeparator, ButtonGroupText } from '@/components/ui/button-group';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Demo, ShowcaseCard } from '@/dev/components-showcase/ShowcaseCard';

export function BasicsSection() {
	return (
		<div className="flex flex-col gap-4">
			<ShowcaseCard
				id="button"
				name="Button"
				note="全部 variant、size 与 disabled 状态；点击会在下方计数，用于确认交互可用。"
			>
				<Demo label="variant">
					<div className="flex flex-wrap items-center gap-2">
						<Button>default</Button>
						<Button variant="secondary">secondary</Button>
						<Button variant="outline">outline</Button>
						<Button variant="ghost">ghost</Button>
						<Button variant="destructive">destructive</Button>
						<Button variant="link">link</Button>
					</div>
				</Demo>
				<Demo label="size">
					<div className="flex flex-wrap items-center gap-2">
						<Button size="xs">xs</Button>
						<Button size="sm">sm</Button>
						<Button size="default">default</Button>
						<Button size="lg">lg</Button>
						<Button size="icon" aria-label="新增">
							<PlusIcon />
						</Button>
					</div>
				</Demo>
				<Demo label="disabled / 带图标">
					<div className="flex flex-wrap items-center gap-2">
						<Button disabled>disabled</Button>
						<Button variant="outline" disabled>
							不可用
						</Button>
						<Button>
							<PlusIcon />
							新增
						</Button>
					</div>
				</Demo>
				<ButtonCounter />
			</ShowcaseCard>

			<ShowcaseCard id="badge" name="Badge" note="语义色与 outline 变体。">
				<div className="flex flex-wrap items-center gap-2">
					<Badge>default</Badge>
					<Badge variant="secondary">secondary</Badge>
					<Badge variant="outline">outline</Badge>
					<Badge variant="destructive">destructive</Badge>
				</div>
			</ShowcaseCard>

			<ShowcaseCard id="alert" name="Alert" note="含标题、描述与右侧操作按钮。">
				<Alert>
					<InfoIcon />
					<AlertTitle>这是一条提示</AlertTitle>
					<AlertDescription>Alert 支持标题、描述与右侧操作区。</AlertDescription>
					<AlertAction>
						<Button variant="outline" size="xs">
							查看
						</Button>
					</AlertAction>
				</Alert>
				<Alert variant="destructive">
					<TrashIcon />
					<AlertTitle>危险操作</AlertTitle>
					<AlertDescription>该变体用于不可撤销的动作。</AlertDescription>
				</Alert>
			</ShowcaseCard>

			<ShowcaseCard id="button-group" name="Button Group" note="并排按钮、分隔符与文字片段。">
				<ButtonGroup>
					<Button variant="outline">左</Button>
					<Button variant="outline">中</Button>
					<Button variant="outline">右</Button>
				</ButtonGroup>
				<ButtonGroup>
					<ButtonGroupText>缩放</ButtonGroupText>
					<ButtonGroupSeparator />
					<Button variant="outline" size="icon" aria-label="缩小">
						−
					</Button>
					<Button variant="outline" size="icon" aria-label="放大">
						+
					</Button>
				</ButtonGroup>
			</ShowcaseCard>

			<ShowcaseCard id="kbd" name="Kbd" note="键盘按键样式。">
				<div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
					<KbdGroup>
						<Kbd>Ctrl</Kbd>
						<Kbd>B</Kbd>
					</KbdGroup>
					<span>折叠侧边栏</span>
					<KbdGroup>
						<Kbd>Esc</Kbd>
					</KbdGroup>
					<span>关闭弹层</span>
				</div>
			</ShowcaseCard>

			<ShowcaseCard id="separator" name="Separator" note="水平与垂直两种方向。">
				<div className="flex flex-col gap-3">
					<span className="text-sm">上方内容</span>
					<Separator />
					<span className="text-sm">下方内容</span>
				</div>
				<div className="flex h-6 items-center gap-3 text-sm">
					<span>左侧</span>
					<Separator orientation="vertical" />
					<span>右侧</span>
				</div>
			</ShowcaseCard>

			<ShowcaseCard id="skeleton" name="Skeleton" note="加载占位块，配合下方 Spinner 使用。">
				<div className="flex items-center gap-3">
					<Skeleton className="size-10 rounded-full" />
					<div className="flex flex-1 flex-col gap-2">
						<Skeleton className="h-3 w-36" />
						<Skeleton className="h-3 w-24" />
					</div>
				</div>
			</ShowcaseCard>

			<ShowcaseCard id="spinner" name="Spinner" note="加载指示器，可与文字并排。">
				<div className="flex items-center gap-3 text-sm">
					<Spinner />
					<span>加载中…</span>
					<Spinner className="size-6" />
				</div>
			</ShowcaseCard>
		</div>
	);
}

function ButtonCounter() {
	const [count, setCount] = useState(0);
	return (
		<div className="flex items-center gap-2">
			<Button onClick={() => setCount((n) => n + 1)} data-testid="button-counter">
				点击次数：{count}
			</Button>
			<Button variant="outline" onClick={() => setCount(0)}>
				重置
			</Button>
		</div>
	);
}
