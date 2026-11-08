/**
 * 演示数据集（样本数据的唯一存放处）。
 *
 * 重要约定：
 *
 * 1. 这里的一切都是 **模拟数据**，不是测量结果。所有进度、掌握度、学习时长
 *    的 `basis` 都是 `'mock'`，界面必须把它们标成演示数据。
 * 2. 资源只写有据可查的来源位置（章节 / 页码），没有就留空——绝不编造页码。
 * 3. 模型生成的摘要（`modelSummary`）与原文摘录（`sourceExcerpt`）分字段保存，
 *    界面必须区别展示。
 *
 * 页面与产品组件不得直接 import 本文件；数据只能经由 `@/api/domain/learning`
 * 读取。
 */

import type {
	ActivityEvent,
	Assessment,
	Experiment,
	KnowledgeChapter,
	KnowledgeNode,
	LearnerProfile,
	LearningProject,
	LearningTask,
	MentorSession,
	Resource,
	StudyPlanDay,
} from '@/domain/learning';

/** 演示数据的统一标记：所有派生数值都带这个来源说明。 */
const DEMO = '演示数据' as const;

/* -------------------------------------------------------------------------- */
/* 学习项目                                                                    */
/* -------------------------------------------------------------------------- */

export const mockProjects: LearningProject[] = [
	{
		id: 'p-linear-algebra',
		name: '线性代数与建模实践',
		goal: '把线性代数工具真正用进建模流程，而不是只会算题。',
		description:
			'覆盖向量、矩阵、特征值与分解，并把它们接到实际建模任务上。要求每个知识点都能追溯到具体资源与一次评估。',
		subject: '数学',
		status: 'active',
		createdAt: '2026-09-14T08:30:00.000Z',
		updatedAt: '2026-11-07T16:20:00.000Z',
		progress: {
			percent: 62,
			basis: 'mock',
			updatedAt: '2026-11-07T16:20:00.000Z',
			evidenceCount: 4,
			summary: `${DEMO}：由 3 次评估记录与 4 项已完成任务折算得出，非真实测量值。`,
		},
		resourceIds: ['r-linalg-book', 'r-linalg-notes', 'r-svd-article'],
		knowledgeNodeIds: ['n-vector', 'n-matrix', 'n-eigen', 'n-apply'],
		taskIds: ['t-01', 't-02', 't-03', 't-04', 't-05'],
		assessmentIds: ['a-01', 'a-02'],
		mentorSessionIds: ['s-01', 's-02'],
	},
	{
		id: 'p-ml-basics',
		name: '机器学习模型基础',
		goal: '从回归到评估，建立一条能自己复现的模型工作流。',
		description:
			'以线性回归为起点，逐步走到泛化、误差分析与模型评估。每一步都要求写出可运行的最小实现，并保留评估记录。',
		subject: '机器学习',
		status: 'active',
		createdAt: '2026-10-02T09:00:00.000Z',
		updatedAt: '2026-11-08T02:10:00.000Z',
		progress: {
			percent: 45,
			basis: 'mock',
			updatedAt: '2026-11-08T02:10:00.000Z',
			evidenceCount: 3,
			summary: `${DEMO}：由 2 次评估记录与 3 项已完成任务折算得出，非真实测量值。`,
		},
		resourceIds: ['r-ml-course', 'r-ml-book', 'r-overfit-blog'],
		knowledgeNodeIds: ['n-regression', 'n-gradient', 'n-generalization', 'n-eval'],
		taskIds: ['t-06', 't-07', 't-08', 't-09'],
		assessmentIds: ['a-03', 'a-04'],
		mentorSessionIds: ['s-03', 's-04'],
	},
	{
		id: 'p-tsdb',
		name: '时序数据库实践',
		goal: '把 Prometheus 与 ClickHouse 的时序读写跑通，形成可复用的排障手册。',
		description:
			'围绕指标写入、聚合、降采样与告警展开。要求每一步都留下可复现的命令与观测结果。',
		subject: '基础设施',
		status: 'active',
		createdAt: '2026-10-20T02:00:00.000Z',
		updatedAt: '2026-11-06T11:45:00.000Z',
		progress: {
			percent: 28,
			basis: 'mock',
			updatedAt: '2026-11-06T11:45:00.000Z',
			evidenceCount: 2,
			summary: `${DEMO}：由 1 次评估记录与 2 项已完成任务折算得出，非真实测量值。`,
		},
		resourceIds: ['r-prom-doc', 'r-clickhouse-doc', 'r-lab-notes'],
		knowledgeNodeIds: ['n-timeseries', 'n-agg', 'n-window', 'n-alert'],
		taskIds: ['t-10', 't-11', 't-12'],
		assessmentIds: ['a-05'],
		mentorSessionIds: ['s-05'],
	},
	{
		id: 'p-academic-writing',
		name: '英语学术写作',
		goal: '把论文段落写清楚，让母语读者不用猜。',
		description: '聚焦学术句式、段落组织与引用规范，以改写练习为主。',
		subject: '语言',
		status: 'paused',
		createdAt: '2026-08-05T06:00:00.000Z',
		updatedAt: '2026-10-18T14:00:00.000Z',
		progress: {
			percent: 34,
			basis: 'mock',
			updatedAt: '2026-10-18T14:00:00.000Z',
			evidenceCount: 2,
			summary: `${DEMO}：项目处于暂停状态，进度停留在最后一次活动之前。`,
		},
		resourceIds: ['r-writing-handbook', 'r-ielts-notes'],
		knowledgeNodeIds: [],
		taskIds: ['t-13'],
		assessmentIds: ['a-06'],
		mentorSessionIds: ['s-06'],
	},
	{
		id: 'p-k8s-ops',
		name: 'Kubernetes 运维排障',
		goal: '独立处理集群常见故障，并沉淀成排障清单。',
		description: '围绕调度、存储与网络三类故障建立可复用的排查路径。',
		subject: '基础设施',
		status: 'completed',
		createdAt: '2026-05-11T03:00:00.000Z',
		updatedAt: '2026-08-30T12:30:00.000Z',
		progress: {
			percent: 100,
			basis: 'mock',
			updatedAt: '2026-08-30T12:30:00.000Z',
			evidenceCount: 5,
			summary: `${DEMO}：项目目标已完成，进度按任务全部完成计算。`,
		},
		resourceIds: ['r-k8s-troubleshooting'],
		knowledgeNodeIds: [],
		taskIds: ['t-14'],
		assessmentIds: [],
		mentorSessionIds: [],
	},
];

/* -------------------------------------------------------------------------- */
/* 学习资源                                                                    */
/* -------------------------------------------------------------------------- */

export const mockResources: Resource[] = [
	{
		id: 'r-linalg-book',
		title: '《线性代数及其应用》',
		type: 'document',
		category: '教材',
		sourceName: 'Linear Algebra and Its Applications, 5th ed.',
		updatedAt: '2026-09-14T08:00:00.000Z',
		projectIds: ['p-linear-algebra'],
		sourceLocation: { chapter: '第 2 章　矩阵与线性变换' },
		modelSummary: '本书以线性变换为主线组织章节，适合已经会解方程、想建立几何直觉的读者。',
		sourceExcerpt:
			'矩阵不仅是数字的表格，它描述的是把一个向量送到另一个向量的线性变换。',
		summaryBasis: 'mock',
		keywords: ['矩阵', '线性变换', '特征值'],
	},
	{
		id: 'r-linalg-notes',
		title: '特征值与奇异值分解 · 读书笔记',
		type: 'note',
		category: '笔记',
		sourceName: '个人笔记',
		updatedAt: '2026-10-01T09:20:00.000Z',
		projectIds: ['p-linear-algebra'],
		modelSummary: '笔记整理了特征值、SVD 与PCA 三者的关系，适合作为复习索引。',
		sourceExcerpt: 'PCA 只是 SVD 在中心化数据上的一个特例。',
		summaryBasis: 'mock',
		keywords: ['SVD', 'PCA', '笔记'],
	},
	{
		id: 'r-svd-article',
		title: 'An Introduction to the SVD and Its Applications',
		type: 'paper',
		category: '论文',
		sourceName: 'Numerical Linear Algebra 课程资料',
		sourceUrl: 'https://example.edu/notes/svd-intro',
		updatedAt: '2026-10-12T13:05:00.000Z',
		projectIds: ['p-linear-algebra'],
		sourceLocation: { chapter: '第 4 节　截断与近似', page: 18 },
		modelSummary: '综述 SVD 的数值计算与在降维、推荐、信号处理中的典型用法。',
		sourceExcerpt:
			'截断奇异值相当于在谱范数意义下构造最佳低秩近似。',
		summaryBasis: 'mock',
		keywords: ['SVD', '低秩近似', '降维'],
	},
	{
		id: 'r-ml-course',
		title: '机器学习导论 · 课程讲义',
		type: 'document',
		category: '课程',
		sourceName: '课程内部讲义',
		updatedAt: '2026-10-02T08:00:00.000Z',
		projectIds: ['p-ml-basics'],
		sourceLocation: { chapter: '第 5 讲　回归与正则化' },
		modelSummary: '讲义以最小实现为主线讲回归，强调先写出公式再写代码。',
		sourceExcerpt: '先写清楚假设，再写梯度下降的循环。',
		summaryBasis: 'mock',
		keywords: ['回归', '正则化', '梯度下降'],
	},
	{
		id: 'r-ml-book',
		title: '《机器学习》在线章节',
		type: 'web',
		category: '在线章节',
		sourceName: '课程配套站点',
		sourceUrl: 'https://example.edu/ml/chapters/linear-regression',
		updatedAt: '2026-10-20T07:40:00.000Z',
		projectIds: ['p-ml-basics'],
		modelSummary: '配套站点提供回归章节的交互式演示与习题。',
		summaryBasis: 'mock',
		keywords: ['线性回归', '损失函数', '习题'],
	},
	{
		id: 'r-overfit-blog',
		title: '为什么你的模型在验证集上更好看',
		type: 'web',
		category: '博客',
		sourceName: '技术博客',
		sourceUrl: 'https://example.dev/blog/validation-leakage',
		updatedAt: '2026-11-03T10:15:00.000Z',
		projectIds: ['p-ml-basics'],
		modelSummary: '文章讨论验证集泄漏的几种常见来源及其排查方式。',
		sourceExcerpt: '重复采样再切分，几乎必然让验证集信息回流到训练集。',
		summaryBasis: 'mock',
		keywords: ['过拟合', '验证集', '数据泄漏'],
	},
	{
		id: 'r-prom-doc',
		title: 'Prometheus 查询与抓取机制',
		type: 'web',
		category: '官方文档',
		sourceName: 'Prometheus Documentation',
		sourceUrl: 'https://example.dev/prom/docs/querying',
		updatedAt: '2026-10-21T05:30:00.000Z',
		projectIds: ['p-tsdb'],
		sourceLocation: { chapter: 'Querying' },
		modelSummary: '解释 PromQL 的向量匹配语义与抓取周期对查询结果的影响。',
		sourceExcerpt: '抓取间隔决定了指标的时间分辨率，也决定了聚合函数的语义边界。',
		summaryBasis: 'mock',
		keywords: ['Prometheus', 'PromQL', '抓取'],
	},
	{
		id: 'r-clickhouse-doc',
		title: 'ClickHouse 时序表引擎与聚合函数',
		type: 'web',
		category: '官方文档',
		sourceName: 'ClickHouse Documentation',
		sourceUrl: 'https://example.dev/clickhouse/engines/timeseries',
		updatedAt: '2026-10-25T06:10:00.000Z',
		projectIds: ['p-tsdb'],
		modelSummary: '对比 AggregatingMergeTree 与时序表引擎在降采样场景下的取舍。',
		summaryBasis: 'mock',
		keywords: ['ClickHouse', '聚合', '降采样'],
	},
	{
		id: 'r-writing-handbook',
		title: '《学术英语写作手册》第 4—6 章',
		type: 'document',
		category: '教材',
		sourceName: 'Academic Writing Handbook',
		updatedAt: '2026-08-05T05:50:00.000Z',
		projectIds: ['p-academic-writing'],
		sourceLocation: { chapter: '第 5 章　段落与衔接', page: 96 },
		modelSummary: '手册第 5—6 章讲段落主题句与句间衔接，可直接用于改写练习。',
		sourceExcerpt: '一个段落应当只有一个中心意思，并且这个意思应当出现在第一句。',
		summaryBasis: 'mock',
		keywords: ['段落', '衔接', '主题句'],
	},
	{
		id: 'r-ielts-notes',
		title: '雅思写作 Task 2 结构笔记',
		type: 'note',
		category: '笔记',
		sourceName: '个人笔记',
		updatedAt: '2026-09-02T12:00:00.000Z',
		projectIds: ['p-academic-writing'],
		modelSummary: '整理了 Task 2 的四段式骨架与常用论证结构。',
		summaryBasis: 'mock',
		keywords: ['雅思', '结构', '论证'],
	},
	{
		id: 'r-k8s-troubleshooting',
		title: 'Kubernetes 排障清单',
		type: 'document',
		category: '手册',
		sourceName: '内部运维手册',
		updatedAt: '2026-08-30T12:00:00.000Z',
		projectIds: ['p-k8s-ops'],
		modelSummary: '按现象分类的排障清单，每条都附带可直接执行的命令。',
		summaryBasis: 'mock',
		keywords: ['Kubernetes', '排障', '清单'],
	},
	{
		id: 'r-lab-notes',
		title: '滑动窗口特征实验笔记',
		type: 'note',
		category: '笔记',
		sourceName: '个人笔记',
		updatedAt: '2026-11-06T11:20:00.000Z',
		projectIds: ['p-tsdb'],
		modelSummary: '记录了不同窗口长度对异常检测召回率的影响。',
		sourceExcerpt: '窗口从 12 拉到 48 之后，召回率上升但误报也翻倍。',
		summaryBasis: 'mock',
		keywords: ['滑动窗口', '特征', '异常检测'],
	},
];

/* -------------------------------------------------------------------------- */
/* 知识结构                                                                    */
/* -------------------------------------------------------------------------- */

export const mockChapters: KnowledgeChapter[] = [
	{
		id: 'ch-linear-algebra',
		title: '线性代数与矩阵运算',
		description: '把向量空间、矩阵运算与分解串成一条主线。',
		order: 1,
		nodeIds: ['n-vector', 'n-matrix', 'n-eigen', 'n-apply'],
	},
	{
		id: 'ch-ml',
		title: '机器学习模型基础',
		description: '从回归出发，走过优化、泛化与评估。',
		order: 2,
		nodeIds: ['n-regression', 'n-gradient', 'n-generalization', 'n-eval'],
	},
	{
		id: 'ch-tsdb',
		title: '时序数据处理',
		description: '时间序列的表示、聚合、特征与告警。',
		order: 3,
		nodeIds: ['n-timeseries', 'n-agg', 'n-window', 'n-alert'],
	},
];

export const mockKnowledgeNodes: KnowledgeNode[] = [
	{
		id: 'n-vector',
		chapterId: 'ch-linear-algebra',
		title: '向量与线性组合',
		objective: '能用向量描述量，用线性组合描述解空间。',
		prerequisiteIds: [],
		resourceIds: ['r-linalg-book'],
		mastery: {
			level: 'familiar',
			percent: 70,
			basis: 'mock',
			evidence: [
				{
					basis: 'mock',
					source: '演示评估记录 a-01',
					note: '线性组合部分正确，基的定义仍需复习。',
				},
			],
		},
	},
	{
		id: 'n-matrix',
		chapterId: 'ch-linear-algebra',
		title: '矩阵运算与分解',
		objective: '熟练进行矩阵乘法、求逆与 LU 分解，并解释其数值稳定性。',
		prerequisiteIds: ['n-vector'],
		resourceIds: ['r-linalg-book', 'r-linalg-notes'],
		mastery: {
			level: 'learning',
			percent: 45,
			basis: 'mock',
			evidence: [
				{
					basis: 'mock',
					source: '演示评估记录 a-01',
					note: '乘法与求逆正确，分解部分尚未覆盖。',
				},
			],
		},
	},
	{
		id: 'n-eigen',
		chapterId: 'ch-linear-algebra',
		title: '特征值与特征向量',
		objective: '理解特征分解的直观含义，并能用于简化动态系统分析。',
		prerequisiteIds: ['n-matrix'],
		resourceIds: ['r-linalg-notes', 'r-svd-article'],
		mastery: {
			level: 'learning',
			percent: 35,
			basis: 'mock',
			evidence: [
				{
					basis: 'mock',
					source: '演示任务 t-03',
					note: '完成了谱分解的计算练习，缺少解释性作答。',
				},
			],
		},
	},
	{
		id: 'n-apply',
		chapterId: 'ch-linear-algebra',
		title: '线性代数在建模中的应用',
		objective: '能把一个实际问题写成矩阵形式，并选择合适的分解求解。',
		prerequisiteIds: ['n-eigen'],
		resourceIds: ['r-svd-article'],
		mastery: {
			level: 'not-started',
			percent: 10,
			basis: 'mock',
			evidence: [
				{
					basis: 'mock',
					source: '演示任务 t-05',
					note: '任务尚未开始，暂无证据。',
				},
			],
		},
	},
	{
		id: 'n-regression',
		chapterId: 'ch-ml',
		title: '线性回归与损失函数',
		objective: '能独立写出最小二乘解与梯度下降解，并比较两者。',
		prerequisiteIds: [],
		resourceIds: ['r-ml-course', 'r-ml-book'],
		mastery: {
			level: 'familiar',
			percent: 65,
			basis: 'mock',
			evidence: [
				{
					basis: 'mock',
					source: '演示评估记录 a-03',
					note: '闭式解正确，梯度下降版本收敛慢。',
				},
			],
		},
	},
	{
		id: 'n-gradient',
		chapterId: 'ch-ml',
		title: '梯度下降与优化',
		objective: '理解学习率、动量与正则化对收敛的影响。',
		prerequisiteIds: ['n-regression'],
		resourceIds: ['r-ml-course'],
		mastery: {
			level: 'learning',
			percent: 40,
			basis: 'mock',
			evidence: [
				{
					basis: 'mock',
					source: '演示评估记录 a-03',
					note: '能复现标准梯度下降，动量尚未实践。',
				},
			],
		},
	},
	{
		id: 'n-generalization',
		chapterId: 'ch-ml',
		title: '泛化与过拟合',
		objective: '能识别数据泄漏，并设计可信赖的划分方式。',
		prerequisiteIds: ['n-regression'],
		resourceIds: ['r-overfit-blog'],
		mastery: {
			level: 'not-started',
			percent: 15,
			basis: 'mock',
			evidence: [
				{
					basis: 'mock',
					source: '演示任务 t-09',
					note: '仅完成阅读，未动手复现泄漏案例。',
				},
			],
		},
	},
	{
		id: 'n-eval',
		chapterId: 'ch-ml',
		title: '模型评估与指标',
		objective: '能为不平衡问题选择合适的评估指标，并解释指标含义。',
		prerequisiteIds: ['n-generalization'],
		resourceIds: ['r-ml-book', 'r-overfit-blog'],
		mastery: {
			level: 'not-started',
			percent: 8,
			basis: 'mock',
			evidence: [
				{
					basis: 'mock',
					source: '演示任务 t-09',
					note: '任务尚未开始。',
				},
			],
		},
	},
	{
		id: 'n-timeseries',
		chapterId: 'ch-tsdb',
		title: '时间序列的表示',
		objective: '能区分时间戳、事件时间与摄取时间，并解释乱序影响。',
		prerequisiteIds: [],
		resourceIds: ['r-prom-doc'],
		mastery: {
			level: 'familiar',
			percent: 55,
			basis: 'mock',
			evidence: [
				{
					basis: 'mock',
					source: '演示评估记录 a-05',
					note: '时间语义区分正确，乱序场景需要再练。',
				},
			],
		},
	},
	{
		id: 'n-agg',
		chapterId: 'ch-tsdb',
		title: '聚合与降采样',
		objective: '能为不同查询粒度选择合适的预聚合策略。',
		prerequisiteIds: ['n-timeseries'],
		resourceIds: ['r-clickhouse-doc', 'r-prom-doc'],
		mastery: {
			level: 'learning',
			percent: 30,
			basis: 'mock',
			evidence: [
				{
					basis: 'mock',
					source: '演示任务 t-11',
					note: '理解 rollup 的用途，但尚未做容量对比。',
				},
			],
		},
	},
	{
		id: 'n-window',
		chapterId: 'ch-tsdb',
		title: '滑动窗口与特征工程',
		objective: '能为周期性指标设计窗口特征，并评估窗口长度的影响。',
		prerequisiteIds: ['n-timeseries', 'n-agg'],
		resourceIds: ['r-lab-notes'],
		mastery: {
			level: 'not-started',
			percent: 12,
			basis: 'mock',
			evidence: [
				{
					basis: 'mock',
					source: '演示任务 t-12',
					note: '实验笔记已记录，尚未沉淀为方法。',
				},
			],
		},
	},
	{
		id: 'n-alert',
		chapterId: 'ch-tsdb',
		title: '异常检测与告警',
		objective: '能设计带抑制窗口的告警规则，并解释误报来源。',
		prerequisiteIds: ['n-window'],
		resourceIds: ['r-lab-notes', 'r-prom-doc'],
		mastery: {
			level: 'not-started',
			percent: 5,
			basis: 'mock',
			evidence: [
				{
					basis: 'mock',
					source: '演示任务 t-12',
					note: '任务尚未开始。',
				},
			],
		},
	},
];

/* -------------------------------------------------------------------------- */
/* 学习任务                                                                    */
/* -------------------------------------------------------------------------- */

export const mockTasks: LearningTask[] = [
	{
		id: 't-01',
		projectId: 'p-linear-algebra',
		title: '复述线性变换与矩阵的对应关系',
		detail: '不看书写出「矩阵 = 线性变换」的等价描述，并举两个二维例子。',
		status: 'done',
		priority: 'normal',
		dueDate: '2026-10-20',
		estimatedMinutes: 30,
		createdAt: '2026-10-12T09:00:00.000Z',
		completedAt: '2026-10-19T14:00:00.000Z',
		knowledgeNodeIds: ['n-vector'],
	},
	{
		id: 't-02',
		projectId: 'p-linear-algebra',
		title: '完成第 2 章习题 2.1–2.8',
		detail: '重点核对求逆过程，理解为什么行交换会影响数值稳定性。',
		status: 'done',
		priority: 'high',
		dueDate: '2026-10-27',
		estimatedMinutes: 90,
		createdAt: '2026-10-20T09:00:00.000Z',
		completedAt: '2026-10-26T13:30:00.000Z',
		knowledgeNodeIds: ['n-matrix'],
	},
	{
		id: 't-03',
		projectId: 'p-linear-algebra',
		title: '手算一个 3×3 矩阵的特征值',
		detail: '先算特征多项式，再用数值工具验证，解释两者差异。',
		status: 'in-progress',
		priority: 'high',
		dueDate: '2026-11-09',
		estimatedMinutes: 60,
		createdAt: '2026-11-01T09:00:00.000Z',
		knowledgeNodeIds: ['n-eigen'],
	},
	{
		id: 't-04',
		projectId: 'p-linear-algebra',
		title: '把 SVD 推导整理成一页笔记',
		detail: '包含奇异值非负的证明思路与截断误差界。',
		status: 'todo',
		priority: 'normal',
		dueDate: '2026-11-12',
		estimatedMinutes: 45,
		createdAt: '2026-11-03T09:00:00.000Z',
		knowledgeNodeIds: ['n-eigen'],
	},
	{
		id: 't-05',
		projectId: 'p-linear-algebra',
		title: '用 PCA 分析一个二维数据集',
		detail: '中心化、分解、投影三步写清楚，并解释主成分的含义。',
		status: 'todo',
		priority: 'normal',
		dueDate: '2026-11-15',
		estimatedMinutes: 75,
		createdAt: '2026-11-05T09:00:00.000Z',
		knowledgeNodeIds: ['n-apply'],
	},
	{
		id: 't-06',
		projectId: 'p-ml-basics',
		title: '写出最小二乘的闭式解并推导',
		detail: '从正规方程推到矩阵形式，标注每一步的假设。',
		status: 'done',
		priority: 'high',
		dueDate: '2026-10-28',
		estimatedMinutes: 60,
		createdAt: '2026-10-20T09:00:00.000Z',
		completedAt: '2026-10-27T15:20:00.000Z',
		knowledgeNodeIds: ['n-regression'],
	},
	{
		id: 't-07',
		projectId: 'p-ml-basics',
		title: '实现标准梯度下降并画收敛曲线',
		detail: '与闭式解对比同一数据集上的误差，记录学习率选择依据。',
		status: 'done',
		priority: 'normal',
		dueDate: '2026-11-02',
		estimatedMinutes: 90,
		createdAt: '2026-10-29T09:00:00.000Z',
		completedAt: '2026-11-01T18:00:00.000Z',
		knowledgeNodeIds: ['n-gradient'],
	},
	{
		id: 't-08',
		projectId: 'p-ml-basics',
		title: '加入动量与学习率衰减',
		detail: '比较三种设置的收敛速度，说明动量项的作用。',
		status: 'in-progress',
		priority: 'normal',
		dueDate: '2026-11-10',
		estimatedMinutes: 60,
		createdAt: '2026-11-04T09:00:00.000Z',
		knowledgeNodeIds: ['n-gradient'],
	},
	{
		id: 't-09',
		projectId: 'p-ml-basics',
		title: '复现一则验证集泄漏案例',
		detail: '用同一份数据分别做随机划分与分组划分，比较指标差距。',
		status: 'todo',
		priority: 'high',
		dueDate: '2026-11-14',
		estimatedMinutes: 120,
		createdAt: '2026-11-05T09:00:00.000Z',
		knowledgeNodeIds: ['n-generalization', 'n-eval'],
	},
	{
		id: 't-10',
		projectId: 'p-tsdb',
		title: '部署一个最小 Prometheus 抓取链路',
		detail: '含 exporter、scrape 配置与一次查询验证。',
		status: 'done',
		priority: 'high',
		dueDate: '2026-10-31',
		estimatedMinutes: 120,
		createdAt: '2026-10-22T09:00:00.000Z',
		completedAt: '2026-10-30T16:00:00.000Z',
		knowledgeNodeIds: ['n-timeseries'],
	},
	{
		id: 't-11',
		projectId: 'p-tsdb',
		title: '为同一指标设计两套预聚合表',
		detail: '对比 rollup 与物化视图在 30 天窗口下的查询耗时。',
		status: 'in-progress',
		priority: 'normal',
		dueDate: '2026-11-11',
		estimatedMinutes: 90,
		createdAt: '2026-11-02T09:00:00.000Z',
		knowledgeNodeIds: ['n-agg'],
	},
	{
		id: 't-12',
		projectId: 'p-tsdb',
		title: '实现带抑制窗口的告警规则',
		detail: '规则命中后 30 分钟内不再重复触发，并统计一次误报来源。',
		status: 'todo',
		priority: 'normal',
		dueDate: '2026-11-16',
		estimatedMinutes: 75,
		createdAt: '2026-11-06T09:00:00.000Z',
		knowledgeNodeIds: ['n-window', 'n-alert'],
	},
	{
		id: 't-13',
		projectId: 'p-academic-writing',
		title: '改写三段论文引言',
		detail: '每段压缩到四句以内，并标出主题句。',
		status: 'todo',
		priority: 'low',
		dueDate: '2026-10-25',
		estimatedMinutes: 45,
		createdAt: '2026-10-15T09:00:00.000Z',
		knowledgeNodeIds: [],
	},
	{
		id: 't-14',
		projectId: 'p-k8s-ops',
		title: '整理调度类故障排障清单',
		detail: '每条现象对应命令、预期输出与常见误判。',
		status: 'done',
		priority: 'normal',
		dueDate: '2026-08-28',
		estimatedMinutes: 90,
		createdAt: '2026-08-20T09:00:00.000Z',
		completedAt: '2026-08-27T11:00:00.000Z',
		knowledgeNodeIds: [],
	},
];

/* -------------------------------------------------------------------------- */
/* 评估记录                                                                    */
/* -------------------------------------------------------------------------- */

export const mockAssessments: Assessment[] = [
	{
		id: 'a-01',
		projectId: 'p-linear-algebra',
		title: '第 2 章阶段自测',
		kind: 'quiz',
		knowledgeNodeIds: ['n-vector', 'n-matrix'],
		score: 16,
		maxScore: 20,
		completedAt: '2026-10-25T13:40:00.000Z',
		basis: 'mock',
		evidence: [
			{
				basis: 'mock',
				source: '演示评估记录 a-01',
				note: '得分来自演示题库，不代表真实测验成绩。',
			},
		],
	},
	{
		id: 'a-02',
		projectId: 'p-linear-algebra',
		title: '特征值专题练习',
		kind: 'practice',
		knowledgeNodeIds: ['n-eigen'],
		score: 7,
		maxScore: 12,
		completedAt: '2026-11-05T15:10:00.000Z',
		basis: 'mock',
		evidence: [
			{
				basis: 'mock',
				source: '演示评估记录 a-02',
				note: '解释题失分集中在几何解释部分。',
			},
		],
	},
	{
		id: 'a-03',
		projectId: 'p-ml-basics',
		title: '回归与优化自测',
		kind: 'quiz',
		knowledgeNodeIds: ['n-regression', 'n-gradient'],
		score: 14,
		maxScore: 20,
		completedAt: '2026-11-02T10:05:00.000Z',
		basis: 'mock',
		evidence: [
			{
				basis: 'mock',
				source: '演示评估记录 a-03',
				note: '闭式解全对，动量相关题目未涉及。',
			},
		],
	},
	{
		id: 'a-04',
		projectId: 'p-ml-basics',
		title: '最小实现验收',
		kind: 'project',
		knowledgeNodeIds: ['n-regression', 'n-gradient'],
		score: 18,
		maxScore: 20,
		completedAt: '2026-11-07T09:25:00.000Z',
		basis: 'mock',
		evidence: [
			{
				basis: 'mock',
				source: '演示评估记录 a-04',
				note: '代码可复现，缺少收敛条件的说明。',
			},
		],
	},
	{
		id: 'a-05',
		projectId: 'p-tsdb',
		title: '时间语义检查',
		kind: 'quiz',
		knowledgeNodeIds: ['n-timeseries'],
		score: 9,
		maxScore: 10,
		completedAt: '2026-11-03T08:40:00.000Z',
		basis: 'mock',
		evidence: [
			{
				basis: 'mock',
				source: '演示评估记录 a-05',
				note: '事件时间与摄取时间的区分正确。',
			},
		],
	},
	{
		id: 'a-06',
		projectId: 'p-academic-writing',
		title: '段落改写前后对比',
		kind: 'practice',
		knowledgeNodeIds: [],
		score: 5,
		maxScore: 10,
		completedAt: '2026-10-18T13:00:00.000Z',
		basis: 'mock',
		evidence: [
			{
				basis: 'mock',
				source: '演示评估记录 a-06',
				note: '衔接问题仍集中出现在第二句。',
			},
		],
	},
];

/* -------------------------------------------------------------------------- */
/* AI 导师会话                                                                */
/* -------------------------------------------------------------------------- */

export const mockMentorSessions: MentorSession[] = [
	{
		id: 's-01',
		projectId: 'p-linear-algebra',
		title: '特征值到底在说什么',
		createdAt: '2026-11-04T09:10:00.000Z',
		updatedAt: '2026-11-04T09:42:00.000Z',
		messages: [
			{
				id: 'm-01-1',
				role: 'user',
				content: '特征值这个概念我看了三遍还是不太懂，它到底在描述什么？',
				createdAt: '2026-11-04T09:10:00.000Z',
			},
			{
				id: 'm-01-2',
				role: 'assistant',
				content:
					'可以把它理解成一个「不变的缩放方向」：矩阵作用到某些向量上时，这个向量只是被拉长或压缩，没有被转向。\n\n- 这些方向就是特征向量\n- 缩放倍数就是特征值\n\n你可以先从二维的旋转矩阵试试手算，再回头看一般情况。',
				createdAt: '2026-11-04T09:12:00.000Z',
				toolCalls: [
					{
						id: 'tc-01-1',
						name: 'read_resource',
						status: 'success',
						input: 'resource=r-linalg-notes',
						resultSummary: '返回笔记中的特征值小节，含一个 2×2 手算例子。',
						startedAt: '2026-11-04T09:12:10.000Z',
						durationMs: 240,
					},
				],
			},
			{
				id: 'm-01-3',
				role: 'user',
				content: '那个二维的例子能再展开讲讲吗？我想自己算一遍。',
				createdAt: '2026-11-04T09:40:00.000Z',
			},
		],
	},
	{
		id: 's-02',
		projectId: 'p-linear-algebra',
		title: 'SVD 与 PCA 的关系',
		createdAt: '2026-11-06T13:05:00.000Z',
		updatedAt: '2026-11-06T13:31:00.000Z',
		messages: [
			{
				id: 'm-02-1',
				role: 'user',
				content: 'PCA 和 SVD 到底差在哪？',
				createdAt: '2026-11-06T13:05:00.000Z',
			},
			{
				id: 'm-02-2',
				role: 'assistant',
				content:
					'PCA 是一种「找主成分」的方法，SVD 是一种矩阵分解。两者相遇是因为：把数据中心化之后，PCA 的求解可以完全用 SVD 来做。\n\n所以「PCA 是 SVD 的特例」这句话，成立的限定条件是数据已经中心化。',
				createdAt: '2026-11-06T13:07:00.000Z',
				toolCalls: [
					{
						id: 'tc-02-1',
						name: 'read_resource',
						status: 'success',
						input: 'resource=r-svd-article',
						resultSummary: '定位到「第 4 节 截断与近似」，含最佳低秩近似结论。',
						startedAt: '2026-11-06T13:07:05.000Z',
						durationMs: 310,
					},
					{
						id: 'tc-02-2',
						name: 'search_knowledge',
						status: 'success',
						input: 'query=特征值 与 SVD 关系',
						resultSummary: '命中知识节点 n-eigen、n-apply。',
						startedAt: '2026-11-06T13:07:12.000Z',
						durationMs: 180,
					},
				],
			},
		],
	},
	{
		id: 's-03',
		projectId: 'p-ml-basics',
		title: '梯度下降不收敛怎么办',
		createdAt: '2026-11-02T08:30:00.000Z',
		updatedAt: '2026-11-02T09:15:00.000Z',
		messages: [
			{
				id: 'm-03-1',
				role: 'user',
				content: '损失值先降后升，学习率 0.1。是过拟合还是发散了？',
				createdAt: '2026-11-02T08:30:00.000Z',
			},
			{
				id: 'm-03-2',
				role: 'assistant',
				content:
					'这是典型的学习率过大：每一步跨过了最低点，于是损失来回振荡甚至上升。\n\n建议顺序：\n1. 先把学习率降到 0.01，观察曲线是否平滑；\n2. 加上动量项，抑制振荡；\n3. 再考虑衰减策略。',
				createdAt: '2026-11-02T08:33:00.000Z',
				toolCalls: [
					{
						id: 'tc-03-1',
						name: 'read_resource',
						status: 'success',
						input: 'resource=r-ml-course',
						resultSummary: '返回「第 5 讲 回归与正则化」的学习率与动量小节。',
						startedAt: '2026-11-02T08:33:08.000Z',
						durationMs: 260,
					},
				],
			},
		],
	},
	{
		id: 's-04',
		projectId: 'p-ml-basics',
		title: '验证集泄漏的三种来源',
		createdAt: '2026-11-07T10:20:00.000Z',
		updatedAt: '2026-11-07T10:58:00.000Z',
		messages: [
			{
				id: 'm-04-1',
				role: 'user',
				content: '同一份数据重复采样再切分，会带来什么问题？',
				createdAt: '2026-11-07T10:20:00.000Z',
			},
			{
				id: 'm-04-2',
				role: 'assistant',
				content:
					'同一个样本的副本会同时出现在训练集与验证集里，验证指标就变成了训练指标的近似，泛化误差被系统性低估。\n\n更稳妥的做法是按实体分组划分，让同组样本只落在一侧。',
				createdAt: '2026-11-07T10:24:00.000Z',
			},
			{
				id: 'm-04-3',
				role: 'user',
				content: '那评估指标怎么跟着一起选？',
				createdAt: '2026-11-07T10:55:00.000Z',
			},
		],
	},
	{
		id: 's-05',
		projectId: 'p-tsdb',
		title: '预聚合表怎么选',
		createdAt: '2026-11-06T11:50:00.000Z',
		updatedAt: '2026-11-06T12:26:00.000Z',
		messages: [
			{
				id: 'm-05-1',
				role: 'user',
				content: 'rollup 和物化视图，在 30 天窗口查询上差多少？',
				createdAt: '2026-11-06T11:50:00.000Z',
			},
			{
				id: 'm-05-2',
				role: 'assistant',
				content:
					'两者思路不同：rollup 是层级化的预聚合表，适合「任意粒度下钻」；物化视图是固定查询结果的固化，适合少数固定查询。\n\n如果查询模式还没稳定，先别急着建 rollup——它的维护成本要等到层级变多才显现出来。',
				createdAt: '2026-11-06T11:54:00.000Z',
				toolCalls: [
					{
						id: 'tc-05-1',
						name: 'read_resource',
						status: 'success',
						input: 'resource=r-clickhouse-doc',
						resultSummary: '返回时序表引擎与聚合函数对比小节。',
						startedAt: '2026-11-06T11:54:06.000Z',
						durationMs: 290,
					},
					{
						id: 'tc-05-2',
						name: 'query_metrics',
						status: 'error',
						input: 'metric=query_duration_bucket{query=~"rollup"}',
						resultSummary: '查询超时：演示数据集未接入真实指标源。',
						startedAt: '2026-11-06T11:55:00.000Z',
						durationMs: 5000,
					},
				],
			},
		],
	},
	{
		id: 's-06',
		projectId: 'p-academic-writing',
		title: '段落主题句放第一句可以吗',
		createdAt: '2026-10-18T14:10:00.000Z',
		updatedAt: '2026-10-18T14:39:00.000Z',
		messages: [
			{
				id: 'm-06-1',
				role: 'user',
				content: '学术段落的中心句一定要放第一句吗？',
				createdAt: '2026-10-18T14:10:00.000Z',
			},
			{
				id: 'm-06-2',
				role: 'assistant',
				content:
					'以英语学术写作为惯例，中心句放首句或末句都可以，但一段只能有一个中心意思，且必须能被读者快速识别。\n\n练习建议：先写首句，再检查后面三句是否都在支撑它。',
				createdAt: '2026-10-18T14:14:00.000Z',
				toolCalls: [
					{
						id: 'tc-06-1',
						name: 'read_resource',
						status: 'success',
						input: 'resource=r-writing-handbook',
						resultSummary: '返回「第 5 章 段落与衔接」第 96 页起的相关段落。',
						startedAt: '2026-10-18T14:14:07.000Z',
						durationMs: 220,
					},
				],
			},
		],
	},
];

/* -------------------------------------------------------------------------- */
/* 学习实验室                                                                  */
/* -------------------------------------------------------------------------- */

export const mockExperiments: Experiment[] = [
	{
		id: 'e-01',
		name: '二维线性变换可视化',
		type: 'simulation',
		projectId: 'p-linear-algebra',
		status: 'ready',
		description: '拖动矩阵参数，观察向量在变换前后的方向与长度变化。',
		supported: true,
		updatedAt: '2026-11-04T10:00:00.000Z',
	},
	{
		id: 'e-02',
		name: '梯度下降收敛对照台',
		type: 'simulation',
		projectId: 'p-ml-basics',
		status: 'ready',
		description: '并排比较不同学习率与动量设置下的损失曲线。',
		supported: true,
		updatedAt: '2026-11-03T10:00:00.000Z',
	},
	{
		id: 'e-03',
		name: '时间序列特征笔记本',
		type: 'notebook',
		projectId: 'p-tsdb',
		status: 'draft',
		description: '在真实指标上试算滑动窗口特征与聚合粒度。',
		supported: false,
		updatedAt: '2026-11-06T09:00:00.000Z',
	},
	{
		id: 'e-04',
		name: '混淆矩阵自测实验',
		type: 'quiz-lab',
		status: 'unsupported',
		description: '按知识点生成分类指标练习题并即时解释。',
		supported: false,
		updatedAt: '2026-10-28T09:00:00.000Z',
	},
];

/* -------------------------------------------------------------------------- */
/* 最近活动                                                                    */
/* -------------------------------------------------------------------------- */

export const mockActivities: ActivityEvent[] = [
	{
		id: 'act-01',
		projectId: 'p-ml-basics',
		kind: 'assessment',
		title: '完成「最小实现验收」',
		detail: '评估记录 a-04，覆盖回归与梯度下降两个知识点。',
		occurredAt: '2026-11-07T09:25:00.000Z',
		outcome: '演示得分 18 / 20',
		relatedId: 'a-04',
	},
	{
		id: 'act-02',
		projectId: 'p-ml-basics',
		kind: 'session',
		title: '与 AI 导师讨论「验证集泄漏的三种来源」',
		detail: '会话 s-04，围绕数据划分与评估指标的衔接展开。',
		occurredAt: '2026-11-07T10:58:00.000Z',
		outcome: '确定了复现实验的方案',
		relatedId: 's-04',
	},
	{
		id: 'act-03',
		projectId: 'p-linear-algebra',
		kind: 'session',
		title: '与 AI 导师讨论「SVD 与 PCA 的关系」',
		detail: '会话 s-02，调用 read_resource 与 search_knowledge 两次。',
		occurredAt: '2026-11-06T13:31:00.000Z',
		outcome: '明确「PCA 是 SVD 特例」成立的限定条件',
		relatedId: 's-02',
	},
	{
		id: 'act-04',
		projectId: 'p-tsdb',
		kind: 'resource',
		title: '新增资源「滑动窗口特征实验笔记」',
		detail: '记录了不同窗口长度对异常检测召回率的影响。',
		occurredAt: '2026-11-06T11:20:00.000Z',
		outcome: '已关联到项目「时序数据库实践」',
		relatedId: 'r-lab-notes',
	},
	{
		id: 'act-05',
		projectId: 'p-tsdb',
		kind: 'session',
		title: '与 AI 导师讨论「预聚合表怎么选」',
		detail: '会话 s-05，其中 query_metrics 调用因演示数据未接真实指标源而失败。',
		occurredAt: '2026-11-06T12:26:00.000Z',
		outcome: '确定先不建 rollup，等查询模式稳定',
		relatedId: 's-05',
	},
	{
		id: 'act-06',
		projectId: 'p-linear-algebra',
		kind: 'assessment',
		title: '完成「特征值专题练习」',
		detail: '评估记录 a-02，聚焦特征值与特征向量的几何解释。',
		occurredAt: '2026-11-05T15:10:00.000Z',
		outcome: '演示得分 7 / 12',
		relatedId: 'a-02',
	},
	{
		id: 'act-07',
		projectId: 'p-linear-algebra',
		kind: 'resource',
		title: '新增资源「特征值与奇异值分解 · 读书笔记」',
		detail: '笔记整理了 SVD 与 PCA 的关系。',
		occurredAt: '2026-11-01T09:20:00.000Z',
		outcome: '已关联 2 个知识点',
		relatedId: 'r-linalg-notes',
	},
	{
		id: 'act-08',
		projectId: 'p-ml-basics',
		kind: 'task',
		title: '完成「实现标准梯度下降并画收敛曲线」',
		detail: '任务 t-07，记录了学习率选择依据。',
		occurredAt: '2026-11-01T18:00:00.000Z',
		outcome: '预计投入 90 分钟',
		relatedId: 't-07',
	},
	{
		id: 'act-09',
		projectId: 'p-tsdb',
		kind: 'task',
		title: '完成「部署一个最小 Prometheus 抓取链路」',
		detail: '任务 t-10，含 exporter、scrape 配置与一次查询验证。',
		occurredAt: '2026-10-30T16:00:00.000Z',
		outcome: '预计投入 120 分钟',
		relatedId: 't-10',
	},
	{
		id: 'act-10',
		projectId: 'p-academic-writing',
		kind: 'assessment',
		title: '完成「段落改写前后对比」',
		detail: '评估记录 a-06，问题集中在第二句的衔接。',
		occurredAt: '2026-10-18T13:00:00.000Z',
		outcome: '演示得分 5 / 10',
		relatedId: 'a-06',
	},
];

/* -------------------------------------------------------------------------- */
/* 个人设置                                                                    */
/* -------------------------------------------------------------------------- */

export const mockProfile: LearnerProfile = {
	displayName: '林知远',
	timezone: 'Asia/Shanghai',
	dailyGoalMinutes: 45,
	theme: 'system',
};

/* -------------------------------------------------------------------------- */
/* 学习计划（一周）                                                            */
/* -------------------------------------------------------------------------- */

function toDateKey(date: Date): string {
	const year = date.getFullYear();
	const month = `${date.getMonth() + 1}`.padStart(2, '0');
	const day = `${date.getDate()}`.padStart(2, '0');
	return `${year}-${month}-${day}`;
}

/** 返回包含指定日期的那一周（周一起）的 7 个日期键。 */
function weekOf(date: Date): string[] {
	const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
	const offset = (start.getDay() + 6) % 7; // 周一为一周之首
	start.setDate(start.getDate() - offset);
	return Array.from({ length: 7 }, (_, index) => {
		const day = new Date(start);
		day.setDate(start.getDate() + index);
		return toDateKey(day);
	});
}

const PLAN_ITEMS: Record<string, StudyPlanDay['items']> = {
	'p-linear-algebra': [
		{
			id: 'sp-linalg-1',
			projectId: 'p-linear-algebra',
			title: '手算 3×3 矩阵特征值',
			kind: 'task',
			estimatedMinutes: 60,
			taskId: 't-03',
		},
		{
			id: 'sp-linalg-2',
			projectId: 'p-linear-algebra',
			title: '复述 SVD 与 PCA 的差别',
			kind: 'mentor',
			estimatedMinutes: 25,
		},
	],
	'p-ml-basics': [
		{
			id: 'sp-ml-1',
			projectId: 'p-ml-basics',
			title: '实现动量与学习率衰减',
			kind: 'task',
			estimatedMinutes: 60,
			taskId: 't-08',
		},
		{
			id: 'sp-ml-2',
			projectId: 'p-ml-basics',
			title: '阅读「为什么你的模型在验证集上更好看」',
			kind: 'resource',
			estimatedMinutes: 30,
			resourceId: 'r-overfit-blog',
		},
	],
	'p-tsdb': [
		{
			id: 'sp-tsdb-1',
			projectId: 'p-tsdb',
			title: '预聚合表 30 天窗口对比',
			kind: 'task',
			estimatedMinutes: 90,
			taskId: 't-11',
		},
	],
};

/** 按今天所在的一周生成 7 天计划；每天的任务从任务表与轮转规则推导。 */
function buildStudyPlan(): StudyPlanDay[] {
	const days = weekOf(new Date());
	const rotating: Array<keyof typeof PLAN_ITEMS> = ['p-linear-algebra', 'p-ml-basics', 'p-tsdb'];
	return days.map((date, index) => {
		const projectId = rotating[index % rotating.length];
		const items = PLAN_ITEMS[projectId];
		return {
			date,
			items: items.map((item) => ({ ...item })),
		};
	});
}

export const mockStudyPlan: StudyPlanDay[] = buildStudyPlan();

/* -------------------------------------------------------------------------- */

export const mockLearningData = {
	projects: mockProjects,
	resources: mockResources,
	chapters: mockChapters,
	knowledgeNodes: mockKnowledgeNodes,
	tasks: mockTasks,
	assessments: mockAssessments,
	mentorSessions: mockMentorSessions,
	experiments: mockExperiments,
	activities: mockActivities,
	studyPlan: mockStudyPlan,
	profile: mockProfile,
};
