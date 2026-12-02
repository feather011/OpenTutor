/**
 * 页面底部的**来源标注块**。
 *
 * 界面上的来源标注由**数据的实际可用性**决定，不是硬编码，也不是只看路由模式：
 *
 * - 演示数据必须说清楚是演示数据；
 * - 真实后端的数据**不得**被标成「演示数据」；
 * - **尚无后端接口**的领域必须说「尚未接入后端」，**不得**被标成「真实数据」；
 * - 混合模式下同一页面允许不同领域显示不同来源。
 *
 * 组件本身不取数：每个领域当前能不能给出数据，由
 * `@/hooks/use-learning-data` 的 `useDomainAvailability` 给出；
 * 这一次取数失败没有后端接口（`ApiNotImplementedError`）还是别的错，由调用方
 * 通过 `error` 传入。
 */

import { resolveDomainDisplayState, summarizeDomainStates } from './source-state';
import type { DataDomain, DomainAvailability } from '@/api/domain/learning';
import { Badge } from '@/components/ui/badge';
import { useDomainAvailability } from '@/hooks/use-learning-data';

/** 页面上的一个领域标注项：`domain` 决定数据源，`name` 是页面上的中文名。 */
export type SourceNoticeDomain = {
	domain: DataDomain;
	name: string;
	/**
	 * 该领域当前的取数错误；没有则留空。
	 *
	 * 类型是 `Error | null` 而不是 `unknown`：**布尔值不是异常**。把
	 * TanStack Query 的 `isError`（布尔）当错误传进来，会让一个健康的领域
	 * 被标成「未能载入」——比不标注更糟。收窄类型让这类误用在编译期暴露。
	 */
	error?: Error | null;
};

export type SourceNoticeProps = {
	/** 页面上出现的领域（可多个）。 */
	domains: ReadonlyArray<SourceNoticeDomain>;
	/** 全部为演示数据时**逐字**展示的原文案。 */
	mockDescription: string;
	/** 全部为真实数据时的说明；缺省用一句通用文案。 */
	apiDescription?: string;
};

/** 全部为真实数据时的默认说明。 */
const DEFAULT_API_DESCRIPTION = '数据来自 OpenTutor 后端，是真实记录。';

/** 全部尚未接入后端时的说明。 */
const NOT_IMPLEMENTED_DESCRIPTION = '该领域尚未接入真实后端，当前无法提供数据。';

/** 全部加载失败时的说明。 */
const ERROR_DESCRIPTION = '数据加载失败，请重试。';

/**
 * 读取全部领域当前的可用性。
 *
 * hooks 的调用次数必须稳定，因此这里按**固定的领域清单**逐个调用
 * `useDomainAvailability`，而不是在 `map` 的回调里调用——那会被 lint 规则判为
 * 「在回调里调用 hook」。
 *
 * 返回类型是 `Record<DataDomain, DomainAvailability>`：将来新增领域时，
 * TypeScript 会要求这里补上，不会漏标。
 */
function useAvailabilitiesByDomain(): Record<DataDomain, DomainAvailability> {
	const projects = useDomainAvailability('projects');
	const resources = useDomainAvailability('resources');
	const knowledge = useDomainAvailability('knowledge');
	const tasks = useDomainAvailability('tasks');
	const assessments = useDomainAvailability('assessments');
	const activities = useDomainAvailability('activities');
	const mentorSessions = useDomainAvailability('mentorSessions');
	const experiments = useDomainAvailability('experiments');
	const studyPlan = useDomainAvailability('studyPlan');
	const profile = useDomainAvailability('profile');

	return {
		projects,
		resources,
		knowledge,
		tasks,
		assessments,
		activities,
		mentorSessions,
		experiments,
		studyPlan,
		profile,
	};
}

/**
 * 来源标注块。
 *
 * 按展示状态分情形：
 *
 * - 全部为演示数据：徽标「演示数据」+ 逐字的 `mockDescription`；
 * - 全部为真实数据：徽标「真实数据」+ `apiDescription`（**不出现**「演示数据」字样）；
 * - 全部尚未接入后端：徽标「尚未接入后端」+「该领域尚未接入真实后端……」；
 * - 全部加载失败：徽标「未能载入」+「数据加载失败，请重试。」；
 * - 混合：徽标「部分演示数据」/「部分数据不可用」+ 逐领域说明。
 *
 * **混合模式下不再渲染 `mockDescription`**：它是一句「全部为演示数据」时才
 * 成立的页面级文案，在混合模式下常常是假的（例如 hybrid 下项目来自后端，
 * 却说「项目进度与证据条数来自演示数据集」）。混合模式改为逐领域说明 +
 * 一句概括性的补充说明。
 */
export function SourceNotice({
	domains,
	mockDescription,
	apiDescription = DEFAULT_API_DESCRIPTION,
}: SourceNoticeProps) {
	const availabilities = useAvailabilitiesByDomain();

	const entries = domains.map((item) => ({
		name: item.name,
		state: resolveDomainDisplayState(availabilities[item.domain], item.error),
	}));

	// 没有领域可标注时不渲染任何东西。
	if (entries.length === 0) {
		return null;
	}

	const { kind, badgeLabel, domainSummary } = summarizeDomainStates(entries);

	const hasNotImplemented = entries.some((entry) => entry.state === 'not-implemented');
	const hasError = entries.some((entry) => entry.state === 'error');

	let description: string;
	switch (kind) {
		case 'all-mock':
			description = mockDescription;
			break;
		case 'all-api':
			description = apiDescription;
			break;
		case 'all-not-implemented':
			description = NOT_IMPLEMENTED_DESCRIPTION;
			break;
		case 'all-error':
			description = ERROR_DESCRIPTION;
			break;
		case 'mixed-mock-api':
			description = `${domainSummary}。其中标为「演示数据」的部分用于展示信息结构，不是真实测量结果。`;
			break;
		case 'mixed-unavailable': {
			const notes: string[] = [];
			if (hasNotImplemented) {
				notes.push('尚未接入后端的领域当前无法提供数据。');
			}
			if (hasError) {
				notes.push('未能载入的领域可以重试后再看。');
			}
			description = `${domainSummary}。${notes.join('')}`;
			break;
		}
	}

	return (
		<p className="flex items-center gap-2 text-xs text-text-tertiary" data-testid="source-notice">
			<Badge variant="outline">{badgeLabel}</Badge>
			<span>{description}</span>
		</p>
	);
}
