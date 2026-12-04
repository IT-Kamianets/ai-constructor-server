import { Component, computed, inject, input, signal } from '@angular/core';
import { TranslateService } from '@wawjs/ngx-translate';

/** A shell command to run over SSH, with a copy button. */
@Component({
	selector: 'app-command',
	template: `
		<div
			class="flex items-center gap-2 rounded-[var(--radius)] border border-[var(--c-border)] bg-[var(--c-bg-tertiary)] py-1 pl-3 pr-1"
		>
			<code class="mono min-w-0 flex-1 overflow-x-auto whitespace-nowrap py-2 text-sm text-[var(--c-text-strong)]">{{
				command()
			}}</code>
			<button
				class="theme-interactive theme-focus inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--c-text-strong)] hover:bg-[var(--c-bg-secondary)]"
				type="button"
				[attr.aria-label]="label()"
				(click)="copy()"
			>
				<span class="material-symbols-outlined text-[20px]" aria-hidden="true">{{
					copied() ? 'check' : 'content_copy'
				}}</span>
			</button>
			<span class="sr-only" aria-live="polite">{{ copied() ? copiedText() : '' }}</span>
		</div>
	`,
})
export class CommandComponent {
	readonly command = input.required<string>();

	private readonly _translate = inject(TranslateService);
	protected readonly copied = signal(false);
	protected readonly label = computed(() => `${this._translate.translate('Copy')()}: ${this.command()}`);
	protected readonly copiedText = computed(() => this._translate.translate('Copied')());
	private _timer: ReturnType<typeof setTimeout> | undefined;

	protected async copy(): Promise<void> {
		try {
			await navigator.clipboard.writeText(this.command());
			this.copied.set(true);
			clearTimeout(this._timer);
			this._timer = setTimeout(() => this.copied.set(false), 2000);
		} catch {
			// No clipboard (insecure page or blocked): the command stays visible to select by hand.
		}
	}
}
