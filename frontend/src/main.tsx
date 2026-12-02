import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import App from '@/App';
import { logAuthMode } from '@/auth/mode';
import { GlobalErrorBoundary } from '@/components/error/GlobalErrorBoundary';
import '@/styles/index.css';

// 启动即把身份模式打出来：前后端配置不一致时前端会全部 401，这一行让错配可查。
logAuthMode();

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
