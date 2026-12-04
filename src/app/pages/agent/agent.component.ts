import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { type AgentInfo, describeError } from '@wawjs/ai-client';
import { AiProjectsComponent } from '@wawjs/ai-ngx';
import { TranslateDirective, TranslateService } from '@wawjs/ngx-translate';
import { ServerService } from '../../feature/server/server.service';
import { CommandComponent } from '../../shared/command/command.component';

/** One agent: whether it answers, the commands that manage it over SSH, and its projects and sessions. */
@Component({
	imports: [RouterLink, TranslateDirective, CommandComponent, AiProjectsComponent],
	template: `
		<div class="app-page max-w-4xl">
			<a class="theme-focus inline-flex min-h-11 items-center gap-1 text-sm text-[var(--c-text)]" routerLink="/agents">
				<span class="material-symbols-outlined text-[18px]" aria-hidden="true">arrow_back</span>
				<span translate>Agents</span>
			</a>

			@if (agent(); as installed) {
				<section class="app-card mt-2 p-6" aria-labelledby="agent-title">
					<div class="flex flex-wrap items-start justify-between gap-3">
						<div>
							<h1 id="agent-title" class="text-3xl font-semibold tracking-[-0.03em] text-[var(--c-text-strong)]">
								{{ installed.title || installed.name }}
							</h1>
							<p class="mono mt-1 text-sm text-[var(--c-text)]">
								{{ installed.package }} {{ installed.version }} · {{ instances(installed.ports.length) }}
							</p>
						</div>
						@if (info(); as answer) {
							<span class="app-badge app-badge--success">
								<span translate>Answers</span>&nbsp;·&nbsp;<span class="mono">{{ answer.model }}</span>
							</span>
						} @else if (infoError()) {
							<span class="app-badge app-badge--danger" translate>Not answering</span>
						}
					</div>
					@if (installed.description) {
						<p class="mt-4 leading-7 text-[var(--c-text)]">{{ installed.description }}</p>
					}
					@if (infoError(); as message) {
						<div class="app-alert mt-4" role="alert">
							<p>{{ message }}</p>
							<p class="mt-2" translate>Its journal tells why:</p>
							<div class="mt-2"><app-command [command]="'sudo ai-server logs ' + name()" /></div>
						</div>
					}
					@if (info(); as answer) {
						<p class="mt-4 text-sm text-[var(--c-text)]">
							{{ answer.tools.length }} <span [translate]="answer.tools.length === 1 ? 'tool' : 'tools'"></span>:
							<span class="mono">{{ toolNames() }}</span>
						</p>
					}

					<details class="mt-6">
						<summary class="theme-focus min-h-11 cursor-pointer py-2 font-semibold text-[var(--c-text-strong)]" translate>
							Manage over SSH
						</summary>
						<dl class="mt-2 grid gap-4">
							@for (item of commands(); track item.command) {
								<div class="grid gap-2">
									<dt class="text-sm text-[var(--c-text)]">{{ item.label }}</dt>
									<dd class="m-0"><app-command [command]="item.command" /></dd>
								</div>
							}
						</dl>
					</details>
				</section>

				<div class="mt-8">
					<ai-projects
						[client]="client()"
						[agentName]="installed.title || installed.name"
						[sessionPath]="'/agents/' + name() + '/sessions/'"
						(open)="openSession($event)"
					/>
				</div>
			} @else if (missing()) {
				<div class="app-card mt-2 p-6">
					<h1 class="text-2xl font-semibold text-[var(--c-text-strong)]" translate>No such agent on this server</h1>
					<p class="mt-2 text-[var(--c-text)]">
						<span translate>Install it over SSH:</span>
					</p>
					<div class="mt-3"><app-command [command]="'sudo ai-server add ' + name()" /></div>
				</div>
			} @else {
				<p class="app-hint mt-6" role="status" translate>Loading agents...</p>
			}
		</div>
	`,
})
export class AgentComponent {
	/** From the route: /agents/:name. */
	readonly name = input.required<string>();

	private readonly _server = inject(ServerService);
	private readonly _router = inject(Router);
	private readonly _translate = inject(TranslateService);

	protected readonly agent = computed(() => this._server.agent(this.name()));
	protected readonly missing = computed(() => this._server.agents() !== null && !this.agent());
	protected readonly client = computed(() => this._server.client(this.name()));
	protected readonly info = signal<AgentInfo | null>(null);
	protected readonly infoError = signal<string | null>(null);
	protected readonly toolNames = computed(() => (this.info()?.tools ?? []).map((tool) => tool.name).join(', '));
	protected readonly commands = computed(() => {
		const name = this.name();
		const installed = this.agent();
		const needed = installed?.env?.length ? installed.env : ['ANTHROPIC_API_KEY'];
		return [
			{ label: this._t('Update to the newest version'), command: `sudo ai-server update ${name}` },
			{ label: this._t('Set its model key or settings, then restart'), command: `sudo ai-server env ${name} ${needed[0]}=...` },
			{ label: this._t('Run more instances (balanced by nginx)'), command: `sudo ai-server scale ${name} 2` },
			{ label: this._t('Read its journal'), command: `sudo ai-server logs ${name} -f` },
			{ label: this._t('Restart'), command: `sudo ai-server restart ${name}` },
			{ label: this._t('Uninstall (sessions and projects stay; --purge deletes them)'), command: `sudo ai-server remove ${name}` },
		];
	});

	constructor() {
		if (this._server.agents() === null) {
			void this._server.reload().catch(() => undefined);
		}

		effect(() => {
			const client = this.client();
			untracked(() => {
				this.info.set(null);
				this.infoError.set(null);
				client.info().then(
					(info) => this.info.set(info),
					(error: unknown) => this.infoError.set(describeError(error)),
				);
			});
		});
	}

	protected openSession(id: string): void {
		void this._router.navigate(['/agents', this.name(), 'sessions', id]);
	}

	protected instances(count: number): string {
		return count === 1 ? this._t('1 instance') : `${count} ${this._t('instances')}`;
	}

	private _t(text: string): string {
		return this._translate.translate(text)();
	}
}
