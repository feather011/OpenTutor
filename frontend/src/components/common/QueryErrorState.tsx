/**
 * 查询失败的**独立错误态**。
 *
 * 三态渲染里的「失败」必须独立于「空」与「加载中」：
 *
 * - 加载失败 → 这里；
 * - 真的没有数据 → 页面自己的空状态；
 * - 还在加载 → 页面自己的骨架/加载态。
 *
 * 「该领域尚未接入真实后端」是其中**特殊的一种**：重试也不会有结果，
 * 因此它既不显示成「暂无数据」，也**不**给重试入口——给一个注定失败的
 * 按钮，比不给更糟。
 */

import { ApiNotImplementedError, describeApiError } from '@/api/domain/learning';
import { Button } from '@/components/ui/button';
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from '@/components/ui/empty';

export type QueryErrorStateProps = {
	/**
	 * 取数失败的原始异常。
	 *
	 * 类型刻意收窄成 `Error | null`：**布尔值不是异常**。TanStack Query 的
	 * `isError` 是布尔、`error` 才是异常，两者混用（`isError: xxxError`）会
	 * 让「尚未接入后端」退化成通用失败提示，并渲染出一个注定失败的重试按钮。
	 * 收窄到 `Error` 让这类误用在编译期就暴露。
	 */
	error: Error | null | undefined;
	/** 有则渲染「重试」入口；点击调用它。 */
	onRetry?: () => void;
};

/** 该领域尚未接入真实后端时的标题。 */
const NOT_IMPLEMENTED_TITLE = '该领域尚未接入真实后端，当前无法提供数据。';

/** 该领域尚未接入真实后端时的补充说明。 */
const NOT_IMPLEMENTED_DESCRIPTION = '当前数据源模式下该领域还没有后端接口。';

/** 来路不明的异常落到这句通用提示（不暴露异常文本）。 */
const GENERIC_MESSAGE = '数据加载失败，请重试。';

/**
 * 加载失败时的错误块。
 *
 * 判定顺序：先看是不是「尚未接入后端」，再看是不是已知错误——
 * `describeApiError` 对 `ApiNotImplementedError` 返回 `null`，靠它区分不了。
 */
export function QueryErrorState({ error, onRetry }: QueryErrorStateProps) {
	const notImplemented = error instanceof ApiNotImplementedError;

	const message = notImplemented
		? NOT_IMPLEMENTED_TITLE
		: (describeApiError(error) ?? GENERIC_MESSAGE);

	return (
		<Empty className="py-8" data-testid="query-error-state">
			<EmptyHeader>
				<EmptyTitle>{message}</EmptyTitle>
				{notImplemented && <EmptyDescription>{NOT_IMPLEMENTED_DESCRIPTION}</EmptyDescription>}
			</EmptyHeader>
			{!notImplemented && onRetry && (
				<EmptyContent>
					<Button variant="outline" onClick={onRetry}>
						重试
					</Button>
				</EmptyContent>
			)}
		</Empty>
	);
}
