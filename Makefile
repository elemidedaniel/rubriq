.PHONY: check py web api
check: py web          ## everything CI runs

py:
	ruff check .
	ruff format --check .
	mypy
	pytest

web:
	cd web && npm run lint && npm run typecheck && npm test && npm run build

api:
	uvicorn rubriq_api.main:app --reload --app-dir api --reload-dir api --reload-dir core
