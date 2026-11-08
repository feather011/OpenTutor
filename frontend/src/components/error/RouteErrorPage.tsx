import { isRouteErrorResponse, useRouteError } from 'react-router-dom';

import { Button } from '@/components/ui/button';

/**
 * Error element for the router. React Router hands us either a thrown
 * `Error` or a route error response (404 etc.).
 */
export function RouteErrorPage() {
	const error = useRouteError();

	const title = isRouteErrorResponse(error)
		? `${error.status} ${error.statusText}`
		: '页面加载失败';
	const detail = isRouteErrorResponse(error)
		? '请求的页面不存在或已被移动。'
		: error instanceof Error
			? error.message
			: '发生未知错误。';

	return (
		<div className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
			<div className="flex flex-col gap-2">
				<h1 className="font-heading text-lg font-medium">{title}</h1>
				<p className="max-w-md text-sm text-muted-foreground">{detail}</p>
			</div>
			<Button variant="outline" onClick={() => window.location.assign('/')}>
				返回工作台
			</Button>
		</div>
	);
}
