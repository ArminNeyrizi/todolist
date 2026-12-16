"""Export the API schema without accessing a database or real credentials."""
import json
import os
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
os.chdir(root)
for key, value in {
    "DATABASE_URL": "postgresql+asyncpg://schema:unused@localhost/schema",
    "ACCESS_SECRET_KEY": "schema-export-not-a-real-secret",
    "RESET_PASSWORD_SECRET_KEY": "schema-export-not-a-real-secret",
    "VERIFICATION_SECRET_KEY": "schema-export-not-a-real-secret",
    "CORS_ORIGINS": '["http://localhost:3000"]',
}.items():
    os.environ[key] = value

from app.main import app  # noqa: E402

path = root.parent / "docs" / "openapi.json"
path.write_text(json.dumps(app.openapi(), ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
print(path)
