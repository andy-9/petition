# Petition

## Online-petition against algorithmic bias

<a href="https://petition.andreashechler.com/" target="_blank">This petition</a> advocates for signing the Algo.Rules and against algorithmic bias.

Depending on whether users register and sign, they will be shown different pages by setting a session cookie. The data flow runs with GET and POST routes that have been tested with Supertest. The respective user profile can be edited conditionally; the data is stored in the database by inserts, updates, upserts and deletes. The signature is created with canvas. The site has a differentiated error-handling and is protected against SQL-injection, clickjacking, XSS- and CSRF-attacks.

<img src="/public/petition.gif" alt="gif to display how petition works">

**Tech Stack:** Node, Express handlebars, PostgreSQL, jQuery, CSS, HTML

**Features:** supporters can register, login, update their profile information, sign, unsign, view fellow signees sorted by location, logout

## Run locally

### Prerequisites

- Node.js 22 (see `.nvmrc`; if you use nvm, run `nvm use`).
- PostgreSQL 13 or newer.

### 1. Install dependencies

```bash
npm install
```

### 2. Create the database

By default `db.js` connects to `postgres:postgres:postgres@localhost:5432/petition`. Either create that database and role, or point `DATABASE_URL` at your own database.

With a local PostgreSQL installation:

```bash
createdb petition
psql -d petition -f signatures.sql
```

If your PostgreSQL user or password differs, export a connection string instead:

```bash
export DATABASE_URL="postgres://YOUR_USER:YOUR_PASSWORD@localhost:5432/petition"
psql "$DATABASE_URL" -f signatures.sql
```

Alternatively, run PostgreSQL with Docker:

```bash
docker run --name petition-db -e POSTGRES_PASSWORD=postgres -p 5432:5432 -d postgres:16
docker exec -i petition-db psql -U postgres -c "CREATE DATABASE petition;"
docker exec -i petition-db psql -U postgres -d petition < signatures.sql
```

### 3. Start the app

```bash
npm start
```

Open <http://localhost:8082>. `/` redirects to `/register`; create an account there, fill in the profile, and draw a signature to complete the flow. Use `PORT=3000 npm start` to choose another port.

No secrets or `.env` file is required for local development. The `mail` notification in `index.js` only runs when `NODE_ENV=production`.

### Testing

```bash
npm test
```

The Jest/Supertest suite in `index.test.js` covers the current routes: public pages, CSRF rejection, registration, profile creation and editing, signing and unsigning, login and logout, the signers and city pages, and the 404 handler.

The database module is mocked, so `npm test` runs without PostgreSQL. Use the manual flow above when you want to verify the app against a real database.

### Resetting the database

`signatures.sql` starts with `DROP TABLE` statements, so re-running it recreates all tables and deletes all users, profiles and signatures.

## Deployment

Pushes to `main` run CI and then deploy to Uberspace with rsync. Pull requests only run CI. To deploy manually, open **Actions → CI → Run workflow** on `main`. The existing `./deploy.sh` still works for a manual deploy from your machine.

### One-time GitHub setup

The workflow needs one repository secret, `UBERSPACE_SSH_KEY`: the private key of an SSH key that can log in to Uberspace.

```bash
# 1. Create a dedicated key without a passphrase (CI cannot type one).
ssh-keygen -t ed25519 -C "github-actions-petition" -f ~/.ssh/uberspace_petition -N ""

# 2. Allow the public key to log in to Uberspace.
ssh-copy-id -i ~/.ssh/uberspace_petition.pub andy@leo.uberspace.de

# 3. Store the private key in this repository.
gh secret set UBERSPACE_SSH_KEY --repo andy-9/petition < ~/.ssh/uberspace_petition
```

Add the public key to Uberspace once, then add the private key as `UBERSPACE_SSH_KEY` to the repository secrets.

The workflow defaults to host `leo.uberspace.de`, user `andy`, port `22`, path `/home/andy/code/petition` and supervisor service `petition`. Override any of them with repository variables (**Settings → Secrets and variables → Actions → Variables**):

| Variable            | Default                    |
| ------------------- | -------------------------- |
| `UBERSPACE_HOST`    | `leo.uberspace.de`         |
| `UBERSPACE_USER`    | `andy`                     |
| `UBERSPACE_PORT`    | `22`                       |
| `UBERSPACE_PATH`    | `/home/andy/code/petition` |
| `UBERSPACE_SERVICE` | `petition`                 |

### Server credentials

Runtime credentials stay on the server in `~/code/petition/.env`. The file is git-ignored and excluded from deployment, so it is never overwritten.

```bash
ssh andy@leo.uberspace.de
cd ~/code/petition
cp .env.example .env
chmod 600 .env
nano .env
```

Fill in `DATABASE_URL` and set `SESSION_SECRET` to a long random string. For example, generate one with `openssl rand -hex 32`.

## License

[![License](http://img.shields.io/:license-mit-blue.svg?style=flat-square)](http://badges.mit-license.org)
