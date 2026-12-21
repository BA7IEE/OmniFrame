"""Download the original public test set. See tests/SOURCES.md for credits."""
import json
from pathlib import Path
import sys
from prepare import BUILD, ROOT, ensure

group = 'street' if '--street' in sys.argv else 'core'
for entry in json.loads((ROOT/'tests/recordings.json').read_text('utf8')):
    if entry['set'] == group:
        ensure(entry['url'], BUILD/entry['dir']/entry['name'], entry['sha256'])
