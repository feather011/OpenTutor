import { request as playwrightRequest } from '@playwright/test';

/**
 * 端到端测试的数据清理。
 *
 * 测试会真实创建项目、资源与任务。用例结束时不清理，本地开发库会随运行次数累积
 * `E2E ...` 数据。既然三者都已有 `DELETE` 接口，测试应当回收自己创建的记录。
 *
 * 清理必须**用创建者的身份**发请求：用例可能中途切换过账号（例如验证跨账号不可见），
 * 此时 `page.request` 的会话已经不是原账号。因此这里新建一个独立的请求上下文，
 * 用它登录后删除，避免依赖页面当前的登录态。
 *
 * 删除顺序是**评估 → 知识点 → 章节 → 计划安排 → 任务 → 资源 → 项目 → 活动**：子记录挂在父记录下
 * （删除项目会级联删除知识结构、任务与资源关联），先删子记录可以让每一步的
 * 删除结果都是确定的，而不是依赖级联行为。
 *
 * 删除失败（404 / 网络错误）一律忽略：清理是收尾动作，不能让它把一条已经通过的用例
 * 变成失败。找不到的东西本来就不需要清理。
 */
const BASE_URL = process.env.OT_E2E_BASE_URL ?? 'http://127.0.0.1:5180';

export interface TestAccount {
	username: string;
	password: string;
}

/** 需要回收的记录 id；省略的类别视为没有。 */
export interface TestDataIds {
	projectIds?: readonly string[];
	resourceIds?: readonly string[];
	taskIds?: readonly string[];
	chapterIds?: readonly string[];
	knowledgeNodeIds?: readonly string[];
	assessmentIds?: readonly string[];
	/** 学习计划的安排；任务删除会一并清理，但显式回收让失败路径也不留残留。 */
	planEntryIds?: readonly string[];
	/** Mentor sessions survive project deletion, so they need explicit cleanup. */
	mentorSessionIds?: readonly string[];
	/** Credentials created by this test; never delete other accounts' rows. */
	mentorCredentialIds?: readonly string[];
}

export async function cleanupTestData(
	account: TestAccount,
	ids: TestDataIds = {},
): Promise<void> {
	const assessmentIds = ids.assessmentIds ?? [];
	const planEntryIds = ids.planEntryIds ?? [];
	const mentorSessionIds = ids.mentorSessionIds ?? [];
	const mentorCredentialIds = ids.mentorCredentialIds ?? [];
	const knowledgeNodeIds = ids.knowledgeNodeIds ?? [];
	const chapterIds = ids.chapterIds ?? [];
	const taskIds = ids.taskIds ?? [];
	const resourceIds = ids.resourceIds ?? [];
	const projectIds = ids.projectIds ?? [];
	if (
		assessmentIds.length === 0 &&
		planEntryIds.length === 0 &&
		mentorSessionIds.length === 0 &&
		mentorCredentialIds.length === 0 &&
		knowledgeNodeIds.length === 0 &&
		chapterIds.length === 0 &&
		taskIds.length === 0 &&
		resourceIds.length === 0 &&
		projectIds.length === 0
	) {
		return;
	}

	const context = await playwrightRequest.newContext({ baseURL: BASE_URL });
	try {
		const login = await context.post('/api/auth/login', { data: account });
		if (!login.ok()) {
			return;
		}
		// 先删评估（它引用知识点），再删知识点、章节，然后是任务、资源、项目。
		for (const assessmentId of assessmentIds) {
			await context.delete(`/api/assessments/${encodeURIComponent(assessmentId)}`);
		}
		for (const nodeId of knowledgeNodeIds) {
			await context.delete(`/api/knowledge/nodes/${encodeURIComponent(nodeId)}`);
		}
		for (const chapterId of chapterIds) {
			await context.delete(`/api/knowledge/chapters/${encodeURIComponent(chapterId)}`);
		}
		// 先回收安排，再删任务：即使某条安排指向的任务不在清理清单里，也不会留下。
		for (const entryId of planEntryIds) {
			await context.delete(`/api/plan/entries/${encodeURIComponent(entryId)}`);
		}
		for (const sessionId of mentorSessionIds) {
			await context.delete(`/api/mentor/sessions/${encodeURIComponent(sessionId)}`);
		}
		for (const credentialId of mentorCredentialIds) {
			await context.delete(`/api/mentor/credentials/${encodeURIComponent(credentialId)}`);
		}
		for (const taskId of taskIds) {
			await context.delete(`/api/tasks/${encodeURIComponent(taskId)}`);
		}
		for (const resourceId of resourceIds) {
			await context.delete(`/api/resources/${encodeURIComponent(resourceId)}`);
		}
		for (const projectId of projectIds) {
			await context.delete(`/api/projects/${encodeURIComponent(projectId)}`);
		}

		/*
		 * 活动**不会**随业务对象删除（这是产品语义），因此最后单独回收。
		 *
		 * 清理本身也会产生"删除了……"的活动，所以必须放在所有业务删除**之后**；
		 * 没有项目上下文的资源活动按标题里的 `E2E ` 标记匹配。多轮循环是因为
		 * 列表一次最多返回 100 条。
		 */
		const owned = new Set(projectIds);
		for (let round = 0; round < 5; round += 1) {
			const listed = await context.get('/api/activities', { params: { limit: 100 } });
			if (!listed.ok()) {
				break;
			}
			const activities = (await listed.json()) as Array<{
				id: string;
				projectId: string | null;
				projectName: string;
				title: string;
			}>;
			const targets = activities.filter(
				(activity) =>
					(activity.projectId !== null && owned.has(activity.projectId)) ||
					activity.title.includes('E2E ') ||
					activity.projectName.includes('E2E '),
			);
			if (targets.length === 0) {
				break;
			}
			for (const activity of targets) {
				await context.delete(`/api/activities/${encodeURIComponent(activity.id)}`);
			}
		}
	} catch {
		// 清理失败不影响测试结论。
	} finally {
		await context.dispose();
	}
}
