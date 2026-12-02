import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';

interface ConfirmDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description: string;
	confirmLabel?: string;
	/** 确认后执行；期间按钮显示进行中。 */
	onConfirm: () => void | Promise<void>;
	pending?: boolean;
}

/**
 * 二次确认对话框。
 *
 * 用于不可撤销的操作（例如删除资源）。做成受控组件而不是 `window.confirm`：
 * 原生弹窗无法定制文案与样式，也无法在组件测试里断言。
 */
export function ConfirmDialog({
	open,
	onOpenChange,
	title,
	description,
	confirmLabel = '确认删除',
	onConfirm,
	pending = false,
}: ConfirmDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-sm">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>
				<DialogFooter>
					<Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
						取消
					</Button>
					<Button
						type="button"
						variant="destructive"
						disabled={pending}
						onClick={() => void onConfirm()}
					>
						{pending ? '正在删除…' : confirmLabel}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
