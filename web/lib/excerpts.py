"""Sage: find passages in Mentat's ChromaDB for a reading.
Reads a JSON request on stdin: {"db", "collection", "ollama", "query", "n", "sources"}
and prints {"hits": [{"text", "source", "page", "path", "distance"}]}.
"sources" (optional) limits the search to these PDF file names (the "source" metadata).
Run with the Python that has chromadb (the ingest venv, ~/chroma-library/venv)."""
import json, sys
import chromadb
from chromadb.utils import embedding_functions

req = json.load(sys.stdin)
client = chromadb.PersistentClient(path=req["db"])
ef = embedding_functions.OllamaEmbeddingFunction(model_name=req.get("model", "nomic-embed-text"), url=req.get("ollama", "http://localhost:11434/api/embeddings"))
col = client.get_collection(name=req.get("collection", "research_pdfs"), embedding_function=ef)
kw = {"query_texts": [req["query"]], "n_results": int(req.get("n", 8)), "include": ["documents", "metadatas", "distances"]}
src = [s for s in (req.get("sources") or []) if s]
if len(src) == 1:
    kw["where"] = {"source": src[0]}
elif src:
    kw["where"] = {"source": {"$in": src}}
r = col.query(**kw)
hits = []
for doc, meta, dist in zip(r["documents"][0], r["metadatas"][0], r["distances"][0]):
    meta = meta or {}
    hits.append({"text": doc, "source": meta.get("source"), "page": meta.get("page"), "path": meta.get("full_path"), "distance": dist})
print(json.dumps({"hits": hits}))
