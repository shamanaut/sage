# Notes for Claude working on Sage

## Ports and Tailscale addresses (shared with Otto's other apps)

Otto's apps share two Macs: HAL, the Mac Mini server (`hals-mac-mini.tail100c35.ts.net`), and his MacBook.
Every local port and Tailscale HTTPS port is assigned in **one registry**: the private repo
`shamanaut/hal-registry` (`ports.json`, with `PORTS.md` generated from it), installed on HAL as `~/PORTS.md`.

- Never pick or change a port without checking the registry. A number is used once across both Macs.
- New app or new service: `halport claim <app>` on HAL gives the next free pair and records it.
- Each app reads only its own variable, `<APP>_PORT` (e.g. `DOJO_PORT`), never a bare `PORT`.
- Never run a bare `tailscale serve --bg 127.0.0.1:<port>`: it takes the root address and silently
  replaces whatever app is there. Use `halport serve <app>`, or always name `--https=<port>`.
- After any port change, update `ports.json` in hal-registry and run `halport check` on HAL.

Sage's own pair: local **4753** (`SAGE_PORT`), Tailscale **https://hals-mac-mini.tail100c35.ts.net:8447**.

## Other apps Sage touches
- Mentat's ChromaDB (`~/chroma-library/chroma_db`, collection `research_pdfs`, Ollama `nomic-embed-text`):
  Sage only reads it, through `web/lib/excerpts.py` run with the ingest venv's Python. Never write to it.
- The Claude API key is in the Keychain under the service "Sage Claude API key".
