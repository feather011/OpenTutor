import * as React from 'react';

import { Button } from '@/components/ui/button';

type GlobalErrorBoundaryProps = {
	children: React.ReactNode;
};

type GlobalErrorBoundaryState = {
	error: Error | null;
};

/**
 * Catches render-time failures anywhere below it and shows a recoverable
 * screen instead of a blank page. Route-level failures are handled separately
 * by `RouteErrorPage`.
 */
export class GlobalErrorBoundary extends React.Component<
	GlobalErrorBoundaryProps,
	GlobalErrorBoundaryState
> {
	state: GlobalErrorBoundaryState = { error: null };

	static getDerivedStateFromError(error: Error): GlobalErrorBoundaryState {
		return { error };
	}

	componentDidCatch(error: Error, info: React.ErrorInfo) {
		// No logging backend yet; keep the detail in the console for now.
		console.error('Unhandled error in the OpenTutor frontend:', error, info);
	}

	handleReset = () => {
		this.setState({ error: null });
	};

	render() {
		const { error } = this.state;
		if (!error) {
			return this.props.children;
		}

		return (
			<div className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
				<div className="flex flex-col gap-2">
					<h1 className="font-heading text-lg font-medium">页面出现了意外错误</h1>
					<p className="max-w-md text-sm text-muted-foreground">{error.message}</p>
				</div>
				<div className="flex items-center gap-2">
					<Button onClick={this.handleReset}>重试</Button>
					<Button variant="outline" onClick={() => window.location.reload()}>
						刷新页面
					</Button>
				</div>
			</div>
		);
	}
}
