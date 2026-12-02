// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ExplorationPreviewPage } from '@/dev/exploration/ExplorationPreviewPage';

function numeric(container: HTMLElement, id: string) {
	return within(container.querySelector(`[data-component-id="${id}"]`) as HTMLElement);
}

afterEach(() => {
	cleanup();
});

describe('development exploration preview', () => {
	it('drives the mathematics experiment through parameter changes', () => {
		const { container } = render(<ExplorationPreviewPage />);
		expect(screen.getByRole('heading', { name: /交互实验预览/ })).toBeTruthy();
		expect(screen.getByText('a、b、c 是常数，x 取实数。')).toBeTruthy();
		expect(screen.getByText('来源状态：维护模板')).toBeTruthy();
		expect(numeric(container, 'value_y').getByText('0.000')).toBeTruthy();
		const chart = container.querySelector('[data-component-id="chart_y"]') as HTMLElement;
		const before = chart.textContent;
		fireEvent.change(screen.getByRole('slider', { name: 'a' }), { target: { value: '2' } });
		fireEvent.change(screen.getByRole('slider', { name: 'x' }), { target: { value: '2' } });
		expect(numeric(container, 'value_y').getByText('8.000')).toBeTruthy();
		expect(chart.textContent).not.toBe(before);
	});

	it('steps, resets and shows physics state', () => {
		const { container } = render(<ExplorationPreviewPage />);
		fireEvent.click(screen.getByTestId('experiment-physics'));
		expect(screen.getByTestId('exploration-step-index').textContent).toContain('0');
		expect(screen.getAllByText(/m\/s/).length).toBeGreaterThan(0);
		expect(screen.getByText('来源状态：维护模板')).toBeTruthy();
		fireEvent.click(screen.getByTestId('exploration-step'));
		expect(screen.getByTestId('exploration-step-index').textContent).toContain('1');
		expect(numeric(container, 'value_velocity').getByText(/0\.980/)).toBeTruthy();
		fireEvent.click(screen.getByTestId('exploration-reset'));
		expect(screen.getByTestId('exploration-step-index').textContent).toContain('0');
		expect(numeric(container, 'value_position').getByText(/0\.000/)).toBeTruthy();
	});

	it('shows the biology model, assumptions and live output', () => {
		const { container } = render(<ExplorationPreviewPage />);
		fireEvent.click(screen.getByTestId('experiment-biology'));
		expect(screen.getByText('膜通透性在观察范围内视为常数。')).toBeTruthy();
		expect(screen.getByText('不是完整的膜运输动力学模型。')).toBeTruthy();
		expect(numeric(container, 'value_flux').getByText(/1\.200/)).toBeTruthy();
		fireEvent.change(screen.getByRole('slider', { name: '通透性' }), {
			target: { value: '0.5' },
		});
		expect(numeric(container, 'value_flux').getByText(/1\.500/)).toBeTruthy();
	});

	it('renders runtime controls for the selected experiment', () => {
		render(<ExplorationPreviewPage />);
		expect(screen.getByTestId('exploration-status').textContent).toBe('ok');
		expect(screen.getByTestId('exploration-step')).toBeTruthy();
		expect(screen.getByTestId('exploration-play')).toBeTruthy();
		expect(screen.getByTestId('exploration-reset')).toBeTruthy();
	});
});
