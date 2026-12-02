// @vitest-environment jsdom
/**
 * 侧边栏的身份入口。
 *
 * 对应 tasks 6.2 / 6.3：未登录时呈现登录入口；登出后身份态清空。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearCurrentIdentity, setCurrentIdentity } from '@/auth/session';
import { SessionMenu } from '@/components/layout/SessionMenu';

const logoutMock = vi.hoisted(() => vi.fn());
const toastErrorMock = vi.hoisted(() => vi.fn());

vi.mock('@/api/domain/auth', () => ({ logout: logoutMock }));
vi.mock('sonner', () => ({ toast: { error: toastErrorMock } }));

beforeEach(() => {
	clearCurrentIdentity();
	logoutMock.mockReset();
	toastErrorMock.mockReset();
});

afterEach(() => {
	cleanup();
});

/** 登录页替身：把 `location.state.from` 渲染出来，便于断言跳转来源。 */
function LoginLocationProbe() {
	const location = useLocation();
	const from = (location.state as { from?: string } | null)?.from ?? '';
	return <div data-testid="login-from">{from}</div>;
}

function renderMenu(initialPath = '/projects'): void {
	render(
		<MemoryRouter initialEntries={[initialPath]}>
			<Routes>
				<Route path="/projects" element={<SessionMenu />} />
				<Route path="/login" element={<LoginLocationProbe />} />
			</Routes>
		</MemoryRouter>,
	);
}

describe('SessionMenu', () => {
	it('未确认身份时只给登录入口', () => {
		renderMenu();

		const link = screen.getByRole('link', { name: '登录' });
		expect(link.getAttribute('href')).toBe('/login');
	});

	it('登录链接带上当前路径，登录成功后能跳回原页面', () => {
		renderMenu('/projects');

		fireEvent.click(screen.getByRole('link', { name: '登录' }));

		expect(screen.getByTestId('login-from').textContent).toBe('/projects');
	});

	it('已确认身份时显示身份与退出按钮', () => {
		setCurrentIdentity('user-issued-by-server');
		renderMenu();

		expect(screen.getByText('user-issued-by-server')).toBeTruthy();
		expect(screen.getByRole('button', { name: '退出' })).toBeTruthy();
	});

	it('登出后身份态清空，界面回到登录入口', async () => {
		setCurrentIdentity('user-a');
		logoutMock.mockImplementation(async () => {
			setCurrentIdentity(null);
		});
		renderMenu();

		fireEvent.click(screen.getByRole('button', { name: '退出' }));

		await waitFor(() => expect(screen.getByRole('link', { name: '登录' })).toBeTruthy());
		expect(logoutMock).toHaveBeenCalledTimes(1);
		expect(screen.queryByRole('button', { name: '退出' })).toBeNull();
	});

	it('登出失败时保留身份并提示用户', async () => {
		setCurrentIdentity('user-a');
		logoutMock.mockRejectedValue(new Error('network down'));
		renderMenu();

		fireEvent.click(screen.getByRole('button', { name: '退出' }));

		await waitFor(() => expect(toastErrorMock).toHaveBeenCalled());
		// 服务端会话没有被撤销，界面必须保持"已登录"，而不是假装退出成功。
		expect(screen.getByRole('button', { name: '退出' })).toBeTruthy();
		expect(screen.queryByRole('link', { name: '登录' })).toBeNull();
	});
});
