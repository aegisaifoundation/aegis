"""Management CLI. Keep optional model libraries lazy for non-ML commands."""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from core import catalog, invoke
import system_ops
import models
import conversion
import datasets
import agents
import capabilities
import operations
import library


def main():
    if sys.argv[1:] == ['--catalog']:
        (HERE / 'catalog.json').write_text(json.dumps(catalog(), indent=2) + '\n', encoding="utf8")
        return
    result = invoke(sys.argv[1], sys.argv[2:])
    if result is not None:
        print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(130)
    except Exception as exc:
        print(f"AEGIS: {exc}", file=sys.stderr)
        sys.exit(1)
