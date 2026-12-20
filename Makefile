.PHONY: check py web api
check: py web          ## everything CI runs

py:
	ruff check .
	ruff format --check .
	mypy
	pytest --cov

web:
	cd web && npm run lint && npm run typecheck && npm test && npm run build

api:
	PYTHONPATH=core uvicorn rubriq_api.main:app --reload --app-dir api --reload-dir api --reload-dir core $(if $(wildcard .env),--env-file .env)

demo:                  ## score the example answer with the demo (mock) judge
	PYTHONPATH=core python3 -m rubriq score --rubric examples/sky.rubric.json --answer examples/sky.answer.txt
