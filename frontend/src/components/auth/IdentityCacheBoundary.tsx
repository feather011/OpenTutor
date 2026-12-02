import type { QueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { useSession } from '@/auth/session';
import { LEARNING_KEY_PREFIX } from '@/hooks/use-learning-data';
import { queryClient } from '@/lib/query-client';

/**
 * 当前身份变化时丢弃上一个身份的学习缓存。
 *
 * 只在**身份真的变了**时清：首次挂载时 `previous` 与当前值相同，不会误清。
 * 按公共前缀移除而不是 `queryClient.clear()`，避免把与本问题无关的查询一并丢掉。
 *
 * 对应 spec：Changing the current identity discards previously cached learning data。
 *
 * `client` 可注入，便于测试用独立的 QueryClient 断言清除行为。
 */
export function IdentityCacheBoundary({
	client = queryClient,
}: {
	client?: QueryClient;
}) {
	const identity = useSession();
	const previous = useRef(identity);

	useEffect(() => {
		if (previous.current === identity) {
			return;
		}
		previous.current = identity;
		client.removeQueries({ queryKey: LEARNING_KEY_PREFIX });
	}, [client, identity]);

	return null;
}
