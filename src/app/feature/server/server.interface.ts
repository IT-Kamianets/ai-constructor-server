/** An agent installed by ai-server, as /ai/agents.json lists it. */
export interface InstalledAgent {
	name: string;
	title?: string;
	description?: string;
	package: string;
	version: string;
	ports: number[];
	envPrefix?: string;
	env?: string[];
	addedAt: string;
	updatedAt: string;
}

export interface ServerRegistry {
	schemaVersion: number;
	agents: InstalledAgent[];
}

/** An agent of the ai.itkamianets.com catalog. */
export interface CatalogAgent {
	name: string;
	title?: string;
	package: string;
	port?: number;
	description?: string;
	envPrefix?: string;
	env?: string[];
}

export class ServerKeyError extends Error {
	constructor() {
		super('This is not the key of this server. Run "sudo ai-server key" on the server and paste what it prints.');
	}
}

/** The command that installs a catalog agent. */
export const addCommand = (name: string) => `sudo ai-server add ${name}`;

/** Catalog agents that are not installed yet. */
export function notInstalled(catalog: readonly CatalogAgent[], installed: readonly InstalledAgent[]): CatalogAgent[] {
	const names = new Set(installed.map((agent) => agent.name));
	const packages = new Set(installed.map((agent) => agent.package));
	return catalog.filter((agent) => !names.has(agent.name) && !packages.has(agent.package));
}
