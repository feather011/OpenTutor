import { type FormEvent, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { login } from '@/api/domain/auth';
import { describeApiError } from '@/api/domain/errors';
import { Button } from '@/components/ui/button';
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/** 登录后跳回的默认位置。 */
const DEFAULT_REDIRECT = '/';

interface LoginLocationState {
	/** 被拦截时所在的页面，登录成功后跳回去。 */
	from?: string;
}

/**
 * 登录页。
 *
 * 凭据错误（`invalid_credentials`）原样展示后端文案，**不**把用户踢回未登录态；
 * 成功后跳回来源页面。身份由 `login()` 用服务端返回的 `userId` 写入
 * `@/auth/session`，本页面不碰 localStorage。
 */
export function LoginPage() {
	const navigate = useNavigate();
	const location = useLocation();
	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	const from = (location.state as LoginLocationState | null)?.from ?? DEFAULT_REDIRECT;

	async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
		event.preventDefault();
		setPending(true);
		setError(null);
		try {
			await login(username, password);
			navigate(from, { replace: true });
		} catch (cause) {
			// 已知错误的文案可以原样展示（凭据错误的文案由后端给出）；
			// 来路不明的异常落一句通用提示，不把堆栈丢给用户。
			setError(describeApiError(cause) ?? '登录失败，请稍后重试。');
		} finally {
			setPending(false);
		}
	}

	return (
		<main className="flex min-h-svh items-center justify-center p-6">
			<Card className="w-full max-w-sm">
				<CardHeader>
					<CardTitle>登录 OpenTutor</CardTitle>
					<CardDescription>账号由管理员开通，不提供自助注册。</CardDescription>
				</CardHeader>
				<CardContent>
					<form className="space-y-4" onSubmit={(event) => void handleSubmit(event)}>
						<div className="space-y-2">
							<Label htmlFor="username">账号</Label>
							<Input
								id="username"
								name="username"
								autoComplete="username"
								value={username}
								onChange={(event) => setUsername(event.target.value)}
								required
							/>
						</div>
						<div className="space-y-2">
							<Label htmlFor="password">密码</Label>
							<Input
								id="password"
								name="password"
								type="password"
								autoComplete="current-password"
								value={password}
								onChange={(event) => setPassword(event.target.value)}
								required
							/>
						</div>
						{error ? (
							<p role="alert" className="text-sm text-destructive">
								{error}
							</p>
						) : null}
						<Button type="submit" className="w-full" disabled={pending}>
							{pending ? '正在登录…' : '登录'}
						</Button>
						<p className="text-center text-sm text-muted-foreground">
							<Link className="underline" to={DEFAULT_REDIRECT}>
								返回工作台
							</Link>
						</p>
					</form>
				</CardContent>
			</Card>
		</main>
	);
}
