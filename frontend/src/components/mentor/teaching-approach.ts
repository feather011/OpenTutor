import type { MentorTeachingApproach } from '@/domain/learning';

export interface TeachingApproachOption {
	value: MentorTeachingApproach;
	label: string;
}

/** Shared by the workspace and reading composers; keep the wording in one place. */
export const TEACHING_APPROACH_OPTIONS: readonly TeachingApproachOption[] = [
	{ value: 'auto', label: '自动（由导师选择）' },
	{ value: 'direct', label: '直接解释' },
	{ value: 'hint', label: '先给提示' },
	{ value: 'guided', label: '引导思考' },
];

export function teachingApproachLabel(value: MentorTeachingApproach | undefined): string {
	return TEACHING_APPROACH_OPTIONS.find((option) => option.value === value)?.label ?? '自动（由导师选择）';
}

/**
 * History labels describe the learner's request, never that the answer obeyed it.
 * `auto`, `direct` and legacy turns show nothing.
 */
export function teachingRequestLabel(value: MentorTeachingApproach | undefined): string | null {
	if (value === 'hint') return '请求：先给提示';
	if (value === 'guided') return '请求：引导思考';
	return null;
}
