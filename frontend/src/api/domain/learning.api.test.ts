/**
 * `learning.api.ts` 的 HTTP 客户端测试。
 *
 * 所有请求都由 fetch 替身接管，**不依赖真实后端**：这里验证的是客户端的
 * 契约遵守情况，而不是后端的实现。
 *
 * 重点覆盖：
 *
 * - 请求方法、路径、查询参数、请求体；
 * - **身份不走请求头**：默认 `session` 模式下请求依赖浏览器携带的会话 Cookie，
 *   不发送 `X-User-ID`（身份值本身的语义见 `@/auth/session.test.ts`）；
 * - **404 语义**：`getProject` → `null`，`updateProject` → `undefined`；
 * - **错误解析**：后端统一错误契约 → `ApiRequestError`（`status` / `code` /
 *   `message` / `details`），网络失败 → `network_error`，响应不合契约 →
 *   `invalid_response`。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
	ApiRequestError,
	createAssessment,
	createChapter,
	createKnowledgeNode,
	createProject,
	createResource,
	createTask,
	deleteAssessment,
	deleteChapter,
	deleteKnowledgeNode,
	deleteProject,
	deleteResource,
	deleteTask,
	getChapter,
	getKnowledgeNode,
	getProject,
	getResource,
	getResourceSegment,
	getResourceText,
	listWebPreviews,
	getAssessmentDetail,
	getAssessmentResult,
	activateMentorCredential,
	addReviewItem,
	collectQuestion,
	confirmQuestionBankImport,
	getQuestionBankItem,
	listQuestionBankItems,
	previewQuestionBankImport,
	rescheduleReviewItem,
	setQuestionBankItemNodes,
	submitPracticeAttempt,
	confirmMentorExerciseDraft,
	generateMentorExerciseDraft,
	getMentorExerciseDraft,
	createMentorCredential,
	deleteMentorCredential,
	listMentorCredentials,
	updateMentorCredential,
	listMentorModels,
	listMentorProviders,
	getTask,
	listActivities,
	listAssessments,
	listChapters,
	listKnowledgeNodes,
	listMentorMessages,
	listMentorSessions,
	listPlan,
	listProjects,
	listProjectsByStatus,
	listResources,
	listTasks,
	movePlanEntry,
	scheduleTask,
	submitAssessment,
	streamMentorMessage,
	testMentorCredential,
	unschedulePlanEntry,
	updateAssessment,
	updateChapter,
	updateKnowledgeNode,
	updateProject,
	updateResource,
	updateTask,
} from './learning.api';
import {
	activityPayload,
	assessmentDetailPayload,
	assessmentPayload,
	assessmentResultPayload,
	chapterPayload,
	createMemoryStorage,
	draftPayload,
	headerOf,
	installFetch,
	jsonResponse,
	knowledgeNodePayload,
	patchPayload,
	planCandidatePayload,
	planEntryPayload,
	planSummaryPayload,
	planViewPayload,
	projectPayload,
	resourcePayload,
	taskPayload,
	textResponse,
} from './test-support';
import { USER_ID_HEADER } from '@/api/http';

beforeEach(() => {
	vi.stubGlobal('localStorage', createMemoryStorage());
});

/* ------------------------------ 请求形态 ------------------------------ */

describe('请求形态', () => {
	it('列出项目：GET /api/projects，带 Accept 且不带开发身份头', async () => {
		const fetchStub = installFetch(() => jsonResponse([projectPayload()]));

		await listProjects();

		const call = fetchStub.calls[0];
		expect(call.url).toBe('/api/projects');
		expect(call.method).toBe('GET');
		expect(headerOf(call, 'Accept')).toBe('application/json');
		// session 身份模式：凭据由浏览器随 Cookie 携带，请求头里没有 X-User-ID。
		expect(headerOf(call, USER_ID_HEADER)).toBeUndefined();
		expect(call.body).toBeUndefined();
	});

	it('按状态过滤：查询参数落在 URL 上', async () => {
		const fetchStub = installFetch(() => jsonResponse([]));

		await listProjectsByStatus('paused');

		expect(fetchStub.calls[0].url).toBe('/api/projects?status=paused');
	});

	it('取回单个项目：id 出现在路径里并被 URL 编码', async () => {
		const fetchStub = installFetch(() => jsonResponse(projectPayload()));

		await getProject('a/b c');

		expect(fetchStub.calls[0].url).toBe('/api/projects/a%2Fb%20c');
	});

	it('创建项目：POST，请求体是 camelCase 且不含用户标识', async () => {
		const fetchStub = installFetch(() => jsonResponse(projectPayload(), 201));

		await createProject(draftPayload());

		const call = fetchStub.calls[0];
		expect(call.method).toBe('POST');
		expect(call.url).toBe('/api/projects');
		expect(headerOf(call, 'Content-Type')).toBe('application/json');
		const body = JSON.parse(call.body as string) as Record<string, unknown>;
		expect(body).toEqual({
			name: '线性代数',
			subject: '数学',
			goal: '掌握矩阵与向量',
			description: '第一阶段',
			status: 'active',
		});
		expect(body).not.toHaveProperty('userId');
	});

	it('更新项目：PATCH，未提供的字段不出现在请求体里', async () => {
		const fetchStub = installFetch(() => jsonResponse(projectPayload()));

		await updateProject('p-1', { status: 'paused' });

		const call = fetchStub.calls[0];
		expect(call.method).toBe('PATCH');
		expect(call.url).toBe('/api/projects/p-1');
		const body = JSON.parse(call.body as string) as Record<string, unknown>;
		expect(body).toEqual({ status: 'paused' });
	});

	it('删除项目：DELETE，204 空响应体视为成功', async () => {
		const fetchStub = installFetch(() => new Response(null, { status: 204 }));

		await deleteProject('p-1');

		expect(fetchStub.calls[0].method).toBe('DELETE');
		expect(fetchStub.calls[0].url).toBe('/api/projects/p-1');
	});

	it('删除不存在的项目时抛出 404 错误', async () => {
		installFetch(() => jsonResponse({ code: 'not_found', message: '学习项目不存在' }, 404));

		await expect(deleteProject('p-x')).rejects.toMatchObject({
			status: 404,
			code: 'not_found',
		});
	});

	it('GET 请求不带 Content-Type', async () => {
		const fetchStub = installFetch(() => jsonResponse([]));

		await listProjects();

		expect(headerOf(fetchStub.calls[0], 'Content-Type')).toBeUndefined();
	});
});

/* ------------------------------ 404 语义 ------------------------------ */

describe('404 语义', () => {
	it('取回不存在的项目返回 null（不是 undefined）', async () => {
		installFetch(() => jsonResponse({ code: 'not_found', message: '项目不存在' }, 404));

		await expect(getProject('p-not-exist')).resolves.toBeNull();
	});

	it('更新不存在的项目返回 undefined', async () => {
		installFetch(() => jsonResponse({ code: 'not_found', message: '项目不存在' }, 404));

		await expect(updateProject('p-not-exist', patchPayload())).resolves.toBeUndefined();
	});

	it('404 之外的状态码照样抛错', async () => {
		installFetch(() =>
			jsonResponse({ code: 'authentication_required', message: '身份不能为空' }, 401),
		);

		await expect(getProject('p-1')).rejects.toBeInstanceOf(ApiRequestError);
	});
});

/* ------------------------------ 错误解析 ------------------------------ */

describe('错误解析', () => {
	it('后端统一错误契约：状态码、错误码、消息都被解析', async () => {
		installFetch(() =>
			jsonResponse({ code: 'authentication_required', message: '身份不能为空' }, 401),
		);

		await expect(listProjects()).rejects.toMatchObject({
			status: 401,
			code: 'authentication_required',
			message: '身份不能为空',
		});
	});

	it('422 的字段级 details 被保留', async () => {
		installFetch(() =>
			jsonResponse(
				{
					code: 'invalid_input',
					message: '名称不能为空',
					details: { errors: [{ field: 'name', message: '不能为空' }] },
				},
				422,
			),
		);

		await expect(createProject(draftPayload({ name: '   ' }))).rejects.toMatchObject({
			status: 422,
			code: 'invalid_input',
			details: { errors: [{ field: 'name', message: '不能为空' }] },
		});
	});

	it('错误体缺少 code 时退回 http_error', async () => {
		installFetch(() => jsonResponse({ message: '奇怪的服务端' }, 500));

		await expect(listProjects()).rejects.toMatchObject({
			status: 500,
			code: 'http_error',
			message: '奇怪的服务端',
		});
	});

	it('错误体不是 JSON（例如代理的 HTML 错误页）时不把整页当成消息', async () => {
		installFetch(() => textResponse('<html><body>502 Bad Gateway</body></html>', 502));

		await expect(listProjects()).rejects.toMatchObject({
			status: 502,
			code: 'http_error',
		});
		await expect(listProjects()).rejects.toThrow(/502 Bad Gateway/);
	});

	it('网络不可达时抛 network_error，状态码为 0', async () => {
		installFetch(() => {
			throw new TypeError('Failed to fetch');
		});

		await expect(listProjects()).rejects.toMatchObject({
			status: 0,
			code: 'network_error',
		});
	});

	it('网络错误保留原始原因', async () => {
		const cause = new TypeError('Failed to fetch');
		installFetch(() => {
			throw cause;
		});

		await expect(listProjects()).rejects.toMatchObject({ cause });
	});

	it('错误体缺少 message 时退回带状态码的兜底消息', async () => {
		installFetch(() => jsonResponse({ code: 'internal_error' }, 500));

		await expect(listProjects()).rejects.toMatchObject({
			status: 500,
			code: 'internal_error',
			message: '请求失败（HTTP 500）',
		});
	});

	it('错误体是合法 JSON 但不是对象时按原文片段处理', async () => {
		installFetch(() => jsonResponse('后端炸了', 500));

		await expect(listProjects()).rejects.toMatchObject({
			status: 500,
			code: 'http_error',
			message: '请求失败（HTTP 500）："后端炸了"',
		});
	});

	it('错误体片段最多保留 200 个字符，不会把整页塞进消息', async () => {
		const long = 'E'.repeat(500);
		installFetch(() => textResponse(long, 502));

		const error = await listProjects().then(
			() => undefined,
			(reason: unknown) => reason as Error,
		);

		const prefix = '请求失败（HTTP 502）：';
		expect(error?.message.startsWith(prefix)).toBe(true);
		const snippet = error?.message.slice(prefix.length) ?? '';
		expect(snippet).toHaveLength(200);
		expect(snippet).toBe(long.slice(0, 200));
	});
});

/* -------------------- 422 输入错误：翻译成前端统一形状 -------------------- */

describe('422 输入错误归一化', () => {
	it('后端请求模型校验失败（pydantic 形状）被翻译成规范措辞', async () => {
		installFetch(() =>
			jsonResponse(
				{
					code: 'invalid_input',
					message: '请求参数不满足接口约束',
					details: {
						errors: [
							{
								type: 'string_too_long',
								loc: ['body', 'name'],
								msg: 'String should have at most 200 characters',
								input: '项'.repeat(201),
							},
						],
					},
				},
				422,
			),
		);

		await expect(createProject(draftPayload({ name: '项'.repeat(201) }))).rejects.toMatchObject({
			status: 422,
			code: 'invalid_input',
			message: '项目名称不能超过 200 个字符',
			details: {
				errors: [{ field: 'name', message: '项目名称不能超过 200 个字符' }],
			},
		});
	});

	it('后端领域层错误（没有 details）也被翻译成同一个形状', async () => {
		installFetch(() => jsonResponse({ code: 'invalid_input', message: '项目名称不能为空' }, 422));

		await expect(createProject(draftPayload({ name: '   ' }))).rejects.toMatchObject({
			status: 422,
			code: 'invalid_input',
			message: '项目名称不能为空',
			details: { errors: [{ field: 'name', message: '项目名称不能为空' }] },
		});
	});

	it('学科标签超长被翻译成规范措辞', async () => {
		installFetch(() =>
			jsonResponse(
				{
					code: 'invalid_input',
					message: '请求参数不满足接口约束',
					details: {
						errors: [
							{
								type: 'string_too_long',
								loc: ['body', 'subject'],
								msg: 'String should have at most 200 characters',
								input: '学'.repeat(201),
							},
						],
					},
				},
				422,
			),
		);

		await expect(createProject(draftPayload({ subject: '学'.repeat(201) }))).rejects.toMatchObject({
			status: 422,
			code: 'invalid_input',
			message: '学科标签不能超过 200 个字符',
			details: {
				errors: [{ field: 'subject', message: '学科标签不能超过 200 个字符' }],
			},
		});
	});

	it('认不出来的 422 原样透传，不臆造字段名', async () => {
		installFetch(() =>
			jsonResponse(
				{
					code: 'invalid_input',
					message: '请求参数不满足接口约束',
					details: {
						errors: [
							{
								type: 'literal_error',
								loc: ['body', 'status'],
								msg: 'Input should be active or paused',
								input: 'archived',
							},
						],
					},
				},
				422,
			),
		);

		const error = await createProject(draftPayload({ status: 'archived' as never })).then(
			() => undefined,
			(reason: unknown) => reason as ApiRequestError,
		);

		expect(error?.message).toBe('请求参数不满足接口约束');
		expect(error?.details).toEqual({
			errors: [
				{
					type: 'literal_error',
					loc: ['body', 'status'],
					msg: 'Input should be active or paused',
					input: 'archived',
				},
			],
		});
	});
});

/* -------------------- 响应体读取失败（缺陷 2 回归） -------------------- */

describe('响应体读取失败', () => {
	/** 构造一个「能拿到、但读不出内容」的响应。 */
	function unreadableResponse(failure: unknown, status = 200): Response {
		const response = new Response('{}', {
			status,
			headers: { 'Content-Type': 'application/json' },
		});
		(response as { text: () => Promise<string> }).text = () =>
			Promise.reject(failure) as Promise<string>;
		return response;
	}

	it('读取响应体失败时抛 ApiRequestError，而不是漏出原生 TypeError', async () => {
		installFetch(() => unreadableResponse(new TypeError('socket hang up')));

		const error = await listProjects().then(
			() => undefined,
			(reason: unknown) => reason,
		);

		expect(error).toBeInstanceOf(ApiRequestError);
		expect(error).not.toBeInstanceOf(TypeError);
		expect((error as ApiRequestError).code).toBe('network_error');
		expect((error as ApiRequestError).status).toBe(0);
		expect((error as ApiRequestError).message).toMatch(/读取后端响应失败/);
	});

	it('读取响应体失败时保留原始异常作为 cause', async () => {
		const cause = new TypeError('socket hang up');
		installFetch(() => unreadableResponse(cause));

		const error = await listProjects().then(
			() => undefined,
			(reason: unknown) => reason as ApiRequestError,
		);

		expect(error?.cause).toBe(cause);
	});

	it('读取失败不会被当成 404 吞掉（getProject 不返回 null）', async () => {
		installFetch(() => unreadableResponse(new TypeError('socket hang up')));

		await expect(getProject('p-1')).rejects.toBeInstanceOf(ApiRequestError);
		await expect(updateProject('p-1', patchPayload())).rejects.toBeInstanceOf(ApiRequestError);
	});

	it('404 响应 + 响应体读不出来时仍然抛错，且状态码不是 404', async () => {
		installFetch(() => unreadableResponse(new TypeError('socket hang up'), 404));

		const error = await getProject('p-missing').then(
			() => undefined,
			(reason: unknown) => reason as ApiRequestError,
		);

		expect(error).toBeInstanceOf(ApiRequestError);
		// 传输层失败 ≠ 资源不存在：状态码归零，因此不会被 404 分支当成"查无此项"。
		expect(error?.status).toBe(0);
		expect(error?.status).not.toBe(404);
		expect(error?.message).toMatch(/读取后端响应失败（HTTP 404）/);
	});

	it('404 响应 + 响应体读不出来时，updateProject 也不返回 undefined', async () => {
		installFetch(() => unreadableResponse(new TypeError('socket hang up'), 404));

		await expect(updateProject('p-missing', patchPayload())).rejects.toBeInstanceOf(
			ApiRequestError,
		);
	});
});

/* -------------------------- 统一排序规则 -------------------------- */

describe('统一排序规则', () => {
	it('列表按创建时间倒序返回（与后端给出的顺序无关）', async () => {
		installFetch(() =>
			jsonResponse([
				projectPayload({ id: 'p-old', createdAt: '2026-01-01T00:00:00.000Z' }),
				projectPayload({ id: 'p-new', createdAt: '2026-12-01T00:00:00.000Z' }),
				projectPayload({ id: 'p-mid', createdAt: '2026-06-01T00:00:00.000Z' }),
			]),
		);

		const projects = await listProjects();

		expect(projects.map((project) => project.id)).toEqual(['p-new', 'p-mid', 'p-old']);
	});

	it('创建时间相同时按 id 升序', async () => {
		const sameTime = '2026-12-01T00:00:00.000Z';
		installFetch(() =>
			jsonResponse([
				projectPayload({ id: 'p-c', createdAt: sameTime }),
				projectPayload({ id: 'p-a', createdAt: sameTime }),
				projectPayload({ id: 'p-b', createdAt: sameTime }),
			]),
		);

		const projects = await listProjects();

		expect(projects.map((project) => project.id)).toEqual(['p-a', 'p-b', 'p-c']);
	});

	it('按状态过滤同样遵循统一排序', async () => {
		const sameTime = '2026-12-01T00:00:00.000Z';
		installFetch(() =>
			jsonResponse([
				projectPayload({ id: 'p-b', createdAt: sameTime, status: 'paused' }),
				projectPayload({ id: 'p-a', createdAt: sameTime, status: 'paused' }),
			]),
		);

		const projects = await listProjectsByStatus('paused');

		expect(projects.map((project) => project.id)).toEqual(['p-a', 'p-b']);
	});
});

/* ------------------------------ 响应校验 ------------------------------ */

describe('响应校验（不伪造、不补全）', () => {
	it('响应体不是合法 JSON 时抛 invalid_response', async () => {
		installFetch(() => textResponse('not json', 200));

		await expect(listProjects()).rejects.toMatchObject({
			status: 0,
			code: 'invalid_response',
		});
	});

	it('响应体为空时抛 invalid_response', async () => {
		installFetch(() => new Response('', { status: 200 }));

		await expect(listProjects()).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('列表不是数组时抛 invalid_response', async () => {
		installFetch(() => jsonResponse({ items: [] }));

		await expect(listProjects()).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('缺少字段时抛 invalid_response，不补全', async () => {
		const payload = projectPayload();
		delete (payload as Record<string, unknown>).goal;

		installFetch(() => jsonResponse(payload));

		await expect(getProject('p-1')).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('status 取值非法时抛 invalid_response', async () => {
		installFetch(() => jsonResponse(projectPayload({ status: 'archived' })));

		await expect(getProject('p-1')).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('progress.basis 取值非法时抛 invalid_response', async () => {
		installFetch(() =>
			jsonResponse(
				projectPayload({
					progress: {
						percent: 0,
						basis: 'guessed',
						updatedAt: '2026-11-10T15:45:57.259Z',
						evidenceCount: 0,
						summary: '摘要',
					},
				}),
			),
		);

		await expect(getProject('p-1')).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('relationsAvailability 缺一类时抛 invalid_response', async () => {
		installFetch(() =>
			jsonResponse(
				projectPayload({
					relationsAvailability: { resourceIds: 'unavailable' },
				}),
			),
		);

		await expect(getProject('p-1')).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('字段原样搬运：relationsAvailability 五类都被解析出来', async () => {
		installFetch(() =>
			jsonResponse(
				projectPayload({
					relationsAvailability: {
						resourceIds: 'available',
						knowledgeNodeIds: 'available',
						taskIds: 'unavailable',
						assessmentIds: 'unavailable',
						mentorSessionIds: 'unavailable',
					},
				}),
			),
		);

		const project = await getProject('p-1');

		expect(project?.relationsAvailability).toEqual({
			resourceIds: 'available',
			knowledgeNodeIds: 'available',
			taskIds: 'unavailable',
			assessmentIds: 'unavailable',
			mentorSessionIds: 'unavailable',
		});
	});

	it('项目数据不是对象时抛 invalid_response', async () => {
		installFetch(() => jsonResponse('这不是项目'));

		await expect(getProject('p-1')).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('progress 不是对象时抛 invalid_response', async () => {
		installFetch(() => jsonResponse(projectPayload({ progress: '还没有进度' })));

		await expect(getProject('p-1')).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('progress.percent 不是数字时抛 invalid_response', async () => {
		installFetch(() =>
			jsonResponse(
				projectPayload({
					progress: {
						percent: '八成',
						basis: 'estimated',
						updatedAt: '2026-11-10T15:45:57.259Z',
						evidenceCount: 0,
						summary: '摘要',
					},
				}),
			),
		);

		await expect(getProject('p-1')).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('关系 id 列表不是数组时抛 invalid_response', async () => {
		installFetch(() => jsonResponse(projectPayload({ resourceIds: 'r-1' })));

		await expect(getProject('p-1')).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('关系 id 列表里有非字符串元素时抛 invalid_response', async () => {
		installFetch(() => jsonResponse(projectPayload({ taskIds: ['t-1', 2] })));

		await expect(getProject('p-1')).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('relationsAvailability 不是对象时抛 invalid_response', async () => {
		installFetch(() => jsonResponse(projectPayload({ relationsAvailability: '都有' })));

		await expect(getProject('p-1')).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});
});

/* ------------------------------ 学习资源 ------------------------------ */

describe('资源请求形态', () => {
	it('列出资源：GET /api/resources，session 模式不带身份头', async () => {
		const fetchStub = installFetch(() => jsonResponse([resourcePayload()]));

		const resources = await listResources();

		const call = fetchStub.calls[0];
		expect(call.url).toBe('/api/resources');
		expect(call.method).toBe('GET');
		expect(headerOf(call, USER_ID_HEADER)).toBeUndefined();
		expect(resources[0]?.id).toBe('r-1');
	});

	it('查询参数落在 URL 上', async () => {
		const fetchStub = installFetch(() => jsonResponse([]));

		await listResources({
			projectId: 'p-1',
			category: '教材',
			type: 'document',
			q: '线性',
		});

		const url = fetchStub.calls[0].url;
		expect(url).toContain('projectId=p-1');
		expect(url).toContain('type=document');
		expect(url).toContain('q=');
	});

	it('创建：POST，请求体不含用户标识', async () => {
		const fetchStub = installFetch(() => jsonResponse(resourcePayload(), 201));

		await createResource({
			title: '新资源',
			type: 'note',
			projectIds: ['p-1'],
		});

		const call = fetchStub.calls[0];
		expect(call.method).toBe('POST');
		expect(call.url).toBe('/api/resources');
		const body = JSON.parse(call.body as string) as Record<string, unknown>;
		expect(body).toEqual({
			title: '新资源',
			type: 'note',
			projectIds: ['p-1'],
		});
		expect(body).not.toHaveProperty('userId');
	});

	it('更新：只发送提供的字段（projectIds 提供即全量替换）', async () => {
		const fetchStub = installFetch(() => jsonResponse(resourcePayload()));

		await updateResource('r-1', { projectIds: [] });

		const body = JSON.parse(fetchStub.calls[0].body as string) as Record<string, unknown>;
		expect(body).toEqual({ projectIds: [] });
	});

	it('删除：DELETE', async () => {
		const fetchStub = installFetch(() => new Response(null, { status: 204 }));

		await deleteResource('r-1');

		expect(fetchStub.calls[0].method).toBe('DELETE');
		expect(fetchStub.calls[0].url).toBe('/api/resources/r-1');
	});
});

describe('资源解析', () => {
	it('sourceLocation 缺省时是 undefined，不编造页码', async () => {
		installFetch(() => jsonResponse([resourcePayload()]));

		const [resource] = await listResources();

		expect(resource?.sourceLocation).toBeUndefined();
		expect(resource?.summaryBasis).toBe('none');
	});

	it('type 取值非法时抛 invalid_response', async () => {
		installFetch(() => jsonResponse([resourcePayload({ type: 'audio' })]));

		await expect(listResources()).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('summaryBasis 取值非法时抛 invalid_response', async () => {
		installFetch(() => jsonResponse([resourcePayload({ summaryBasis: 'guessed' })]));

		await expect(listResources()).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('详情 404 返回 null', async () => {
		installFetch(() => jsonResponse({ code: 'not_found', message: '资源不存在' }, 404));

		await expect(getResource('r-x')).resolves.toBeNull();
	});

	it('网页快照资源解析 provenance，不把快照当原文件', async () => {
		installFetch(() =>
			jsonResponse([
				resourcePayload({
					type: 'web',
					webSnapshot: {
						requestedUrl: 'https://example.org/article',
						resolvedUrl: 'https://example.org/article',
						fetchedAt: '2026-12-07T00:00:00Z',
						contentType: 'text/html',
						charset: 'utf-8',
						extractorVersion: 'trafilatura-2.4.0',
						textChars: 20,
						textBytes: 40,
						truncated: false,
					},
				}),
			]),
		);

		const [resource] = await listResources();
		expect(resource?.file).toBeUndefined();
		expect(resource?.webSnapshot?.resolvedUrl).toBe('https://example.org/article');
		expect(resource?.webSnapshot?.textBytes).toBe(40);
	});

	it('网页预览与快照的布尔字段必须严格校验', async () => {
		const preview = {
			candidateId: 'c-1',
			status: 'pending',
			title: '文章',
			sourceName: 'example.org',
			requestedUrl: 'https://example.org/a',
			resolvedUrl: 'https://example.org/a',
			excerpt: '摘录',
			textBytes: 10,
			textChars: 5,
			paragraphCount: 1,
			truncated: 'yes',
			coverage: {
				htmlBytes: 100,
				textChars: 5,
				paragraphCount: 1,
				characterLimit: 400_000,
				paragraphLimit: 5_000,
				truncated: false,
			},
			fetchedAt: '2026-12-07T00:00:00Z',
			expiresAt: '2026-12-07T00:30:00Z',
			createdAt: '2026-12-07T00:00:00Z',
		};
		installFetch(() => jsonResponse({ items: [preview] }));
		await expect(listWebPreviews()).rejects.toMatchObject({ code: 'invalid_response' });

		installFetch(() =>
			jsonResponse([resourcePayload({ type: 'web', webSnapshot: {
				requestedUrl: 'https://example.org/a',
				resolvedUrl: 'https://example.org/a',
				fetchedAt: '2026-12-07T00:00:00Z',
				contentType: 'text/html',
				charset: 'utf-8',
				extractorVersion: 'trafilatura-2.4.0',
				textChars: 5,
				textBytes: 10,
			} })]),
		);
		await expect(listResources()).rejects.toMatchObject({ code: 'invalid_response' });
	});

	it('webCoverage.truncated 非布尔值时拒绝', async () => {
		installFetch(() =>
			jsonResponse({
				resourceId: 'r-web',
				resourceTitle: '快照',
				sourceName: 'example.org',
				kind: 'web',
				paragraphs: [],
				truncated: false,
				coverage: null,
				webCoverage: {
					htmlBytes: 1000,
					textChars: 6,
					paragraphCount: 2,
					characterLimit: 400_000,
					paragraphLimit: 5_000,
					truncated: 'false',
				},
			}),
		);
		await expect(getResourceText('r-web', 'p-1')).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('解析服务端硬切续段标记，缺省为 false', async () => {
		installFetch(() =>
			jsonResponse({
				resourceId: 'r-1',
				resourceTitle: '长文',
				sourceName: 'long.md',
				kind: 'text',
				paragraphs: [
					{ paragraphId: 'p0', text: 'a', continues: true },
					{ paragraphId: 'p1', text: 'b', continues: false },
					{ paragraphId: 'p2', text: 'c' },
				],
				truncated: false,
			}),
		);

		const text = await getResourceText('r-1', 'p-1');
		expect(text.paragraphs.map((item) => item.continues)).toEqual([true, false, false]);
	});

	it('网页快照全文解析 kind=web 与 webCoverage', async () => {
		installFetch(() =>
			jsonResponse({
				resourceId: 'r-web',
				resourceTitle: '快照',
				sourceName: 'example.org',
				kind: 'web',
				paragraphs: [
					{ paragraphId: 'p0', text: '第一段' },
					{ paragraphId: 'p1', text: '第二段' },
				],
				truncated: false,
				coverage: null,
				webCoverage: {
					htmlBytes: 1000,
					textChars: 6,
					paragraphCount: 2,
					characterLimit: 400_000,
					paragraphLimit: 5_000,
					truncated: false,
				},
			}),
		);

		const text = await getResourceText('r-web', 'p-1');
		expect(text.kind).toBe('web');
		expect(text.webCoverage?.paragraphCount).toBe(2);
		expect(text.paragraphs.map((item) => item.text)).toEqual(['第一段', '第二段']);
	});

	it('段落响应保留 PDF 物理页号，文本段落缺省为 undefined', async () => {
		installFetch(() =>
			jsonResponse({
				resourceId: 'r-1',
				resourceTitle: 'PDF',
				paragraphId: 'p2',
				text: '第二页正文',
				sourceName: 'reading.pdf',
				page: 2,
			}),
		);
		await expect(getResourceSegment('r-1', 'p2', 'p-1')).resolves.toMatchObject({
			page: 2,
			text: '第二页正文',
		});

		installFetch(() =>
			jsonResponse({
				resourceId: 'r-1',
				resourceTitle: '笔记',
				paragraphId: 'p0',
				text: '正文',
				sourceName: 'note.md',
				page: null,
			}),
		);
		await expect(getResourceSegment('r-1', 'p0', 'p-1')).resolves.toMatchObject({
			page: undefined,
		});
	});
});

/* ------------------------------ 学习任务 ------------------------------ */

describe('任务请求形态', () => {
	it('列出任务：GET /api/tasks，不带用户标识', async () => {
		const fetchStub = installFetch(() => jsonResponse([taskPayload()]));

		const tasks = await listTasks();

		const call = fetchStub.calls[0];
		expect(call.url).toBe('/api/tasks');
		expect(call.method).toBe('GET');
		expect(headerOf(call, USER_ID_HEADER)).toBeUndefined();
		expect(tasks[0]?.id).toBe('t-1');
	});

	it('筛选条件落在查询参数上', async () => {
		const fetchStub = installFetch(() => jsonResponse([]));

		await listTasks({ projectId: 'p-1', status: 'todo' });

		const url = fetchStub.calls[0].url;
		expect(url).toContain('projectId=p-1');
		expect(url).toContain('status=todo');
	});

	it('创建：POST，请求体不含用户标识', async () => {
		const fetchStub = installFetch(() => jsonResponse(taskPayload(), 201));

		await createTask({
			projectId: 'p-1',
			title: '写摘要',
			estimatedMinutes: 15,
		});

		const call = fetchStub.calls[0];
		expect(call.method).toBe('POST');
		expect(call.url).toBe('/api/tasks');
		const body = JSON.parse(call.body as string) as Record<string, unknown>;
		expect(body).toEqual({
			projectId: 'p-1',
			title: '写摘要',
			estimatedMinutes: 15,
		});
		expect(body).not.toHaveProperty('userId');
	});

	it('更新：只发送提供的字段；dueDate: null 表示清空', async () => {
		const fetchStub = installFetch(() => jsonResponse(taskPayload()));

		await updateTask('t-1', { dueDate: null });

		const body = JSON.parse(fetchStub.calls[0].body as string) as Record<string, unknown>;
		expect(body).toEqual({ dueDate: null });
	});

	it('切状态只发 status', async () => {
		const fetchStub = installFetch(() => jsonResponse(taskPayload({ status: 'done' })));

		await updateTask('t-1', { status: 'done' });

		const body = JSON.parse(fetchStub.calls[0].body as string) as Record<string, unknown>;
		expect(body).toEqual({ status: 'done' });
	});

	it('删除：DELETE', async () => {
		const fetchStub = installFetch(() => new Response(null, { status: 204 }));

		await deleteTask('t-1');

		expect(fetchStub.calls[0].method).toBe('DELETE');
		expect(fetchStub.calls[0].url).toBe('/api/tasks/t-1');
	});
});

describe('任务解析', () => {
	it('缺省的可选字段解析成 undefined，不编造值', async () => {
		installFetch(() => jsonResponse([taskPayload()]));

		const [task] = await listTasks();

		expect(task?.dueDate).toBeUndefined();
		expect(task?.completedAt).toBeUndefined();
	});

	it('后端暂不提供 knowledgeNodeIds 时回退成空数组', async () => {
		installFetch(() => jsonResponse([taskPayload()]));

		const [task] = await listTasks();

		expect(task?.knowledgeNodeIds).toEqual([]);
	});

	it('status 取值非法时抛 invalid_response', async () => {
		installFetch(() => jsonResponse([taskPayload({ status: 'archived' })]));

		await expect(listTasks()).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('priority 取值非法时抛 invalid_response', async () => {
		installFetch(() => jsonResponse([taskPayload({ priority: 'urgent' })]));

		await expect(listTasks()).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('详情 404 返回 null（越权与不存在同等对待）', async () => {
		installFetch(() => jsonResponse({ code: 'not_found', message: '任务不存在' }, 404));

		await expect(getTask('t-x')).resolves.toBeNull();
	});
});

/* ------------------------------ 知识结构 ------------------------------ */

describe('知识章节请求形态', () => {
	it('列出章节：GET /api/knowledge/chapters，可按项目过滤', async () => {
		const fetchStub = installFetch(() => jsonResponse([chapterPayload()]));

		const chapters = await listChapters({ projectId: 'p-1' });

		const call = fetchStub.calls[0];
		expect(call.method).toBe('GET');
		expect(call.url).toContain('/api/knowledge/chapters');
		expect(call.url).toContain('projectId=p-1');
		expect(chapters[0]?.id).toBe('ch-1');
	});

	it('创建：POST，请求体不含用户标识', async () => {
		const fetchStub = installFetch(() => jsonResponse(chapterPayload(), 201));

		await createChapter({ projectId: 'p-1', title: '第一章' });

		const body = JSON.parse(fetchStub.calls[0].body as string) as Record<string, unknown>;
		expect(body).toEqual({ projectId: 'p-1', title: '第一章' });
		expect(body).not.toHaveProperty('userId');
	});

	it('更新：只发送提供的字段（不把 position 的空缺写进去）', async () => {
		const fetchStub = installFetch(() => jsonResponse(chapterPayload()));

		await updateChapter('ch-1', { title: '改名' });

		const body = JSON.parse(fetchStub.calls[0].body as string) as Record<string, unknown>;
		expect(body).toEqual({ title: '改名' });
	});

	it('删除：DELETE', async () => {
		const fetchStub = installFetch(() => new Response(null, { status: 204 }));

		await deleteChapter('ch-1');

		expect(fetchStub.calls[0].method).toBe('DELETE');
		expect(fetchStub.calls[0].url).toBe('/api/knowledge/chapters/ch-1');
	});

	it('详情 404 返回 null', async () => {
		installFetch(() => jsonResponse({ code: 'not_found', message: '章节不存在' }, 404));

		await expect(getChapter('ch-x')).resolves.toBeNull();
	});
});

describe('知识点请求形态', () => {
	it('列出节点：查询条件落在 URL 上', async () => {
		const fetchStub = installFetch(() => jsonResponse([knowledgeNodePayload()]));

		await listKnowledgeNodes({
			projectId: 'p-1',
			chapterId: 'ch-1',
			resourceId: 'r-1',
		});

		const url = fetchStub.calls[0].url;
		expect(url).toContain('/api/knowledge/nodes');
		expect(url).toContain('projectId=p-1');
		expect(url).toContain('chapterId=ch-1');
		expect(url).toContain('resourceId=r-1');
	});

	it('创建：只发送提供的字段', async () => {
		const fetchStub = installFetch(() => jsonResponse(knowledgeNodePayload(), 201));

		await createKnowledgeNode({ chapterId: 'ch-1', title: '向量' });

		const body = JSON.parse(fetchStub.calls[0].body as string) as Record<string, unknown>;
		expect(body).toEqual({ chapterId: 'ch-1', title: '向量' });
	});

	it('更新：resourceIds 提供空数组表示解除全部关联', async () => {
		const fetchStub = installFetch(() => jsonResponse(knowledgeNodePayload()));

		await updateKnowledgeNode('n-1', { resourceIds: [] });

		const body = JSON.parse(fetchStub.calls[0].body as string) as Record<string, unknown>;
		expect(body).toEqual({ resourceIds: [] });
	});

	it('删除：DELETE', async () => {
		const fetchStub = installFetch(() => new Response(null, { status: 204 }));

		await deleteKnowledgeNode('n-1');

		expect(fetchStub.calls[0].method).toBe('DELETE');
		expect(fetchStub.calls[0].url).toBe('/api/knowledge/nodes/n-1');
	});
});

describe('知识结构解析', () => {
	it('章节的 nodeIds 原样解析，不补造', async () => {
		installFetch(() => jsonResponse([chapterPayload({ nodeIds: ['n-1', 'n-2'] })]));

		const [chapter] = await listChapters();

		expect(chapter?.nodeIds).toEqual(['n-1', 'n-2']);
		expect(chapter?.position).toBe(0);
	});

	it('知识点不带 mastery：解析结果也没有该字段', async () => {
		installFetch(() => jsonResponse([knowledgeNodePayload()]));

		const [node] = await listKnowledgeNodes();

		expect(node?.mastery).toBeUndefined();
		expect(node?.projectId).toBe('p-1');
	});

	it('掌握度按证据解析：等级、百分比与来源都可追溯', async () => {
		installFetch(() =>
			jsonResponse([
				knowledgeNodePayload({
					mastery: {
						level: 'familiar',
						percent: 75,
						basis: 'recorded',
						evidence: [
							{
								basis: 'recorded',
								source: '评估「自测」',
								note: '答对 3 / 4 分（75%）',
								assessmentId: 'a-1',
								occurredAt: '2026-11-22T00:00:00.000Z',
							},
						],
					},
				}),
			]),
		);

		const [node] = await listKnowledgeNodes();

		expect(node?.mastery?.level).toBe('familiar');
		expect(node?.mastery?.percent).toBe(75);
		expect(node?.mastery?.evidence[0]?.assessmentId).toBe('a-1');
	});

	it('掌握度等级非法时抛 invalid_response', async () => {
		installFetch(() =>
			jsonResponse([
				knowledgeNodePayload({
					mastery: {
						level: 'expert',
						percent: 99,
						basis: 'recorded',
						evidence: [],
					},
				}),
			]),
		);

		await expect(listKnowledgeNodes()).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('掌握度的 basis 不接受 estimated：那不是学习证据', async () => {
		installFetch(() =>
			jsonResponse([
				knowledgeNodePayload({
					mastery: {
						level: 'learning',
						percent: 30,
						basis: 'estimated',
						evidence: [],
					},
				}),
			]),
		);

		await expect(listKnowledgeNodes()).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('缺少 position 时抛 invalid_response，不默认成 0', async () => {
		const payload = knowledgeNodePayload();
		delete (payload as Record<string, unknown>).position;
		installFetch(() => jsonResponse([payload]));

		await expect(listKnowledgeNodes()).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('position 为负数时抛 invalid_response', async () => {
		installFetch(() => jsonResponse([chapterPayload({ position: -1 })]));

		await expect(listChapters()).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('resourceIds 里混入非字符串时抛 invalid_response', async () => {
		installFetch(() => jsonResponse([knowledgeNodePayload({ resourceIds: ['r-1', 2] })]));

		await expect(listKnowledgeNodes()).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('详情 404 返回 null', async () => {
		installFetch(() => jsonResponse({ code: 'not_found', message: '知识点不存在' }, 404));

		await expect(getKnowledgeNode('n-x')).resolves.toBeNull();
	});
});

/* --------------------------------- 评估 --------------------------------- */

describe('评估请求形态', () => {
	it('列出评估：GET /api/assessments，筛选条件落在查询参数上', async () => {
		const fetchStub = installFetch(() => jsonResponse([assessmentPayload()]));

		const assessments = await listAssessments({
			projectId: 'p-1',
			status: 'completed',
		});

		const call = fetchStub.calls[0];
		expect(call.method).toBe('GET');
		expect(call.url).toContain('/api/assessments');
		expect(call.url).toContain('projectId=p-1');
		expect(call.url).toContain('status=completed');
		expect(assessments[0]?.score).toBe(2);
	});

	it('创建：POST，请求体是 camelCase 的题目结构', async () => {
		const fetchStub = installFetch(() => jsonResponse(assessmentPayload({ status: 'draft' }), 201));

		await createAssessment({
			projectId: 'p-1',
			title: '自测',
			knowledgeNodeIds: ['n-1'],
			questions: [
				{
					kind: 'single-choice',
					prompt: '1+1',
					options: ['1', '2'],
					correctIndex: 1,
					points: 2,
				},
			],
		});

		const body = JSON.parse(fetchStub.calls[0].body as string) as Record<string, unknown>;
		expect(body).toMatchObject({
			projectId: 'p-1',
			title: '自测',
			knowledgeNodeIds: ['n-1'],
			questions: [
				{
					kind: 'single-choice',
					prompt: '1+1',
					options: ['1', '2'],
					correctIndex: 1,
					points: 2,
				},
			],
		});
	});

	it('更新：只发送提供的字段', async () => {
		const fetchStub = installFetch(() => jsonResponse(assessmentPayload({ status: 'draft' })));

		await updateAssessment('a-1', { title: '改名' });

		const body = JSON.parse(fetchStub.calls[0].body as string) as Record<string, unknown>;
		expect(body).toEqual({ title: '改名' });
	});

	it('删除：DELETE', async () => {
		const fetchStub = installFetch(() => new Response(null, { status: 204 }));

		await deleteAssessment('a-1');

		expect(fetchStub.calls[0].method).toBe('DELETE');
		expect(fetchStub.calls[0].url).toBe('/api/assessments/a-1');
	});

	it('提交：POST submit，作答按题目提交', async () => {
		const fetchStub = installFetch(() => jsonResponse(assessmentResultPayload()));

		await submitAssessment('a-1', [{ questionId: 'q-1', selectedIndex: 1 }]);

		expect(fetchStub.calls[0].url).toBe('/api/assessments/a-1/submit');
		const body = JSON.parse(fetchStub.calls[0].body as string) as Record<string, unknown>;
		expect(body).toEqual({
			answers: [{ questionId: 'q-1', selectedIndex: 1 }],
		});
	});
});

describe('评估解析', () => {
	it('草稿的分数缺省成 undefined，不补 0', async () => {
		installFetch(() =>
			jsonResponse([
				assessmentPayload({
					status: 'draft',
					score: null,
					maxScore: null,
					completedAt: null,
				}),
			]),
		);

		const [assessment] = await listAssessments();

		expect(assessment?.score).toBeUndefined();
		expect(assessment?.maxScore).toBeUndefined();
		expect(assessment?.completedAt).toBeUndefined();
	});

	it('作答视图的题目原样解析（不含正确答案）', async () => {
		installFetch(() => jsonResponse(assessmentDetailPayload()));

		const detail = await getAssessmentDetail('a-1');

		expect(detail?.questions[0]?.options).toEqual(['1', '2']);
		expect(detail?.questions[0]).not.toHaveProperty('correctIndex');
	});

	it('详情 404 返回 null', async () => {
		installFetch(() => jsonResponse({ code: 'not_found', message: '评估不存在' }, 404));

		await expect(getAssessmentDetail('a-x')).resolves.toBeNull();
	});

	it('结果视图解析正确答案与本人选择', async () => {
		installFetch(() => jsonResponse(assessmentResultPayload()));

		const result = await getAssessmentResult('a-1');

		expect(result?.questions[0]?.correctIndex).toBe(1);
		expect(result?.questions[0]?.selectedIndex).toBe(1);
		expect(result?.questions[0]?.isCorrect).toBe(true);
		expect(result?.questions[0]?.pointsAwarded).toBe(2);
		expect(result?.questions[0]?.source).toBeNull();
		expect(result?.questions[0]?.explanation).toBeUndefined();
	});

	it('结果里的原文依据会被解析，缺失时为 null', async () => {
		const payload = assessmentResultPayload();
		const questions = payload.questions as Record<string, unknown>[];
		questions[0] = {
			...questions[0],
			source: {
				citations: [
					{
						resourceId: 'r-1',
						paragraphId: 'p1',
						quote: '缩放倍数就是特征值。',
						sourceName: 'eigen.md',
						available: true,
					},
				],
			},
		};
		installFetch(() => jsonResponse(payload));

		const result = await getAssessmentResult('a-1');
		expect(result?.questions[0]?.source?.citations[0]?.quote).toBe('缩放倍数就是特征值。');
	});

	it('未提交的评估（409）在这里返回 null，不当作错误', async () => {
		installFetch(() => jsonResponse({ code: 'conflict', message: '评估还没有提交' }, 409));

		await expect(getAssessmentResult('a-1')).resolves.toBeNull();
	});

	it('status 取值非法时抛 invalid_response', async () => {
		installFetch(() => jsonResponse([assessmentPayload({ status: 'submitted' })]));

		await expect(listAssessments()).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('缺少 questionCount 时抛 invalid_response，不默认成 0', async () => {
		const payload = assessmentPayload();
		delete (payload as Record<string, unknown>).questionCount;
		installFetch(() => jsonResponse([payload]));

		await expect(listAssessments()).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});
});

/* --------------------------------- 活动 --------------------------------- */

describe('活动请求与解析', () => {
	it('列出活动：GET /api/activities，项目过滤与条数上限落在查询参数上', async () => {
		const fetchStub = installFetch(() => jsonResponse([activityPayload()]));

		const activities = await listActivities({ projectId: 'p-1', limit: 6 });

		const call = fetchStub.calls[0];
		expect(call.method).toBe('GET');
		expect(call.url).toContain('/api/activities');
		expect(call.url).toContain('projectId=p-1');
		expect(call.url).toContain('limit=6');
		expect(activities[0]?.title).toContain('读第 2 章');
	});

	it('不传过滤条件时 URL 上不出现空参数', async () => {
		const fetchStub = installFetch(() => jsonResponse([]));

		await listActivities();

		expect(fetchStub.calls[0].url).toBe('/api/activities');
	});

	it('项目名快照与可空 projectId 原样解析', async () => {
		installFetch(() =>
			jsonResponse([activityPayload({ projectId: null, projectName: '已删除的项目' })]),
		);

		const [activity] = await listActivities();

		expect(activity?.projectId).toBeNull();
		expect(activity?.projectName).toBe('已删除的项目');
	});

	it('kind 取值非法时抛 invalid_response', async () => {
		installFetch(() => jsonResponse([activityPayload({ kind: 'system' })]));

		await expect(listActivities()).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('缺少 occurredAt 时抛 invalid_response，不补当前时间', async () => {
		const payload = activityPayload();
		delete (payload as Record<string, unknown>).occurredAt;
		installFetch(() => jsonResponse([payload]));

		await expect(listActivities()).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});
});

/* ------------------------------- 学习计划 ------------------------------- */

describe('学习计划请求与解析', () => {
	it('区间查询：GET /api/plan，区间与"今天"落在查询参数上', async () => {
		const fetchStub = installFetch(() => jsonResponse(planViewPayload()));

		const plan = await listPlan({
			from: '2026-11-16',
			to: '2026-11-22',
			today: '2026-11-20',
		});

		const call = fetchStub.calls[0];
		expect(call.method).toBe('GET');
		expect(call.url).toContain('/api/plan?');
		expect(call.url).toContain('from=2026-11-16');
		expect(call.url).toContain('to=2026-11-22');
		expect(call.url).toContain('today=2026-11-20');
		expect(plan.entries).toHaveLength(1);
		expect(plan.unscheduledTasks[0]?.taskId).toBe('t-2');
	});

	it('条目上的任务信息原样解析，包含可空字段', async () => {
		installFetch(() =>
			jsonResponse(
				planViewPayload({
					entries: [
						planEntryPayload({
							status: 'done',
							priority: 'high',
							dueDate: '2026-11-21',
							completedAt: '2026-11-20T10:00:00.000Z',
						}),
					],
				}),
			),
		);

		const [entry] = (await listPlan({ from: '2026-11-16', to: '2026-11-22' })).entries;

		expect(entry).toMatchObject({
			id: 'pe-1',
			taskId: 't-1',
			plannedDate: '2026-11-20',
			status: 'done',
			priority: 'high',
			dueDate: '2026-11-21',
			completedAt: '2026-11-20T10:00:00.000Z',
		});
	});

	it('完成率为 null 时保留 null，不补 0', async () => {
		installFetch(() =>
			jsonResponse(
				planViewPayload({
					summary: planSummaryPayload({ completionRate: null }),
				}),
			),
		);

		const plan = await listPlan({ from: '2026-11-16', to: '2026-11-22' });

		expect(plan.summary.completionRate).toBeNull();
	});

	it('摘要缺字段时抛 invalid_response，不按 0 补全', async () => {
		const summary = planSummaryPayload();
		delete (summary as Record<string, unknown>).dueCompletedMinutes;
		installFetch(() => jsonResponse(planViewPayload({ summary })));

		await expect(listPlan({ from: '2026-11-16', to: '2026-11-22' })).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('status 取值非法时抛 invalid_response', async () => {
		installFetch(() =>
			jsonResponse(
				planViewPayload({
					entries: [planEntryPayload({ status: 'archived' })],
				}),
			),
		);

		await expect(listPlan({ from: '2026-11-16', to: '2026-11-22' })).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});

	it('安排任务：POST /api/plan/entries，请求体是 taskId 与日期', async () => {
		const fetchStub = installFetch(() => jsonResponse(planEntryPayload()));

		const entry = await scheduleTask('t-1', '2026-11-20');

		const call = fetchStub.calls[0];
		expect(call.method).toBe('POST');
		expect(call.url).toContain('/api/plan/entries');
		expect(JSON.parse(call.body ?? '{}')).toEqual({
			taskId: 't-1',
			plannedDate: '2026-11-20',
		});
		expect(entry.id).toBe('pe-1');
	});

	it('重复安排（409）原样抛出 conflict 错误码', async () => {
		installFetch(() =>
			jsonResponse({ code: 'conflict', message: '任务已经安排过了', details: null }, 409),
		);

		await expect(scheduleTask('t-1', '2026-11-20')).rejects.toMatchObject({
			status: 409,
			code: 'conflict',
		});
	});

	it('移动安排：PATCH /api/plan/entries/{id}，只改日期', async () => {
		const fetchStub = installFetch(() =>
			jsonResponse(planEntryPayload({ plannedDate: '2026-11-21' })),
		);

		const entry = await movePlanEntry('pe-1', '2026-11-21');

		const call = fetchStub.calls[0];
		expect(call.method).toBe('PATCH');
		expect(call.url).toContain('/api/plan/entries/pe-1');
		expect(JSON.parse(call.body ?? '{}')).toEqual({
			plannedDate: '2026-11-21',
		});
		expect(entry.plannedDate).toBe('2026-11-21');
	});

	it('取消安排：DELETE /api/plan/entries/{id}，不需要响应体', async () => {
		const fetchStub = installFetch(() => new Response(null, { status: 204 }));

		await unschedulePlanEntry('pe-1');

		const call = fetchStub.calls[0];
		expect(call.method).toBe('DELETE');
		expect(call.url).toContain('/api/plan/entries/pe-1');
	});

	it('候选只含任务信息，不含安排 id 与日期', async () => {
		installFetch(() => jsonResponse(planViewPayload()));

		const [candidate] = (await listPlan({ from: '2026-11-16', to: '2026-11-22' })).unscheduledTasks;

		expect(candidate).not.toHaveProperty('id');
		expect(candidate).not.toHaveProperty('plannedDate');
		expect(candidate?.projectName).toBe('线性代数');
	});

	it('候选缺 plannedDate 是正常的；但缺 taskId 必须报错', async () => {
		const candidate = planCandidatePayload();
		delete (candidate as Record<string, unknown>).taskId;
		installFetch(() => jsonResponse(planViewPayload({ unscheduledTasks: [candidate] })));

		await expect(listPlan({ from: '2026-11-16', to: '2026-11-22' })).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});
});

/* ------------------------------- 导师会话 ------------------------------- */

describe('导师会话 API', () => {
	it('列出会话并解析项目快照与可用性', async () => {
		installFetch(() =>
			jsonResponse({
				items: [
					{
						id: 's-1',
						projectId: 'p-1',
						projectName: '线性代数',
						title: '特征值',
						projectAvailable: true,
						createdAt: '2026-11-20T00:00:00.000Z',
						updatedAt: '2026-11-20T01:00:00.000Z',
					},
				],
			}),
		);

		const sessions = await listMentorSessions({ projectId: 'p-1' });

		expect(sessions[0]).toMatchObject({
			id: 's-1',
			projectName: '线性代数',
			projectAvailable: true,
		});
	});

	it('消息分页原样解析状态与工具调用', async () => {
		installFetch(() =>
			jsonResponse({
				items: [
					{
						id: 'm-1',
						role: 'assistant',
						content: '答案',
						status: 'complete',
						errorCode: null,
						toolCalls: [
							{
								id: 'c-1',
								name: 'list_tasks',
								status: 'success',
								inputSummary: 'limit=5',
								resultSummary: '1 项',
								durationMs: 2,
							},
						],
						citations: [
							{
								resourceId: 'r-1',
								paragraphId: 'p2',
								quote: '第二页正文',
								sourceName: 'reading.pdf',
								page: 2,
							},
						],
						createdAt: '2026-11-20T00:00:00.000Z',
						completedAt: '2026-11-20T00:00:01.000Z',
					},
				],
				hasMore: false,
				running: false,
			}),
		);

		const page = await listMentorMessages('s-1');

		expect(page.items[0]?.toolCalls[0]?.name).toBe('list_tasks');
		expect(page.items[0]?.status).toBe('complete');
		expect(page.items[0]?.citations[0]?.page).toBe(2);
	});

	it('解析回答范围与检索覆盖，不把未知范围当成合法值', async () => {
		installFetch(() =>
			jsonResponse({
				items: [
					{
						id: 'm-1',
						role: 'user',
						content: '特征值？',
						status: 'complete',
						toolCalls: [],
						answerScope: 'selected',
						answerResourceIds: ['r-1'],
						createdAt: '2026-11-20T00:00:00.000Z',
					},
					{
						id: 'm-2',
						role: 'assistant',
						content: '见原文',
						status: 'complete',
						toolCalls: [],
						retrieval: {
							scope: 'selected',
							searchedResources: 1,
							searchedParagraphs: 12,
							unreadable: [{ resourceId: 'r-2', reason: 'no_file' }],
							unavailableSelected: ['r-3'],
							partial: false,
							reasons: [],
						},
						createdAt: '2026-11-20T00:00:01.000Z',
					},
				],
				hasMore: false,
				running: false,
			}),
		);

		const page = await listMentorMessages('s-1');
		expect(page.items[0]?.answerScope).toBe('selected');
		expect(page.items[0]?.answerResourceIds).toEqual(['r-1']);
		expect(page.items[1]?.retrieval?.unavailableSelected).toEqual(['r-3']);
		expect(page.items[1]?.retrieval?.searchedParagraphs).toBe(12);
	});

	it('解析 SSE 文本、工具与终态事件', async () => {
		const body =
			[
				'event: message_start',
				'data: {"sessionId":"s-1","userMessageId":"u-1","messageId":"m-1","createdAt":"2026-11-20T00:00:00.000Z"}',
				'',
				'event: tool_start',
				'data: {"messageId":"m-1","toolCallId":"c-1","name":"list_tasks","inputSummary":"limit=5"}',
				'',
				'event: text_delta',
				'data: {"messageId":"m-1","delta":"你好"}',
				'',
				'event: message_end',
				'data: {"messageId":"m-1","status":"complete","completedAt":"2026-11-20T00:00:01.000Z"}',
				'',
			].join('\n') + '\n\n';
		installFetch(
			() =>
				new Response(body, {
					status: 200,
					headers: { 'Content-Type': 'text/event-stream' },
				}),
		);

		const events = [];
		for await (const event of streamMentorMessage('s-1', 'hi')) {
			events.push(event);
		}
		expect(events.map((event) => event.type)).toEqual([
			'message_start',
			'tool_start',
			'text_delta',
			'message_end',
		]);
	});

	it('把回答范围放进流式请求体', async () => {
		const fetchStub = installFetch(
			() =>
				new Response(
					`event: message_end
data: {"messageId":"m-1","status":"complete"}

`,
					{
						status: 200,
						headers: { 'Content-Type': 'text/event-stream' },
					},
				),
		);

		for await (const _event of streamMentorMessage('s-1', 'hi', {
			answerScope: 'project',
		})) {
			void _event;
		}
		const body = JSON.parse(fetchStub.calls[0].body as string) as Record<string, unknown>;
		expect(body.answerScope).toBe('project');
	});

	it('把教学方式放进流式请求体，缺省为 auto', async () => {
		const fetchStub = installFetch(
			() =>
				new Response(
					`event: message_end
data: {"messageId":"m-1","status":"complete"}

`,
					{
						status: 200,
						headers: { 'Content-Type': 'text/event-stream' },
					},
				),
		);

		for await (const _event of streamMentorMessage('s-1', 'hi')) {
			void _event;
		}
		const body = JSON.parse(fetchStub.calls[0].body as string) as Record<string, unknown>;
		expect(body.teachingApproach).toBe('auto');

		const hintStub = installFetch(
			() =>
				new Response(
					`event: message_end
data: {"messageId":"m-1","status":"complete"}

`,
					{
						status: 200,
						headers: { 'Content-Type': 'text/event-stream' },
					},
				),
		);
		for await (const _event of streamMentorMessage('s-1', 'hi', {
			teachingApproach: 'hint',
		})) {
			void _event;
		}
		const hintBody = JSON.parse(hintStub.calls[0].body as string) as Record<string, unknown>;
		expect(hintBody.teachingApproach).toBe('hint');
	});

	it('message_start 报告教学方式；显式 null 与缺少键可区分', async () => {
		const streamOnce = async (payload: string) => {
			installFetch(
				() =>
					new Response(`event: message_start\ndata: ${payload}\n\n`, {
						status: 200,
						headers: { 'Content-Type': 'text/event-stream' },
					}),
			);
			const events = [];
			for await (const event of streamMentorMessage('s-1', 'hi')) {
				events.push(event);
			}
			return events[0];
		};

		const reported = await streamOnce(
			'{"sessionId":"s-1","userMessageId":"u-1","messageId":"m-1","createdAt":"2026-11-20T00:00:00.000Z","teachingApproach":"hint"}',
		);
		expect(reported).toMatchObject({
			type: 'message_start',
			teachingApproach: 'hint',
			teachingApproachReported: true,
		});

		const legacy = await streamOnce(
			'{"sessionId":"s-1","userMessageId":"u-1","messageId":"m-1","createdAt":"2026-11-20T00:00:00.000Z","teachingApproach":null}',
		);
		expect(legacy).toMatchObject({
			type: 'message_start',
			teachingApproach: null,
			teachingApproachReported: true,
		});

		const unsupported = await streamOnce(
			'{"sessionId":"s-1","userMessageId":"u-1","messageId":"m-1","createdAt":"2026-11-20T00:00:00.000Z"}',
		);
		expect(unsupported).toMatchObject({
			type: 'message_start',
			teachingApproach: null,
			teachingApproachReported: false,
		});
	});

	it('解析消息上的教学方式，未知值报错', async () => {
		installFetch(() =>
			jsonResponse({
				items: [
					{
						id: 'm-1',
						role: 'user',
						content: '先给提示',
						status: 'complete',
						toolCalls: [],
						teachingApproach: 'hint',
						createdAt: '2026-11-20T00:00:00.000Z',
					},
					{
						id: 'm-2',
						role: 'user',
						content: '旧消息',
						status: 'complete',
						toolCalls: [],
						teachingApproach: null,
						createdAt: '2026-11-20T00:00:01.000Z',
					},
				],
				hasMore: false,
				running: false,
			}),
		);

		const page = await listMentorMessages('s-1');
		expect(page.items[0]?.teachingApproach).toBe('hint');
		expect(page.items[1]?.teachingApproach).toBeUndefined();

		installFetch(() =>
			jsonResponse({
				items: [
					{
						id: 'm-3',
						role: 'user',
						content: '非法',
						status: 'complete',
						toolCalls: [],
						teachingApproach: 'socratic',
						createdAt: '2026-11-20T00:00:02.000Z',
					},
				],
				hasMore: false,
				running: false,
			}),
		);
		await expect(listMentorMessages('s-1')).rejects.toThrow(/teachingApproach/);
	});

	it('流式请求被拒绝时抛出统一错误', async () => {
		installFetch(() => jsonResponse({ code: 'mentor_run_conflict', message: '正在回答' }, 409));
		await expect(async () => {
			for await (const _event of streamMentorMessage('s-1', 'hi')) {
				void _event;
			}
		}).rejects.toMatchObject({ status: 409, code: 'mentor_run_conflict' });
	});

	it('凭据列表/创建/更新/激活/删除的请求形状正确', async () => {
		const credential = {
			id: 'c-1',
			name: 'main',
			provider: 'fake',
			model: 'm',
			parameters: {},
			isActive: true,
			formatVersion: 1,
			keyVersion: 1,
			updatedAt: '2026-11-24T00:00:00.000Z',
		};
		const fetchStub = installFetch((call) =>
			call.method === 'GET'
				? jsonResponse({ items: [credential], activeId: 'c-1' })
				: jsonResponse(credential),
		);

		const list = await listMentorCredentials();
		expect(list.items).toHaveLength(1);
		expect(list.activeId).toBe('c-1');
		await createMentorCredential({ type: 'fake', api_key: 'secret' }, 'm', 'main');
		await updateMentorCredential('c-1', { type: 'fake', api_key: 'rotated' }, 'm2', 'main');
		await activateMentorCredential('c-1');
		await deleteMentorCredential('c-1');

		const calls = fetchStub.calls;
		expect(calls[0]?.url).toBe('/api/mentor/credentials');
		expect(calls[1]?.method).toBe('POST');
		expect(JSON.parse(calls[1]?.body as string)).toMatchObject({
			model: 'm',
			name: 'main',
		});
		expect(calls[2]?.method).toBe('PATCH');
		expect(calls[2]?.url).toBe('/api/mentor/credentials/c-1');
		expect(calls[3]?.url).toBe('/api/mentor/credentials/c-1/activate');
		expect(calls[4]?.method).toBe('DELETE');
		expect(calls[4]?.url).toBe('/api/mentor/credentials/c-1');
	});

	it('Provider 列表归一化为 type/title/fields，并丢弃缺少凭据类型的条目', async () => {
		const fetchStub = installFetch(() =>
			jsonResponse({
				providers: [
					{
						type: 'anthropic_credential',
						title: 'Anthropic API',
						fields: [
							{
								name: 'api_key',
								title: 'Api Key',
								type: 'string',
								required: true,
								secret: true,
							},
							{
								name: 'base_url',
								title: 'Base Url',
								type: 'string',
								required: false,
								secret: false,
								default: null,
							},
							{ title: '字段缺少 name' },
						],
					},
					{ title: '缺少 type 的条目' },
				],
			}),
		);

		const providers = await listMentorProviders();

		expect(providers).toHaveLength(1);
		expect(providers[0]).toMatchObject({
			type: 'anthropic_credential',
			title: 'Anthropic API',
		});
		expect(providers[0]?.fields.map((field) => field.name)).toEqual(['api_key', 'base_url']);
		expect(providers[0]?.fields[0]).toMatchObject({
			required: true,
			secret: true,
		});
		expect(fetchStub.calls[0]?.url).toBe('/api/mentor/credentials/providers');
	});

	it('测试连接：POST /mentor/credentials/test，返回耗时且不回显密钥', async () => {
		const fetchStub = installFetch(() => jsonResponse({ ok: true, latencyMs: 12 }));

		const result = await testMentorCredential({ type: 'fake', api_key: 'sk-secret' }, 'm');

		expect(result).toEqual({ ok: true, latencyMs: 12 });
		const call = fetchStub.calls[0];
		expect(call?.method).toBe('POST');
		expect(call?.url).toBe('/api/mentor/credentials/test');
		const body = JSON.parse(call?.body as string) as Record<string, unknown>;
		expect(body).toMatchObject({ model: 'm', credential: { type: 'fake' } });
	});

	it('模型目录：GET /mentor/credentials/models，解析状态与上下文大小', async () => {
		const fetchStub = installFetch(() =>
			jsonResponse({
				models: [
					{
						name: 'm-active',
						label: 'Active Model',
						status: 'active',
						contextSize: 1000000,
						outputSize: 32000,
						inputTypes: ['text/plain'],
						outputTypes: ['text/plain'],
					},
					{ name: 'broken' },
				],
			}),
		);

		const models = await listMentorModels('deepseek_credential');

		expect(models).toHaveLength(1);
		expect(models[0]).toMatchObject({
			name: 'm-active',
			status: 'active',
			contextSize: 1000000,
			outputSize: 32000,
		});
		expect(fetchStub.calls[0]?.url).toContain(
			'/api/mentor/credentials/models?provider=deepseek_credential',
		);
	});
});

describe('导师出题草稿 API', () => {
	function draftPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
		return {
			id: 'd-1',
			sessionId: 's-1',
			projectId: 'p-1',
			status: 'pending',
			title: '特征值笔记 · 练习',
			resourceIds: ['r-1'],
			questions: [
				{
					prompt: '哪一句是原文？',
					options: ['缩放倍数就是特征值。', '没有出现。'],
					correctIndex: 0,
					explanation: '来自资料。',
					citations: [
						{
							resourceId: 'r-1',
							paragraphId: 'p1',
							quote: '缩放倍数就是特征值。',
							sourceName: 'eigen.md',
							available: true,
						},
					],
				},
				{
					prompt: '第二题？',
					options: ['A', 'B'],
					correctIndex: 1,
					explanation: '来自另一段。',
					citations: [],
				},
			],
			unreadable: [{ resourceId: 'r-9', reason: 'unsupported_format' }],
			unavailableResourceIds: [],
			assessmentId: null,
			createdAt: '2026-11-28T00:00:00.000Z',
			updatedAt: '2026-11-28T00:00:00.000Z',
			...overrides,
		};
	}

	it('生成草稿：POST 会话下的 exercise-drafts 并解析引用', async () => {
		const fetchStub = installFetch(() => jsonResponse(draftPayload()));
		const draft = await generateMentorExerciseDraft('s-1');

		expect(fetchStub.calls[0].url).toBe('/api/mentor/sessions/s-1/exercise-drafts');
		expect(fetchStub.calls[0].method).toBe('POST');
		expect(draft.questions).toHaveLength(2);
		expect(draft.questions[0]?.citations[0]?.available).toBe(true);
		expect(draft.unreadable[0]?.reason).toBe('unsupported_format');
	});

	it('读取与确认使用草稿路径；确认后带 assessmentId', async () => {
		const fetchStub = installFetch(() =>
			jsonResponse(draftPayload({ status: 'confirmed', assessmentId: 'a-1' })),
		);
		const draft = await confirmMentorExerciseDraft('d-1');
		expect(fetchStub.calls[0].url).toBe('/api/mentor/exercise-drafts/d-1/confirm');
		expect(draft.assessmentId).toBe('a-1');

		const readStub = installFetch(() => jsonResponse(draftPayload()));
		await getMentorExerciseDraft('d-1');
		expect(readStub.calls[0].url).toBe('/api/mentor/exercise-drafts/d-1');
		expect(readStub.calls[0].method).toBe('GET');
	});

	it('未知状态会被拒绝，而不是当成 pending', async () => {
		installFetch(() => jsonResponse(draftPayload({ status: 'unknown' })));
		await expect(generateMentorExerciseDraft('s-1')).rejects.toMatchObject({
			code: 'invalid_response',
		});
	});
});

describe('题库 API', () => {
	function bankPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
		return {
			id: 'qb-1',
			projectId: 'p-1',
			prompt: '哪一句是原文？',
			options: ['缩放倍数就是特征值。', '没有出现。'],
			kind: 'single-choice',
			origin: 'assessment',
			originalSelectedIndex: 1,
			originalAnsweredAt: '2026-11-20T00:00:00.000Z',
			knowledgeNodeIds: ['n-1'],
			revealed: true,
			correctIndex: 0,
			explanation: '来自资料。',
			source: {
				citations: [
					{
						resourceId: 'r-1',
						paragraphId: 'p0',
						quote: '缩放倍数就是特征值。',
						sourceName: 'eigen.md',
						available: true,
					},
				],
			},
			attempts: [
				{
					id: 'at-1',
					selectedIndex: 1,
					isCorrect: false,
					answeredAt: '2026-11-21T00:00:00.000Z',
				},
			],
			review: {
				id: 'ri-1',
				bankItemId: 'qb-1',
				projectId: 'p-1',
				title: '哪一句是原文？',
				plannedDate: '2026-11-25',
				attemptCount: 1,
				lastCorrect: false,
			},
			createdAt: '2026-11-20T00:00:00.000Z',
			updatedAt: '2026-11-20T00:00:00.000Z',
			...overrides,
		};
	}

	it('收藏错题：POST 请求体与条目解析', async () => {
		const fetchStub = installFetch(() => jsonResponse(bankPayload()));
		const item = await collectQuestion('a-1', 'q-2');

		expect(fetchStub.calls[0].url).toBe('/api/question-bank/items');
		const body = JSON.parse(fetchStub.calls[0].body as string) as Record<string, unknown>;
		expect(body).toEqual({ assessmentId: 'a-1', questionId: 'q-2' });
		expect(item.originalSelectedIndex).toBe(1);
		expect(item.attempts[0]?.isCorrect).toBe(false);
		expect(item.review?.plannedDate).toBe('2026-11-25');
	});

	it('列表、详情、复练与复习的路径正确', async () => {
		const listStub = installFetch(() => jsonResponse({ items: [bankPayload()] }));
		await listQuestionBankItems('p-1');
		expect(listStub.calls[0].url).toBe('/api/question-bank/items?projectId=p-1');

		const getStub = installFetch(() => jsonResponse(bankPayload()));
		await getQuestionBankItem('qb-1');
		expect(getStub.calls[0].url).toBe('/api/question-bank/items/qb-1');

		const attemptStub = installFetch(() =>
			jsonResponse({
				id: 'at-2',
				selectedIndex: 0,
				isCorrect: true,
				answeredAt: '2026-11-22T00:00:00.000Z',
			}),
		);
		await submitPracticeAttempt('qb-1', 0);
		expect(attemptStub.calls[0].url).toBe('/api/question-bank/items/qb-1/attempts');

		const reviewStub = installFetch(() =>
			jsonResponse({
				id: 'ri-1',
				bankItemId: 'qb-1',
				projectId: 'p-1',
				plannedDate: '2026-11-25',
				attemptCount: 0,
				createdAt: '2026-11-20T00:00:00.000Z',
				updatedAt: '2026-11-20T00:00:00.000Z',
			}),
		);
		await addReviewItem('qb-1', '2026-11-25');
		expect(reviewStub.calls[0].method).toBe('POST');
		expect(reviewStub.calls[0].url).toBe('/api/review-items');

		await rescheduleReviewItem('ri-1', '2026-11-28');
		expect(reviewStub.calls[1]?.method).toBe('PATCH');
		expect(reviewStub.calls[1]?.url).toBe('/api/review-items/ri-1');
	});

	it('导入题解析可选原始作答与知识点；按知识点筛选带上 nodeId', async () => {
		const listStub = installFetch(() =>
			jsonResponse({
				items: [
					bankPayload({
						origin: 'import',
						originalSelectedIndex: null,
						originalAnsweredAt: null,
						knowledgeNodeIds: ['n-1', 'n-2'],
					}),
				],
			}),
		);
		const items = await listQuestionBankItems('p-1', 'n-1');

		expect(listStub.calls[0].url).toBe('/api/question-bank/items?projectId=p-1&nodeId=n-1');
		expect(items[0]?.origin).toBe('import');
		expect(items[0]?.originalSelectedIndex).toBeUndefined();
		expect(items[0]?.knowledgeNodeIds).toEqual(['n-1', 'n-2']);
	});

	it('导入上传原始字节，不在前端改写无效 UTF-8', async () => {
		const bytes = new Uint8Array([0xff, 0xfe, 0x00, 0x41]);
		const file = new Blob([bytes], { type: 'text/csv' });
		let sent: unknown;
		vi.stubGlobal(
			'fetch',
			vi.fn(async (_input: unknown, init?: RequestInit) => {
				sent = init?.body;
				return jsonResponse({
					total: 0,
					importable: 0,
					duplicate: 0,
					invalid: 0,
					rows: [],
				});
			}),
		);

		await previewQuestionBankImport('p-1', file);

		expect(sent).toBe(file);
		expect(Array.from(new Uint8Array(await (sent as Blob).arrayBuffer()))).toEqual([
			0xff, 0xfe, 0x00, 0x41,
		]);
	});

	it('CSV 预览与确认发送文本请求，节点关联发送 PUT', async () => {
		const previewStub = installFetch(() =>
			jsonResponse({
				total: 2,
				importable: 1,
				duplicate: 1,
				invalid: 0,
				rows: [
					{
						line: 2,
						status: 'importable',
						prompt: '导入题',
						options: ['甲', '乙'],
						correctIndex: 0,
					},
					{
						line: 3,
						status: 'duplicate',
						prompt: '导入题',
						options: ['甲', '乙'],
						correctIndex: 0,
						reason: 'duplicate',
					},
				],
			}),
		);
		const csvFile = new Blob(['prompt,options\n'], { type: 'text/csv' });
		const preview = await previewQuestionBankImport('p-1', csvFile);
		expect(previewStub.calls[0].method).toBe('POST');
		expect(previewStub.calls[0].url).toBe('/api/question-bank/imports/preview?projectId=p-1');
		expect(headerOf(previewStub.calls[0], 'content-type')).toBe('text/csv');
		expect(preview.importable).toBe(1);

		const confirmStub = installFetch(() =>
			jsonResponse({
				total: 2,
				imported: 1,
				duplicate: 1,
				invalid: 0,
				rows: [
					{
						line: 2,
						status: 'imported',
						prompt: '导入题',
						options: ['甲', '乙'],
						correctIndex: 0,
					},
				],
			}),
		);
		const result = await confirmQuestionBankImport('p-1', csvFile);
		expect(confirmStub.calls[0].url).toBe('/api/question-bank/imports?projectId=p-1');
		expect(result.imported).toBe(1);

		const nodeStub = installFetch(() => jsonResponse(bankPayload({ knowledgeNodeIds: ['n-2'] })));
		const item = await setQuestionBankItemNodes('qb-1', ['n-2']);
		expect(nodeStub.calls[0].method).toBe('PUT');
		expect(nodeStub.calls[0].url).toBe('/api/question-bank/items/qb-1/nodes');
		expect(JSON.parse(nodeStub.calls[0].body as string)).toEqual({
			knowledgeNodeIds: ['n-2'],
		});
		expect(item.knowledgeNodeIds).toEqual(['n-2']);
	});

	it('计划响应把复习入口解析为独立列表', async () => {
		installFetch(() =>
			jsonResponse({
				entries: [],
				summary: {
					asOf: '2026-11-20',
					duePlanned: 0,
					dueCompleted: 0,
					duePlannedMinutes: 0,
					dueCompletedMinutes: 0,
					overdue: 0,
					futurePlanned: 0,
					completionRate: null,
				},
				unscheduledTasks: [],
				reviewEntries: [
					{
						id: 'ri-1',
						bankItemId: 'qb-1',
						projectId: 'p-1',
						title: '哪一句是原文？',
						plannedDate: '2026-11-20',
						attemptCount: 1,
						lastCorrect: false,
					},
				],
			}),
		);
		const plan = await listPlan({ from: '2026-11-20', to: '2026-11-20' });
		expect(plan.reviewEntries[0]?.bankItemId).toBe('qb-1');
		expect(plan.reviewEntries[0]?.attemptCount).toBe(1);
	});
});
