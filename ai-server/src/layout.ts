/**
 * Where ai-server keeps things on the server. The paths are fixed so the nginx snippet, the systemd
 * units and the web app agree without configuration.
 */

/** The system user every agent runs as. */
export const USER = 'ai';
export const ETC = '/etc/ai';
/** The server key: agents require it as their API token and nginx checks it on every /ai/ request. */
export const KEY_FILE = `${ETC}/key`;
/** The installed agents, read by the web app at /ai/agents.json. Never holds secrets. */
export const REGISTRY_FILE = `${ETC}/agents.json`;
/** nginx reads conf.d in the http context: the key check, the agent map and the upstreams. */
export const NGINX_FILE = '/etc/nginx/conf.d/ai-server.conf';
export const DATA_ROOT = '/var/lib/ai';
export const WORK_ROOT = '/srv/ai';
export const OPT_ROOT = '/opt/ai';
/** The catalog of ai.itkamianets.com; AI_SERVER_CATALOG replaces it. */
export const CATALOG_URL = 'https://ai.itkamianets.com/agents.json';
/** Ports for agents that do not suggest one. */
export const FIRST_FREE_PORT = 53100;

/** The agent's code: its npm package installed with its own dependencies. */
export const optDir = (name: string) => `${OPT_ROOT}/${name}`;
/** Sessions, projects and the agent's home folder, shared by all its instances. */
export const dataDir = (name: string) => `${DATA_ROOT}/${name}`;
/** The root of the agent's project folders. */
export const workDir = (name: string) => `${WORK_ROOT}/${name}`;
/** Provider keys and settings: `ai-server env`. */
export const envFile = (name: string) => `${ETC}/${name}.env`;
/** One template unit per agent; each instance is ai-<name>@<port>. */
export const unitName = (name: string) => `ai-${name}@`;
export const unitFile = (name: string) => `/etc/systemd/system/${unitName(name)}.service`;
export const instanceUnit = (name: string, port: number) => `${unitName(name)}${port}.service`;

/** Agent names become paths, unit names and nginx names, so they stay simple. */
export const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
