import { MailIcon, SearchIcon } from 'lucide-react';
import { useState } from 'react';


import { Calendar } from '@/components/ui/calendar';
import { Checkbox } from '@/components/ui/checkbox';
import {
	Field,
	FieldDescription,
	FieldError,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupInput,
	InputGroupText,
} from '@/components/ui/input-group';
import { Label } from '@/components/ui/label';
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Demo, ShowcaseCard } from '@/dev/components-showcase/ShowcaseCard';

export function FormsSection() {
	const [date, setDate] = useState<Date | undefined>(new Date(2026, 10, 8));

	return (
		<div className="flex flex-col gap-4">
			<ShowcaseCard id="input" name="Input" note="基础输入框，可输入文字验证聚焦与描边。">
				<Demo label="文本 / 邮箱 / 禁用">
					<div className="grid max-w-md gap-2">
						<Input placeholder="输入一些文字" />
						<Input type="email" placeholder="name@example.com" />
						<Input value="不可编辑" readOnly disabled />
					</div>
				</Demo>
			</ShowcaseCard>

			<ShowcaseCard id="textarea" name="Textarea" note="多行输入，可拖拽右下角调整高度。">
				<Textarea placeholder="多行文本输入…" className="max-w-md" rows={3} />
			</ShowcaseCard>

			<ShowcaseCard id="label" name="Label" note="与输入框通过 htmlFor 关联，点击文字可聚焦输入框。">
				<div className="flex max-w-md flex-col gap-1.5">
					<Label htmlFor="showcase-label-input">学习目标</Label>
					<Input id="showcase-label-input" placeholder="例如：掌握线性代数基础" />
				</div>
			</ShowcaseCard>

			<ShowcaseCard id="checkbox" name="Checkbox" note="点击可切换勾选状态（含 disabled 态）。">
				<div className="flex flex-col gap-2">
					<div className="flex items-center gap-2">
						<Checkbox id="showcase-checkbox" defaultChecked />
						<Label htmlFor="showcase-checkbox">已完成本周复习</Label>
					</div>
					<div className="flex items-center gap-2">
						<Checkbox id="showcase-checkbox-2" />
						<Label htmlFor="showcase-checkbox-2">开启学习提醒</Label>
					</div>
					<div className="flex items-center gap-2">
						<Checkbox id="showcase-checkbox-3" disabled />
						<Label htmlFor="showcase-checkbox-3" className="text-muted-foreground">
							不可用
						</Label>
					</div>
				</div>
			</ShowcaseCard>

			<ShowcaseCard id="switch" name="Switch" note="点击可切换开/关。">
				<div className="flex flex-col gap-2">
					<div className="flex items-center gap-2">
						<Switch id="showcase-switch" defaultChecked />
						<Label htmlFor="showcase-switch">深色模式</Label>
					</div>
					<div className="flex items-center gap-2">
						<Switch id="showcase-switch-2" />
						<Label htmlFor="showcase-switch-2">自动保存</Label>
					</div>
				</div>
			</ShowcaseCard>

			<ShowcaseCard id="select" name="Select" note="点击触发器展开列表并选择一项。">
				<div className="max-w-xs">
					<Select defaultValue="intermediate">
						<SelectTrigger aria-label="学习难度">
							<SelectValue placeholder="选择难度" />
						</SelectTrigger>
						<SelectContent>
							<SelectGroup>
								<SelectLabel>难度</SelectLabel>
								<SelectItem value="beginner">入门</SelectItem>
								<SelectItem value="intermediate">进阶</SelectItem>
								<SelectItem value="advanced">高阶</SelectItem>
							</SelectGroup>
						</SelectContent>
					</Select>
				</div>
			</ShowcaseCard>

			<ShowcaseCard
				id="field"
				name="Field"
				note="字段布局组件：标签、描述、错误态与字段组。"
			>
				<FieldSet className="max-w-md">
					<FieldLegend>学习设置</FieldLegend>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="showcase-field-name">项目名称</FieldLabel>
							<Input id="showcase-field-name" placeholder="例如：微积分入门" />
							<FieldDescription>名称会显示在工作台卡片上。</FieldDescription>
						</Field>
						<Field data-invalid="true">
							<FieldLabel htmlFor="showcase-field-goal">每日目标（分钟）</FieldLabel>
							<Input id="showcase-field-goal" defaultValue="-5" aria-invalid />
							<FieldError errors={[{ message: '目标时长必须是正数' }]} />
						</Field>
					</FieldGroup>
				</FieldSet>
			</ShowcaseCard>

			<ShowcaseCard
				id="input-group"
				name="Input Group"
				note="输入框与前后缀、按钮的组合，用于搜索与金额等场景。"
			>
				<div className="grid max-w-md gap-2">
					<InputGroup>
						<InputGroupAddon>
							<SearchIcon />
						</InputGroupAddon>
						<InputGroupInput placeholder="搜索学习资源…" />
						<InputGroupButton size="sm" variant="ghost">
							搜索
						</InputGroupButton>
					</InputGroup>
					<InputGroup>
						<InputGroupAddon>
							<MailIcon />
						</InputGroupAddon>
						<InputGroupInput type="email" placeholder="name@example.com" />
						<InputGroupAddon align="inline-end">
							<InputGroupText>@example.com</InputGroupText>
						</InputGroupAddon>
					</InputGroup>
				</div>
			</ShowcaseCard>

			<ShowcaseCard
				id="calendar"
				name="Calendar"
				note="基于 react-day-picker，点击日期可切换选中态。"
			>
				<Calendar
					mode="single"
					selected={date}
					onSelect={setDate}
					className="w-fit rounded-lg border"
				/>
				<p className="text-xs text-muted-foreground" data-testid="calendar-value">
					当前选中：{date ? date.toLocaleDateString('zh-CN') : '未选择'}
				</p>
			</ShowcaseCard>
		</div>
	);
}
