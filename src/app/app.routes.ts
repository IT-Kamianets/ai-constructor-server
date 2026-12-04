import { Routes } from '@angular/router';
import { signedInGuard, signedOutGuard } from './feature/server/server.service';

const notFoundRoute = {
	data: { meta: { title: 'Page not found' } },
	loadComponent: () =>
		import('./pages/not-found/not-found.component').then((m) => m.NotFoundComponent),
};

// /ai/ belongs to nginx (the agents list and the agents' APIs), so no page lives there.
export const routes: Routes = [
	{ path: '', pathMatch: 'full', redirectTo: 'agents' },
	{
		path: 'auth',
		data: { meta: { title: 'Sign in' } },
		canActivate: [signedOutGuard],
		loadComponent: () => import('./pages/auth/auth.component').then((m) => m.AuthComponent),
	},
	{
		path: 'agents',
		data: { meta: { title: 'Agents' } },
		canActivate: [signedInGuard],
		loadComponent: () => import('./pages/agents/agents.component').then((m) => m.AgentsComponent),
	},
	{
		path: 'agents/:name',
		data: { meta: { title: 'Agent' } },
		canActivate: [signedInGuard],
		loadComponent: () => import('./pages/agent/agent.component').then((m) => m.AgentComponent),
	},
	{
		path: 'agents/:name/sessions/:id',
		data: { meta: { title: 'Session' } },
		canActivate: [signedInGuard],
		loadComponent: () =>
			import('./pages/session/session.component').then((m) => m.SessionComponent),
	},
	{ path: '404', ...notFoundRoute },
	{ path: '**', ...notFoundRoute },
];
