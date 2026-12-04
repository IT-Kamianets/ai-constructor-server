# Agent Server (ai-constructor-server)

The Agent Server starter of the [IT Kamianets AI Framework](https://ai.itkamianets.com) (AI ITKP): run
several agents on one Ubuntu server and use them from a web app.

- **A web app** on the ngx-default Angular template, with pages for signing in, the agents on the server
  (and the catalog) and each agent (status, projects, sessions and chat). Only static files: no backend.
- **nginx config** shipped with the app: the server key check, and `/ai/agents/<name>/` routed to the
  agent's instances.
- **`ai-server`** ([`@wawjs/ai-server`](ai-server/README.md)), run over SSH: installs agents from npm,
  keeps them running with systemd and balances them with nginx.
- **`setup.sh`** prepares a fresh Ubuntu 24.04 server in one command.
- **GitHub Actions** build the app and deploy it over SSH on every push.

Clone it under your own name to make your server, as [wawServer](https://github.com/WebArtWork/waw-server)
does.

## Install on a server

You need an Ubuntu 24.04 server you can reach over SSH, and a domain pointed at it for HTTPS.

**1. Prepare the server.** On your computer, make a key for deploys (no passphrase):

```bash
ssh-keygen -t ed25519 -N "" -C deploy -f ./deploy_key
```

Then on the server, as a user with sudo:

```bash
wget -qO- https://raw.githubusercontent.com/IT-Kamianets/ai-constructor-server/master/setup.sh \
  | sudo bash -s -- --domain agents.example.com --email you@example.com --deploy-key "$(cat deploy_key.pub)"
```

Run the `$(cat deploy_key.pub)` part on your computer, or paste the public key's text in its place. The
script installs Node.js 24, nginx, ufw (SSH and HTTP(S) only), certbot with an HTTPS certificate,
`ai-server`, the `ai` user for agents and a `deploy` user for GitHub Actions. It is safe to run again, for
example to add the domain later. Options: `--path` (default `/var/www/ai-server`), `--no-firewall`.

**2. Add agents.**

```bash
sudo ai-server add waw-code                               # from the catalog at ai.itkamianets.com
sudo ai-server env waw-code ANTHROPIC_API_KEY=sk-ant-...  # its model key; restarts it
sudo ai-server list
```

Your own agents install by npm name: `sudo ai-server add @your-scope/your-agent`. `sudo ai-server --help`
lists every command (update, scale, logs, remove, key).

**3. Deploy the web app.** In your repository on GitHub, Settings, Secrets and variables, Actions, add:

| Secret | Value |
|---|---|
| `SSH_HOST` | the server's address |
| `SSH_USER` | `deploy` |
| `SSH_PRIVATE_KEY` | the contents of `deploy_key` (the private one) |
| `SSH_PORT` | optional, when SSH is not on 22 |
| `DEPLOY_PATH` | optional, when you used `--path` |

Every push to `master` then builds the app and copies it with the nginx snippet to the server. Run the
`deploy` workflow by hand once for the first deploy. Delete `deploy_key` from your computer afterwards.

**4. Sign in.** Open your domain. The app asks for the server key, which only people with SSH access can
read:

```bash
sudo ai-server key
```

The key stays in the browser and goes only to your server. `sudo ai-server key --new` replaces it.

## How it fits together

```text
browser ── https ──> nginx ─┬─ /                    the web app (dist/app/browser)
                            ├─ /ai/agents.json      installed agents (server key required)
                            └─ /ai/agents/<name>/   the agent's instances, one session per instance
                                                     (127.0.0.1, systemd units ai-<name>@<port>)
```

All logic lives in the agents: the web app shows what they hold and sends what you do, like the agent's
own terminal. Nothing installs from the browser; `ai-server` runs only over SSH.

## Develop

```bash
npm install
npm start                       # the app at http://localhost:4200
waw-code --serve                # in another terminal: an agent for the app to talk to
cat ~/.waw-code/token           # sign in with this token in development
```

In development `dev/agents.json` stands in for the server's agent list and `dev/proxy.conf.json` sends
`/ai/agents/waw-code` to the local agent. `npm test` runs the app's unit tests and the `ai-server` tests;
`npm run build` writes `dist/app/browser` and `dist/app/nginx`.

| Path | Contents |
|---|---|
| `src/app/pages/` | `auth`, `agents`, `agent`, `session` (chat), `not-found`. |
| `src/app/feature/server/` | The server key, the installed agents and a client per agent. |
| `ai-server/` | The `@wawjs/ai-server` command and the nginx snippet (`ai-server/nginx/ai-server.conf`). |
| `setup.sh` | Server preparation for Ubuntu 24.04. |
| `.github/workflows/` | `ci` (tests, build, `nginx -t`) and `deploy` (rsync over SSH, reload nginx). |

## License

MIT
