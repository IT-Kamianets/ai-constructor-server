/**
 * The ai-server commands. Each one leaves the machine consistent: the registry, the systemd units and
 * the nginx config always describe the same agents.
 */
import { randomBytes } from 'node:crypto';
import { posix } from 'node:path';
import { emptyRegistry, envFileText, type InstalledAgent, nginxConfText, parseEnv, type Registry, unitFileText, updateEnv } from './files.js';
import {
	CATALOG_URL,
	DATA_ROOT,
	dataDir,
	envFile,
	ETC,
	FIRST_FREE_PORT,
	instanceUnit,
	KEY_FILE,
	NAME_PATTERN,
	NGINX_FILE,
	OPT_ROOT,
	optDir,
	REGISTRY_FILE,
	unitFile,
	unitName,
	USER,
	WORK_ROOT,
	workDir,
} from './layout.js';
import { CommandError, type System } from './system.js';

/** An agent of the catalog at ai.itkamianets.com/agents.json. */
export interface CatalogAgent {
	name: string;
	title?: string;
	package: string;
	port?: number;
	description?: string;
	envPrefix?: string;
	env?: string[];
}

export class UsageError extends Error {}

const now = () => new Date().toISOString();
const newKey = () => randomBytes(32).toString('base64url');
const PACKAGE_PATTERN = /^(@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;

function requireRoot(sys: System): void {
	if (!sys.isRoot) throw new UsageError('ai-server changes system files: run it with sudo.');
}

export async function readRegistry(sys: System): Promise<Registry> {
	const text = await sys.read(REGISTRY_FILE);
	return text ? (JSON.parse(text) as Registry) : emptyRegistry();
}

async function writeRegistry(sys: System, registry: Registry): Promise<void> {
	registry.agents.sort((a, b) => a.name.localeCompare(b.name));
	// Readable by nginx, which serves it to the web app after checking the server key.
	await sys.write(REGISTRY_FILE, `${JSON.stringify(registry, null, 2)}\n`, { mode: 0o644 });
}

async function readKey(sys: System): Promise<string | null> {
	const key = (await sys.read(KEY_FILE))?.trim();
	return key && key.length >= 32 ? key : null;
}

async function writeKey(sys: System, key: string): Promise<void> {
	// Agents read it as their token (group ai); nobody else may.
	await sys.write(KEY_FILE, `${key}\n`, { mode: 0o640, owner: `root:${USER}` });
}

/** Writes the nginx config, checks it with nginx -t and reloads; a config nginx refuses is rolled back. */
async function applyNginx(sys: System, registry: Registry): Promise<void> {
	const key = await readKey(sys);
	if (!key) throw new UsageError('No server key yet: run "sudo ai-server init" first.');
	const before = await sys.read(NGINX_FILE);
	await sys.write(NGINX_FILE, nginxConfText(registry, key), { mode: 0o600 });
	const test = await sys.run('nginx', ['-t']);
	if (test.code !== 0) {
		if (before === null) await sys.remove(NGINX_FILE);
		else await sys.write(NGINX_FILE, before, { mode: 0o600 });
		throw new CommandError(`nginx refused the new config, the old one is back:\n${(test.stderr || test.stdout).trim()}`);
	}
	await sys.must('systemctl', ['reload-or-restart', 'nginx']);
}

async function ensureUser(sys: System): Promise<void> {
	if ((await sys.run('id', ['-u', USER])).code === 0) return;
	await sys.must('useradd', ['--system', '--home-dir', DATA_ROOT, '--no-create-home', '--shell', '/usr/sbin/nologin', USER]);
}

/**
 * Prepares the machine: the ai user, the folders, the server key, an empty registry and the nginx
 * config. Safe to run again; setup.sh runs it.
 */
export async function init(sys: System): Promise<void> {
	requireRoot(sys);
	await ensureUser(sys);
	await sys.mkdir(ETC, { mode: 0o755 });
	await sys.mkdir(OPT_ROOT, { mode: 0o755 });
	await sys.mkdir(DATA_ROOT, { mode: 0o750, owner: `${USER}:${USER}` });
	await sys.mkdir(WORK_ROOT, { mode: 0o750, owner: `${USER}:${USER}` });
	if (!(await readKey(sys))) {
		await writeKey(sys, newKey());
		sys.log('Made the server key. Show it with: sudo ai-server key');
	}
	const registry = await readRegistry(sys);
	await writeRegistry(sys, registry);
	await applyNginx(sys, registry);
	sys.log('ai-server is ready. Add an agent with: sudo ai-server add <name>');
}

export async function fetchCatalog(sys: System, url = process.env.AI_SERVER_CATALOG || CATALOG_URL): Promise<CatalogAgent[]> {
	const response = await sys.fetch(url);
	if (!response.ok) throw new CommandError(`The catalog at ${url} answered ${response.status}.`);
	const body = (await response.json()) as { agents?: CatalogAgent[] };
	return body.agents ?? [];
}

/** What to install: a catalog agent by name, or any npm package. */
export async function resolveAgent(sys: System, ref: string, name?: string): Promise<CatalogAgent> {
	let catalog: CatalogAgent[] = [];
	let catalogError: unknown;
	try {
		catalog = await fetchCatalog(sys);
	} catch (error) {
		catalogError = error;
	}
	const known = catalog.find((a) => a.name === ref) ?? catalog.find((a) => a.package === ref);
	if (known) return { ...known, ...(name ? { name } : {}) };
	if (!ref.startsWith('@') && !ref.includes('/') && catalogError && !name) {
		throw new CommandError(`Could not read the catalog (${catalogError instanceof Error ? catalogError.message : String(catalogError)}). Give the npm package instead.`);
	}
	if (!PACKAGE_PATTERN.test(ref)) throw new UsageError(`"${ref}" is neither a catalog agent nor an npm package name.`);
	if (!ref.startsWith('@') && !catalogError && !name && catalog.length) {
		// A plain word that is not in the catalog is most likely a typo.
		const names = catalog.map((a) => a.name).join(', ');
		throw new UsageError(`"${ref}" is not in the catalog (${names}). For your own package give its npm name with --name, or a scoped name.`);
	}
	return { name: name ?? ref.replace(/^@[^/]+\//, '').replace(/-cli$/, ''), package: ref };
}

/** count free ports from start, skipping the ports of other agents. */
export function freePorts(registry: Registry, start: number, count: number, except?: string): number[] {
	const used = new Set(registry.agents.filter((a) => a.name !== except).flatMap((a) => a.ports));
	const ports: number[] = [];
	for (let port = start; ports.length < count && port < 65536; port++) if (!used.has(port)) ports.push(port);
	return ports;
}

/** Installs the package (or its newest version) into the agent's code folder; returns its version and command. */
async function install(sys: System, name: string, pkg: string): Promise<{ version: string; bin: string }> {
	const dir = optDir(name);
	await sys.mkdir(dir, { mode: 0o755 });
	if (!(await sys.read(`${dir}/package.json`))) {
		await sys.write(`${dir}/package.json`, `${JSON.stringify({ name: `ai-server-${name}`, private: true }, null, 2)}\n`);
	}
	sys.log(`Installing ${pkg} ...`);
	await sys.must('npm', ['install', '--prefix', dir, '--omit=dev', '--no-audit', '--no-fund', `${pkg}@latest`]);
	const manifestText = await sys.read(`${dir}/node_modules/${pkg}/package.json`);
	if (!manifestText) throw new CommandError(`${pkg} did not install into ${dir}.`);
	const manifest = JSON.parse(manifestText) as { version: string; bin?: string | Record<string, string> };
	const bins = typeof manifest.bin === 'string' ? { [name]: manifest.bin } : (manifest.bin ?? {});
	const script = bins[name] ?? Object.values(bins)[0];
	if (!script) throw new CommandError(`${pkg} has no command (no "bin" in its package.json), so it is not an agent ai-server can start.`);
	return { version: manifest.version, bin: posix.normalize(`node_modules/${pkg}/${script}`) };
}

async function startInstances(sys: System, name: string, ports: number[]): Promise<void> {
	for (const port of ports) await sys.must('systemctl', ['enable', '--now', instanceUnit(name, port)]);
}

async function stopInstances(sys: System, name: string, ports: number[]): Promise<void> {
	for (const port of ports) await sys.run('systemctl', ['disable', '--now', instanceUnit(name, port)]);
}

async function restartInstances(sys: System, agent: InstalledAgent): Promise<void> {
	for (const port of agent.ports) await sys.must('systemctl', ['restart', instanceUnit(agent.name, port)]);
}

function findAgent(registry: Registry, name: string): InstalledAgent {
	const agent = registry.agents.find((a) => a.name === name);
	if (!agent) {
		const names = registry.agents.map((a) => a.name);
		throw new UsageError(`No agent "${name}" on this server.${names.length ? ` Installed: ${names.join(', ')}.` : ' "sudo ai-server add <name>" installs one.'}`);
	}
	return agent;
}

export interface AddOptions {
	instances?: number;
	port?: number;
	name?: string;
}

export async function add(sys: System, ref: string, options: AddOptions = {}): Promise<InstalledAgent> {
	requireRoot(sys);
	const instances = options.instances ?? 1;
	if (!Number.isInteger(instances) || instances < 1 || instances > 32) throw new UsageError('--instances must be 1 to 32.');
	if (!(await readKey(sys))) await init(sys);
	const target = await resolveAgent(sys, ref, options.name);
	if (!NAME_PATTERN.test(target.name)) throw new UsageError(`"${target.name}" cannot be an agent name: use lowercase letters, digits and dashes (--name).`);
	const registry = await readRegistry(sys);
	if (registry.agents.some((a) => a.name === target.name)) {
		throw new UsageError(`${target.name} is already installed. "sudo ai-server update ${target.name}" updates it; "sudo ai-server scale ${target.name} <n>" changes its instances.`);
	}

	const { version, bin } = await install(sys, target.name, target.package);
	await sys.mkdir(dataDir(target.name), { mode: 0o750, owner: `${USER}:${USER}` });
	await sys.mkdir(workDir(target.name), { mode: 0o750, owner: `${USER}:${USER}` });
	const agent: InstalledAgent = {
		name: target.name,
		...(target.title ? { title: target.title } : {}),
		...(target.description ? { description: target.description } : {}),
		package: target.package,
		version,
		bin,
		ports: freePorts(registry, options.port ?? target.port ?? FIRST_FREE_PORT, instances),
		...(target.envPrefix ? { envPrefix: target.envPrefix } : {}),
		...(target.env?.length ? { env: target.env } : {}),
		addedAt: now(),
		updatedAt: now(),
	};
	if ((await sys.read(envFile(agent.name))) === null) {
		await sys.write(envFile(agent.name), envFileText(agent), { mode: 0o640, owner: `root:${USER}` });
	}
	await sys.write(unitFile(agent.name), unitFileText(agent, sys.node));
	await sys.must('systemctl', ['daemon-reload']);

	registry.agents.push(agent);
	try {
		await applyNginx(sys, registry);
	} catch (error) {
		// Leave nothing half installed: the settings file stays, as it may hold keys already.
		await sys.remove(unitFile(agent.name));
		await sys.remove(optDir(agent.name));
		await sys.run('systemctl', ['daemon-reload']);
		throw error;
	}
	await writeRegistry(sys, registry);
	await startInstances(sys, agent.name, agent.ports);

	sys.log(`${agent.name} ${agent.version} runs on port${agent.ports.length > 1 ? 's' : ''} ${agent.ports.join(', ')}.`);
	const values = parseEnv((await sys.read(envFile(agent.name))) ?? '').values;
	const missing = (agent.env ?? []).filter((k) => !values.get(k));
	if (missing.length) sys.log(`Set what it needs, then it can answer: sudo ai-server env ${agent.name} ${missing.map((k) => `${k}=...`).join(' ')}`);
	else if (!agent.env) sys.log(`If it needs a model key, set it with: sudo ai-server env ${agent.name} KEY=VALUE`);
	return agent;
}

export async function remove(sys: System, name: string, options: { purge?: boolean } = {}): Promise<void> {
	requireRoot(sys);
	const registry = await readRegistry(sys);
	const agent = findAgent(registry, name);
	await stopInstances(sys, name, agent.ports);
	await sys.remove(unitFile(name));
	await sys.must('systemctl', ['daemon-reload']);
	registry.agents = registry.agents.filter((a) => a.name !== name);
	await applyNginx(sys, registry);
	await writeRegistry(sys, registry);
	await sys.remove(optDir(name));
	if (options.purge) {
		for (const path of [dataDir(name), workDir(name), envFile(name)]) await sys.remove(path);
		sys.log(`Removed ${name} with its sessions, projects, project folders and environment.`);
	} else {
		sys.log(`Removed ${name}. Its sessions and projects stay in ${dataDir(name)}, project folders in ${workDir(name)} and settings in ${envFile(name)}; --purge deletes them.`);
	}
}

/** Installs the newest version of one agent (or all) and restarts its instances. */
export async function update(sys: System, name?: string): Promise<void> {
	requireRoot(sys);
	const registry = await readRegistry(sys);
	const agents = name ? [findAgent(registry, name)] : registry.agents;
	if (!agents.length) return void sys.log('No agents to update.');
	for (const agent of agents) {
		const before = agent.version;
		const { version, bin } = await install(sys, agent.name, agent.package);
		const binChanged = bin !== agent.bin;
		Object.assign(agent, { version, bin, updatedAt: now() });
		if (binChanged) {
			await sys.write(unitFile(agent.name), unitFileText(agent, sys.node));
			await sys.must('systemctl', ['daemon-reload']);
		}
		await writeRegistry(sys, registry);
		await restartInstances(sys, agent);
		sys.log(before === version ? `${agent.name} ${version} is the newest; restarted.` : `${agent.name} ${before} -> ${version}, restarted.`);
	}
}

/** Changes how many instances of an agent run; new ones get free ports after its first. */
export async function scale(sys: System, name: string, instances: number): Promise<void> {
	requireRoot(sys);
	if (!Number.isInteger(instances) || instances < 1 || instances > 32) throw new UsageError('The number of instances must be 1 to 32.');
	const registry = await readRegistry(sys);
	const agent = findAgent(registry, name);
	const keep = agent.ports.slice(0, instances);
	const extra = instances > keep.length ? freePorts(registry, Math.max(...agent.ports) + 1, instances - keep.length, name) : [];
	const dropped = agent.ports.slice(instances);
	agent.ports = [...keep, ...extra];
	agent.updatedAt = now();
	await startInstances(sys, name, extra);
	await applyNginx(sys, registry);
	await writeRegistry(sys, registry);
	await stopInstances(sys, name, dropped);
	sys.log(`${name} runs ${instances} instance${instances > 1 ? 's' : ''}: ports ${agent.ports.join(', ')}.`);
}

/** The installed agents with how many of their instances run. */
export async function list(sys: System): Promise<Array<InstalledAgent & { running: number }>> {
	const registry = await readRegistry(sys);
	const out = [];
	for (const agent of registry.agents) {
		let running = 0;
		for (const port of agent.ports) if ((await sys.run('systemctl', ['is-active', '--quiet', instanceUnit(agent.name, port)])).code === 0) running++;
		out.push({ ...agent, running });
	}
	return out;
}

/** Prints the server key, or makes a new one: nginx and every agent switch to it. */
export async function key(sys: System, options: { renew?: boolean } = {}): Promise<string> {
	requireRoot(sys);
	if (!options.renew) {
		const current = await readKey(sys);
		if (!current) throw new UsageError('No server key yet: run "sudo ai-server init" first.');
		return current;
	}
	const next = newKey();
	await writeKey(sys, next);
	const registry = await readRegistry(sys);
	await applyNginx(sys, registry);
	for (const agent of registry.agents) await restartInstances(sys, agent);
	return next;
}

/** Shows an agent's variables (values hidden) or changes them and restarts its instances. */
export async function env(sys: System, name: string, assignments: string[], unset: string[] = []): Promise<string[]> {
	requireRoot(sys);
	const registry = await readRegistry(sys);
	const agent = findAgent(registry, name);
	const file = envFile(name);
	const text = (await sys.read(file)) ?? envFileText(agent);
	if (!assignments.length && !unset.length) {
		return [...parseEnv(text).values.keys()].map((k) => `${k}=(set)`);
	}
	const set: Record<string, string> = {};
	for (const assignment of assignments) {
		const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(assignment);
		if (!match) throw new UsageError(`"${assignment}" is not KEY=VALUE.`);
		if (/[\r\n]/.test(match[2])) throw new UsageError(`${match[1]}: a value cannot have line breaks.`);
		set[match[1]] = match[2];
	}
	await sys.write(file, updateEnv(text, set, unset), { mode: 0o640, owner: `root:${USER}` });
	await restartInstances(sys, agent);
	const changed = [...Object.keys(set), ...unset.map((k) => `${k} (removed)`)];
	sys.log(`${name}: ${changed.join(', ')}. Restarted.`);
	return changed;
}

export async function restart(sys: System, name: string): Promise<void> {
	requireRoot(sys);
	const agent = findAgent(await readRegistry(sys), name);
	await restartInstances(sys, agent);
	sys.log(`${name} restarted.`);
}

/** The agent's journal, all instances together. */
export async function logs(sys: System, name: string, options: { follow?: boolean; lines?: number } = {}): Promise<number> {
	findAgent(await readRegistry(sys), name);
	return sys.interactive('journalctl', ['-u', `${unitName(name)}*`, '-n', String(options.lines ?? 100), '--no-pager', ...(options.follow ? ['-f'] : [])]);
}
