.PHONY: help install lint test build clean dev deploy db-seed e2e

help: ## Show this help
	@grep -E '^[a-zA-Z0-9_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

install: ## Install dependencies
	npm install

lint: ## Run TypeScript type check
	npx tsc --noEmit

test: ## Run tests
	npx vitest run

build: ## Build frontend and type-check backend
	npm run build

clean: ## Remove build artifacts
	rm -rf dist node_modules

dev: ## Start local dev server
	npm run dev

deploy: ## Deploy to Cloudflare Workers
	npm run deploy

db-seed: ## Apply D1 schema locally
	npm run db:seed

db-migrate-token-hash: ## Migrate local D1 tokens to hashed schema
	npm run db:migrate-token-hash

db-migrate-token-hash-remote: ## Migrate remote D1 tokens to hashed schema
	npm run db:migrate-token-hash:remote

e2e: ## Run end-to-end tests
	npm run e2e
