/**
 * `@/domain/project-rules` 的单元测试。
 *
 * 这一层是**纯业务规则**：项目名称与学科标签的校验、项目列表的排序。
 * Mock 实现与 API 实现都调用它，因此这里的行为直接决定两种数据源是否同形。
 *
 * 规则的取值与后端一致（`backend/app/domain/projects.py`），因此这里断言的
 * 长度上限与文案都写死，不从后端读取。
 */

import { describe, expect, it } from 'vitest';

import type { LearningProject } from './learning';
import {
	checkProjectName,
	checkProjectSubject,
	compareProjects,
	findProjectInputViolation,
	NO_EVIDENCE_SUMMARY,
	PROJECT_NAME_MAX_LENGTH,
	PROJECT_SUBJECT_MAX_LENGTH,
	projectInputViolation,
	sortProjects,
} from './project-rules';

/** 造一个只与排序有关的最小项目。 */
function project(id: string, createdAt: string): LearningProject {
	return { id, createdAt } as LearningProject;
}

describe('项目名称校验', () => {
	it('裁剪首尾空白', () => {
		expect(checkProjectName('  线性代数  ')).toBeNull();
	});

	it('空白名称被拒绝', () => {
		expect(checkProjectName('   ')).toEqual({
			field: 'name',
			message: '项目名称不能为空',
		});
		expect(checkProjectName('')).toEqual({
			field: 'name',
			message: '项目名称不能为空',
		});
	});

	it('超过长度上限的名称被拒绝', () => {
		expect(checkProjectName('项'.repeat(PROJECT_NAME_MAX_LENGTH + 1))).toEqual({
			field: 'name',
			message: `项目名称不能超过 ${PROJECT_NAME_MAX_LENGTH} 个字符`,
		});
	});

	it('正好等于长度上限的名称合法', () => {
		expect(checkProjectName('项'.repeat(PROJECT_NAME_MAX_LENGTH))).toBeNull();
	});
});

describe('学科标签校验', () => {
	it('学科标签可以为空', () => {
		expect(checkProjectSubject('')).toBeNull();
		expect(checkProjectSubject('   ')).toBeNull();
	});

	it('超过长度上限的标签被拒绝', () => {
		expect(checkProjectSubject('学'.repeat(PROJECT_SUBJECT_MAX_LENGTH + 1))).toEqual({
			field: 'subject',
			message: `学科标签不能超过 ${PROJECT_SUBJECT_MAX_LENGTH} 个字符`,
		});
	});
});

describe('项目列表排序', () => {
	it('创建时间倒序（新的在前）', () => {
		const sorted = sortProjects([
			project('p-old', '2026-01-01T00:00:00.000Z'),
			project('p-new', '2026-12-01T00:00:00.000Z'),
			project('p-mid', '2026-06-01T00:00:00.000Z'),
		]);

		expect(sorted.map((item) => item.id)).toEqual(['p-new', 'p-mid', 'p-old']);
	});

	it('创建时间相同时按 id 升序', () => {
		const sameTime = '2026-12-01T00:00:00.000Z';
		const sorted = sortProjects([
			project('p-c', sameTime),
			project('p-a', sameTime),
			project('p-b', sameTime),
		]);

		expect(sorted.map((item) => item.id)).toEqual(['p-a', 'p-b', 'p-c']);
	});

	it('排序不改动传入的数组', () => {
		const input = [
			project('p-old', '2026-01-01T00:00:00.000Z'),
			project('p-new', '2026-12-01T00:00:00.000Z'),
		];
		const before = input.map((item) => item.id);

		sortProjects(input);

		expect(input.map((item) => item.id)).toEqual(before);
	});

	it('时间无法解析时排在最后', () => {
		const sorted = sortProjects([
			project('p-broken', '不是时间'),
			project('p-new', '2026-12-01T00:00:00.000Z'),
		]);

		expect(sorted.map((item) => item.id)).toEqual(['p-new', 'p-broken']);
	});

	it('同一个项目与自身比较结果为 0', () => {
		const item = project('p-1', '2026-12-01T00:00:00.000Z');
		expect(compareProjects(item, item)).toBe(0);
	});
});

describe('没有学习证据时的摘要文案', () => {
	it('与后端文案逐字一致，且不依赖创建时间', () => {
		expect(NO_EVIDENCE_SUMMARY).toBe(
			'暂无学习证据：还没有评估记录或已完成任务，进度按 0 计入。',
		);
		expect(NO_EVIDENCE_SUMMARY).not.toContain('刚创建');
	});
});

/*
 * 长度语义：**原始长度**才是硬约束。
 *
 * 后端的请求模型用 pydantic 的 `max_length=200`，它量的是**未经裁剪**的
 * 原始字符串；领域层再对裁剪后的结果做一次长度检查。前端必须同时满足
 * 两条，因此「首尾带空白 + 裁剪后刚好 200」在原始长度 201 时必须被拒绝。
 *
 * 这几条用例就是钉住这个语义：将来若有人把校验简化成"只看裁剪后的长度"，
 * 这里会立刻失败——因为那会让 Mock 比后端宽松。
 */
describe('长度按原始字符串计算（与 pydantic max_length 一致）', () => {
	it('首尾空白导致原始长度超限时，名称被拒绝', () => {
		const raw = ` ${'项'.repeat(PROJECT_NAME_MAX_LENGTH)}`;

		expect(raw.trim().length).toBe(PROJECT_NAME_MAX_LENGTH);
		expect(checkProjectName(raw)).toEqual({
			field: 'name',
			message: `项目名称不能超过 ${PROJECT_NAME_MAX_LENGTH} 个字符`,
		});
	});

	it('首尾空白但原始长度未超限时，名称合法', () => {
		const raw = ` ${'项'.repeat(PROJECT_NAME_MAX_LENGTH - 1)}`;

		expect(raw.length).toBe(PROJECT_NAME_MAX_LENGTH);
		expect(checkProjectName(raw)).toBeNull();
	});

	it('首尾空白导致原始长度超限时，学科标签被拒绝', () => {
		const raw = ` ${'学'.repeat(PROJECT_SUBJECT_MAX_LENGTH)}`;

		expect(raw.trim().length).toBe(PROJECT_SUBJECT_MAX_LENGTH);
		expect(checkProjectSubject(raw)).toEqual({
			field: 'subject',
			message: `学科标签不能超过 ${PROJECT_SUBJECT_MAX_LENGTH} 个字符`,
		});
	});

	it('首尾空白但原始长度未超限时，学科标签合法', () => {
		const raw = ` ${'学'.repeat(PROJECT_SUBJECT_MAX_LENGTH - 1)}`;

		expect(raw.length).toBe(PROJECT_SUBJECT_MAX_LENGTH);
		expect(checkProjectSubject(raw)).toBeNull();
	});
});

/*
 * 长度口径：**码点**，不是 UTF-16 码元。
 *
 * 后端请求模型的 `max_length=200` 由 pydantic 判定，量的是 Python `len`
 * ——Unicode **码点**数。JS 的 `String.length` 数的是 UTF-16 **码元**，
 * 对 BMP 字符（汉字、字母、空格）两者相同，对星平面字符（emoji）不同：
 * `'😀'.length === 2`，但它只占一个码点。
 *
 * 若前端按码元数判长度，就会比后端**更严**：150 个 emoji（150 码点 /
 * 300 码元）后端放行、前端拒绝——同一份输入在 Mock 与 API 下结论相反。
 * 这几条用例钉住"按码点计"，将来若有人图省事改回 `String.length`，
 * 这里会立刻失败。
 */
describe('长度按码点计（与 pydantic max_length 一致）', () => {
	it('星平面字符按码点计：一个 emoji 只算一个字符', () => {
		const raw = '😀';

		expect(raw.length).toBe(2);
		expect([...raw].length).toBe(1);
	});

	it('正好 200 个 emoji 的名称合法', () => {
		expect(checkProjectName('😀'.repeat(PROJECT_NAME_MAX_LENGTH))).toBeNull();
	});

	it('201 个 emoji 的名称被拒绝', () => {
		expect(checkProjectName('😀'.repeat(PROJECT_NAME_MAX_LENGTH + 1))).toEqual({
			field: 'name',
			message: `项目名称不能超过 ${PROJECT_NAME_MAX_LENGTH} 个字符`,
		});
	});

	it('学科标签同样按码点计', () => {
		expect(checkProjectSubject('😀'.repeat(PROJECT_SUBJECT_MAX_LENGTH))).toBeNull();
		expect(checkProjectSubject('😀'.repeat(PROJECT_SUBJECT_MAX_LENGTH + 1))).toEqual({
			field: 'subject',
			message: `学科标签不能超过 ${PROJECT_SUBJECT_MAX_LENGTH} 个字符`,
		});
	});
});

/*
 * 判定顺序：**先长度，后判空**——与后端一致。
 *
 * 后端的 HTTP 路径先过请求模型（pydantic 按原始长度拦），再进领域层
 * （`_require_name` 裁剪后判空）。前端若先判空，同一份「201 个空格」在
 * Mock 下会被说成「不能为空」，而后端说的是「不能超过 200 个字符」。
 */
describe('判定顺序与后端一致（先长度后判空）', () => {
	it('超长的空白名称报「超长」而不是「为空」', () => {
		expect(checkProjectName(' '.repeat(PROJECT_NAME_MAX_LENGTH + 1))).toEqual({
			field: 'name',
			message: `项目名称不能超过 ${PROJECT_NAME_MAX_LENGTH} 个字符`,
		});
	});

	it('长度未超限的空白名称仍报「为空」', () => {
		expect(checkProjectName(' ')).toEqual({
			field: 'name',
			message: '项目名称不能为空',
		});
		expect(checkProjectName('')).toEqual({
			field: 'name',
			message: '项目名称不能为空',
		});
	});
});

describe('规范违规的查表', () => {
	it('按字段与类型取规范违规', () => {
		expect(projectInputViolation('name', 'empty')).toEqual({
			field: 'name',
			message: '项目名称不能为空',
		});
		expect(projectInputViolation('name', 'too_long')).toEqual({
			field: 'name',
			message: `项目名称不能超过 ${PROJECT_NAME_MAX_LENGTH} 个字符`,
		});
		expect(projectInputViolation('subject', 'too_long')).toEqual({
			field: 'subject',
			message: `学科标签不能超过 ${PROJECT_SUBJECT_MAX_LENGTH} 个字符`,
		});
	});

	it('学科标签允许为空，因此没有 empty 规则', () => {
		expect(projectInputViolation('subject', 'empty')).toBeNull();
	});

	it('未知字段没有对应规则', () => {
		expect(projectInputViolation('goal', 'empty')).toBeNull();
		expect(projectInputViolation('goal', 'too_long')).toBeNull();
	});

	it('按文案反查规范违规', () => {
		expect(findProjectInputViolation('项目名称不能为空')).toEqual({
			field: 'name',
			message: '项目名称不能为空',
		});
		expect(findProjectInputViolation('学科标签不能超过 200 个字符')).toEqual({
			field: 'subject',
			message: '学科标签不能超过 200 个字符',
		});
	});

	it('不是本层定义的措辞时返回 null', () => {
		expect(findProjectInputViolation('请求参数不满足接口约束')).toBeNull();
		expect(findProjectInputViolation('项目名称不能为空。')).toBeNull();
	});

	it('查表与校验函数给出同一份违规', () => {
		expect(checkProjectName('   ')).toEqual(projectInputViolation('name', 'empty'));
		expect(checkProjectName('项'.repeat(PROJECT_NAME_MAX_LENGTH + 1))).toEqual(
			projectInputViolation('name', 'too_long'),
		);
		expect(checkProjectSubject('学'.repeat(PROJECT_SUBJECT_MAX_LENGTH + 1))).toEqual(
			projectInputViolation('subject', 'too_long'),
		);
	});
});
