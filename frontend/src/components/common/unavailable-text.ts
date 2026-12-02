import { ApiNotImplementedError } from '@/api/domain/learning';

/**
 * 取数失败时，代替断言的措辞。
 *
 * 两种失败在界面上必须说得不同：
 *
 * - **尚未接入后端**：这个领域压根没有接口，重试也不会有结果；
 * - **这次取数失败**：可能是后端暂时不可用，重试可能成功。
 *
 * 把两者说成同一句话，会让用户以为是自己网络的问题——这正是阶段 A
 * 确立的「可用性 + 运行期错误状态」要区分开的那一层。
 */

/** 该领域还没有后端接口时的措辞。 */
export const NOT_IMPLEMENTED_TEXT = '该领域尚未接入后端，暂时无法统计。';

/** 这次取数失败时的措辞。 */
export const UNAVAILABLE_TEXT = '数据未能载入，暂时无法统计。';

/**
 * 按错误类型选出措辞。
 *
 * `ApiNotImplementedError` 表示「这个领域没有后端接口」；其它错误一律
 * 按「这次没取到」处理——不暴露异常文本，也不擅自判断原因。
 */
export function unavailableText(error: unknown): string {
	return error instanceof ApiNotImplementedError ? NOT_IMPLEMENTED_TEXT : UNAVAILABLE_TEXT;
}
