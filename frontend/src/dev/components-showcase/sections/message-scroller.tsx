import { InboxIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import {
	MessageScroller,
	MessageScrollerButton,
	MessageScrollerContent,
	MessageScrollerItem,
	MessageScrollerProvider,
	MessageScrollerViewport,
} from '@/components/ui/message-scroller';
import { ShowcaseCard } from '@/dev/components-showcase/ShowcaseCard';

const MESSAGES = Array.from({ length: 24 }, (_, i) => `第 ${i + 1} 条消息：滚动容器需要处理内容溢出的情况。`);

export function MessageScrollerSection() {
	return (
		<div className="flex flex-col gap-4">
			<ShowcaseCard
				id="message-scroller"
				name="Message Scroller"
				note="迁移的通用滚动容器（@shadcn/react/message-scroller）：长列表滚动、空状态、超长内容溢出三个场景。"
			>
				<p className="text-xs font-medium text-muted-foreground">1. 长内容滚动（24 条）</p>
				<div className="h-64 overflow-hidden rounded-lg border">
					<MessageScrollerProvider autoScroll defaultScrollPosition="end">
						<MessageScroller>
							<MessageScrollerViewport data-testid="scroller-long">
								<MessageScrollerContent className="p-3">
									{MESSAGES.map((text, index) => (
										<MessageScrollerItem key={index} className="rounded-lg bg-muted px-3 py-2 text-sm">
											{text}
										</MessageScrollerItem>
									))}
								</MessageScrollerContent>
							</MessageScrollerViewport>
							<MessageScrollerButton className="rounded-full" />
						</MessageScroller>
					</MessageScrollerProvider>
				</div>

				<p className="text-xs font-medium text-muted-foreground">2. 空状态</p>
				<div className="h-48 overflow-hidden rounded-lg border">
					<MessageScrollerProvider>
						<MessageScroller>
							<MessageScrollerViewport data-testid="scroller-empty">
								<MessageScrollerContent>
									<Empty>
										<EmptyHeader>
											<EmptyMedia variant="icon">
												<InboxIcon />
											</EmptyMedia>
											<EmptyTitle>还没有消息</EmptyTitle>
											<EmptyDescription>
												空内容时滚动容器不应出现滚动条或布局抖动。
											</EmptyDescription>
										</EmptyHeader>
									</Empty>
								</MessageScrollerContent>
							</MessageScrollerViewport>
						</MessageScroller>
					</MessageScrollerProvider>
				</div>

				<p className="text-xs font-medium text-muted-foreground">3. 超长内容溢出</p>
				<div className="h-40 overflow-hidden rounded-lg border">
					<MessageScrollerProvider>
						<MessageScroller>
							<MessageScrollerViewport data-testid="scroller-overflow">
								<MessageScrollerContent className="p-3">
									<MessageScrollerItem className="rounded-lg bg-muted px-3 py-2 text-sm break-words">
										超长单词不应撑破容器：aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
									</MessageScrollerItem>
									<MessageScrollerItem className="rounded-lg bg-muted px-3 py-2 text-sm break-words">
										超长 URL：https://example.com/very/long/path/that/keeps/going/and/going/without/any/natural/break/points/in/the/url?query=1&amp;another=2
									</MessageScrollerItem>
								</MessageScrollerContent>
							</MessageScrollerViewport>
						</MessageScroller>
					</MessageScrollerProvider>
				</div>

				<Button variant="link" size="sm" className="w-fit px-0" data-testid="scroller-note">
					说明：滚动按钮在内容超出且不在底部时出现，点击可回到末尾。
				</Button>
			</ShowcaseCard>
		</div>
	);
}
