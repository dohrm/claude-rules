# Bug — the export crashes on an empty list

- **Status**: escalated
- **Autonomy**: L3
- **Repository**: https://example.test/acme/app
- **Base branch**: main
- **Branch**: fix/defect-7
- **Ticket**: https://example.test/acme/app/issues/7

## Symptom

`TypeError: Cannot read properties of undefined`

## Blocked on the human

### E1 — product · expected behavior
- Question: Should an empty export produce an empty file, or no file?
- Context: the docs say nothing; the CLI test expects a file.
- Options:
    a) an empty file (recommended)
    b) no file and exit 0
    c) no file and exit 1
- Reversible: yes
- Default: a

## Log

- phase 1: reproduced on 1a2b3c4
