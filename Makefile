.PHONY: up down logs test coverage lint typecheck build package smoke

up:
	docker compose up --build

down:
	docker compose down -v

logs:
	docker compose logs -f api worker

test:
	npm test

coverage:
	npm run test:coverage

lint:
	npm run lint

typecheck:
	npm run typecheck

build:
	npm run build

package:
	npm run package

smoke:
	node scripts/smoke.mjs
