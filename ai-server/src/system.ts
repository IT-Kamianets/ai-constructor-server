/**
 * Everything ai-server does to the machine goes through here: files under an optional root folder
 * (tests use a temporary one) and commands through a runner (tests record them instead).
 */
import { execFile, spawn } from 'node:child_process';
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export interface RunResult {
	code: number;
	stdout: string;
	stderr: string;
}

/** Runs a command and returns its result; it does not throw on a non-zero exit code. */
export type Runner = (command: string, args: string[]) => Promise<RunResult>;

export const execRunner: Runner = (command, args) =>
	new Promise((resolve) => {
		execFile(command, args, { maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) => {
			const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
			resolve({ code, stdout: String(stdout), stderr: String(stderr || (error && !stderr ? error.message : '')) });
		});
	});

export class CommandError extends Error {}

export interface SystemOptions {
	/** Prefix for every path (tests); empty on a real server. */
	root?: string;
	runner?: Runner;
	/** Where messages go; console.log by default. */
	log?: (message: string) => void;
	fetch?: typeof fetch;
	/** The node binary the units start; process.execPath by default. */
	node?: string;
	/** True when ai-server may change the machine (root). */
	isRoot?: boolean;
}

export class System {
	readonly root: string;
	readonly runner: Runner;
	readonly log: (message: string) => void;
	readonly fetch: typeof fetch;
	readonly node: string;
	readonly isRoot: boolean;

	constructor(options: SystemOptions = {}) {
		this.root = options.root ?? '';
		this.runner = options.runner ?? execRunner;
		this.log = options.log ?? ((message) => console.log(message));
		this.fetch = options.fetch ?? globalThis.fetch;
		this.node = options.node ?? process.execPath;
		this.isRoot = options.isRoot ?? process.getuid?.() === 0;
	}

	/** The real path for file operations. */
	path(path: string): string {
		return this.root ? join(this.root, path) : path;
	}

	async read(path: string): Promise<string | null> {
		try {
			return await readFile(this.path(path), 'utf8');
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
			throw error;
		}
	}

	/** Writes atomically (a temporary file, then rename), with the mode and owner given. */
	async write(path: string, content: string, options: { mode?: number; owner?: string } = {}): Promise<void> {
		const target = this.path(path);
		await mkdir(dirname(target), { recursive: true });
		const temporary = `${target}.ai-server-${process.pid}`;
		await writeFile(temporary, content, { mode: options.mode ?? 0o644 });
		await chmod(temporary, options.mode ?? 0o644);
		// Under a test root the command is only recorded, with the path the server would use.
		if (options.owner) await this.must('chown', [options.owner, this.root ? path : temporary]);
		await rename(temporary, target);
	}

	async mkdir(path: string, options: { mode?: number; owner?: string } = {}): Promise<void> {
		await mkdir(this.path(path), { recursive: true, mode: options.mode ?? 0o755 });
		await chmod(this.path(path), options.mode ?? 0o755);
		if (options.owner) await this.must('chown', [options.owner, path]);
	}

	async remove(path: string): Promise<void> {
		await rm(this.path(path), { recursive: true, force: true });
	}

	/** Runs a command and returns its result. */
	run(command: string, args: string[]): Promise<RunResult> {
		return this.runner(command, args);
	}

	/** Runs a command and throws with its output when it fails. */
	async must(command: string, args: string[]): Promise<string> {
		const result = await this.runner(command, args);
		if (result.code !== 0) {
			const output = (result.stderr || result.stdout).trim();
			throw new CommandError(`${command} ${args.join(' ')} failed${output ? `:\n${output}` : '.'}`);
		}
		return result.stdout;
	}

	/** Runs a command with the terminal attached (logs, npm progress). */
	interactive(command: string, args: string[]): Promise<number> {
		if (this.root) return this.run(command, args).then((r) => r.code);
		return new Promise((resolve) => {
			const child = spawn(command, args, { stdio: 'inherit' });
			child.on('exit', (code) => resolve(code ?? 1));
			child.on('error', () => resolve(1));
		});
	}
}
