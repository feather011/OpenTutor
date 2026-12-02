// @vitest-environment jsdom
/**
 * `ProjectFormDialog` 的表单校验与错误提示回归测试。
 *
 * 这个用例盯住的是**表单与后端契约的一致性**：
 *
 * - 名称规则只有**一份**——领域层 `@/domain/project-rules` 的 `checkProjectName`，
 *   与后端的 pydantic `max_length=200` + 领域层判空一致。表单曾经自己维护一套
 *   `NAME_MAX_LENGTH = 60`，把 61～200 个字符的合法名称挡在了外面；
 * - 创建与编辑**两个入口**用同一套规则；
 * - 后端返回的**已知**错误原样展示（空 `catch {}` 会把它们吞成一句
 *   「保存失败，请重试」），来路不明的异常才落到通用提示，并且**留痕**；
 * - 保存成功后有可见反馈（成功提示、关闭对话框、回调），不存在"点了保存什么
 *   也没发生"的静默路径。
 *
 * 用例不碰真实后端：写操作由 hooks 的替身接管，toast 由 `sonner` 的替身接管。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiRequestError } from '@/api/domain/learning';
import { ProjectFormDialog } from '@/components/project/ProjectFormDialog';
import type { LearningProject } from '@/domain/learning';

/* ------------------------------ 测试替身 ------------------------------ */

const mocks = vi.hoisted(() => ({
	createMutate: vi.fn(),
	updateMutate: vi.fn(),
	toastSuccess: vi.fn(),
	toastError: vi.fn(),
}));

vi.mock('sonner', () => ({
	toast: {
		success: mocks.toastSuccess,
		error: mocks.toastError,
	},
}));

vi.mock('@/hooks/use-learning-data', () => ({
	useCreateLearningProject: () => ({ mutateAsync: mocks.createMutate, isPending: false }),
	useUpdateLearningProject: () => ({ mutateAsync: mocks.updateMutate, isPending: false }),
}));

/* ------------------------------ 测试夹具 ------------------------------ */

const EXISTING_PROJECT: LearningProject = {
	id: 'p-existing',
	name: '线性代数',
	goal: '',
	description: '',
	subject: '数学',
	status: 'active',
	createdAt: '2026-10-20T00:00:00.000Z',
	updatedAt: '2026-10-20T00:00:00.000Z',
	progress: {
		percent: 0,
		basis: 'estimated',
		updatedAt: '2026-10-20T00:00:00.000Z',
		evidenceCount: 0,
		summary: '暂无学习证据：还没有评估记录或已完成任务，进度按 0 计入。',
	},
	resourceIds: [],
	knowledgeNodeIds: [],
	taskIds: [],
	assessmentIds: [],
	mentorSessionIds: [],
	relationsAvailability: {
		resourceIds: 'unavailable',
		knowledgeNodeIds: 'unavailable',
		taskIds: 'unavailable',
		assessmentIds: 'unavailable',
		mentorSessionIds: 'unavailable',
	},
};

/** 200 个 emoji = 200 个 **码点**（后端 pydantic 的 `max_length` 量的是码点）。 */
const NAME_200_CODE_POINTS = '😀'.repeat(200);
/** 201 个码点：后端拒绝。 */
const NAME_201_CODE_POINTS = '😀'.repeat(201);

function renderDialog(props: Partial<ComponentProps<typeof ProjectFormDialog>> = {}) {
	return render(<ProjectFormDialog open onOpenChange={vi.fn()} {...props} />);
}

function nameInput(): HTMLInputElement {
	return screen.getByTestId('project-name-input') as HTMLInputElement;
}

function submitForm(): void {
	const form = screen.getByTestId('project-form-dialog').querySelector('form');
	if (!form) {
		throw new Error('表单没有渲染出来');
	}
	fireEvent.submit(form);
}

/**
 * 点**真实的提交按钮**。
 *
 * 一律用 `fireEvent.submit(form)` 会绕开按钮，`type="submit"` 接线断了也照样
 * 绿——所以成功路径至少有一条走真实点击。
 */
function clickSubmit(): void {
	fireEvent.click(screen.getByTestId('project-form-submit'));
}

function typeName(value: string): void {
	fireEvent.change(nameInput(), { target: { value } });
}

afterEach(() => {
	cleanup();
});

/* ------------------------------ 名称长度 ------------------------------ */

describe('名称长度：与后端契约一致', () => {
	it('61 个字符的名称可以创建（旧的 60 上限会把它挡下来）', async () => {
		mocks.createMutate.mockResolvedValue(EXISTING_PROJECT);
		renderDialog();

		typeName('学'.repeat(61));
		submitForm();

		await waitFor(() => expect(mocks.createMutate).toHaveBeenCalledTimes(1));
		expect(mocks.createMutate.mock.calls[0]?.[0]).toMatchObject({ name: '学'.repeat(61) });
		expect(screen.queryByText(/不能超过/)).toBeNull();
	});

	it('200 个码点（emoji）的名称可以创建', async () => {
		mocks.createMutate.mockResolvedValue(EXISTING_PROJECT);
		renderDialog();

		typeName(NAME_200_CODE_POINTS);
		submitForm();

		await waitFor(() => expect(mocks.createMutate).toHaveBeenCalledTimes(1));
		expect(mocks.createMutate.mock.calls[0]?.[0]).toMatchObject({ name: NAME_200_CODE_POINTS });
		expect(screen.queryByText(/不能超过/)).toBeNull();
	});

	it('201 个码点的名称被拒绝，并给出统一的超长提示', async () => {
		renderDialog();

		typeName(NAME_201_CODE_POINTS);
		submitForm();

		expect(await screen.findByText('项目名称不能超过 200 个字符')).toBeTruthy();
		expect(mocks.createMutate).not.toHaveBeenCalled();
	});

	it('空白名称被拒绝，并给出统一的空值提示', async () => {
		renderDialog();

		typeName('   ');
		submitForm();

		expect(await screen.findByText('项目名称不能为空')).toBeTruthy();
		expect(mocks.createMutate).not.toHaveBeenCalled();
	});

	it('名称输入框没有 maxlength（浏览器按 UTF-16 码元计，会截断 emoji）', () => {
		renderDialog();

		expect(nameInput().getAttribute('maxlength')).toBeNull();
	});
});

/* ------------------------------ 两个入口 ------------------------------ */

describe('创建与编辑共用同一套规则', () => {
	it('编辑入口：200 个码点的名称可以保存', async () => {
		mocks.updateMutate.mockResolvedValue(EXISTING_PROJECT);
		renderDialog({ project: EXISTING_PROJECT });

		typeName(NAME_200_CODE_POINTS);
		submitForm();

		await waitFor(() => expect(mocks.updateMutate).toHaveBeenCalledTimes(1));
		expect(mocks.updateMutate.mock.calls[0]?.[0]).toMatchObject({
			projectId: EXISTING_PROJECT.id,
			patch: { name: NAME_200_CODE_POINTS },
		});
		expect(screen.queryByText(/不能超过/)).toBeNull();
	});

	it('编辑入口：201 个码点的名称被拒绝，不会发出更新请求', async () => {
		renderDialog({ project: EXISTING_PROJECT });

		typeName(NAME_201_CODE_POINTS);
		submitForm();

		expect(await screen.findByText('项目名称不能超过 200 个字符')).toBeTruthy();
		expect(mocks.updateMutate).not.toHaveBeenCalled();
	});

	it('编辑入口：空白名称被拒绝，不会发出更新请求', async () => {
		renderDialog({ project: EXISTING_PROJECT });

		typeName('  ');
		submitForm();

		expect(await screen.findByText('项目名称不能为空')).toBeTruthy();
		expect(mocks.updateMutate).not.toHaveBeenCalled();
	});
});

/* ------------------------------ 编辑初始态 ------------------------------ */

describe('编辑入口的初始状态', () => {
	it('输入框回填现有项目名，不重新输入也能保存', async () => {
		mocks.updateMutate.mockResolvedValue(EXISTING_PROJECT);
		renderDialog({ project: EXISTING_PROJECT });

		// 回填是编辑入口的前提：把 useEffect 里的 setName(project?.name ?? '')
		// 换成 setName('')，这条用例会立刻红。
		expect(nameInput().value).toBe(EXISTING_PROJECT.name);

		submitForm();

		await waitFor(() => expect(mocks.updateMutate).toHaveBeenCalledTimes(1));
		expect(mocks.updateMutate.mock.calls[0]?.[0]).toMatchObject({
			projectId: EXISTING_PROJECT.id,
			patch: { name: EXISTING_PROJECT.name },
		});
	});
});

/* ------------------------------ 成功路径 ------------------------------ */

describe('保存成功后的可见反馈', () => {
	it('创建成功：给出成功提示、关闭对话框、回调拿到新建的项目', async () => {
		mocks.createMutate.mockResolvedValue(EXISTING_PROJECT);
		const onOpenChange = vi.fn();
		const onSuccess = vi.fn();
		renderDialog({ onOpenChange, onSuccess });

		typeName('线性代数');
		// 走**真实的提交按钮**：一律用 fireEvent.submit 会绕开按钮，
		// 按钮的 type="submit" 接线断了也不会被发现。
		clickSubmit();

		await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledWith('项目已创建'));
		expect(onOpenChange).toHaveBeenCalledWith(false);
		expect(onSuccess).toHaveBeenCalledWith(EXISTING_PROJECT);
		expect(mocks.toastError).not.toHaveBeenCalled();
	});

	it('编辑成功：给出成功提示并把更新后的项目交给回调', async () => {
		mocks.updateMutate.mockResolvedValue(EXISTING_PROJECT);
		const onSuccess = vi.fn();
		renderDialog({ project: EXISTING_PROJECT, onSuccess });

		submitForm();

		await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledWith('项目已更新'));
		expect(onSuccess).toHaveBeenCalledWith(EXISTING_PROJECT);
		expect(mocks.toastError).not.toHaveBeenCalled();
	});

	it('保存成功但调用方回调抛错，不会再弹一句「保存失败」（不出现互相矛盾的提示）', async () => {
		mocks.createMutate.mockResolvedValue(EXISTING_PROJECT);
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		const onSuccess = vi.fn(() => {
			throw new Error('调用方自己的跳转失败');
		});
		renderDialog({ onSuccess });

		typeName('线性代数');
		submitForm();

		await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledWith('项目已创建'));
		expect(mocks.toastError).not.toHaveBeenCalled();
		expect(consoleError).toHaveBeenCalled();
	});
});

/* ------------------------------ 错误提示 ------------------------------ */

describe('保存失败时的提示', () => {
	it('后端返回的已知错误原样展示，不被吞成通用提示', async () => {
		mocks.createMutate.mockRejectedValue(
			new ApiRequestError('请求参数不满足接口约束', {
				status: 422,
				code: 'invalid_input',
			}),
		);
		renderDialog();

		typeName('线性代数');
		submitForm();

		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
		expect(mocks.toastError.mock.calls[0]?.[0]).toBe('请求参数不满足接口约束');
	});

	it('来路不明的异常落到安全的通用提示，不暴露异常文本，并留痕', async () => {
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		mocks.createMutate.mockRejectedValue(new Error('internal stack trace'));
		renderDialog();

		typeName('线性代数');
		submitForm();

		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
		expect(mocks.toastError.mock.calls[0]?.[0]).toBe('保存失败，请重试');
		// 兜底提示必须留痕：否则线上出了问题既没有提示也没有日志。
		expect(consoleError).toHaveBeenCalledTimes(1);
	});

	it('响应体不是契约形状时只展示状态码，不把原始响应体显示给用户', async () => {
		mocks.createMutate.mockRejectedValue(
			new ApiRequestError('请求失败（HTTP 502）：<html>Bad Gateway</html>', {
				status: 502,
				code: 'http_error',
			}),
		);
		renderDialog();

		typeName('线性代数');
		submitForm();

		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
		expect(mocks.toastError.mock.calls[0]?.[0]).toBe('请求失败（HTTP 502），请重试。');
	});

	it('响应体不符合契约时落到通用提示，不暴露内部字段名，并留痕', async () => {
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		mocks.createMutate.mockRejectedValue(
			new ApiRequestError('后端响应不符合契约：progress.basis 取值非法', {
				status: 200,
				code: 'invalid_response',
			}),
		);
		renderDialog();

		typeName('线性代数');
		submitForm();

		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
		expect(mocks.toastError.mock.calls[0]?.[0]).toBe('保存失败，请重试');
		expect(consoleError).toHaveBeenCalledTimes(1);
	});

	it('编辑目标不存在时给出可见反馈（数据层返回 undefined）', async () => {
		mocks.updateMutate.mockResolvedValue(undefined);
		renderDialog({ project: EXISTING_PROJECT });

		typeName('线性代数');
		submitForm();

		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
		expect(mocks.toastError.mock.calls[0]?.[0]).toBe('LearningProject 不存在');
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});
});
