# BC-F — weryfikacja po restarcie

Data: 2026-12-25\
Repozytorium: `/home/frs/Projekty/BC-F/engine`\
Gałąź: `feature/command-api-gemini`\
HEAD podczas kontroli: `7f9c0f5` (`docs: document BC orchestration CLI usage`)

## Zakres

Kontrola odczytowa po restarcie usług i przeglądarki. Nie zmieniano konfiguracji, nie restartowano usług, nie przeładowywano rozszerzenia, nie wykonywano commitów ani publikacji.

## Wyniki

| Kontrola | Wynik | Uwagi |
|---|---|---|
| `browse-code.service` (ówczesna nazwa, obecnie alias `bcs.service`) | PASS | `systemctl --user status` pokazał `active (running)`. |
| `BC status` | PASS | CLI zwróciło `systemd: active`, `autostart: enabled`, `API ping: {"status":"ok"}`; exit code 0. |
| `GET /extension/ping?v=0.2.4` | PASS | HTTP 200, odpowiedź `{"status":"ok"}`. Potwierdza dostępność endpointu heartbeat, ale samo w sobie nie dowodzi ważności tokenu sesji. |
| `GET /status` bez nagłówka `X-Server-Key` | EXPECTED 401 | Backend zwrócił `Invalid server key`. To kontrola bez uwierzytelnienia, nie test poprawności klucza. Nie odczytywano ani nie ujawniano sekretu. |
| `PYTHONPATH=. pytest -q` | PASS | 59 testów przeszło (`59 passed in 1.57s`). Pojawiło się ostrzeżenie `PytestDeprecationWarning` o nieustawionym `asyncio_default_fixture_loop_scope`; nie przerwało testów. |
| Próba `BC send --no-wait` — test E2E | NOT RUN | Wywołanie komendy zostało zablokowane przez zabezpieczenia środowiska przed uruchomieniem. Nie wysłano polecenia do Gemini i nie uzyskano Command ID ani Request ID. Nie obchodzono blokady. |

## Kontekst uruchomienia usługi

W chwili tej kontroli jednostka nosiła nazwę `browse-code.service`. W ramach późniejszej zmiany nazewnictwa jej jednostką podstawową stała się `bcs.service`; alias `browse-code.service` pozostaje dla zgodności. Proces już działający podczas zmiany nie był restartowany.

Jednostka `browse-code.service` ma `WorkingDirectory=/home/frs/Projekty/BC-F/engine` i `PYTHONPATH=/home/frs/Projekty/BC-F/engine`. Jej `ExecStart` korzysta z interpretera/środowiska `/home/frs/Projekty/browse-code-test/.venv/bin/uvicorn`. To współdzielone środowisko zależności, a nie dowód, że uruchomiono osobną kopię backendu z katalogu `browse-code-test`; katalog roboczy i `PYTHONPATH` wskazują repozytorium BC-F/engine.

## Wniosek

Potwierdzono, że po restarcie działa usługa, CLI może połączyć się z API, endpoint heartbeat rozszerzenia odpowiada, a pełny zestaw testów automatycznych przechodzi. Nie potwierdzono jeszcze pełnego przepływu `BC send → aktywna karta Gemini → odpowiedź → CLI`, ponieważ próba uruchomienia polecenia testowego została zablokowana przed wykonaniem. Nie należy oznaczać E2E jako zakończonego.

## Następny krok

Wykonać kontrolowany test E2E `BC send` w środowisku, w którym uruchomienie tej komendy jest dozwolone. Zapisać Command ID, Request ID, status zadania i dokładny wynik odpowiedzi. Dopiero wtedy oznaczyć etap aktywacji i E2E jako zakończony.
