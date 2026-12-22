.PHONY: check py web api e2e golden
check: py web          ## everything CI runs

py:
	ruff check .
	ruff format --check .
	mypy
	pytest --cov

web:
	cd web && npm run lint && npm run typecheck && npm test && npm run build

e2e:                   ## real-browser tests and accessibility (needs: pip install playwright && playwright install chromium)
	python3 -m pytest e2e -p no:cacheprovider

golden:                ## live golden-set run with your Groq key (spends a few thousand tokens)
	python3 evals/golden/run.py

api:
	PYTHONPATH=core uvicorn rubriq_api.main:app --reload --app-dir api --reload-dir api --reload-dir core $(if $(wildcard .env),--env-file .env)

demo:                  ## score the example answer with the demo (mock) judge
	PYTHONPATH=core python3 -m rubriq score --rubric examples/sky.rubric.json --answer examples/sky.answer.txt
