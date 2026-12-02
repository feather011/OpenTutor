import { useDomainAvailability } from '@/hooks/use-learning-data';

/**
 * 知识结构与资源来自**不同数据源**时的提示。
 *
 * 两边的 id 只在同一个数据源内部有意义：演示数据里的 `p-1` 与后端返回的项目
 * id 不是同一个项目。hybrid 模式下如果 knowledge 走真实后端、resources 还是
 * 演示数据，两边按 id 过滤候选只会得到空集——那会被误读成「这个项目没有资源」。
 *
 * 返回 `null` 表示两个领域来自同一侧（都是 mock 或都是 api），可以按 id 关联。
 */
export function useKnowledgeResourceSourceMismatch(): string | null {
	const knowledge = useDomainAvailability('knowledge');
	const resources = useDomainAvailability('resources');
	const sameSource =
		(knowledge === 'mock' && resources === 'mock') ||
		(knowledge === 'api' && resources === 'api');
	if (sameSource) {
		return null;
	}
	return (
		'知识结构与资源当前来自不同的数据源，两边的项目 id 无法对应，因此不能建立关联。' +
		'请让 VITE_OT_HYBRID_DOMAINS 同时包含 knowledge 与 resources，或使用统一的 mock / api 模式。'
	);
}
