import { Outlet } from 'react-router-dom';

import { AppSidebar } from '@/components/layout/AppSidebar';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';

/**
 * The application shell: a collapsible sidebar plus the routed content area.
 * Business pages are rendered into the inset through the router outlet.
 *
 * The mobile bar lives outside the sidebar on purpose: on narrow viewports the
 * sidebar is a closed sheet, so a trigger inside it would be unreachable.
 */
export function AppLayout() {
	return (
		<SidebarProvider>
			<AppSidebar />
			<SidebarInset>
				<div
					data-testid="mobile-app-bar"
					className="sticky top-0 z-40 flex items-center gap-2 border-b bg-background/95 px-3 py-2 backdrop-blur md:hidden"
				>
					<SidebarTrigger data-testid="mobile-nav-trigger" />
					<span className="font-heading text-sm font-medium">OpenTutor</span>
				</div>
				<Outlet />
			</SidebarInset>
		</SidebarProvider>
	);
}
