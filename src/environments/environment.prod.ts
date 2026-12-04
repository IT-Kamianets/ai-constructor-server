export const environment: {
	production: boolean;
	/** The agents this app can install: the ai.itkamianets.com catalog (ai-server reads the same one). */
	catalogUrl: string;
	/** Where the web app reaches its server: '' for the same site (nginx serves /ai/). */
	apiBase: string;
	defaultLanguage: string;
	languages: AppLanguage[];
} = {
	production: true,
	catalogUrl: 'https://ai.itkamianets.com/agents.json',
	apiBase: '',
	defaultLanguage: 'ua',
	languages: [
		{
			code: 'ua',
			name: 'Ukrainian',
			nativeName: 'Українська',
			flagSrc: 'flags/ukraine.svg',
			htmlLang: 'uk',
			population: 35,
		},
		{
			code: 'en',
			name: 'English',
			nativeName: 'English',
			flagSrc: 'flags/united-kingdom.svg',
			htmlLang: 'en',
			population: 280,
		},
	],
};

export interface AppLanguage {
	code: string;
	name: string;
	nativeName: string;
	flagSrc: string;
	htmlLang: string;
	population: number;
}
