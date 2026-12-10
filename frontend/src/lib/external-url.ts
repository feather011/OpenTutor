/** 外部来源未填写协议时默认使用 HTTPS；绝不将相对路径当作本站链接。 */
export function externalUrl(value: string | null | undefined): string | null {
	const input = value?.trim();
	if (!input || /^(?:\/|#|\?|\\)/.test(input)) return null;
	const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(input);
	try {
		const parsed = new URL(hasScheme ? input : `https://${input}`);
		if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname.includes('.')) return null;
		if (parsed.username || parsed.password) return null;
		return parsed.href;
	} catch {
		return null;
	}
}
