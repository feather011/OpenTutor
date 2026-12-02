// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { MarkdownLite } from '@/components/exploration/MarkdownLite';

afterEach(() => {
	cleanup();
});

describe('MarkdownLite', () => {
	it('renders paragraphs, emphasis, inline code and lists', () => {
		const { container } = render(
			<MarkdownLite
				text={'第一段 **粗体** 与 *斜体*，以及 `code`。\n\n- 第一项\n- 第二项'}
			/>,
		);
		expect(screen.getByText('粗体').tagName).toBe('STRONG');
		expect(screen.getByText('斜体').tagName).toBe('EM');
		expect(screen.getByText('code').tagName).toBe('CODE');
		expect(container.querySelectorAll('p')).toHaveLength(1);
		expect(container.querySelectorAll('li')).toHaveLength(2);
	});

	it('renders links, images, headings and HTML as plain text', () => {
		const text = '# 标题\n\n[x](https://example.com) ![i](x.png) <script>alert(1)</script>';
		const { container } = render(<MarkdownLite text={text} />);
		expect(container.querySelector('a')).toBeNull();
		expect(container.querySelector('img')).toBeNull();
		expect(container.querySelector('h1')).toBeNull();
		expect(container.querySelector('script')).toBeNull();
		expect(screen.getByText(/# 标题/)).toBeTruthy();
		expect(screen.getByText(/\[x\]\(https:\/\/example\.com\)/)).toBeTruthy();
		expect(screen.getByText(/<script>alert\(1\)<\/script>/)).toBeTruthy();
	});

	it('leaves unmatched markers literal', () => {
		render(<MarkdownLite text="**未闭合" />);
		expect(screen.getByText('**未闭合')).toBeTruthy();
	});
});
