# Deploying the AI Assistant

This guide describes a generic deployment of the chatbot on a Linux server. Details of any specific production server (hostnames, accounts, containers, mailbox credentials and paths) are kept in a private runbook, not in this repository.

## 1. How it is set up

| Part | Notes |
| --- | --- |
| Address | One DNS `A` record for the chatbot subdomain, pointing at the server |
| App user | A dedicated, unprivileged system user with its own Node.js 22 and pm2 |
| Code | A clone of GitHub `main` |
| Settings | A `.env` file readable only by the app user (see `.env.example`) |
| Live data | A directory outside the git checkout: knowledge base, enquiries, enquiry settings, ratings |
| Logs | Rotated weekly |
| Process | A pm2 process started at boot |
| AI model | Ollama with `llama3.2:3b`, listening on `127.0.0.1` only |
| Web server | nginx forwards the chatbot domain to `127.0.0.1:3100` |
| HTTPS | Let's Encrypt certificate, renewed automatically |
| Backups | A daily backup job with 30 days kept |

## 2. Updating to a new version

1. On your computer: run `npm test`, commit, and `git push origin main`.
2. Take a snapshot of the server with your hosting provider.
3. On the server, as root, run `deploy/update.sh`. It pulls the code, installs dependencies, checks the knowledge base and every script, reloads only the chatbot (answers in progress finish first) and checks that it answers. If anything fails, it puts the previous version back by itself.
4. Check that any other sites on the same server still answer.

Live knowledge edits, enquiries and settings are not affected by updates.

## 3. Settings

Edit the `.env` file, then reload the pm2 process.

| Setting | What to put |
| --- | --- |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `ENQUIRY_FROM` | The organisation's chatbot mailbox. Email is on only when host, user and password are all set. Keep the password in the `.env` file only. |
| `HANDOFF_WHATSAPP` | WhatsApp number, digits with country code. Empty means email only. |
| `EMBED_ALLOWED_ORIGINS` | Sites allowed to show the chat button. See [embedding.md](embedding.md). |
| `ADMIN_PASSWORD` | A long random password for `/admin/`. Never reuse an example value, and change it if it has ever been shared. |

Departments, their email addresses, the central copy, visitor confirmations and how long enquiries are kept are **not** in `.env`: staff set them in the admin dashboard under **Departments**.

Every setting is described in `.env.example`.

## 4. Installing on a server that already runs other sites

1. **DNS:** add only an `A` record for the chatbot subdomain. Do not change other records.
2. **User and Node.js:** create a dedicated system user, then as that user install nvm, Node.js 22 and pm2.
3. **Ollama:** install it, bind it to `127.0.0.1:11434` only, then `ollama pull llama3.2:3b`.
4. **App:** `git clone` the repository, `npm ci --omit=dev`, create `.env` (as in section 3, plus `PORT=3100`, `HOST=127.0.0.1`, `TRUST_PROXY=1` and `KNOWLEDGE_DATA_PATH` pointing outside the checkout), and `chmod 600 .env`.
5. **pm2:** `pm2 start deploy/ecosystem.config.js && pm2 save`, then configure start at boot.
6. **nginx:** copy `deploy/nginx-iim-chatbot.conf` to `sites-available` with `DOMAIN_NAME` replaced, link it into `sites-enabled`, then `nginx -t && systemctl reload nginx`. Do not edit other sites' configuration.
7. **HTTPS:** run `certbot --nginx -d <your-domain> --redirect`.
8. **Backups and logs:** install `deploy/backup.sh` as a daily job and add a weekly log rotation rule.
9. Do not change the firewall, upgrade packages or reboot a shared server without the owner's approval.

## 5. Installing on a new, empty server

On a fresh Ubuntu 24.04 server (2 vCPU or larger) that runs nothing else:

```bash
bash setup-vps.sh chat.example.org https://github.com/tanmoy99/chatbotCapstone.git you@example.org
```

It installs nginx, Node.js 22, pm2 and Ollama, downloads the model, installs the app, creates `.env` with a random admin password (printed once), sets up HTTPS, the firewall and daily backups.

## 6. Useful checks

| Task | Command |
| --- | --- |
| Health | `curl -s https://<your-domain>/api/health` |
| Is the model loaded? | `ollama ps` |
| App status and logs | `pm2 status` and `pm2 logs` as the app user |
