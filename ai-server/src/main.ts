/**
 * The ai-server command line: arguments to commands. cli.ts runs it.
 */
import { readFileSync } from 'node:fs';
import { add, env, init, key, list, logs, remove, restart, scale, update, UsageError } from './commands.js';
import { System } from './system.js';

const VERSION = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;

export const HELP = `ai-server: installs AI ITKP agents on this server (systemd + nginx)

Usage (as root, over SSH):
  sudo ai-server add <name | npm package> [--instances N] [--port P] [--name N]
                                     install an agent from the catalog or npm and start it
  sudo ai-server list                the agents, their versions, ports and running instances
  sudo ai-server update [name]       install the newest version and restart (all agents without a name)
  sudo ai-server scale <name> <N>    run N instances, balanced by nginx
  sudo ai-server env <name> [KEY=VALUE ...] [--unset KEY]
                                     show or change an agent's environment (provider keys), then restart
  sudo ai-server restart <name>      restart its instances
  sudo ai-server logs <name> [-f] [-n LINES]
                                     its journal, all instances together
  sudo ai-server remove <name> [--purge]
                                     stop and uninstall; --purge also deletes its sessions and folders
  sudo ai-server key [--new]         the server key the web app asks for; --new replaces it
  sudo ai-server init                prepare the server (setup.sh runs it)
  ai-server --help | --version

The catalog is https://ai.itkamianets.com/agents.json (AI_SERVER_CATALOG replaces it).`;

interface Parsed {
	words: string[];
	flags: Map<string, string | true>;
}

const VALUE_FLAGS = new Set(['--instances', '--port', '--name', '--unset', '-n']);

export function parseArgs(args: string[]): Parsed {
	const words: string[] = [];
	const flags = new Map<string, string | true>();
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		const eq = arg.startsWith('--') ? arg.indexOf('=') : -1;
		const flag = eq > 0 ? arg.slice(0, eq) : arg;
		if (VALUE_FLAGS.has(flag)) {
			const value = eq > 0 ? arg.slice(eq + 1) : args[++i];
			if (value === undefined) throw new UsageError(`${flag} needs a value.`);
			flags.set(flag, flag === '--unset' && flags.has(flag) ? `${flags.get(flag)},${value}` : value);
		} else if (arg.startsWith('-') && !/^[A-Za-z_][A-Za-z0-9_]*=/.test(arg)) {
			flags.set(arg, true);
		} else {
			words.push(arg);
		}
	}
	return { words, flags };
}

const int = (value: string | true | undefined, flag: string): number | undefined => {
	if (value === undefined) return undefined;
	const n = Number(value);
	if (value === true || !Number.isInteger(n)) throw new UsageError(`${flag} must be a whole number.`);
	return n;
};

export async function main(args: string[], sys = new System()): Promise<number> {
	const { words, flags } = parseArgs(args);
	const [command, ...rest] = words;
	if (flags.has('--version') || flags.has('-v')) return void sys.log(VERSION), 0;
	if (!command || flags.has('--help') || flags.has('-h') || command === 'help') return void sys.log(HELP), 0;
	const need = (n: number, usage: string) => {
		if (rest.length < n) throw new UsageError(`Usage: ${usage}`);
	};

	switch (command) {
		case 'init':
			await init(sys);
			return 0;
		case 'add':
			need(1, 'sudo ai-server add <name | npm package> [--instances N]');
			await add(sys, rest[0], {
				instances: int(flags.get('--instances'), '--instances'),
				port: int(flags.get('--port'), '--port'),
				...(typeof flags.get('--name') === 'string' ? { name: flags.get('--name') as string } : {}),
			});
			return 0;
		case 'remove':
			need(1, 'sudo ai-server remove <name> [--purge]');
			await remove(sys, rest[0], { purge: flags.has('--purge') });
			return 0;
		case 'update':
			await update(sys, rest[0]);
			return 0;
		case 'scale':
			need(2, 'sudo ai-server scale <name> <instances>');
			await scale(sys, rest[0], int(rest[1], 'instances')!);
			return 0;
		case 'list': {
			const agents = await list(sys);
			if (!agents.length) return void sys.log('No agents yet. Install one with: sudo ai-server add <name>'), 0;
			for (const a of agents) {
				sys.log(`${a.name.padEnd(16)} ${a.version.padEnd(10)} ${a.package.padEnd(28)} ports ${a.ports.join(',')}  running ${a.running}/${a.ports.length}`);
			}
			return 0;
		}
		case 'key':
			sys.log(await key(sys, { renew: flags.has('--new') }));
			if (flags.has('--new')) sys.log('The web app asks for this new key; the old one no longer works.');
			return 0;
		case 'env': {
			need(1, 'sudo ai-server env <name> [KEY=VALUE ...] [--unset KEY]');
			const unset = typeof flags.get('--unset') === 'string' ? (flags.get('--unset') as string).split(',') : [];
			const shown = await env(sys, rest[0], rest.slice(1), unset);
			if (rest.length === 1 && !unset.length) sys.log(shown.length ? shown.join('\n') : 'No variables set.');
			return 0;
		}
		case 'restart':
			need(1, 'sudo ai-server restart <name>');
			await restart(sys, rest[0]);
			return 0;
		case 'logs':
			need(1, 'sudo ai-server logs <name> [-f]');
			return logs(sys, rest[0], { follow: flags.has('-f') || flags.has('--follow'), lines: int(flags.get('-n'), '-n') });
		default:
			throw new UsageError(`Unknown command "${command}". Try ai-server --help.`);
	}
}
