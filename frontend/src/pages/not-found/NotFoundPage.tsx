import { Link } from 'react-router-dom';

import { PageContainer } from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';

export function NotFoundPage() {
	return (
		<PageContainer>
			<Empty>
				<EmptyHeader>
					<EmptyTitle>页面不存在</EmptyTitle>
					<EmptyDescription>你访问的地址没有对应的页面。</EmptyDescription>
				</EmptyHeader>
				<Button asChild variant="outline">
					<Link to="/">返回工作台</Link>
				</Button>
			</Empty>
		</PageContainer>
	);
}
