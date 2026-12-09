#!/usr/bin/env bash
set -Eeuo pipefail

while getopts k:h:s: flag; do
  case "$flag" in
    k) key=$OPTARG ;;
    h) hostname=$OPTARG ;;
    s) service=$OPTARG ;;
  esac
done

if [[ -z ${key:-} || -z ${hostname:-} || -z ${service:-} ]]; then
  printf '\nMissing required parameter.\n'
  printf '  syntax: deployService.sh -k <pem key file> -h <hostname> -s <service>\n\n'
  exit 1
fi

if [[ ! $service =~ ^[A-Za-z0-9_-]+$ ]]; then
  printf 'Invalid service name: %s\n' "$service" >&2
  exit 1
fi

if [[ ! -f $key ]]; then
  printf 'SSH key not found: %s\n' "$key" >&2
  exit 1
fi

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
stage=$(mktemp -d "$repo_root/.deploy-stage.XXXXXX")
ssh_options=(-o ConnectTimeout=10 -o ServerAliveInterval=10 -o ServerAliveCountMax=6 -i "$key")
cleanup() {
  rm -rf -- "$stage"
}
trap cleanup EXIT

printf '\n----> Building React bundle for %s\n' "$service"
cd "$repo_root"
npm run build -- --outDir "$stage/public"
cp service/*.js "$stage/"
cp service/*.json "$stage/"

printf '\n----> Preparing the service directory without deleting its data or dependencies\n'
ssh "${ssh_options[@]}" "ubuntu@$hostname" "mkdir -p services/$service"
scp "${ssh_options[@]}" -r "$stage"/* "ubuntu@$hostname:services/$service/"

db_state=$(ssh "${ssh_options[@]}" "ubuntu@$hostname" \
  "if [ -s services/$service/foods.db ]; then printf present; else printf missing; fi")
if [[ $db_state == missing ]]; then
  if [[ ! -s "$repo_root/service/foods.db" ]]; then
    printf 'The server has no foods.db and the local copy is missing.\n' >&2
    exit 1
  fi
  printf '\n----> Restoring the missing food database (about 455 MB)\n'
  scp "${ssh_options[@]}" "$repo_root/service/foods.db" "ubuntu@$hostname:services/$service/foods.db"
elif [[ $db_state != present ]]; then
  printf 'Could not determine whether the server food database is present.\n' >&2
  exit 1
fi

printf '\n----> Installing dependencies if the lockfile or Node version changed, then restarting\n'
ssh "${ssh_options[@]}" "ubuntu@$hostname" bash -s -- "$service" <<'ENDSSH'
set -Eeuo pipefail
service=$1
export NVM_DIR="$HOME/.nvm"
if [[ ! -s "$NVM_DIR/nvm.sh" ]]; then
  printf 'NVM is not installed at %s\n' "$NVM_DIR" >&2
  exit 1
fi
. "$NVM_DIR/nvm.sh"
nvm use 22.23.2
cd "$HOME/services/$service"

node_version=$(node -v)
lock_hash=$(sha256sum package-lock.json | awk '{print $1}')
install_signature="$node_version:$lock_hash"
installed_signature=$(cat .dependency-install-signature 2>/dev/null || true)
if [[ ! -d node_modules || ! -f node_modules/better-sqlite3/build/Release/better_sqlite3.node || $installed_signature != "$install_signature" ]]; then
  install_dir=$(mktemp -d "$HOME/services/.${service}-dependencies.XXXXXX")
  cleanup_install() {
    rm -rf -- "$install_dir"
  }
  trap cleanup_install EXIT
  cp package.json package-lock.json "$install_dir/"
  (
    cd "$install_dir"
    timeout 300s npm ci --omit=dev --no-audit --no-fund --foreground-scripts --fetch-retries=1 --fetch-timeout=30000
  )

  old_modules="$HOME/services/.${service}-node_modules-previous"
  rm -rf -- "$old_modules"
  if [[ -d node_modules ]]; then mv node_modules "$old_modules"; fi
  if ! mv "$install_dir/node_modules" node_modules; then
    if [[ -d "$old_modules" ]]; then mv "$old_modules" node_modules; fi
    exit 1
  fi
  rm -rf -- "$old_modules"
  printf '%s\n' "$install_signature" > .dependency-install-signature
  rm -rf -- "$install_dir"
  trap - EXIT
  printf 'Dependencies installed for Node %s.\n' "$node_version"
else
  printf 'Dependencies already match Node %s and package-lock.json.\n' "$node_version"
fi

node -e "const Database=require('better-sqlite3'); const db=new Database('./foods.db',{readonly:true}); db.prepare('SELECT 1').get(); db.close(); console.log('SQLite addon and food database are ready')"
pm2 restart "$service" --update-env
sleep 3
pm2 describe "$service"
pm2 logs "$service" --lines 20 --nostream
ENDSSH

printf '\n----> Deployment complete\n'
