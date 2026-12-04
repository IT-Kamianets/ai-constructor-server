import { Component, inject, signal } from '@angular/core';
import { form, required, submit } from '@angular/forms/signals';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateDirective, TranslateService } from '@wawjs/ngx-translate';
import { ButtonDirective, InputComponent } from '@wawjs/ngx-ui';
import { ServerService } from '../../feature/server/server.service';
import { CommandComponent } from '../../shared/command/command.component';

/** Sign in with the server key that "sudo ai-server key" prints over SSH. */
@Component({
	imports: [ButtonDirective, InputComponent, TranslateDirective, CommandComponent],
	template: `
		<div class="app-page max-w-xl">
			<section class="app-card p-6 sm:p-8" aria-labelledby="auth-title">
				<h1
					id="auth-title"
					class="text-3xl font-semibold tracking-[-0.03em] text-[var(--c-text-strong)]"
					translate
				>
					Sign in to this server
				</h1>
				<p class="mt-2 leading-7 text-[var(--c-text)]" translate>
					Paste the server key. Only people with SSH access to the server can read it:
				</p>
				<div class="mt-3">
					<app-command command="sudo ai-server key" />
				</div>

				<form class="mt-6 grid gap-4" novalidate (submit)="signIn($event)">
					<winput
						label="Server key"
						type="password"
						name="server-key"
						autocomplete="current-password"
						[required]="true"
						[formField]="keyForm.key"
					/>
					@if (error(); as message) {
						<p class="app-alert" role="alert">{{ message }}</p>
					}
					<div>
						<button wbutton icon="login" [loading]="busy()">
							<span translate>Sign in</span>
						</button>
					</div>
				</form>
				<p class="mt-6 text-sm leading-6 text-[var(--c-text-muted)]" translate>
					The key stays in this browser and goes only to this server.
				</p>
			</section>
		</div>
	`,
})
export class AuthComponent {
	private readonly _server = inject(ServerService);
	private readonly _router = inject(Router);
	private readonly _route = inject(ActivatedRoute);
	private readonly _translate = inject(TranslateService);

	protected readonly busy = signal(false);
	protected readonly error = signal<string | null>(null);
	private readonly _model = signal({ key: '' });
	protected readonly keyForm = form(this._model, (path) => {
		required(path.key, { message: 'Paste the server key.' });
	});

	protected async signIn(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		this.error.set(null);
		await submit(this.keyForm, async (fields) => {
			this.busy.set(true);

			try {
				await this._server.signIn(fields().value().key);
				const next = this._route.snapshot.queryParamMap.get('next');
				await this._router.navigateByUrl(next?.startsWith('/') && !next.startsWith('//') ? next : '/agents');
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				this.error.set(this._translate.translate(message)());
			} finally {
				this.busy.set(false);
			}

			return undefined;
		});
	}
}
