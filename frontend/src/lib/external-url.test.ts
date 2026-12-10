import { describe, expect, it } from 'vitest';

import { externalUrl } from './external-url';

describe('externalUrl', () => {
	it('补全外部域名的协议并保留绝对链接', () => {
		expect(externalUrl('example.com/a')).toBe('https://example.com/a');
		expect(externalUrl('http://example.com/a')).toBe('http://example.com/a');
	});
	it('拒绝相对链接、脚本与带凭据的链接', () => {
		for (const value of ['/abc', '//evil.test', 'javascript:alert(1)', 'https://a:b@example.com']) {
			expect(externalUrl(value)).toBeNull();
		}
	});
});
