#!/usr/bin/env bash
# Prepare the local database: run every service's migrations, the catalog
# category migration, and seed the base roles. Safe to run more than once.
# Usage (with `docker compose up` already running): ./scripts/db-setup.sh
set -euo pipefail

cd "$(dirname "$0")/.."
# Read only the keys we need: .env may hold values bash cannot source.
env_value() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- | sed -E 's/^["'\'']|["'\'']$//g'; }
DB_DEV_URL="$(env_value DB_DEV_URL)"
DB_HOSTED_MODE="$(env_value DB_HOSTED_MODE)"
POSTGRES_USER="$(env_value POSTGRES_USER)"
POSTGRES_DB="$(env_value POSTGRES_DB)"

PROJECT="$(basename "$PWD")"
NETWORK="${PROJECT}_default"
DB_URL="${DB_DEV_URL:?DB_DEV_URL must be set in .env}"
SERVICES=(user catalog cart order payment notification)

echo "==> Running Sequelize migrations"
docker run --rm \
	--network "$NETWORK" \
	-v "$PWD:/repo" \
	-v shoptrove-migrate-tools:/tools \
	-e DATABASE_URL="$DB_URL" \
	-e DB_HOSTED_MODE="${DB_HOSTED_MODE:-local}" \
	-e NODE_PATH=/tools/node_modules \
	node:20-alpine sh -ec "
		if [ ! -x /tools/node_modules/.bin/sequelize-cli ]; then
			cd /tools && npm init -y >/dev/null && npm install --no-audit --no-fund sequelize-cli sequelize pg pg-hstore dotenv
		fi
		for s in ${SERVICES[*]}; do
			echo \"--- \$s-service\"
			cd /repo/services/\$s-service && /tools/node_modules/.bin/sequelize-cli db:migrate
		done
	"

echo "==> Running catalog category migration"
docker compose exec -T catalog-service node dist/migrateCategories.js

echo "==> Seeding roles"
docker compose exec -T postgresdb psql -v ON_ERROR_STOP=1 \
	-U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-shoptrove}" <<'SQL'
INSERT INTO users.roles (id, "roleName", "createdAt", "updatedAt")
SELECT gen_random_uuid(), name, now(), now()
FROM unnest(ARRAY['ADMIN', 'SELLER', 'BUYER']) AS name
WHERE NOT EXISTS (SELECT 1 FROM users.roles r WHERE r."roleName" = name);
SQL

echo "==> Database ready"
