# TODO — BC-F

## Automatyzacja odzyskiwania i ponownej aktywacji sesji

- [ ] Zaimplementować jeden mechanizm automatyczny, który po restarcie backendu przeprowadza pełną sekwencję przywracania integracji:
  1. Restart serwera `bcs.service` (BCS — Browse Code Server).
  2. Reload istniejącego rozszerzenia Browse Code w przeglądarce.
  3. Odświeżenie aktywnej strony agenta.
  4. Weryfikacja ustawień rozszerzenia (**Save Settings**) i ścieżki workspace.
  5. Wznowienie sesji agenta (**Resume Session**) oraz ponowna rejestracja kanału poleceń.
  6. Sprawdzenie gotowości po każdym etapie i końcowy test E2E z korelacją Request ID.
- [ ] Mechanizm ma raportować etap, wynik i konkretny błąd; po niepowodzeniu zatrzymać sekwencję zamiast deklarować sukces lub wykonywać niekontrolowane ponowienia.
- [ ] Preferować idempotentne kroki i bezpieczne wykrywanie stanu, aby nie tworzyć zbędnych sesji ani nie wysyłać ponownie poleceń użytkownika.
- [ ] Ustalić techniczną możliwość przeładowania rozszerzenia z poziomu automatyzacji przeglądarki; jeśli przeglądarka tego nie udostępnia, zastosować wspierany mechanizm reloadu lub jasno wskazać jedyny wymagany krok ręczny.

## Grupa narzędzi BC — orkiestracja agentów

### Etap 1 — Gemini Web: kod wdrożony, podstawowa kontrola po restarcie zaliczona; E2E oczekuje

- [x] Potwierdzić po restarcie aktywność usługi backendu, odpowiedź CLI/API i endpointu heartbeat rozszerzenia; pełny raport: `POST-RESTART-VERIFICATION-2026-12-25.md`.
- [x] Dodać wspólny model zadań i HTTP API do wysyłania poleceń, sprawdzania statusu, oczekiwania i anulowania.
- [x] Dodać kanał WebSocket backend → istniejące rozszerzenie Chrome; bez tworzenia drugiego rozszerzenia.
- [x] Dodać przesyłanie pojedynczych i wielu plików do aktywnej sesji Gemini przez interfejs strony, z walidacją i potwierdzeniem widocznych załączników.
- [x] Dodać wykrywanie wygenerowanych grafik, rejestrację artefaktów oraz ich listowanie i pobieranie.
- [x] Udokumentować kontrakt API w `../API.md`, instrukcję użycia w `BC-CLI.md` oraz przykłady w `BC --help`.
- [x] Po restarcie uruchomić pełny zestaw testów automatycznych: `PYTHONPATH=. pytest -q` — 59/59 PASS (szczegóły i ostrzeżenie pytest w raporcie po restarcie).
- [ ] Wykonać pełny E2E: `BC send` i odbiór odpowiedzi z aktywnej karty Gemini; następnie tekst, wiele plików, analiza obrazu, generowanie grafiki, pobranie artefaktu oraz korelacja Command ID/Request ID. Próba testowego `BC send --no-wait` z 2026-12-25 została zablokowana przed uruchomieniem — nie uzyskano identyfikatorów zadania. Szczegóły: `POST-RESTART-VERIFICATION-2026-12-25.md`. Nie uznawać testów jednostkowych za zamiennik E2E.

### Etap 2 — BC jako grupa narzędzi i Skill

- [ ] Uporządkować CLI i API jako jedną grupę narzędzi BC do orkiestracji agentów, a nie pojedynczą komendę do Gemini. Zachować wspólny model zadań, statusów, wyników, załączników i artefaktów.
- [ ] Utworzyć Skill `bc-orchestrator` dla agentów: kiedy i jak używać BC CLI/API, jak wysyłać polecenia i pliki, odbierać wyniki i artefakty, sprawdzać statusy, obsługiwać timeouty/błędy oraz nie deklarować sukcesu bez wyniku.
- [ ] Skill ma odsyłać do aktualnej dokumentacji API i CLI, nie duplikować kontraktów ani nie przechowywać sekretów.
- [ ] Zaprojektować jawne wskazywanie celu polecenia: agent/platforma, domena i karta/sesja. Domyślny wybór aktywnej sesji musi być jednoznaczny; nie wysyłać polecenia do przypadkowej karty.
- [ ] Rozszerzyć routing poleceń poza Gemini Web. Wykorzystać istniejącą listę obsługiwanych domen z rozszerzenia BC (manifest i popup); nie wprowadzać osobnej, Gemini-only allowlisty ani nie odrzucać pozostałych wspieranych domen z powodu twardego warunku hostname.
- [ ] Uporządkować listę domen i platform w jedno źródło prawdy/rejestr adapterów, zachowując istniejące domeny: ChatGPT, Gemini, Claude i Hugging Face. Manifest przeglądarki może wymagać statycznej listy uprawnień, ale logika wyboru platformy i routingu nie może utrzymywać rozbieżnych kopii listy.
- [ ] Usunąć twarde warunki `hostname === 'gemini.google.com'` z rejestracji, łączenia i ponawiania WebSocket; rejestrować platformę, domenę, tab ID i sesję w sposób wspólny dla adapterów.
- [ ] Zastąpić pojedyncze globalne połączenie backendu rejestrem aktywnych kart/agentów. Dispatch, anulowanie i odbiór wyniku muszą trafiać do właściwej sesji; uwzględnić rozłączenia, duplikaty i wiele kart tej samej platformy.
- [ ] Zdefiniować kontrakt możliwości adaptera (wysyłanie tekstu, odbiór odpowiedzi, załączniki, obrazy/artefakty, anulowanie). Jeśli platforma nie obsługuje funkcji, zwracać jawny błąd możliwości zamiast pozorować sukces.
- [ ] Dodać testy dla każdej domeny z istniejącej listy, rejestracji wielu kart, routingu do wybranej sesji, reconnectu, failoveru, błędów i korelacji identyfikatorów.

### Etap 3 — dalsze kanały integracji

- [ ] Zbadać natywne CLI/API poszczególnych agentów; nie zakładać, że CLI jest tylko wrapperem HTTP ani że wszystkie kanały mają identyczne możliwości.
- [ ] Dodać adaptery natywne dopiero po analizie rzeczywistych kontraktów i potrzeb.
- [ ] Rozważyć Firefox jako kolejny adapter przeglądarkowy po ustabilizowaniu obsługi Chrome.


## Rozdzielenie poleceń BC i BCS (2026-12-25)

- [x] Przenieść zarządzanie usługą systemd do osobnego polecenia `BCS start|stop|restart|status`, wskazującego wyłącznie `bcs.service`.
- [x] Przywrócić `BC` jako klienta CLI/API (`send`, `status`, `wait`, `cancel`, `artifacts`); zainstalować oba wykonywalne skrypty w `~/.local/bin`.
- [x] Zachować poprzedni skrypt zarządzający jako `~/.local/bin/BCS.legacy-backup`.
- [x] Dodać testy wrapperów (`../tests/test_command_wrappers.py`) i instrukcję w `BC-CLI.md`.
- [x] Weryfikacja: `PYTHONPATH=. pytest -q` — 65 passed; `BC --help` działa; `BCS status` potwierdza `bcs.service` active/running.
