import { Markdown } from '@/components/markdown';
import { ShowcaseCard } from '@/dev/components-showcase/ShowcaseCard';

const SAMPLE = `## 极限的定义

设函数 $f(x)$ 在点 $x_0$ 的某个去心邻域内有定义。若存在常数 $A$，使得对任意 $\\varepsilon > 0$，
总存在 $\\delta > 0$，当 $0 < |x - x_0| < \\delta$ 时都有 $|f(x) - A| < \\varepsilon$，
则称 $A$ 为 $f(x)$ 当 $x \\to x_0$ 时的极限，记作 $\\lim_{x \\to x_0} f(x) = A$。

### 常用技巧

1. **夹逼定理**：若 $g(x) \\le f(x) \\le h(x)$ 且 $\\lim g = \\lim h = A$，则 $\\lim f = A$。
2. **等价无穷小**：$x \\to 0$ 时，$\\sin x \\sim x$，$\\ln(1+x) \\sim x$。

> 注意：等价替换只能在乘除因子中直接使用，加减法中需谨慎。

导数的定义式（块级公式）：

$$
f'(x) = \\lim_{h \\to 0} \\frac{f(x+h) - f(x)}{h}
$$

| 函数 | 极限 | 备注 |
| --- | --- | --- |
| $\\frac{\\sin x}{x}$ | 1 | $x \\to 0$ |
| $\\frac{1-\\cos x}{x^2}$ | $\\frac{1}{2}$ | $x \\to 0$ |

\`\`\`ts
function limit(f: (x: number) => number, x0: number): number {
	return f(x0);
}
\`\`\`

\`\`\`mermaid
graph LR
  A[读题] --> B[判断类型]
  B --> C[选择方法]
  C --> D[计算]
\`\`\`
`;

export function MarkdownSection() {
	return (
		<ShowcaseCard
			id="markdown"
			name="Markdown Renderer"
			note="迁移的 components/markdown：插件为 code / math / cjk / mermaid；用于验证标题、列表、引用、表格、代码块、公式与流程图。"
		>
			<div className="rounded-lg border bg-background p-4">
				<Markdown>{SAMPLE}</Markdown>
			</div>
		</ShowcaseCard>
	);
}
