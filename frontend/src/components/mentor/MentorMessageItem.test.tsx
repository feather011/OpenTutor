// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';

import { MentorMessageItem } from '@/components/mentor/MentorMessageItem';
import type { MentorMessage } from '@/domain/learning';

const MESSAGE: MentorMessage = {
	id: 'm-1',
	role: 'assistant',
	content: '**加粗**\n\n- 一\n- 二',
	status: 'complete',
	toolCalls: [],
	citations: [],
	createdAt: '2026-12-02T00:00:00.000Z',
	completedAt: '2026-12-02T00:00:01.000Z',
};

afterEach(cleanup);

describe('MentorMessageItem', () => {
	it('renders assistant Markdown instead of raw markers', async () => {
		const { container } = render(
			<MemoryRouter>
				<MentorMessageItem message={MESSAGE} projectId="p-1" />
			</MemoryRouter>,
		);
		await waitFor(() => expect(container.querySelector('[data-streamdown="strong"]')?.textContent).toBe('加粗'));
		expect(container.querySelectorAll('[data-streamdown="list-item"]')).toHaveLength(2);
		expect(screen.queryByText(/\*\*加粗\*\*/)).toBeNull();
	});
});
