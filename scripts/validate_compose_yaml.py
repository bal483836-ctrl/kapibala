from pathlib import Path
import sys

try:
    import yaml
except Exception as exc:  # pragma: no cover
    print(f"IMPORT_ERROR:{exc}")
    sys.exit(2)

path = Path('/home/ubuntu/kapibala_repo/docker-compose.yml')
with path.open('r', encoding='utf-8') as fh:
    data = yaml.safe_load(fh)

if not isinstance(data, dict) or 'services' not in data:
    print('INVALID: missing top-level services block')
    sys.exit(1)

print('VALID_YAML')
print(sorted(data.get('services', {}).keys()))
