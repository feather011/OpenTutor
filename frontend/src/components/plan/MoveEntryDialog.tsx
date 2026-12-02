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
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import type { PlanEntry } from '@/domain/learning';
import { useMovePlanEntry } from '@/hooks/use-learning-data';

interface MoveEntryDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	entry: PlanEntry | null;
}

/**
 * 移动安排日期。
 *
 * 只改日期：任务本身、截止日期与状态都不动——计划不反向修改任务。
 */
export function MoveEntryDialog({ open, onOpenChange, entry }: MoveEntryDialogProps) {
	const moveEntry = useMovePlanEntry();
	const [date, setDate] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	useEffect(() => {
		if (!open || !entry) {
			return;
		}
		setDate(entry.plannedDate);
		setError(null);
	}, [open, entry]);

	async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
		event.preventDefault();
		if (!entry) {
			return;
		}
		if (!date) {
			setError('请选择新的安排日期');
			return;
		}
		setPending(true);
		setError(null);
		try {
			await moveEntry.mutateAsync({ entryId: entry.id, plannedDate: date });
			toast.success('安排日期已更新');
			onOpenChange(false);
		} catch (cause) {
			setError(describeApiError(cause) ?? '移动失败，请重试。');
		} finally {
			setPending(false);
		}
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>移动安排</DialogTitle>
					<DialogDescription>
						「{entry?.title ?? ''}」将从 {entry?.plannedDate ?? ''} 移到新的日期；
						任务的截止日期不会被修改。
					</DialogDescription>
				</DialogHeader>
				<form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="plan-move-date">新的日期</FieldLabel>
							<Input
								id="plan-move-date"
								type="date"
								value={date}
								onChange={(event) => setDate(event.target.value)}
							/>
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
							{pending ? '正在保存…' : '保存'}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
