import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	projects: { id: string; name: string }[];
	pending: boolean;
	error?: string | null;
	onPick: (projectId: string) => void;
	title?: string;
	description?: string;
}

/**
 * 资料关联了多个项目时，先选一个再进入导师会话。
 *
 * 导师会话绑定项目，选择会决定导师能读到哪些学习数据，所以不替用户默认挑一个。
 */
export function AskMentorDialog({
	open,
	onOpenChange,
	projects,
	pending,
	error,
	onPick,
	title = '在哪个项目里问导师？',
	description = '导师会话绑定一个学习项目；选中的项目决定导师能读到的项目数据。',
}: Props) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-sm">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>
				<div className="flex flex-col gap-2">
					{projects.map((project) => (
						<Button
							key={project.id}
							variant="outline"
							className="justify-start"
							disabled={pending}
							onClick={() => onPick(project.id)}
						>
							{project.name}
						</Button>
					))}
					{pending ? <p className="text-sm text-text-tertiary">正在打开导师会话…</p> : null}
					{error ? <p className="text-sm text-destructive">{error}</p> : null}
				</div>
			</DialogContent>
		</Dialog>
	);
}
