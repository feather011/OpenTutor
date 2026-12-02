// @vitest-environment jsdom
/**
 * 登录页。
 *
 * 对应 tasks 6.1：提交成功跳回原页面；凭据错误显示 `invalid_credentials` 的文案，
 * 且停留在登录页（不被踢成"请先登录"）。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiRequestError } from '@/api/domain/errors';
import { LoginPage } from '@/pages/login/LoginPage';

const loginMock = vi.hoisted(() => vi.fn());

vi.mock('@/api/domain/auth', () => ({ login: loginMock }));

afterEach(() => {
	cleanup();
	loginMock.mockReset();
});

function renderLogin(from = '/projects'): void {
	render(
		<MemoryRouter initialEntries={[{ pathname: '/login', state: { from } }]}>
			<Routes>
				<Route path="/login" element={<LoginPage />} />
				<Route path="/projects" element={<div>项目页</div>} />
			</Routes>
		</MemoryRouter>,
	);
}

function submit(username = 'alice', password = 'pw'): void {
	fireEvent.change(screen.getByLabelText('账号'), { target: { value: username } });
	fireEvent.change(screen.getByLabelText('密码'), { target: { value: password } });
	fireEvent.click(screen.getByRole('button', { name: '登录' }));
}

describe('LoginPage', () => {
	it('提交成功后跳回来源页面', async () => {
		loginMock.mockResolvedValue({ userId: 'u-1', username: 'alice' });
		renderLogin('/projects');

		submit();

		await waitFor(() => expect(screen.getByText('项目页')).toBeTruthy());
		expect(loginMock).toHaveBeenCalledWith('alice', 'pw');
	});

	it('凭据错误显示后端文案，并停留在登录页', async () => {
		loginMock.mockRejectedValue(
			new ApiRequestError('账号或密码不正确', { status: 401, code: 'invalid_credentials' }),
		);
		renderLogin('/projects');

		submit('alice', 'wrong');

		await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('账号或密码不正确'));
		expect(screen.queryByText('项目页')).toBeNull();
		expect(screen.getByRole('button', { name: '登录' })).toBeTruthy();
	});

	it('来路不明的异常落一句通用提示，不把异常文本丢给用户', async () => {
		loginMock.mockRejectedValue(new Error('boom: internals'));
		renderLogin();

		submit();

		await waitFor(() =>
			expect(screen.getByRole('alert').textContent).toBe('登录失败，请稍后重试。'),
		);
	});
});
