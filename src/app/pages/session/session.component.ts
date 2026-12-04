import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Session } from '@wawjs/ai-client';
import { AiChatComponent } from '@wawjs/ai-ngx';
import { TranslateDirective } from '@wawjs/ngx-translate';
import { ServerService } from '../../feature/server/server.service';

/** The chat of one session of an agent on this server. */
@Component({
	imports: [RouterLink, TranslateDirective, AiChatComponent],
	host: { class: 'flex min-h-0 flex-1 flex-col' },
	template: `
		<div class="mx-auto flex w-full max-w-4xl items-center gap-2 px-4 pt-3 sm:px-6">
			<a
				class="theme-focus inline-flex min-h-11 items-center gap-1 text-sm text-[var(--c-text)]"
				[routerLink]="['/agents', name()]"
			>
				<span class="material-symbols-outlined text-[18px]" aria-hidden="true">arrow_back</span>
				<span>{{ agentTitle() }}</span>
			</a>
			<h1 class="min-w-0 truncate text-sm font-semibold text-[var(--c-text-strong)]">
				@if (title(); as text) {
					<span aria-hidden="true">· </span>{{ text }}
				} @else {
					<span aria-hidden="true">· </span><span translate>Untitled session</span>
				}
			</h1>
		</div>
		<ai-chat
			class="min-h-0 flex-1"
			[client]="client()"
			[sessionId]="id()"
			[agentName]="agentTitle()"
			(loaded)="onLoaded($event)"
		/>
	`,
})
export class SessionComponent {
	/** From the route: /agents/:name/sessions/:id. */
	readonly name = input.required<string>();
	readonly id = input.required<string>();

	private readonly _server = inject(ServerService);
	protected readonly client = computed(() => this._server.client(this.name()));
	protected readonly agentTitle = computed(() => {
		const agent = this._server.agent(this.name());
		return agent?.title || agent?.name || this.name();
	});
	protected readonly title = signal<string | null>(null);

	constructor() {
		if (this._server.agents() === null) {
			void this._server.reload().catch(() => undefined);
		}
	}

	protected onLoaded(session: Session): void {
		this.title.set(session.title ?? null);
	}
}
