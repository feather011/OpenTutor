import { cjk } from '@streamdown/cjk';
import { code } from '@streamdown/code';
import { createMathPlugin } from '@streamdown/math';
import { mermaid } from '@streamdown/mermaid';
import * as React from 'react';
import { Streamdown } from 'streamdown';

import { cn } from '@/lib/utils';

const DEFAULT_PLUGINS = {
	code,
	math: createMathPlugin({ singleDollarTextMath: true }),
	cjk,
	mermaid,
};

/**
 * Resource markdown often contains links relative to the original document.
 * They must not be resolved against the OpenTutor origin; keep absolute web,
 * mail and fragment links, and drop other hrefs while leaving their text.
 */
function safeResourceUrl(url: string): string | null {
	const value = url.trim();
	if (value.startsWith('#') || /^(https?:|mailto:|tel:)/i.test(value)) {
		return value;
	}
	return null;
}

function Markdown({
	className,
	plugins = DEFAULT_PLUGINS,
	controls = false,
	...props
}: React.ComponentProps<typeof Streamdown>) {
	return (
		<Streamdown
			data-slot="markdown"
			plugins={plugins}
			controls={controls}
			className={cn('cn-markdown w-full min-w-0 overflow-hidden', className)}
			{...props}
			urlTransform={props.urlTransform ?? safeResourceUrl}
		/>
	);
}

export { Markdown };
