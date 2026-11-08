import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import App from '@/App';
import { GlobalErrorBoundary } from '@/components/error/GlobalErrorBoundary';
import '@/styles/index.css';

const container = document.getElementById('root');
if (!container) {
	throw new Error('Root container #root was not found in index.html');
}

createRoot(container).render(
	<StrictMode>
		<GlobalErrorBoundary>
			<App />
		</GlobalErrorBoundary>
	</StrictMode>,
);
