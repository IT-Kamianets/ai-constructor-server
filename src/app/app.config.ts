import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { buildAbsoluteUrl, buildSeoTitleSuffix, provideNgxDefaultSeo } from '@wawjs/ngx-default';
import { provideNgxCore } from '@wawjs/ngx-core';
import { provideTranslate } from '@wawjs/ngx-translate';
import { AI_NGX_UA } from '@wawjs/ai-ngx';
import { provideNgxUi, provideStartup } from '@wawjs/ngx-ui';
import { environment } from '../environments/environment';
import uaTranslations from '../i18n/ua.json';
import { routes } from './app.routes';
import { companyProfile } from './feature/company/company.data';

export const appConfig: ApplicationConfig = {
	providers: [
		provideBrowserGlobalErrorListeners(),
		provideHttpClient(withFetch()),
		provideNgxCore({
			meta: {
				applyFromRoutes: true,
				useTitleSuffix: true,
				defaults: {
					// A page without its own title; never the app name, or it would read "<name> | <name>".
					title: 'Agents',
					titleSuffix: buildSeoTitleSuffix(companyProfile),
					description: companyProfile.defaultSeo.description,
					image: buildAbsoluteUrl(
						companyProfile.siteUrl,
						companyProfile.defaultSeo.image,
					),
					robots: companyProfile.defaultSeo.robots,
				},
			},
		}),
		provideNgxDefaultSeo({
			siteUrl: companyProfile.siteUrl,
		}),
		provideNgxUi(),
		// Pages read the agent name and session id as inputs.
		provideRouter(routes, withComponentInputBinding()),
		provideTranslate({
			defaultLanguage: environment.defaultLanguage,
			languages: environment.languages,
			// English is the source text; Ukrainian is bundled so the first screen is already translated.
			translations: { ua: { ...AI_NGX_UA, ...uaTranslations }, en: {} },
		}),
		// The app runs in the browser only (index.html sets data-startup="always"): the startup screen
		// stays until the first page renders.
		provideStartup(),
	],
};
