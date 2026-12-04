import { DOCUMENT } from '@angular/common';
import { Component, effect, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { CanonicalService } from '@wawjs/ngx-default';
import { LanguageService } from '@wawjs/ngx-translate';
import { ButtonStylesComponent, ThemeService } from '@wawjs/ngx-ui';
import { environment } from '../environments/environment';
import { TopbarComponent } from './layouts/topbar/topbar.component';

@Component({
	selector: 'app-root',
	imports: [RouterOutlet, TopbarComponent, ButtonStylesComponent],
	template: `
		<a class="skip-link" href="#main">Skip to content</a>
		<wbutton-styles />
		<div class="flex h-dvh flex-col">
			<app-topbar />
			<main id="main" class="flex min-h-0 flex-1 flex-col overflow-y-auto" tabindex="-1">
				<router-outlet />
			</main>
		</div>
	`,
})
export class App {
	private readonly _document = inject(DOCUMENT);
	private readonly _languageService = inject(LanguageService);
	private readonly _themeService = inject(ThemeService);

	constructor() {
		inject(CanonicalService).initialize();

		// Browser chrome color follows the active mode, using the page background.
		effect(() => {
			this._themeService.mode();

			const color = getComputedStyle(this._document.documentElement)
				.getPropertyValue('--c-bg-primary')
				.trim();
			const meta = this._document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');

			if (color && meta) {
				meta.content = color;
			}
		});

		effect(() => {
			const language = this._languageService.language();
			const htmlLang =
				environment.languages.find((item) => item.code === language)?.htmlLang ?? language;

			if (htmlLang) {
				this._document.documentElement.lang = htmlLang;
			}
		});
	}
}
