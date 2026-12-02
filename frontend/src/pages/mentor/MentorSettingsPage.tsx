import { useEffect, useMemo, useState } from 'react';

import { ApiRequestError } from '@/api/domain/errors';
import { QueryErrorState } from '@/components/common/QueryErrorState';
import { PageContainer } from '@/components/layout/PageContainer';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import type { MentorCredential, MentorProviderField } from '@/domain/learning';
import {
	useActivateMentorCredential,
	useCreateMentorCredential,
	useDeleteMentorCredential,
	useMentorCredentials,
	useMentorModels,
	useMentorProviders,
	useTestMentorCredential,
	useUpdateMentorCredential,
} from '@/hooks/use-learning-data';

/** 后端若没有给出字段（理论上不会），仍提供最基本的两个输入。 */
const FALLBACK_FIELDS: MentorProviderField[] = [
	{
		name: 'api_key',
		title: 'API Key',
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
	},
];

function fieldLabel(field: MentorProviderField): string {
	if (field.name === 'api_key') return 'API Key';
	if (field.name === 'base_url') return 'Base URL（可选）';
	if (field.name === 'organization') return 'Organization（可选）';
	return field.required ? field.title : `${field.title}（可选）`;
}

function formatTokens(value: number): string {
	if (!Number.isFinite(value) || value <= 0) return '—';
	if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
	if (value >= 1_000) return `${Math.round(value / 1_000)}K`;
	return String(value);
}

export function MentorSettingsPage() {
	const credentialsQuery = useMentorCredentials();
	const providers = useMentorProviders();
	const create = useCreateMentorCredential();
	const update = useUpdateMentorCredential();
	const activate = useActivateMentorCredential();
	const remove = useDeleteMentorCredential();
	const test = useTestMentorCredential();

	const providerOptions = providers.data ?? [];
	const credentials = credentialsQuery.data?.items ?? [];
	const [provider, setProvider] = useState('');
	const [model, setModel] = useState('');
	const [credentialName, setCredentialName] = useState('');
	const [editingId, setEditingId] = useState<string | null>(null);
	const [customModel, setCustomModel] = useState(false);
	const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
	const [error, setError] = useState<string | null>(null);
	const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

	const selectedProvider = provider || providerOptions[0]?.type || '';
	const activeProvider = providerOptions.find((item) => item.type === selectedProvider);
	const fields = activeProvider?.fields.length ? activeProvider.fields : FALLBACK_FIELDS;
	const modelsQuery = useMentorModels(selectedProvider || undefined);
	const models = useMemo(() => modelsQuery.data ?? [], [modelsQuery.data]);
	const selectedModel = models.find((item) => item.name === model);

	const providerTitle = (type: string) =>
		providerOptions.find((item) => item.type === type)?.title ?? type;

	useEffect(() => {
		if (customModel || models.length === 0) return;
		const preferred = models.find((item) => item.status === 'active') ?? models[0];
		if (!preferred) return;
		setModel((current) =>
			current && models.some((item) => item.name === current) ? current : preferred.name,
		);
	}, [customModel, models]);

	const resetForm = () => {
		setEditingId(null);
		setCredentialName('');
		setModel('');
		setCustomModel(false);
		setFieldValues({});
		setError(null);
		setTestResult(null);
	};

	const chooseProvider = (value: string) => {
		setProvider(value);
		setModel('');
		setCustomModel(false);
		setError(null);
		setTestResult(null);
		const next = providerOptions.find((item) => item.type === value);
		const defaults: Record<string, string> = {};
		for (const field of next?.fields ?? []) {
			if (typeof field.default === 'string' && field.default) defaults[field.name] = field.default;
		}
		setFieldValues(defaults);
	};

	const startEdit = (credential: MentorCredential) => {
		setEditingId(credential.id);
		setProvider(credential.provider);
		setModel(credential.model);
		setCredentialName(credential.name);
		setCustomModel(true);
		setFieldValues({});
		setError(null);
		setTestResult(null);
	};

	const buildCredential = () => {
		const credentialFields: Record<string, string> = {};
		for (const field of fields) {
			const value = (fieldValues[field.name] ?? '').trim();
			if (value) credentialFields[field.name] = value;
		}
		return { type: selectedProvider, ...credentialFields };
	};

	const validateForm = (): boolean => {
		const missing = fields.filter(
			(field) => field.required && !(fieldValues[field.name] ?? '').trim(),
		);
		if (!selectedProvider || !model.trim() || missing.length > 0) {
			const labels = missing.map((field) => fieldLabel(field)).join('、');
			setError(`请选择 Provider，并填写模型名称和 ${labels || 'API Key'}。`);
			return false;
		}
		return true;
	};

	const submit = async () => {
		setError(null);
		setTestResult(null);
		if (!validateForm()) return;
		const payload = {
			credential: buildCredential(),
			model: model.trim(),
			name: credentialName.trim() || undefined,
		};
		try {
			if (editingId) {
				await update.mutateAsync({ credentialId: editingId, ...payload });
			} else {
				await create.mutateAsync(payload);
			}
			resetForm();
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : '保存失败，请重试。');
		}
	};

	const testConnection = async () => {
		setError(null);
		setTestResult(null);
		if (!validateForm()) return;
		try {
			const result = await test.mutateAsync({
				credential: buildCredential(),
				model: model.trim(),
			});
			setTestResult({
				ok: result.ok,
				message: `连接成功 · ${model.trim()} · 约 ${result.latencyMs} ms。`,
			});
		} catch (cause) {
			const code = cause instanceof ApiRequestError ? cause.code : undefined;
			const reason = cause instanceof Error ? cause.message : '连接失败，请检查配置后重试。';
			setTestResult({
				ok: false,
				message: code ? `${reason}（错误码：${code}）` : reason,
			});
		}
	};

	const busy = create.isPending || update.isPending || activate.isPending || remove.isPending;

	return (
		<PageContainer
			title="导师模型设置"
			description="可以保存多个 Provider 凭据；只有「当前使用中」的一条会被导师运行使用。密钥由服务端加密存储。"
		>
			<div className="flex max-w-3xl flex-col gap-4">
				<Card>
					<CardHeader>
						<CardTitle>我的凭据</CardTitle>
						<CardDescription>API 只返回元数据，不返回原始密钥。</CardDescription>
					</CardHeader>
					<CardContent>
						{credentialsQuery.isLoading ? (
							<p className="text-sm text-text-tertiary">正在读取…</p>
						) : credentialsQuery.isError ? (
							<QueryErrorState
								error={credentialsQuery.error}
								onRetry={() => void credentialsQuery.refetch()}
							/>
						) : credentials.length === 0 ? (
							<Alert>
								<AlertTitle>还没有保存凭据</AlertTitle>
								<AlertDescription>在下方添加一条凭据后即可发送导师消息。</AlertDescription>
							</Alert>
						) : (
							<div className="flex flex-col gap-2">
								{credentials.map((credential) => (
									<div
										key={credential.id}
										className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
										data-testid="mentor-credential-row"
									>
										<div className="flex min-w-0 flex-col gap-0.5">
											<span className="flex items-center gap-2 font-medium">
												<span className="truncate">{credential.name}</span>
												{credential.isActive ? <Badge>当前使用中</Badge> : null}
											</span>
											<span className="text-xs text-text-tertiary">
												{providerTitle(credential.provider)} · {credential.model}
											</span>
										</div>
										<div className="flex gap-2">
											{credential.isActive ? null : (
												<Button
													variant="outline"
													size="sm"
													disabled={busy}
													onClick={() => void activate.mutateAsync(credential.id)}
												>
													使用
												</Button>
											)}
											<Button
												variant="outline"
												size="sm"
												disabled={busy}
												onClick={() => startEdit(credential)}
											>
												编辑
											</Button>
											<Button
												variant="ghost"
												size="sm"
												disabled={busy}
												onClick={() => void remove.mutateAsync(credential.id)}
											>
												删除
											</Button>
										</div>
									</div>
								))}
							</div>
						)}
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle>{editingId ? '编辑凭据' : '添加凭据'}</CardTitle>
						<CardDescription>
							{editingId
								? '编辑会重新加密保存，需要重新输入密钥字段。'
								: '支持 AgentScope 已注册的 Credential 类型。'}
						</CardDescription>
					</CardHeader>
					<CardContent>
						{providers.isLoading ? (
							<p className="text-sm text-text-tertiary">正在加载 Provider…</p>
						) : providers.isError ? (
							<QueryErrorState
								error={providers.error}
								onRetry={() => void providers.refetch()}
							/>
						) : providerOptions.length === 0 ? (
							<Alert>
								<AlertTitle>没有可用的 Provider</AlertTitle>
								<AlertDescription>
									后端没有注册任何 AgentScope Credential 类型，暂时无法保存凭据。
								</AlertDescription>
							</Alert>
						) : (
							<FieldGroup>
								<Field>
									<FieldLabel htmlFor="mentor-provider">Provider</FieldLabel>
									<select
										id="mentor-provider"
										className="h-9 rounded-md border bg-background px-2 text-sm"
										value={selectedProvider}
										onChange={(event) => chooseProvider(event.target.value)}
									>
										{providerOptions.map((item) => (
											<option key={item.type} value={item.type}>
												{item.title}
											</option>
										))}
									</select>
								</Field>
								<Field>
									<FieldLabel htmlFor="mentor-credential-name">名称（可选）</FieldLabel>
									<Input
										id="mentor-credential-name"
										value={credentialName}
										onChange={(event) => setCredentialName(event.target.value)}
										placeholder="例如：工作用 DeepSeek"
									/>
								</Field>
								<Field>
									<FieldLabel htmlFor="mentor-model">模型名称</FieldLabel>
									{models.length > 0 && !customModel ? (
										<select
											id="mentor-model"
											className="h-9 rounded-md border bg-background px-2 text-sm"
											value={model}
											onChange={(event) => {
												if (event.target.value === '__custom__') {
													setCustomModel(true);
													setModel('');
													return;
												}
												setCustomModel(false);
												setModel(event.target.value);
											}}
										>
											{models.map((card) => (
												<option key={card.name} value={card.name}>
													{card.label}
													{card.status === 'active' ? '' : '（已下线）'}
												</option>
											))}
											<option value="__custom__">自定义模型名…</option>
										</select>
									) : (
										<div className="flex flex-col gap-1">
											<Input
												id="mentor-model"
												value={model}
												onChange={(event) => setModel(event.target.value)}
												placeholder="例如 deepseek-chat"
											/>
											{models.length > 0 ? (
												<button
													type="button"
													className="w-fit text-xs text-text-tertiary underline"
													onClick={() => {
														setCustomModel(false);
														setModel('');
													}}
												>
													从目录选择
												</button>
											) : null}
										</div>
									)}
									{selectedModel ? (
										<p className="text-xs text-text-tertiary">
											上下文 {formatTokens(selectedModel.contextSize)} · 输出上限{' '}
											{formatTokens(selectedModel.outputSize)}
											{selectedModel.status === 'sunset'
												? ' · 该模型已标记下线，建议选择 active 模型'
												: ''}
										</p>
									) : null}
									{modelsQuery.isError ? (
										<p className="text-xs text-destructive">
											模型目录加载失败，可直接输入模型名。
										</p>
									) : null}
								</Field>
								{fields.map((field) => (
									<Field key={field.name}>
										<FieldLabel htmlFor={`mentor-field-${field.name}`}>
											{fieldLabel(field)}
										</FieldLabel>
										<Input
											id={`mentor-field-${field.name}`}
											type={field.secret ? 'password' : 'text'}
											autoComplete={field.secret ? 'off' : undefined}
											value={fieldValues[field.name] ?? ''}
											onChange={(event) =>
												setFieldValues((current) => ({
													...current,
													[field.name]: event.target.value,
												}))
											}
											placeholder={
												field.name === 'base_url' ? 'OpenAI 兼容端点' : undefined
											}
										/>
										{field.description ? (
											<p className="text-xs text-text-tertiary">
												{field.description}
											</p>
										) : null}
									</Field>
								))}
							</FieldGroup>
						)}
						{error ? (
							<p role="alert" className="mt-3 text-sm text-destructive">
								{error}
							</p>
						) : null}
						{testResult ? (
							<p
								role="status"
								className={`mt-3 text-sm ${
									testResult.ok ? 'text-text-secondary' : 'text-destructive'
								}`}
							>
								{testResult.message}
							</p>
						) : null}
						<div className="mt-4 flex flex-wrap items-center gap-2">
							<Button
								onClick={() => void submit()}
								disabled={
									create.isPending ||
									update.isPending ||
									providerOptions.length === 0
								}
							>
								{create.isPending || update.isPending
									? '保存中…'
									: editingId
										? '保存修改'
										: '添加凭据'}
							</Button>
							<Button
								variant="outline"
								onClick={() => void testConnection()}
								disabled={test.isPending || providerOptions.length === 0}
							>
								{test.isPending ? '测试中…' : '测试连接'}
							</Button>
							{editingId ? (
								<Button variant="ghost" onClick={resetForm}>
									取消编辑
								</Button>
							) : null}
						</div>
					</CardContent>
				</Card>
			</div>
		</PageContainer>
	);
}
