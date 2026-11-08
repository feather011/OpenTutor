import { BotIcon, FileTextIcon, PaperclipIcon, UserIcon } from 'lucide-react';

import { Attachment, AttachmentContent, AttachmentDescription, AttachmentMedia, AttachmentTitle } from '@/components/ui/attachment';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Bubble, BubbleContent, BubbleGroup } from '@/components/ui/bubble';
import { Marker, MarkerContent, MarkerIcon } from '@/components/ui/marker';
import {
	Message,
	MessageAvatar,
	MessageContent,
	MessageFooter,
	MessageGroup,
	MessageHeader,
} from '@/components/ui/message';
import { Progress } from '@/components/ui/progress';
import {
	Table,
	TableBody,
	TableCaption,
	TableCell,
	TableFooter,
	TableHead,
	TableHeader,
	TableRow,
} from '@/components/ui/table';
import { ShowcaseCard } from '@/dev/components-showcase/ShowcaseCard';

const AVATAR_SRC =
	"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='48' height='48'><rect width='48' height='48' fill='%23c7c9ce'/><text x='24' y='30' font-size='18' text-anchor='middle' fill='%23333'>F</text></svg>";

export function DataSection() {
	return (
		<div className="flex flex-col gap-4">
			<ShowcaseCard id="table" name="Table" note="表头、表体、页脚与说明文字；含右对齐数值列。">
				<Table>
					<TableCaption>最近 3 次练习记录</TableCaption>
					<TableHeader>
						<TableRow>
							<TableHead>日期</TableHead>
							<TableHead>知识点</TableHead>
							<TableHead className="text-right">正确率</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						<TableRow>
							<TableCell>11-05</TableCell>
							<TableCell>极限的定义</TableCell>
							<TableCell className="text-right">83%</TableCell>
						</TableRow>
						<TableRow>
							<TableCell>11-06</TableCell>
							<TableCell>导数公式</TableCell>
							<TableCell className="text-right">91%</TableCell>
						</TableRow>
						<TableRow>
							<TableCell>11-07</TableCell>
							<TableCell>链式法则</TableCell>
							<TableCell className="text-right">76%</TableCell>
						</TableRow>
					</TableBody>
					<TableFooter>
						<TableRow>
							<TableCell colSpan={2}>平均</TableCell>
							<TableCell className="text-right">83%</TableCell>
						</TableRow>
					</TableFooter>
				</Table>
			</ShowcaseCard>

			<ShowcaseCard id="avatar" name="Avatar" note="圆形头像：图片与文字回退两种形态。">
				<div className="flex items-center gap-3">
					<Avatar>
						<AvatarImage src={AVATAR_SRC} alt="用户头像" />
						<AvatarFallback>F</AvatarFallback>
					</Avatar>
					<Avatar>
						<AvatarFallback>OT</AvatarFallback>
					</Avatar>
					<Avatar className="size-12">
						<AvatarFallback>
							<UserIcon />
						</AvatarFallback>
					</Avatar>
				</div>
			</ShowcaseCard>

			<ShowcaseCard id="progress" name="Progress" note="进度条：0%、40%、100% 三档。">
				<div className="grid max-w-md gap-3">
					<Progress value={0} />
					<Progress value={40} />
					<Progress value={100} />
				</div>
			</ShowcaseCard>

			<ShowcaseCard
				id="attachment"
				name="Attachment"
				note="文件附件卡片的四种状态：idle / uploading / done / error。"
			>
				<div className="flex flex-wrap gap-3">
					<Attachment state="idle">
						<AttachmentMedia>
							<FileTextIcon />
						</AttachmentMedia>
						<AttachmentContent>
							<AttachmentTitle>讲义.pdf</AttachmentTitle>
							<AttachmentDescription>等待上传</AttachmentDescription>
						</AttachmentContent>
					</Attachment>
					<Attachment state="uploading">
						<AttachmentMedia>
							<PaperclipIcon />
						</AttachmentMedia>
						<AttachmentContent>
							<AttachmentTitle>笔记.md</AttachmentTitle>
							<AttachmentDescription>上传中…</AttachmentDescription>
						</AttachmentContent>
					</Attachment>
					<Attachment state="done">
						<AttachmentMedia>
							<FileTextIcon />
						</AttachmentMedia>
						<AttachmentContent>
							<AttachmentTitle>习题集.pdf</AttachmentTitle>
							<AttachmentDescription>2.4 MB</AttachmentDescription>
						</AttachmentContent>
					</Attachment>
					<Attachment state="error">
						<AttachmentMedia>
							<FileTextIcon />
						</AttachmentMedia>
						<AttachmentContent>
							<AttachmentTitle>大纲.docx</AttachmentTitle>
							<AttachmentDescription>上传失败</AttachmentDescription>
						</AttachmentContent>
					</Attachment>
				</div>
			</ShowcaseCard>

			<ShowcaseCard id="bubble" name="Bubble" note="对话气泡：左右对齐与多种变体。">
				<BubbleGroup className="max-w-xl">
					<Bubble align="start">
						<BubbleContent>默认（start）气泡</BubbleContent>
					</Bubble>
					<Bubble align="end">
						<BubbleContent>右对齐气泡</BubbleContent>
					</Bubble>
					<Bubble align="start" variant="secondary">
						<BubbleContent>secondary 变体</BubbleContent>
					</Bubble>
					<Bubble align="start" variant="outline">
						<BubbleContent>outline 变体</BubbleContent>
					</Bubble>
					<Bubble align="start" variant="ghost">
						<BubbleContent>ghost 变体（无边框）</BubbleContent>
					</Bubble>
				</BubbleGroup>
			</ShowcaseCard>

			<ShowcaseCard id="message" name="Message" note="消息行：头像 + 头部 + 内容 + 脚注，支持左右对齐。">
				<MessageGroup className="max-w-xl">
					<Message align="start">
						<MessageAvatar>
							<BotIcon />
						</MessageAvatar>
						<MessageContent>
							<MessageHeader>导师</MessageHeader>
							<div className="rounded-lg bg-muted px-3 py-2 text-sm">
								今天先复习极限的定义，然后做 10 道练习。
							</div>
							<MessageFooter>10:24</MessageFooter>
						</MessageContent>
					</Message>
					<Message align="end">
						<MessageAvatar>
							<UserIcon />
						</MessageAvatar>
						<MessageContent>
							<MessageHeader>我</MessageHeader>
							<div className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground">
								好的，从第五节开始。
							</div>
							<MessageFooter>10:25</MessageFooter>
						</MessageContent>
					</Message>
				</MessageGroup>
			</ShowcaseCard>

			<ShowcaseCard id="marker" name="Marker" note="轻量标记：默认、带分隔线、带下边框三种变体。">
				<div className="grid max-w-xl gap-3">
					<Marker>
						<MarkerIcon>
							<FileTextIcon />
						</MarkerIcon>
						<MarkerContent>默认标记</MarkerContent>
					</Marker>
					<Marker variant="separator">
						<MarkerContent>带分隔线</MarkerContent>
					</Marker>
					<Marker variant="border">
						<MarkerContent>带下边框</MarkerContent>
					</Marker>
				</div>
			</ShowcaseCard>
		</div>
	);
}
