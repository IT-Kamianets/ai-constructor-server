import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslateDirective, TranslateService } from '@wawjs/ngx-translate';
import { ButtonDirective } from '@wawjs/ngx-ui';
import { addCommand, type CatalogAgent, notInstalled } from '../../feature/server/server.interface';
import { ServerService } from '../../feature/server/server.service';
import { CommandComponent } from '../../shared/command/command.component';

/** The agents on this server, and the catalog agents with the command that installs each. */
@Component({
	imports: [RouterLink, ButtonDirective, TranslateDirective, CommandComponent],
	template: `
		<div class="app-page max-w-4xl">
			<div class="flex flex-wrap items-end justify-between gap-4">
				<div>
					<h1 class="text-3xl font-semibold tracking-[-0.03em] text-[var(--c-text-strong)]" translate>
						Agents
					</h1>
					<p class="mt-2 text-[var(--c-text)]" translate>The agents on this server.</p>
				</div>
				<button wbutton type="secondary" size="small" icon="refresh" [outlined]="true" [loading]="loading()" (wClick)="load()">
					<span translate>Refresh</span>
				</button>
			</div>

			@if (error(); as message) {
				<p class="app-alert mt-6" role="alert">{{ message }}</p>
			}

			@if (server.agents(); as agents) {
				@if (agents.length) {
					<ul class="mt-6 grid gap-4 sm:grid-cols-2" role="list">
						@for (agent of agents; track agent.name) {
							<li>
								<a
									class="app-card theme-interactive theme-focus flex h-full flex-col gap-2 p-5 hover:border-[var(--c-primary)]"
									[routerLink]="['/agents', agent.name]"
								>
									<span class="flex items-center justify-between gap-3">
										<span class="text-lg font-semibold text-[var(--c-text-strong)]">{{ agent.title || agent.name }}</span>
										<span class="app-badge">{{ agent.version }}</span>
									</span>
									@if (agent.description) {
										<span class="text-sm leading-6 text-[var(--c-text)]">{{ agent.description }}</span>
									}
									<span class="mono mt-auto pt-2 text-xs text-[var(--c-text-muted)]">
										{{ agent.package }} · {{ instances(agent.ports.length) }}
									</span>
								</a>
							</li>
						}
					</ul>
				} @else {
					<div class="app-card mt-6 p-6">
						<p class="font-semibold text-[var(--c-text-strong)]" translate>No agents yet</p>
						<p class="app-hint mt-1" translate>Install one over SSH with a command from the catalog below.</p>
					</div>
				}
			} @else if (loading()) {
				<p class="app-hint mt-6" role="status" translate>Loading agents...</p>
			}

			<section class="mt-12" aria-labelledby="catalog-title">
				<h2 id="catalog-title" class="text-xl font-semibold text-[var(--c-text-strong)]" translate>Catalog</h2>
				<p class="mt-2 leading-7 text-[var(--c-text)]">
					<span translate>Agents from</span>
					<a class="underline theme-focus" href="https://ai.itkamianets.com/agents" target="_blank" rel="noopener">ai.itkamianets.com</a>.
					<span translate>Run the command on the server over SSH; this page cannot install anything.</span>
				</p>
				@if (catalogError(); as message) {
					<p class="app-alert mt-4" role="alert">{{ message }}</p>
				}
				@if (available(); as list) {
					@if (list.length) {
						<ul class="mt-4 grid gap-4" role="list">
							@for (agent of list; track agent.name) {
								<li class="app-card grid gap-3 p-5">
									<div>
										<p class="font-semibold text-[var(--c-text-strong)]">{{ agent.title || agent.name }}</p>
										@if (agent.description) {
											<p class="mt-1 text-sm leading-6 text-[var(--c-text)]">{{ agent.description }}</p>
										}
									</div>
									<app-command [command]="add(agent.name)" />
								</li>
							}
						</ul>
					} @else {
						<p class="app-hint mt-4" translate>Every catalog agent is installed.</p>
					}
				}
				<div class="mt-6 grid gap-2">
					<p class="text-sm text-[var(--c-text)]" translate>Your own agent from npm (any package built from the CLI Agent starter):</p>
					<app-command command="sudo ai-server add @your-scope/your-agent" />
				</div>
			</section>
		</div>
	`,
})
export class AgentsComponent {
	protected readonly server = inject(ServerService);
	private readonly _translate = inject(TranslateService);

	protected readonly loading = signal(false);
	protected readonly error = signal<string | null>(null);
	protected readonly catalogError = signal<string | null>(null);
	private readonly _catalog = signal<CatalogAgent[] | null>(null);
	protected readonly available = computed(() => {
		const catalog = this._catalog();
		return catalog ? notInstalled(catalog, this.server.agents() ?? []) : null;
	});

	constructor() {
		void this.load();
		void this.server.catalog().then(
			(agents) => this._catalog.set(agents),
			(error: unknown) => this.catalogError.set(this._t(error instanceof Error ? error.message : String(error))),
		);
	}

	protected async load(): Promise<void> {
		this.loading.set(true);
		this.error.set(null);
		try {
			await this.server.reload();
		} catch (error) {
			this.error.set(this._t(error instanceof Error ? error.message : String(error)));
		} finally {
			this.loading.set(false);
		}
	}

	protected add(name: string): string {
		return addCommand(name);
	}

	protected instances(count: number): string {
		return count === 1 ? this._t('1 instance') : `${count} ${this._t('instances')}`;
	}

	private _t(text: string): string {
		return this._translate.translate(text)();
	}
}
