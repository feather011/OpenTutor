import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { toast } from 'sonner';

import { logout } from '@/api/domain/auth';
import { getAuthMode } from '@/auth/mode';
import { useSession } from '@/auth/session';
import { Button } from '@/components/ui/button';

/**
 * 侧边栏底部的身份入口。
 *
 * - 未确认身份：只给一个"登录"入口，**不**自动跳转——Mock 数据源下不需要登录，
 *   硬跳转会把演示界面挡住；
 * - 已确认身份：显示当前身份（服务端签发的账号标识）与"退出"按钮。
 *
 * `header` 模式是开发开关，没有服务端会话可撤销，因此不显示"退出"。
 */
export function SessionMenu() {
	const identity = useSession();
	const { pathname } = useLocation();
	const [pending, setPending] = useState(false);

	async function handleLogout(): Promise<void> {
		setPending(true);
		try {
			await logout();
		} catch {
			// 服务端没有确认撤销：身份保持为"已登录"，并明确告诉用户退出没生效。
			// 静默清掉本地身份会让界面说谎——服务端会话仍然有效，刷新就会恢复。
			toast.error('退出失败，请稍后重试。');
		} finally {
			setPending(false);
		}
	}

	if (!identity) {
		return (
			<Button asChild variant="ghost" size="sm" className="w-full justify-start">
				{/* 把当前路径交给登录页，登录成功后跳回这里而不是工作台。 */}
				<Link to="/login" state={{ from: pathname }}>
					登录
				</Link>
			</Button>
		);
	}

	return (
		<div className="flex items-center gap-2 px-1">
			<span
				className="min-w-0 flex-1 truncate text-xs text-muted-foreground group-data-[collapsible=icon]:hidden"
				title={identity}
			>
				{identity}
			</span>
			{getAuthMode() === 'session' ? (
				<Button
					variant="ghost"
					size="sm"
					className="shrink-0 group-data-[collapsible=icon]:hidden"
					disabled={pending}
					onClick={() => void handleLogout()}
				>
					退出
				</Button>
			) : null}
		</div>
	);
}
