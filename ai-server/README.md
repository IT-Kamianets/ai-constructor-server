# @wawjs/ai-server

Installs agents of the [IT Kamianets AI Framework](https://ai.itkamianets.com) (AI ITKP) on an Ubuntu
server, over SSH. Each agent is an npm package with a command; `ai-server` installs it, runs its instances
under systemd and puts them behind nginx with one server key.

It is part of the [Agent Server constructor](https://github.com/IT-Kamianets/ai-constructor-server),
whose `setup.sh` installs it. You can also install it on its own:

```bash
sudo npm install -g @wawjs/ai-server
sudo ai-server init
```

## Commands

```text
sudo ai-server add <name | npm package> [--instances N] [--port P] [--name N]
sudo ai-server list
sudo ai-server update [name]
sudo ai-server scale <name> <N>
sudo ai-server env <name> [KEY=VALUE ...] [--unset KEY]
sudo ai-server restart <name>
sudo ai-server logs <name> [-f] [-n LINES]
sudo ai-server remove <name> [--purge]
sudo ai-server key [--new]
sudo ai-server init
```

- `add waw-code` installs a catalog agent from [ai.itkamianets.com/agents.json](https://ai.itkamianets.com/agents.json).
  Any npm package works too: `add @your-scope/your-agent`, or `add your-agent --name your-agent` for an
  unscoped one. The agent must take the CLI Agent starter's flags (see below).
- `env` never prints values; it shows which variables are set. Changing them restarts the agent.
- `remove` keeps the agent's sessions, projects and settings unless you add `--purge`.
- `key --new` replaces the server key; nginx and every agent switch to the new one at once.

## What it writes

| Path | What |
|---|---|
| `/opt/ai/<name>/` | The agent's npm package and its dependencies. |
| `/var/lib/ai/<name>/` | Sessions, projects and the agent's home, shared by all its instances. |
| `/srv/ai/<name>/` | Project folders: each project of the agent works in its own folder here. |
| `/etc/ai/<name>.env` | Its environment (provider keys), `root:ai`, mode 640. |
| `/etc/ai/key` | The server key, `root:ai`, mode 640. |
| `/etc/ai/agents.json` | The installed agents, served to the web app at `/ai/agents.json` (no secrets). |
| `/etc/systemd/system/ai-<name>@.service` | One template unit; each instance is `ai-<name>@<port>`, restarted on failure and enabled at boot. |
| `/etc/nginx/conf.d/ai-server.conf` | The key check, the agent map and one upstream per agent. |

Agents run as the system user `ai`, on 127.0.0.1 only. nginx sends `/ai/agents/<name>/...` to the agent's
instances, keeping every request of one session on the same instance (`hash` on the session id), and
streams replies without buffering. Every change is checked with `nginx -t`; a config nginx refuses is
rolled back.

`nginx/ai-server.conf` in this package is the snippet a site's `server` block includes (`setup.sh` puts
it in place); it uses the variables from the conf.d file.

## The agent contract

`ai-server` starts every instance as:

```text
<command> --serve --port <port> --home /var/lib/ai/<name> --workspaces /srv/ai/<name> --token-file /etc/ai/key --no-setup
```

These are the flags of the [CLI Agent starter](https://github.com/IT-Kamianets/ai-constructor-cli), so
any agent built from it works.

## Development

```bash
npm test    # builds, then runs the commands against a temporary folder with recorded system commands
```

Tested for real on Ubuntu 24.04 with `setup.sh`, systemd and nginx.

## License

MIT
