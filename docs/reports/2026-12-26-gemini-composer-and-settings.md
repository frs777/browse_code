# Gemini Web — poprawa edytora, wysyłania i synchronizacji workspace

**Data:** 2026-12-26
**Repozytorium:** `/home/frs/Projekty/BC-F/engine`
**Gałąź:** `feature/command-api-gemini`
**Bazowy HEAD:** `7f9c0f55371882e36bb5cc56b5e7621206b201d7`

## Zakres

Naprawa dwóch potwierdzonych problemów w istniejącym rozszerzeniu Chrome:

1. Nieaktualny selektor edytora Gemini i brak oczekiwania na dynamicznie pojawiający się przycisk wysyłania.
2. Popup oznaczał ustawienia jako zapisane przed potwierdzeniem synchronizacji workspace z backendem.

Zachowano dotychczasowy cykl sesji: `INITIALIZE_AGENT` wysyła `SYSTEM_PROMPT` podczas rozpoczęcia nowego czatu; `RESUME_AGENT` nie wysyła ponownie tego promptu. Nie zmieniano logiki inicjalizacji/wznawiania.

## Ustalenia diagnostyczne

- Odczyt aktualnej karty Gemini pokazał edytor z etykietą dostępną `Wpisz prompta dla Gemini`.
- Kod źródłowy rozszerzenia szukał wyłącznie starego selektora `rich-textarea div.ql-editor[contenteditable="true"][role="textbox"]`. Nie obejmował aktualnego elementu widocznego w karcie.
- Przycisk wysyłania jest tworzony/aktywowany dopiero po wstawieniu tekstu. Dotychczasowy kod sprawdzał go tylko raz i przy nieznalezieniu od razu przechodził do Enter.
- Po kliknięciu przycisku stary kod zwracał sukces bez potwierdzenia, że edytor został opróżniony lub generowanie ruszyło.
- `Save Settings` wyświetlał `Saved!` po zapisie do `chrome.storage.local`, nie czekając na wynik `POST /set-workspace`. Błąd synchronizacji był tylko logowany w konsoli.
- Katalog rozszerzenia `/home/frs/.browse_code/extension_chrome` zawierał kopie `content.js`, `command_protocol.js` i `popup.js` zgodne ze stanem źródłowym sprzed tej poprawki. Ich SHA-256 różniły się od plików po zmianach w repozytorium. `manifest.json` i `tool_protocol.js` były zgodne.
- Nie potwierdzono przez stronę `chrome://extensions`, że właśnie ten katalog jest aktualnie załadowanym źródłem rozszerzenia. Nie kopiowano plików do katalogu aktywnego i nie przeładowywano rozszerzenia.

## Zmiany

### `browse_code/extension_chrome/command_protocol.js`

- Dodano selektor edytora uwzględniający aktualną etykietę Gemini i zachowujący dotychczasowe selektory jako fallback.
- Dodano wyszukiwanie widocznego, aktywnego przycisku z etykietą `Wyślij` lub `Send`; przyciski wyłączone i niewidoczne są pomijane.
- Dodano oczekiwanie na pojawienie się przycisku po wstawieniu promptu.
- Dodano warunek potwierdzenia wysłania: pusty edytor albo aktywne generowanie.

### `browse_code/extension_chrome/content.js`

- Zaktualizowano selektor edytora Gemini.
- Rozszerzono obsługę przycisku o `Wyślij`.
- Rozszerzenie czeka do 6 sekund na dynamiczny przycisk.
- Jeżeli przycisk nie pojawi się, wykonuje pojedynczą próbę Enter (keydown + keyup).
- Po pojedynczej próbie oczekuje na potwierdzenie. Przy wyniku niejednoznacznym zwraca błąd i nie wysyła promptu ponownie automatycznie.

### `browse_code/extension_chrome/popup.js`

- Zapis lokalny i synchronizacja z backendem są rozróżniane.
- `Saved & synced` pojawia się dopiero po odpowiedzi HTTP sukces, poprawnym JSON i potwierdzeniu dokładnie tej samej ścieżki workspace.
- Błąd HTTP, sieci, odpowiedzi JSON lub rozbieżna ścieżka jest widoczna w popupie.
- Brak klucza serwera daje komunikat `Saved locally — server key missing`, a nie fałszywy sukces synchronizacji.
- Synchronizacja przy otwieraniu popupu również raportuje błąd w konsoli.

## Testy

### RED — przed implementacją

Polecenie:

```bash
node --test tests/popup_settings.test.cjs tests/command_protocol.test.cjs
```

Wynik: **9 passed, 7 failed**. Testy regresyjne wykazały brak nowych zachowań:
- brak API wykrywania edytora i przycisku oraz potwierdzania wysłania;
- popup wyświetlał `Saved!` natychmiast, również przy błędzie backendu i braku klucza.

### GREEN — po implementacji

- `node --test tests/command_protocol.test.cjs` — **13 passed**.
- `node --test tests/popup_settings.test.cjs` — **3 passed**.
- `node --check browse_code/extension_chrome/content.js` — PASS.
- `node --check browse_code/extension_chrome/command_protocol.js` — PASS.
- `node --check browse_code/extension_chrome/popup.js` — PASS.
- `node --test tests/*.test.cjs` — **44 passed, 0 failed**.
- `PYTHONPATH=. pytest -q` — **65 passed**.

Pytest zgłosił ostrzeżenie `PytestDeprecationWarning`: nieustawiona opcja `asyncio_default_fixture_loop_scope`. Testy zakończyły się poprawnie; ostrzeżenia nie ukryto ani nie zmieniano konfiguracji.

## Ograniczenia weryfikacji

- Nie wykonano live E2E `BC send → Gemini → odpowiedź`.
- Kapture nie udostępnił konsoli ani szczegółowego DOM — serwer zwracał HTTP 429. Zawartość karty została odczytana przez dostępny kontekst przeglądarki.
- Zmiany źródłowe nie zostały zsynchronizowane do `/home/frs/.browse_code/extension_chrome`.
- Nie przeładowano rozszerzenia, nie odświeżono karty, nie restartowano BCS ani innych procesów.
- Testy potwierdzają zachowanie helperów, popupu i brak regresji w istniejących testach; nie zastępują testu w rzeczywistym Gemini.

## Zmienione pliki zadania

- `browse_code/extension_chrome/command_protocol.js`
- `browse_code/extension_chrome/content.js`
- `browse_code/extension_chrome/popup.js`
- `tests/command_protocol.test.cjs`
- `tests/popup_settings.test.cjs`
- `docs/superpowers/plans/2026-12-26-gemini-composer-and-settings.md`
- `docs/reports/2026-12-26-gemini-composer-and-settings.md`

## Pozostaje

1. Po osobnej zgodzie zsynchronizować wyłącznie zatwierdzone pliki rozszerzenia do katalogu faktycznie załadowanego w Chrome.
2. Przeładować rozszerzenie i odświeżyć kartę Gemini.
3. Wykonać kontrolowany E2E dla inicjalizacji, wznowienia, `Save Settings`, `BC send` i odbioru odpowiedzi.
4. Zapisać rzeczywiste Command ID, Request ID i wynik E2E. Do tego czasu E2E pozostaje niezweryfikowane.

---

## Follow-up — mapowanie przycisku wysyłania (2026-12-26)

### Przyczyna
Poprzednia implementacja szukała etykiet na zwykłych elementach `button` i klikała znaleziony element. Aktualny interfejs Gemini używa kontrolki `gem-icon-button.send-button`; właściwa obsługa kliknięcia znajduje się na hoście komponentu, a wewnętrzny `button` jest elementem wizualnym. W rezultacie syntetyczne zdarzenie Enter mogło pozostawić wiadomość w edytorze.

### Zmiana
- `command_protocol.js`: dodano wykrywanie hosta `gem-icon-button.send-button`, kontrolę widoczności i stanu disabled hosta oraz wewnętrznego przycisku, a także oczekiwanie na dynamiczne pojawienie się kontrolki.
- `content.js`: wysyłanie klika host komponentu. Usunięto syntetyczny Enter jako pozorny fallback; jeśli kontrolka nie istnieje lub jest wyłączona, prompt pozostaje niewysłany, a funkcja zwraca błąd.
- Zachowano wyszukiwanie przycisku po etykietach jako fallback dla wariantów interfejsu bez hosta custom element.
- `tests/command_protocol.test.cjs`: dodano testy hosta, stanu disabled i dynamicznego pojawienia się kontrolki.

### TDD i weryfikacja
- RED: `node --test tests/command_protocol.test.cjs` — 13 passed, 3 failed; wszystkie trzy nowe przypadki nie przechodziły, ponieważ brakowało obsługi hosta.
- GREEN: `node --test tests/command_protocol.test.cjs` — 16 passed.
- `node --check browse_code/extension_chrome/content.js` — PASS.
- `node --check browse_code/extension_chrome/command_protocol.js` — PASS.
- `node --test tests/*.test.cjs` — 47 passed, 0 failed.
- `PYTHONPATH=. pytest -q` — 65 passed. Pozostało istniejące ostrzeżenie `PytestDeprecationWarning` dotyczące nieustawionego `asyncio_default_fixture_loop_scope`.

### Synchronizacja i ograniczenia
- Pliki `content.js` i `command_protocol.js` zsynchronizowano do `/home/frs/.browse_code/extension_chrome/`; kopie źródłowe i lokalne mają zgodne SHA-256.
- Nie przeładowano rozszerzenia, nie odświeżono karty, nie restartowano BCS ani innych procesów.
- Testy jednostkowe potwierdzają wybór i walidację hosta, ale live E2E `BC send → Gemini → odpowiedź` pozostaje do wykonania po przeładowaniu rozszerzenia. Nie deklarujemy jeszcze, że ręczne klikanie zostało usunięte w aktywnej karcie.
