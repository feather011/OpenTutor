import { expect, test, type Page } from '@playwright/test';

async function setRange(page: Page, name: string, value: string): Promise<void> {
	const slider = page.getByRole('slider', { name });
	await slider.evaluate((element, next) => {
		const input = element as HTMLInputElement;
		const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
		setter?.call(input, next);
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.dispatchEvent(new Event('change', { bubbles: true }));
	}, value);
}

function collectErrors(page: Page): string[] {
	const errors: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});
	page.on('pageerror', (error) => errors.push(error.message));
	return errors;
}

function collectRuntimeRequests(page: Page): string[] {
	const requests: string[] = [];
	page.on('request', (request) => {
		const url = request.url();
		if (new URL(url).pathname.startsWith('/api') || url.includes('agentscope')) {
			requests.push(url);
		}
	});
	return requests;
}

test.describe('开发专用交互实验预览', () => {
	test('数学：参数联动数值与图像', async ({ page }) => {
		const errors = collectErrors(page);
		const runtimeRequests = collectRuntimeRequests(page);
		await page.goto('/dev/exploration');
		await expect(page.getByRole('heading', { name: /交互实验预览/ })).toBeVisible();
		await expect(page.getByTestId('experiment-mathematics')).toHaveAttribute(
			'aria-pressed',
			'true',
		);

		const value = page.locator('[data-component-id="value_y"]');
		const chart = page.locator('[data-component-id="chart_y"]');
		await expect(value).toContainText('0.000');
		const chartBefore = await chart.textContent();

		await setRange(page, 'a', '2');
		await setRange(page, 'x', '2');
		await expect(value).toContainText('8.000');
		await expect.poll(async () => (await chart.textContent()) === chartBefore).toBe(false);
		expect(errors).toEqual([]);
		expect(runtimeRequests).toEqual([]);
	});

	test('物理：单步、播放、暂停、重置与参数快照', async ({ page }) => {
		const errors = collectErrors(page);
		const runtimeRequests = collectRuntimeRequests(page);
		await page.goto('/dev/exploration');
		await page.getByTestId('experiment-physics').click();

		const stepIndex = page.getByTestId('exploration-step-index');
		await expect(stepIndex).toContainText('步 0');
		await page.getByTestId('exploration-step').click();
		await expect(stepIndex).toContainText('步 1');
		await expect(page.locator('[data-component-id="value_velocity"]')).toContainText('0.980');

		await page.getByTestId('exploration-play').click();
		await expect
			.poll(async () => {
				const text = (await stepIndex.textContent()) ?? '';
				return Number(text.replace(/\D/g, ''));
			})
			.toBeGreaterThan(1);
		await page.getByTestId('exploration-play').click();
		const pausedAt = Number(((await stepIndex.textContent()) ?? '').replace(/\D/g, ''));
		await page.getByTestId('exploration-step').click();
		await expect(stepIndex).toContainText(`步 ${pausedAt + 1}`);

		await page.getByTestId('exploration-reset').click();
		await expect(stepIndex).toContainText('步 0');
		await expect(page.locator('[data-component-id="value_position"]')).toContainText('0.000');

		await setRange(page, '重力加速度', '3.6');
		await page.getByTestId('exploration-step').click();
		await expect(page.locator('[data-component-id="value_velocity"]')).toContainText('0.360');

		await page.getByText('位置与速度随步数变化').scrollIntoViewIfNeeded();
		await expect(page.getByText('位置与速度随步数变化')).toBeVisible();
		expect(errors).toEqual([]);
		expect(runtimeRequests).toEqual([]);
	});

	test('生物：假设、限制与声明式输出同步更新', async ({ page }) => {
		const errors = collectErrors(page);
		const runtimeRequests = collectRuntimeRequests(page);
		await page.goto('/dev/exploration');
		await page.getByTestId('experiment-biology').click();

		await expect(page.getByText('膜通透性在观察范围内视为常数。')).toBeVisible();
		await expect(page.getByText('不是完整的膜运输动力学模型。')).toBeVisible();
		await expect(page.locator('[data-component-id="value_flux"]')).toContainText('1.200');

		await setRange(page, '通透性', '0.5');
		await expect(page.locator('[data-component-id="value_flux"]')).toContainText('1.500');
		expect(errors).toEqual([]);
		expect(runtimeRequests).toEqual([]);
	});

	test('物理：播放到 maxSteps 后停止，重置后恢复', async ({ page }) => {
		await page.goto('/dev/exploration');
		await page.getByTestId('experiment-physics').click();
		await page.getByTestId('exploration-play').click();
		await expect(page.getByTestId('exploration-status')).toHaveText('step_limit', {
			timeout: 20_000,
		});
		await expect(page.getByTestId('exploration-step')).toBeDisabled();
		await expect(page.getByTestId('exploration-play')).toBeDisabled();
		await page.getByTestId('exploration-reset').click();
		await expect(page.getByTestId('exploration-status')).toHaveText('ok');
		await expect(page.getByTestId('exploration-step-index')).toContainText('步 0');
	});

	test('窄视口下布局与滚动可用', async ({ page }) => {
		await page.setViewportSize({ width: 900, height: 720 });
		await page.goto('/dev/exploration');
		await page.getByTestId('experiment-physics').click();
		await page.getByText('位置与速度随步数变化').scrollIntoViewIfNeeded();
		await expect(page.getByText('位置与速度随步数变化')).toBeVisible();
		const overflow = await page
			.getByTestId('exploration-preview-scroll')
			.evaluate((element) => element.scrollWidth - element.clientWidth);
		expect(overflow).toBeLessThanOrEqual(1);
	});
});
