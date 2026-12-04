import { computed, inject, Service, signal } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { AgentApiError, AgentClient } from '@wawjs/ai-client';
import { environment } from '../../../environments/environment';
import {
	type CatalogAgent,
	type InstalledAgent,
	ServerKeyError,
	type ServerRegistry,
} from './server.interface';

const STORAGE_KEY = 'ai-server.key';

function _loadKey(): string | null {
	try {
		return localStorage.getItem(STORAGE_KEY);
	} catch {
		return null;
	}
}

function _saveKey(key: string | null): void {
	try {
		if (key) {
			localStorage.setItem(STORAGE_KEY, key);
		} else {
			localStorage.removeItem(STORAGE_KEY);
		}
	} catch {
		// Storage can be blocked (private windows): the key then lasts for this visit only.
	}
}

/** The address of an agent's API on this site; nginx sends it to one of the agent's instances. */
export const agentUrl = (name: string) => `${environment.apiBase}/ai/agents/${name}`;

/**
 * This server: the server key, the installed agents (from /ai/agents.json, written by ai-server) and a
 * client per agent. The key is the one "sudo ai-server key" prints over SSH; it stays in this browser
 * and goes only to this server.
 */
@Service()
export class ServerService {
	private readonly _key = signal<string | null>(_loadKey());
	private readonly _registry = signal<ServerRegistry | null>(null);
	private readonly _clients = new Map<string, AgentClient>();

	readonly signedIn = computed(() => this._key() !== null);
	readonly agents = computed(() => this._registry()?.agents ?? null);

	/** Checks the key against the server and keeps it. */
	async signIn(key: string): Promise<void> {
		const trimmed = key.trim();
		const registry = await this._fetchRegistry(trimmed);
		// The registry may be served without nginx (development); an agent then checks the key itself.
		const first = registry.agents[0];

		if (first) {
			try {
				await new AgentClient({ url: agentUrl(first.name), token: trimmed }).info();
			} catch (error) {
				if (error instanceof AgentApiError && error.status === 401) {
					throw new ServerKeyError();
				}
				// Any other failure is the agent's, not the key's: the agents page shows it.
			}
		}

		this._clients.clear();
		this._key.set(trimmed);
		_saveKey(trimmed);
		this._registry.set(registry);
	}

	signOut(): void {
		this._clients.clear();
		this._key.set(null);
		this._registry.set(null);
		_saveKey(null);
	}

	/** Reads the installed agents again; a key the server no longer takes signs out. */
	async reload(): Promise<InstalledAgent[]> {
		const key = this._key();

		if (!key) {
			return [];
		}

		try {
			const registry = await this._fetchRegistry(key);
			this._registry.set(registry);
			return registry.agents;
		} catch (error) {
			if (error instanceof ServerKeyError) {
				this.signOut();
			}
			throw error;
		}
	}

	agent(name: string): InstalledAgent | undefined {
		return this.agents()?.find((agent) => agent.name === name);
	}

	/** The API client of an installed agent, with the server key as its token. */
	client(name: string): AgentClient {
		let client = this._clients.get(name);

		if (!client) {
			client = new AgentClient({ url: agentUrl(name), token: () => this._key() ?? '' });
			this._clients.set(name, client);
		}

		return client;
	}

	/** The agents of the ai.itkamianets.com catalog, for the install commands. */
	async catalog(): Promise<CatalogAgent[]> {
		const response = await fetch(environment.catalogUrl);

		if (!response.ok) {
			throw new Error(`The catalog answered ${response.status}.`);
		}

		const body = (await response.json()) as { agents?: CatalogAgent[] };
		return body.agents ?? [];
	}

	private async _fetchRegistry(key: string): Promise<ServerRegistry> {
		let response: Response;

		try {
			response = await fetch(`${environment.apiBase}/ai/agents.json`, {
				headers: { authorization: `Bearer ${key}` },
				cache: 'no-store',
			});
		} catch {
			throw new Error('The server did not answer. Check your connection and try again.');
		}

		if (response.status === 401) {
			throw new ServerKeyError();
		}
		if (!response.ok) {
			throw new Error(
				response.status === 404
					? 'This site has no agents list yet. Run "sudo ai-server init" on the server.'
					: `The server answered ${response.status}.`,
			);
		}

		return (await response.json()) as ServerRegistry;
	}
}

/** Pages of the server need the server key; without it they open the sign-in page. */
export const signedInGuard: CanActivateFn = (_route, state) => {
	const server = inject(ServerService);

	return server.signedIn()
		? true
		: inject(Router).createUrlTree(['/auth'], { queryParams: { next: state.url } });
};

export const signedOutGuard: CanActivateFn = () =>
	inject(ServerService).signedIn() ? inject(Router).createUrlTree(['/agents']) : true;
