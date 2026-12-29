import json

from jsonschema import Draft202012Validator

from support.events import CONTRACTS

CONTRACT = Draft202012Validator(
    json.loads((CONTRACTS / "events" / "worker-to-api.schema.json").read_text(encoding="utf-8"))
)
"""Lo que la API acepta. Es más estricto que ella, que además ignora los campos de más."""
