import type { Resource } from '@/domain/learning';

/**
 * 计算「问导师」时要提交的选中列表。
 *
 * 会话里可能残留已删除或已解除项目关联的资料：直接把旧列表加上新资料提交，
 * 后端会整次拒绝。所以先用当前项目实际可选的资料过滤旧选择，再把这份资料追加进去。
 * 顺序保留学习者原来的选择顺序，新资料放在最后。
 */
export function mergeResourceSelection(
	existing: readonly string[],
	selectable: readonly string[],
	incoming: string,
): string[] {
	const allowed = new Set(selectable);
	const merged = existing.filter((id) => allowed.has(id));
	if (!merged.includes(incoming)) {
		merged.push(incoming);
	}
	return merged;
}

/** 已选但当前项目里已经不存在的资料 id。 */
export function staleResourceIds(
	selected: readonly string[],
	resources: readonly Resource[] | undefined,
): string[] {
	if (!resources) return [];
	const known = new Set(resources.map((resource) => resource.id));
	return selected.filter((id) => !known.has(id));
}
