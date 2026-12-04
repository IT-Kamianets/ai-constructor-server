/**
 * The files ai-server writes, as pure functions of the registry, so tests can read them.
 */
import { dataDir, envFile, KEY_FILE, optDir, USER, workDir } from './layout.js';

/** One installed agent. The registry is served to the web app, so it never holds secrets. */
export interface InstalledAgent {
	name: string;
	/** Shown in the web app, such as "wawCode". */
	title?: string;
	description?: string;
	/** The npm package it was installed from. */
	package: string;
	version: string;
	/** The command's script, relative to the agent's code folder. */
	bin: string;
	/** One port per instance, all on 127.0.0.1. */
	ports: number[];
	/** The agent's environment prefix (WAW_CODE), when the catalog knows it. */
	envPrefix?: string;
	/** Environment variables the agent needs, such as ANTHROPIC_API_KEY. */
	env?: string[];
	addedAt: string;
	updatedAt: string;
}

export interface Registry {
	schemaVersion: 1;
	agents: InstalledAgent[];
}

export const emptyRegistry = (): Registry => ({ schemaVersion: 1, agents: [] });

const HEADER = 'Written by ai-server. Do not edit: change it with "sudo ai-server ..." instead.';

/**
 * The systemd template unit of an agent; `systemctl enable --now ai-<name>@<port>` starts an
 * instance. The flags are the CLI Agent starter's, which every AI ITKP agent takes.
 */
export function unitFileText(agent: Pick<InstalledAgent, 'name' | 'package' | 'bin'>, node: string): string {
	const data = dataDir(agent.name);
	const work = workDir(agent.name);
	return `# ${HEADER}
# ${agent.name}: ${agent.package}
[Unit]
Description=AI agent ${agent.name} on port %i
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${USER}
Group=${USER}
WorkingDirectory=${work}
Environment=HOME=${data}
Environment=NODE_ENV=production
EnvironmentFile=-${envFile(agent.name)}
ExecStart=${node} ${optDir(agent.name)}/${agent.bin} --serve --port %i --home ${data} --workspaces ${work} --token-file ${KEY_FILE} --no-setup
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=full
ProtectHome=yes

[Install]
WantedBy=multi-user.target
`;
}

/**
 * The key as an anchored regex: a plain map key this long does not fit nginx's default hash buckets,
 * and regex keys are not hashed. The key is base64url; any other character is escaped all the same.
 */
const keyPattern = (key: string) => `"~^Bearer ${key.replace(/[^A-Za-z0-9_-]/g, (c) => `\\${c}`)}$"`;

/**
 * The http-context part of the nginx config: who carries the server key, which installed agent a
 * request is for, and one upstream per agent. The site's server block includes the snippet from
 * nginx/ai-server.conf, which uses these variables.
 */
export function nginxConfText(registry: Registry, key: string): string {
	const names = registry.agents.map((a) => a.name);
	const lines = [
		`# ${HEADER}`,
		'',
		'# Requests to /ai/ must carry the server key ("sudo ai-server key") as a bearer token.',
		'map $http_authorization $ai_authorized {',
		'\tdefault 0;',
		`\t${keyPattern(key)} 1;`,
		'}',
		'',
		'# The installed agent a request is for; empty for anything else.',
		'map $request_uri $ai_agent {',
		'\tdefault "";',
		...(names.length ? [`\t~^/ai/agents/(?<ai_name>${names.join('|')})/ $ai_name;`] : []),
		'}',
		'',
		'# Every request of one session goes to the same instance, so approvals and Stop reach its turn.',
		'map $request_uri $ai_session {',
		'\tdefault $request_id;',
		'\t~^/ai/agents/[^/]+/v1/sessions/(?<ai_session_id>[^/?]+) $ai_session_id;',
		'}',
	];
	for (const agent of registry.agents) {
		lines.push('', `upstream ai_${agent.name} {`, '\thash $ai_session consistent;');
		for (const port of agent.ports) lines.push(`\tserver 127.0.0.1:${port} max_fails=3 fail_timeout=10s;`);
		lines.push('\tkeepalive 16;', '}');
	}
	return `${lines.join('\n')}\n`;
}

/** The environment file of a new agent: comments that say what to set. */
export function envFileText(agent: Pick<InstalledAgent, 'name' | 'envPrefix' | 'env'>): string {
	const prefix = agent.envPrefix ?? agent.name.toUpperCase().replace(/-/g, '_');
	const needed = agent.env?.length ? agent.env : ['ANTHROPIC_API_KEY'];
	return `# Environment of the ${agent.name} agent. Set values with:
#   sudo ai-server env ${agent.name} KEY=VALUE
# which restarts its instances. Usually needed: ${needed.join(', ')}.
# Agent settings: ${prefix}_PROVIDER (ollama or anthropic), ${prefix}_MODEL.
`;
}

/** Reads KEY=VALUE lines, keeping comments in place. */
export function parseEnv(text: string): { lines: string[]; values: Map<string, string> } {
	const lines = text.split(/\r?\n/);
	if (lines.at(-1) === '') lines.pop();
	const values = new Map<string, string>();
	for (const line of lines) {
		const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
		if (match) values.set(match[1], match[2]);
	}
	return { lines, values };
}

/** Sets and removes variables, keeping comments and the order of the rest. */
export function updateEnv(text: string, set: Record<string, string>, unset: string[] = []): string {
	const { lines } = parseEnv(text);
	const pending = new Map(Object.entries(set));
	const out: string[] = [];
	for (const line of lines) {
		const match = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(line);
		if (!match) out.push(line);
		else if (unset.includes(match[1])) continue;
		else if (pending.has(match[1])) {
			out.push(`${match[1]}=${pending.get(match[1])}`);
			pending.delete(match[1]);
		} else out.push(line);
	}
	for (const [key, value] of pending) out.push(`${key}=${value}`);
	return `${out.join('\n')}\n`;
}
