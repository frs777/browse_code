# Browse Code — API i interfejs CLI

> Nazewnictwo komponentów: `BC` to CLI, `BCS` (`BCS — Browse Code Server`) to lokalny backend FastAPI, a `Browse Code` pozostaje nazwą produktu i rozszerzenia.

> Status dokumentu: opis wdrożonego kontraktu API/CLI i aktualnych ograniczeń.
> Zakres: backend FastAPI, CLI `BC` oraz istniejące rozszerzenie Chrome.
> Zdalny kanał poleceń działa obecnie z Gemini Web; rozszerzenie zawiera również adaptery innych domen, ale nie są one jeszcze podłączone do wspólnego kanału poleceń.

## 1. Architektura obecnego przepływu

Obecny przepływ narzędzi wygląda następująco:

```text
Agent w karcie przeglądarki
  └─ generuje znacznik <tool='...'>
       └─ content.js wykrywa zakończoną odpowiedź
            └─ POST /extension/run-tool
                 └─ FastAPI wykonuje narzędzie w WORKSPACE_DIR
                      └─ JSON z wynikiem wraca do content.js
                           └─ rozszerzenie wstrzykuje wynik do rozmowy
```

Poza wykonywaniem znaczników narzędziowych istnieje drugi przepływ: klient CLI/API tworzy zadanie HTTP, backend umieszcza je w kolejce, a aktywna karta Gemini odbiera polecenie przez WebSocket `/extension/ws`. Rozszerzenie wysyła prompt przez interfejs strony, obserwuje odpowiedź i raportuje wynik wraz z identyfikatorami zadania i żądania.

## 2. Serwer

- Framework: FastAPI.
- Domyślny adres nasłuchu: `http://127.0.0.1:5505`.
- CLI uruchamia serwer pod adresem `127.0.0.1:5505`.
- Workspace jest przechowywany w zmiennej procesu `WORKSPACE_DIR`.
- Klucz serwera jest ładowany z `~/.browse_code_key`; gdy plik nie istnieje, funkcja startowa próbuje wygenerować i zapisać nowy klucz.
- Tokeny sesji są przechowywane w pamięci procesu (`ACTIVE_SESSION_TOKENS`), a nie w trwałym magazynie.
- FastAPI udostępnia standardowe strony `/docs`, `/redoc` i schemat `/openapi.json`.

Nie umieszczać wartości klucza serwera ani tokenów sesji w dokumentacji, logach udostępnianych publicznie ani zgłoszeniach.

## 3. Uwierzytelnianie

Backend rozpoznaje dwa nagłówki:

| Nagłówek | Znaczenie |
|---|---|
| `X-Server-Key` | Klucz serwera; wymagany przez endpointy administracyjne i operacje narzędziowe. |
| `X-Session-Token` | Token aktywnej sesji agenta; wymagany przez operacje narzędziowe i zapis obrazu. |

`POST /extension/init` wymaga prawidłowego `X-Server-Key` i generuje nowy token sesji.

Tokeny sesji są procesowe. Restart backendu usuwa zbiór aktywnych tokenów, więc rozszerzenie musi ponownie zainicjalizować lub wznowić sesję zgodnie z obecnym przepływem. Sam fakt, że rozszerzenie wysyła heartbeat, nie przywraca utraconego tokenu.

Błędy uwierzytelniania zwracają HTTP 401.

## 4. Endpointy HTTP

### 4.1 `POST /extension/init`

Inicjalizuje sesję agenta.

**Nagłówki**
- `X-Server-Key: <server-key>`

**Body:** brak.

**Odpowiedź 200**
```json
{ "token": "<session-token>" }
```

Każde wywołanie tworzy nowy token UUID w postaci szesnastkowej i dodaje go do zbioru aktywnych tokenów procesu.

**Błędy**
- 401 — brak lub nieprawidłowy klucz serwera.

### 4.2 `GET /extension/ping`

Heartbeat rozszerzenia.

**Nagłówki**
- `X-Session-Token: <session-token>` — rozszerzenie wysyła go, jeśli ma token.

**Odpowiedź**
```json
{ "status": "ok" }
```

Endpoint zawsze zwraca powyższy status. Czas ostatniego heartbeat jest aktualizowany, gdy zbiór tokenów jest pusty albo przekazany token należy do aktywnych sesji. Parametr zapytania `v` jest przyjmowany, ale nie wpływa na odpowiedź.

Backend uznaje rozszerzenie za połączone przez 10 sekund od ostatniego zaakceptowanego heartbeat. Rozszerzenie Chrome wysyła ping natychmiast po uruchomieniu skryptu i następnie co 5 sekund.

### 4.3 `POST /extension/save-image`

Zapisuje nowo wygenerowany obraz do katalogu `agent-creations` wewnątrz workspace i rejestruje go jako artefakt.

**Nagłówki**
- `X-Server-Key`
- `X-Session-Token`
- `Content-Type: application/json`

**Body**
```json
{
  "base64": "data:image/png;base64,...",
  "command_id": "optional-command-id",
  "request_id": "optional-request-id"
}
```

Pole `base64` musi zawierać data URI. Obsługiwane są PNG, JPEG, WEBP, GIF oraz SVG z podstawową kontrolą zawartości. Dla artefaktu przypisanego do zadania wymagane są zgodne `command_id` i `request_id`; błędna korelacja zwraca HTTP 409.

**Odpowiedź powodzenia**
```json
{
  "status": "ok",
  "path": "agent-creations/generated_<id>.png",
  "artifact": {
    "artifact_id": "<uuid>",
    "name": "generated_<id>.png",
    "mime_type": "image/png",
    "size": 12345,
    "sha256": "<sha256>",
    "command_id": "<optional-id>",
    "request_id": "<optional-id>",
    "download_url": "/api/v1/artifacts/<uuid>"
  }
}
```

Nieprawidłowe data URI lub base64 zwraca HTTP 400, nieobsługiwany MIME lub niezgodność MIME z zawartością — HTTP 415, a przekroczenie limitu 25 MiB — HTTP 413.

### 4.4 `POST /set-workspace`

Zmienia workspace dla całego procesu backendu.

**Nagłówki**
- `X-Server-Key`
- `Content-Type: application/json`

**Body**
```json
{ "path": "/absolute/path/to/workspace" }
```

Ścieżka musi istnieć (`os.path.exists`). Endpoint nie sprawdza, czy wskazany obiekt jest katalogiem.

**Odpowiedź 200**
```json
{ "status": "success", "workspace": "/absolute/path/to/workspace" }
```

**Błędy**
- 400 — nieprawidłowa lub nieistniejąca ścieżka.
- 401 — brak lub nieprawidłowy klucz serwera.

Zmiana dotyczy procesu i nie jest zapisywana przez ten endpoint do trwałej konfiguracji.

### 4.5 `GET /status`

Zwraca workspace i listę procesów uruchomionych przez narzędzia terminalowe.

**Nagłówki**
- `X-Server-Key`

**Odpowiedź 200**
```json
{
  "workspace": "/absolute/path/to/workspace",
  "processes": [
    { "pid": "<internal-id>", "status": "running", "logs": "..." }
  ]
}
```

Lista zawiera identyfikator procesu, status i maksymalnie pięć ostatnich fragmentów logów po usunięciu kodów ANSI. Gdy nie ma procesów, `processes` jest pustą tablicą.

### 4.6 `POST /extension/run-tool`

Główny endpoint wykonujący narzędzia Browse Code.

**Nagłówki**
- `X-Server-Key`
- `X-Session-Token`
- `Content-Type: application/json`

**Body**
```json
{
  "tool_call": "<tool='read_lines' path='README.md' start='1' end='5'></tool>",
  "request_id": "UUID-lub-inny-unikalny-identyfikator"
}
```

- `tool_call` — tekstowy znacznik narzędzia wraz z argumentami.
- `request_id` — opcjonalny tekstowy identyfikator korelacyjny. Obecne rozszerzenie Chrome generuje UUID dla każdego wywołania.
- Starszy klient może pominąć `request_id`; wówczas nie działa ochrona przed ponownym wykonaniem oparta na tym identyfikatorze.

**Odpowiedź powodzenia 200**
```json
{
  "status": "succeeded",
  "output": "zawartość wyniku",
  "request_id": "..."
}
```

**Odpowiedź błędu**
```json
{
  "status": "failed",
  "output": "Error: opis błędu",
  "request_id": "..."
}
```

Kod odpowiedzi dla błędu narzędzia jest zwykle 400; błędy walidacji ścieżek zachowują status HTTP z wyjątku. Nieprawidłowy format wyniku może skutkować 500. Ponowne użycie identyfikatora w konflikcie zwraca 409.

#### Ochrona przed ponownym wykonaniem

Backend utrzymuje ograniczony, procesowy cache:
- klucz cache jest skrótem SHA-256 z tokenu sesji i `request_id`;
- odcisk treści narzędzia jest skrótem SHA-256 z `tool_call`;
- ponowienie zakończonego żądania z tym samym ID i tą samą treścią zwraca zapamiętaną odpowiedź bez ponownego wykonania;
- równoległy duplikat zwraca 409;
- użycie tego samego ID z inną treścią zwraca 409;
- cache przechowuje maksymalnie 512 zakończonych odpowiedzi i znika po restarcie procesu.

To zabezpieczenie dotyczy wywołań narzędzi, a nie całych promptów lub zadań agenta.

## 5. Narzędzia dostępne przez `/extension/run-tool`

| Narzędzie | Składnia znacznika | Działanie |
|---|---|---|
| `view_dir` | `<tool='view_dir'>ścieżka-względna</tool>` | Lista plików w katalogu; pusty tekst oznacza workspace. Pomija ścieżki zawierające katalogi ukryte, `node_modules` i `__pycache__`. |
| `read` | `<tool='read'>ścieżka</tool>` | Odczyt pliku tekstowego. |
| `read_lines` | `<tool='read_lines' path='plik' start='1' end='20'></tool>` | Odczyt zakresu linii z numeracją. |
| `search_code` | `<tool='search_code' query='tekst'>katalog</tool>` | Wyszukiwanie tekstu w plikach. Aktualna implementacja używa wyszukiwania stałego tekstu (`rg -F`, następnie `git grep -F` lub fallback tekstowy), nie wyrażeń regularnych. |
| `write` | `<tool='write' path='plik'>treść</tool>` | Zapisuje lub tworzy plik; tworzy brakujące katalogi nadrzędne. |
| `patch` | `<tool='patch' path='plik'><search>stary tekst</search><replace>nowy tekst</replace></tool>` | Zastępuje pierwsze dokładne wystąpienie bloku tekstu. |
| `terminal_run` | `<tool='terminal_run'>polecenie powłoki</tool>` | Uruchamia polecenie; czeka do 5 sekund, a dłuższe wykonanie pozostawia w tle. |
| `terminal_bg` | `<tool='terminal_bg'>polecenie powłoki</tool>` | Uruchamia proces w tle i zwraca wewnętrzny PID. |
| `terminal_logs` | `<tool='terminal_logs' pid='ID'></tool>` | Zwraca status i zgromadzone logi procesu. |
| `terminal_kill` | `<tool='terminal_kill' pid='ID'></tool>` | Kończy wskazany proces. |
| `cron_monitor` | `<tool='cron_monitor' pid='ID' delay='30'></tool>` | Czeka do maksymalnie 120 sekund i zwraca status oraz logi procesu. |

Wyniki narzędzi są ograniczane przez `truncate_output` do 12 000 znaków.

## 6. Obecny CLI

Punkt wejścia pakietu to komenda `BC`, mapowana w `setup.py` na `browse_code.cli:main`. Nazwa jest celowo zapisywana wielkimi literami, aby nie kolidować z istniejącym poleceniem systemowym `bc`.

`BC` bez podkomendy:
1. tworzy katalog `~/.browse_code`, jeśli go nie ma;
2. kopiuje pliki rozszerzeń Chrome i Firefox do katalogu użytkownika;
3. przy pierwszym uruchomieniu prowadzi przez instalację rozszerzenia;
4. wyświetla adres serwera i klucz uwierzytelniający;
5. uruchamia Uvicorn/FastAPI na `127.0.0.1:5505`.

Dostępne podkomendy:
- `BC send "prompt"` — tworzy zadanie w Gemini i domyślnie czeka na wynik;
- `BC send --file ./dokument.pdf "prompt"` — przesyła plik do Gemini jako załącznik; opcję `--file` można powtarzać;
- `BC send --new-chat "prompt"` — jawnie rozpoczyna nową rozmowę;
- `BC send --no-wait "prompt"` — zwraca ID zadania bez oczekiwania;
- `BC status <id>`, `BC wait <id>`, `BC cancel <id>` — odczyt, oczekiwanie i anulowanie.
- `BC artifacts list [--task ID]`, `BC artifacts download ID [--output PATH]` — przegląd i pobieranie wygenerowanych grafik.

Klucz API jest odczytywany z `~/.browse_code_key` lub zmiennej środowiskowej `BC_API_KEY`; nie jest umieszczany w URL ani automatycznie wypisywany przez klienta. Adres API można ustawić przez `BC_API_URL` lub opcję `--api-url`.

## 7. Istotne ograniczenia i punkty audytu

1. **Kanał backend → karta.** Pierwotny audyt wykazał jego brak. W bieżącej implementacji istnieją HTTP API zadań i WebSocket /extension/ws, a Chrome content script rejestruje aktywną sesję Gemini i odbiera polecenia. Testy automatyczne obejmują dispatch i korelację; test E2E na aktywnej karcie pozostaje do wykonania po aktywacji zmian.
2. **Token sesji jest ulotny.** Restart backendu unieważnia tokeny i cache idempotencji.
3. **Procesy i workspace są stanem procesu.** Restart usuwa listę procesów, cache, heartbeat, tokeny i przywraca domyślną wartość workspace z kodu, dopóki rozszerzenie ponownie nie wyśle `/set-workspace`.
4. **Polecenia terminalowe mają szerokie uprawnienia.** `terminal_run` i `terminal_bg` używają `subprocess.Popen(..., shell=True)` w workspace. W obecnym endpointzie nie ma allowlisty poleceń ani dodatkowego potwierdzenia użytkownika.
5. **Walidacja ścieżek wymaga osobnego przeglądu.** `secure_path` opiera kontrolę na `abspath` i `startswith`; nie używa `realpath` ani nie rozwiązuje symlinków. Porównanie prefiksowe może błędnie dopuścić ścieżkę o wspólnym prefiksie z workspace.
6. **Heartbeat nie jest pełną kontrolą sesji.** `/extension/ping` zwraca `status: ok` również wtedy, gdy token nie jest aktywny; w takim przypadku może po prostu nie aktualizować czasu heartbeat.
7. **CORS jest szeroki.** Konfiguracja dopuszcza wskazane domeny aplikacji AI, schematy rozszerzeń oraz localhost/127.0.0.1 na dowolnym porcie; metody i nagłówki są ustawione na `*`, a credentials na `true`.
8. **Wyszukiwanie nie jest regexem.** Aktualny kod używa opcji `-F` i wyszukiwania substringowego w fallbacku, mimo że część historycznych opisów projektu mówi o regex.
9. **Zapis obrazu ma słabszą sygnalizację błędu HTTP.** Błąd jest zwracany w JSON z polem `status: error`, ale bez odpowiedniego kodu HTTP.
10. **Ustawienie workspace nie sprawdza typu ścieżki.** Sprawdza tylko `os.path.exists`, a więc również istniejący plik może przejść walidację endpointu.

Powyższe punkty są obserwacjami kodu, nie stwierdzeniem, że wszystkie zostały już odtworzone w testach E2E.

## 8. Model orkiestracji poleceń

Wdrożony przepływ zadania użytkownika:

1. CLI `BC` lub klient HTTP tworzy zadanie przez `POST /api/v1/commands`.
2. Backend zapisuje zadanie w kolejce i nadaje mu Command ID oraz Request ID.
3. Zarejestrowane rozszerzenie odbiera polecenie przez WebSocket `/extension/ws`.
4. Rozszerzenie wstawia tekst i ewentualne załączniki do aktywnej rozmowy Gemini przez interfejs strony.
5. Rozszerzenie obserwuje generowanie, zbiera tekst i artefakty oraz raportuje stan zadania.
6. CLI/API odczytuje status i wynik; HTTP 202 oznacza przyjęcie do kolejki, a nie wykonanie.

Obecna implementacja ma jeden globalny aktywny WebSocket i jest ograniczona do Gemini Web. Rozszerzenie obsługuje też inne domeny, ale jego kod połączenia WebSocket ma jawne warunki `hostname === 'gemini.google.com'`. Uogólnienie na kolejne platformy wymaga wykorzystania istniejącej listy obsługiwanych domen i rejestru adapterów, a po stronie backendu rejestru wielu aktywnych kart/agentów zamiast pojedynczego gniazda globalnego.

### Poza zakresem pierwszego etapu

- Firefox — późniejszy adapter przeglądarkowy.
- Bezpośrednie uruchamianie agentów przez ich natywne CLI/API — osobny etap po zbadaniu konkretnych narzędzi.
- Nowy, rozbudowany framework agentów lub system pluginów — nie jest obecnie potrzebny.

## 9. Zakres weryfikacji tego dokumentu

Dokument opracowano na podstawie odczytu kodu:
- `browse_code/server.py`
- `browse_code/cli.py`
- `browse_code/extension_chrome/content.js`
- `browse_code/extension_chrome/popup.js`
- `browse_code/extension_chrome/background.js`
- `browse_code/extension_chrome/manifest.json`
- `setup.py`
- `README.md`

Powyższy opis początkowy został uzupełniony po wdrożeniu pierwszego etapu kanału poleceń. Kontrakty poniżej opisują aktualny stan backendu; integracja rozszerzenia i CLI pozostaje w toku.

## 10. Kanał poleceń Gemini — wdrożony backend

### 10.1 Utworzenie polecenia

`POST /api/v1/commands`

Wymagany nagłówek: `X-Server-Key`.

Przykład:

```json
{
  "prompt": "Przeanalizuj bieżącą rozmowę i podsumuj ustalenia.",
  "kind": "text",
  "attachments": [],
  "new_chat": false,
  "timeout_seconds": 240,
  "client_request_id": "opcjonalny-identyfikator-klienta"
}
```

Odpowiedź HTTP 202 zawiera identyfikator `id`, `request_id`, stan `queued`, pełny snapshot zadania oraz adresy odczytu i anulowania. Ponowienie tego samego `client_request_id` z identycznym żądaniem zwraca istniejące zadanie. Użycie tego samego identyfikatora z inną treścią zwraca HTTP 409.

Pole `attachments` zawiera identyfikatory zwrócone przez upload API. Każdy identyfikator jest rozwiązywany do bezpiecznych metadanych pliku; nieznany lub wygasły upload zwraca HTTP 404.

### 10.1.1 Upload pliku

`POST /api/v1/uploads` — surowe bajty pliku w body żądania; wymagane nagłówki `X-Server-Key`, `X-File-Name` (nazwa zakodowana procentowo w UTF-8) i `Content-Type`.

Odpowiedź HTTP 201 zwraca `upload_id`, oryginalną nazwę, wykryty MIME, rozmiar, SHA-256 i czas wygaśnięcia. Nie ujawnia lokalnej ścieżki serwera.

Rozszerzenie pobiera bajty przez `GET /api/v1/uploads/{upload_id}/content`, wymagający zarówno `X-Server-Key`, jak i aktywnego `X-Session-Token`. Ten endpoint służy wyłącznie do przekazania pliku istniejącemu rozszerzeniu.

Aktualne limity:
- maksymalnie 25 MiB na plik;
- maksymalnie 10 załączników i łącznie 50 MiB w jednym zadaniu;
- retencja uploadu: 1 godzina;
- typy obejmują PDF, popularne formaty tekstowe/kodu, DOC/DOCX/ODT, XLS/XLSX, PPTX, ZIP oraz PNG/JPEG/WEBP/GIF;
- typ jest weryfikowany na podstawie zawartości, a deklarowany MIME jest porównywany z wykrytym typem;
- pliki są zapisywane poza workspace, w prywatnym katalogu `~/.browse_code/uploads`, z uprawnieniami pliku 0600.

### 10.2 Odczyt i anulowanie

- `GET /api/v1/commands/{id}` — zwraca aktualny stan, wynik, artefakty i ewentualny błąd.
- `POST /api/v1/commands/{id}/cancel` — anuluje zadanie; jeśli rozszerzenie jest połączone, backend wysyła również komunikat `command.cancel`.

Oba endpointy wymagają `X-Server-Key`. Nieznany identyfikator zwraca HTTP 404.

### 10.2.1 Artefakty

- `GET /api/v1/artifacts?command_id={id}` — lista artefaktów; filtr po zadaniu jest opcjonalny.
- `GET /api/v1/artifacts/{artifact_id}` — pobranie pliku jako załącznika; wymagany `X-Server-Key`.

Wygenerowane obrazy są zapisywane w `agent-creations/`. Metadane zawierają Artifact ID, nazwę, MIME, rozmiar, SHA-256, datę, Command ID i Request ID. Indeks jest utrwalany w ukrytym katalogu `agent-creations/.bc-artifacts/`, więc lista pozostaje dostępna po restarcie serwera. Pliki są zapisywane z uprawnieniami 0600; endpoint pobierania wymusza `X-Content-Type-Options: nosniff` i nagłówek `Content-Disposition: attachment`.
Rozszerzenie utrzymuje zadanie aktywne przez maksymalnie 5 sekund po rozpoznaniu końcowej odpowiedzi tekstowej, aby wykryć obraz wygenerowany asynchronicznie i poczekać na zakończenie zapisu artefaktu. Oczekiwanie wydłuża się, jeśli zapis obrazu nadal trwa.

### 10.3 WebSocket rozszerzenia

Adres: `ws://127.0.0.1:5505/extension/ws`.

Pierwsza wiadomość po połączeniu musi być rejestracją:

```json
{
  "type": "extension.hello",
  "protocol_version": 1,
  "session_token": "token-z-extension/init",
  "platform": "Gemini",
  "tab_id": "identyfikator-karty"
}
```

Token jest przesyłany w treści pierwszej wiadomości, nie w URL. Backend akceptuje wyłącznie Origin `https://gemini.google.com` i jedną aktywną kartę Gemini. Błędna wersja protokołu, Origin, token lub platforma powoduje zamknięcie połączenia kodem 4400, 4401 lub 4403; druga karta otrzymuje 4409.

Po rejestracji serwer zwraca `extension.ready` i wysyła zadania jako `command.send`. Rozszerzenie raportuje zdarzenia:
- `event.command_accepted`;
- `event.attachment_upload_started`;
- `event.generation_started`;
- `event.artifact`;
- `event.generation_completed`;
- `event.command_failed`.

Wszystkie zdarzenia zadania zawierają `command_id`. Rozłączenie rozszerzenia oznacza aktywne zadania jako `failed` z kodem `EXTENSION_DISCONNECTED`; zadania oczekujące pozostają w kolejce.

### 10.4 Stany zadania

`queued` → `dispatched` → `accepted` → `uploading_attachments` → `generating` → `collecting_artifacts` → `completed`

Możliwe stany końcowe: `completed`, `failed`, `timeout`, `cancelled`. Nie każdy etap pośredni musi wystąpić w każdym zadaniu.

### 10.5 Ograniczenia pierwszego etapu

- Stan zadań i kolejka są przechowywane w pamięci procesu; restart serwera je unieważnia.
- Jedna aktywna karta Gemini i jedno połączenie rozszerzenia.
- Limit kolejki: 20 oczekujących zadań; historia jest ograniczona do 200 wpisów.
- Timeout zadania domyślnie 240 sekund, dozwolony zakres 5–1800 sekund.
- Backend kanału poleceń, klient WebSocket istniejącego rozszerzenia Chrome oraz CLI `BC send/status/wait/cancel` są zaimplementowane dla Gemini Web. Pozostałe domeny wymienione w manifeście i popupie nie mają jeszcze podłączonego routingu poleceń. Nie wykonano jeszcze testu E2E na żywej karcie po aktywacji zmian.
- Uploady są procesowo rejestrowane; po restarcie ich identyfikatory wygasają. Pliki nie są usuwane z workspace, ponieważ są przechowywane w osobnym katalogu tymczasowym.
- Wykrywanie obrazów po zakończeniu generowania, zapis w `agent-creations`, korelacja Command ID/Request ID, trwały indeks metadanych i komendy `BC artifacts list/download` są zaimplementowane. Nie wykonano jeszcze testu E2E generowania grafiki na aktywnej karcie.
