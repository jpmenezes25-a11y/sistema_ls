#!/bin/sh
set -eu

sed -e "s/:'bpo_migrator_password'/'local-migrator-password'/g" -e "s/:'bpo_app_password'/'local-bpo-password'/g" -e "s/:'bpo_transform_password'/'local-transform-password'/g" /docker-entrypoint-initdb.d/02-rls-policies.sql.template | psql -d "$POSTGRES_DB" -v ON_ERROR_STOP=1
