"""Builds nhs.json and docs.json from the two projects' own repositories.

    python3 play/build-data.py path/to/scotland-nhs-nearby path/to/docs-rag

The handbook is split by docs-rag's own chunker, so passage ids and line numbers match the project.
"""

import csv
import hashlib
import json
import sys
import types
from pathlib import Path

nhs, docs = Path(sys.argv[1]), Path(sys.argv[2])
out = Path(__file__).parent


def write(name, data):
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    (out / name).write_text(text, encoding="utf-8")
    print(name, len(text) // 1024, "KB")


# ---------- NHS Nearby: the committed sample, the postcode cache and the place names ----------
places = []
for path in sorted((nhs / "data/sample").glob("*.csv")):
    for r in csv.DictReader(path.open(encoding="utf-8")):
        places.append(
            [r["id"], r["category"], r["name"], r["address"], r["postcode"], float(r["lat"]), float(r["lon"])]
        )
cache = json.loads((nhs / "data/geocode_cache.json").read_text(encoding="utf-8"))
write(
    "nhs.json",
    {
        "places": places,
        "postcodes": {k: v for k, v in cache.items() if v},
        "gazetteer": json.loads((nhs / "data/gazetteer.json").read_text(encoding="utf-8")),
    },
)

# ---------- Docs RAG: the handbook, its passages and the hashed-word buckets ----------
# Only the text helpers are needed, so the packages' own __init__ files (and their dependencies) are skipped
for name in ("docs_rag", "docs_rag.ingest"):
    package = types.ModuleType(name)
    package.__path__ = [str(docs / "src" / name.replace(".", "/"))]
    sys.modules[name] = package
from docs_rag.ingest.chunking import chunk_documents  # noqa: E402
from docs_rag.ingest.loader import load_corpus  # noqa: E402
from docs_rag.textutil import content_tokens  # noqa: E402

DIM = 256


def bucket(token):
    """Same as docs_rag.embeddings.fake: position and sign in one signed number, from 1."""
    value = int.from_bytes(hashlib.blake2b(token.encode(), digest_size=8).digest(), "big")
    return ((value >> 1) % DIM + 1) * (1 if value & 1 else -1)


corpus = load_corpus(docs / "data/corpus")
chunks = chunk_documents(corpus, size=128, overlap=16)
number = {d.doc_path: n for n, d in enumerate(corpus)}
vocabulary = sorted({t for c in chunks for t in content_tokens(c.embed_text)})
write(
    "docs.json",
    {
        "docs": [{"path": d.doc_path, "title": d.title, "lines": d.lines} for d in corpus],
        "chunks": [[c.chunk_id, number[c.doc_path], c.start_line, c.end_line, c.heading] for c in chunks],
        "buckets": {t: bucket(t) for t in vocabulary},
    },
)
print(len(chunks), "passages,", len(vocabulary), "words")
