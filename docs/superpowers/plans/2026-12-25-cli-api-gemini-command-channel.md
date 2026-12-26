# CLI/API → Gemini Web command channel — plan architektury

> Status: architektura zatwierdzona; wdrażanie etapowe. Backend managera, HTTP API, WebSocket, klient WebSocket istniejącego rozszerzenia Chrome, CLI `BC`, upload/transfer plików przez UI Gemini oraz indeksowanie/pobieranie wygenerowanych grafik jako artefaktów są zaimplementowane i przetestowane jednostkowo/API. Test E2E wszystkich przepływów na aktywnej karcie pozostaje do wykonania po aktywacji zmian.
> Pierwszy zakres: istniejące rozszerzenie Browse Code dla Chrome + aktywna sesja Gemini Web.
> Firefox i bezpośrednie uruchamianie agentów przez ich natywne CLI/API pozostają kolejnymi etapami.

## Cel

Umożliwić wysyłanie poleceń, plików wejściowych i żądań generowania grafiki z terminala lub klienta HTTP do aktywnej karty Gemini Web, śledzenie wykonania i odbieranie tekstu oraz plików wynikowych.

## Ustalenia z audytu

- BC-F ma serwer FastAPI w `browse_code/server.py`, CLI `BC` w `browse_code/cli.py` i istniejące rozszerzenie Chrome MV3.
- Obecny przepływ jest inicjowany przez kartę: rozszerzenie wykrywa znaczniki narzędzi w odpowiedzi modelu i wywołuje `POST /extension/run-tool`.
- Początkowo brakowało kanału backend → karta; obecnie istnieją model zadania, HTTP API, WebSocket i klient WebSocket w istniejącym rozszerzeniu Chrome. Test E2E na aktywnej karcie pozostaje do wykonania po aktywacji zmian.
- CLI ma podkomendy `BC send/status/wait/cancel`, `BC send --file` oraz `BC artifacts list/download`; ich działanie jest pokryte testami jednostkowymi i API.
- Istniejący `POST /extension/save-image` został rozszerzony o walidację danych obrazu, korelację Command ID/Request ID i rejestrację trwałego artefaktu.
- `API.md` w katalogu głównym jest śledzony przez Git i zawiera aktualny kontrakt HTTP, WebSocket, uploadów oraz artefaktów.

## Wnioski z projektów referencyjnych

### `sources/opencode-gemini-bridge`

Warto wykorzystać koncepcje:
- oddzielenie protokołu od logiki brokera i transportu;
- identyfikatory `message_id` i `request_id`, wersjonowanie oraz walidację komunikatów;
- rejestr klientów/zakładek i jednoznaczne kierowanie polecenia do jednego wykonawcy;
- jawny cykl życia zadania: `queued → dispatched → accepted → generating → completed/failed/timeout/cancelled`;
- timeouty, obsługę rozłączenia rozszerzenia, błędy z kodami i ograniczoną historię zakończonych zadań.

Nie kopiować całego brokera ani pluginu OpenCode. BC-F ma już serwer i rozszerzenie.

### `sources/gemini-bridge`

Warto wykorzystać koncepcje:
- HTTP API jako interfejs dla klientów zewnętrznych;
- WebSocket jako kanał dostarczania zadań i zwracania zdarzeń do rozszerzenia;
- osobne typy zadań tekstowych, przesyłania plików i generowania mediów;
- przesyłanie binarnych danych pliku z metadanymi MIME/nazwy/rozmiaru;
- odbiór wyniku obrazu jako bajtów/MIME i zapis pliku po stronie serwera;
- kontrolę, czy wykryty obraz jest nową grafiką wygenerowaną przez Gemini, a nie miniaturą z wyszukiwania lub starszą grafiką.

Nie kopiować alternatywnego backendu Gemini ani mechanizmu pobierania ciasteczek. Preferowana jest obsługa przez UI istniejącej, zalogowanej sesji Chrome. Niepubliczne mechanizmy Gemini wolno rozważyć wyłącznie wtedy, gdy nie istnieje realna alternatywa przez UI; taki adapter musi być odseparowany, objęty testami zgodności i opisem ryzyka zmian po stronie Google. Nie wykradać ani nie utrwalać tokenów/cookies poza istniejącym mechanizmem sesji.

## Zasada nadrzędna: jedno istniejące rozszerzenie

Nie tworzymy drugiego rozszerzenia, drugiego manifestu, drugiego ID ani równoległego content scriptu. Rozbudowujemy aktualne rozszerzenie Browse Code dla Chrome, zachowując jego identyfikator, konfigurację, selektory, mechanizm narzędzi i dotychczasowe zachowanie.

Nowy kanał poleceń ma być dodatkową funkcją obecnego rozszerzenia. Nie wolno usuwać ani dublować dotychczasowego przepływu `/extension/run-tool`. Firefox będzie osobnym, późniejszym adapterem korzystającym z tego samego kontraktu backendowego.

## Proponowana architektura

Jeden serwer BC-F pozostaje właścicielem zadań. CLI jest klientem HTTP tego samego API co inne programy. Istniejące rozszerzenie Chrome jest wykonawcą zadań i utrzymuje połączenie WebSocket z serwerem.

```text
CLI (BC send/status/wait)        Klient HTTP / curl
              \                    /
               └── HTTP API (FastAPI)
                          |
                   Command Manager
              kolejka, stan, timeout, wynik
                          |
                WebSocket /extension/ws
                          |
             ISTNIEJĄCE rozszerzenie Chrome
                          |
                     Gemini Web
                 /        |        \
             tekst    pliki wejściowe   grafika
                 \        |        /
                  wynik / artefakty
                          |
                      HTTP API
```

Nie tworzymy drugiego serwera, osobnego MCP ani nowego frameworka agentów.

## Kontrakt HTTP — stan bieżący i rozszerzenia do wykonania

### Utworzenie zadania

`POST /api/v1/commands`

Przykład polecenia tekstowego:

```json
{
  "prompt": "Przeanalizuj załączone dokumenty.",
  "kind": "text",
  "attachments": ["upload_id_1", "upload_id_2"],
  "new_chat": false,
  "timeout_seconds": 240,
  "client_request_id": "opcjonalny-klucz-idempotencji"
}
```

Przesłanie plików wejściowych odbywa się osobnym endpointem upload, aby nie kodować dużych plików jako base64 w JSON:

- `POST /api/v1/uploads` — surowe bajty pliku w body; `X-File-Name` przenosi zakodowaną nazwę, a `Content-Type` deklarowany MIME. Backend waliduje rozmiar i zawartość, zapisuje plik tymczasowo i zwraca `upload_id` oraz metadane.
- `POST /api/v1/commands` — polecenie może wskazywać jeden lub wiele wcześniej przesłanych `upload_id`.
- Upload API wymaga lokalnego klucza serwera; pobranie bajtów przez rozszerzenie wymaga dodatkowo aktywnego tokenu sesji. Metadane uploadów są procesowe, a pliki mają ograniczoną retencję i prywatne uprawnienia systemowe.

Typ zadania wejściowego:
- `text` — prompt, opcjonalnie z załącznikami. Polecenie generowania grafiki jest zwykłym promptem tekstowym; wygenerowany obraz trafia do `artifacts[]`.

Odpowiedź: HTTP `202 Accepted`, `id`, `status: queued` i adres zasobu zadania. 202 oznacza wyłącznie przyjęcie do kolejki — nigdy ukończenie.

### Odczyt stanu, wynik i anulowanie

- `GET /api/v1/commands/{id}` — stan, czasy, wynik, metadane artefaktów lub jawny błąd.
- `POST /api/v1/commands/{id}/cancel` — anulowanie, jeśli zadanie nie weszło w nieprzerywalny etap.
- `GET /api/v1/artifacts/{artifact_id}` — kontrolowane pobranie wyniku (np. grafiki).
- Opcjonalny SSE można dodać później; początkowo CLI może odpytywać zasób zadania z kontrolowanym interwałem.

Przykładowe stany:
`queued`, `dispatched`, `accepted`, `uploading_attachments`, `generating`, `collecting_artifacts`, `completed`, `failed`, `timeout`, `cancelled`.

Wynik tekstowy zawiera `result.text`. Wyniki plikowe i grafika są zwracane jako `artifacts[]` z `artifact_id`, `mime_type`, nazwą, rozmiarem i kontrolowanym adresem pobrania. Status nie zawiera dużych payloadów base64 ani lokalnych ścieżek systemowych.

### Uwierzytelnianie i walidacja

- API dla CLI i lokalnych klientów: istniejący klucz serwera w nagłówku, nigdy w URL.
- Rozszerzenie: sesja inicjowana istniejącym mechanizmem `/extension/init`; WebSocket uwierzytelnia się komunikatem rejestracyjnym po otwarciu połączenia.
- Walidować Origin, rolę klienta, wersję protokołu, rozmiar i strukturę wiadomości.
- Ograniczyć rozmiary uploadu, liczbę załączników, typy MIME i czas przechowywania; nie ufać rozszerzeniu pliku ani MIME podanemu przez klienta bez walidacji zawartości.
- Nie logować kluczy, tokenów, pełnych promptów ani danych plików.

## Protokół istniejące rozszerzenie ↔ serwer

Minimalny zestaw wiadomości:
- `extension.hello`: identyfikator karty, wersja protokołu, adres/typ strony i token sesji;
- `extension.heartbeat` / `extension.status`: żywotność i gotowość wykonawcy;
- `command.send`: ID zadania, prompt, tryb, timeout, lista metadanych załączników i opcje nowej rozmowy;
- `event.command_accepted`, `event.attachment_upload_started`, `event.generation_started`;
- `event.response` lub `event.generation_completed`: tekst i metadane wyniku;
- `event.artifact` albo kontrolowany upload binarny;
- `event.command_failed`: kod i opis błędu.

Każda wiadomość ma `protocol_version` i własne `message_id`; zdarzenia zadania mają wspólny `request_id`. Dane plików przesyłamy kanałem binarnym lub kontrolowanym HTTP uploadem, nie jako nieograniczone pola JSON. Rozszerzenie raportuje osobno przyjęcie załączników przez interfejs Gemini i rozpoczęcie generowania.

## Przesyłanie plików do Gemini

CLI/API przyjmuje plik, a serwer przekazuje go jako część zadania do istniejącego rozszerzenia Chrome. Rozszerzenie w pierwszej kolejności wykorzystuje aktualny interfejs Gemini do dodawania załączników. Niepubliczne mechanizmy Gemini można zastosować tylko wtedy, gdy UI nie daje wykonalnej alternatywy; wtedy należy odizolować je w adapterze, opisać zależność od wewnętrznego protokołu, wersjonowanie/wykrywanie zmian i pokryć testami. Nie wolno przedstawiać takiego rozwiązania jako stabilnego oficjalnego API.

Przepływ:
1. Klient przesyła plik do `POST /api/v1/uploads`.
2. Serwer sprawdza rozmiar, rzeczywisty typ, nazwę, uprawnienia i zapisuje plik tymczasowo.
3. Klient tworzy zadanie z `attachments: [upload_id]`.
4. Rozszerzenie odbiera zadanie i dodaje plik do kompozytora Gemini przez obsługiwany mechanizm interfejsu (input file / DataTransfer, po weryfikacji aktualnego DOM i ograniczeń Chrome).
5. Rozszerzenie potwierdza, że Gemini pokazuje załącznik w kompozytorze. Samo ustawienie inputu plikowego nie jest dowodem przyjęcia załącznika.
6. Dopiero po potwierdzeniu załączników wysyłany jest prompt.
7. Gemini generuje odpowiedź; wynik jest przypisany do tego samego `request_id`.
8. Pliki tymczasowe są usuwane zgodnie z retencją po zakończeniu lub wygaśnięciu zadania.

W pierwszej wersji obsłużyć typy plików rzeczywiście akceptowane przez bieżący interfejs Gemini. Lista i limity muszą być jawne w API/CLI, a nie obiecywać dowolne formaty. Testy obejmują co najmniej plik tekstowy i PDF, jeśli UI Gemini w aktualnym koncie je przyjmuje; inne formaty dodawać na podstawie weryfikacji.

## Grafika i artefakty

Grafika jest obsługiwana jako artefakt wyniku zwykłego zadania tekstowego:
1. Klient wysyła zwykły prompt, np. `BC send "Wygeneruj ilustrację ..."`.
2. Rozszerzenie uruchamia prompt w Gemini i wykrywa nowy obraz wygenerowany w ramach tego zadania.
3. Adapter wykrywa wyłącznie nowy, gotowy obraz wygenerowany w ramach bieżącego zadania.
4. Rozszerzenie pobiera bajty obrazu i przekazuje je do serwera z ID zadania i MIME.
5. Serwer waliduje rozmiar/MIME, zapisuje plik w `agent-creations` i zwraca metadane artefaktu.
6. CLI wypisuje lokalną ścieżkę zapisu i ewentualny adres pobrania API.

Nie wolno uznać miniatur z wyszukiwania, starych obrazów ani elementów interfejsu za wynik generowania. Wideo i edycja obrazów pozostają poza pierwszym zakresem.

## Kierowanie do karty i współbieżność

- W pierwszej wersji obsługujemy jedną aktywną sesję/zakładkę roboczą Gemini w Chrome.
- Rozszerzenie zgłasza gotowość karty; serwer kieruje polecenie tylko do niej.
- Jedno zadanie naraz na kartę. Kolejne trafia do ograniczonej kolejki FIFO albo otrzymuje jawny błąd `BUSY/QUEUE_FULL`.
- Nie przejmować rozmowy, gdy użytkownik właśnie pisze; nie wysyłać promptu bez gotowego kompozytora.
- Utrata połączenia kończy przypisane zadanie jawnym błędem. Nie powtarzać automatycznie promptu, jeśli nie wiadomo, czy Gemini go otrzymał.
- Pierwsza wersja może przechowywać stan zadań w pamięci procesu, z jawnym unieważnieniem po restarcie; trwały magazyn to osobna decyzja.

## CLI — zatwierdzony interfejs docelowy

- `BC send "polecenie"` — wysyła zadanie i domyślnie czeka na wynik.
- `BC send --file ./dokument.pdf "przeanalizuj załącznik"` — wysyła plik do Gemini i zleca analizę.
- `BC send --file ./a.pdf --file ./b.txt "porównaj dokumenty"` — wiele załączników.
- `BC send --file ./obraz.png "Opisz obraz"` — analizuje istniejącą grafikę jako załącznik.
- `BC send "Wygeneruj ilustrację ..."` — generuje obraz; wynik jest artefaktem zadania.
- `BC artifacts list [--task ID]` i `BC artifacts download ID` — przegląd i pobieranie wygenerowanych grafik/plików.
- `BC send --new-chat "polecenie"` — rozpoczyna nową rozmowę tylko na jawne żądanie.
- `BC status <id>`, `BC wait <id>`, `BC cancel <id>` — zarządzanie zadaniem.
- Opcjonalne `--no-wait` zwraca ID bez oczekiwania na wynik.

CLI jest klientem HTTP tego samego API; nie implementuje osobnego transportu do rozszerzenia.

## Mapa zmian — do realizacji po zatwierdzeniu

- `browse_code/server.py`: trasy API zadań, uploadu, artefaktów i WebSocket; istniejące uwierzytelnianie.
- Nowy `browse_code/command_manager.py`: stany, kolejka, korelacja, timeout, cancel i ograniczona historia.
- Nowy `browse_code/command_protocol.py`: wersjonowanie i walidacja komunikatów.
- Nowy moduł uploadu/artefaktów tylko jeśli obecne funkcje nie zapewniają bezpiecznego, spójnego rozwiązania.
- **Istniejące** `browse_code/extension_chrome/manifest.json`, `background.js`, `content.js` i `popup.js`: rozszerzyć obecne pliki; nie tworzyć drugiego rozszerzenia ani konkurencyjnego zestawu skryptów.
- `browse_code/cli.py`: wdrożone `BC send/status/wait/cancel`, powtarzalne `--file` oraz `artifacts list/download` jako klient HTTP.
- `API.md`: uzupełnić istniejącą dokumentację po zachowaniu jej treści; dodać endpointy, przykłady curl/CLI, upload, limity, stany, błędy, autoryzację i artefakty.
- Testy jednostkowe managera/protokołu, API/uploadu, WebSocket, CLI i E2E na żywym Gemini w Chrome.

## Etapy implementacji

1. **Kontrakt i model zadania** — doprecyzować endpointy, pola, stany, limity i błędy; testy TDD.
2. **Manager + protokół** — bez zmiany zachowania obecnego `/extension/run-tool`.
3. **Kanał w istniejącym rozszerzeniu Chrome** — WebSocket, rejestracja wykonawcy i kierowanie zadań.
4. **HTTP API i upload** — wdrożone: tworzenie zadań, surowy upload HTTP bez zewnętrznego parsera multipart, walidacja MIME/rozmiaru, odczyt pliku przez autoryzowaną sesję i retencja.
5. **CLI** — wdrożone: `BC send/status/wait/cancel`, `--file` i oczekiwanie na wynik.
6. **Załączniki Gemini** — wdrożona obsługa przez input file w istniejącym UI; kod wymaga jeszcze E2E na aktywnej karcie, aby potwierdzić zachowanie obecnej wersji Gemini.
7. **Grafika** — wdrożone: wykrywanie nowych obrazów po rozpoczęciu generowania, odróżnianie ich od obrazów wejściowych i istniejących, zapis w `agent-creations`, trwały indeks metadanych, Command ID/Request ID, `BC artifacts list/download`.
8. **E2E i dokumentacja** — do wykonania: aktywacja Chrome/backendu, test tekstu, plików i generowania grafiki na żywym Gemini oraz potwierdzenie korelacji Request ID w sieci.

Każda logiczna zmiana: kod → testy → aktualizacja dokumentacji. Commit jest opcjonalnym, odrębnym krokiem i może nastąpić wyłącznie po jednoznacznej zgodzie użytkownika na przejrzany zakres. Nie commitować cudzych/niepowiązanych zmian. Commit nie oznacza push, publikacji, restartu ani wdrożenia.

## Kryteria akceptacji

- CLI i HTTP kierują zadania do tej samej aktywnej karty Gemini w Chrome.
- Rozszerzenie jest tym samym istniejącym rozszerzeniem Browse Code; zachowuje dotychczasowe funkcje.
- Klient dostaje ID i może śledzić stan do zakończenia.
- Wynik jest nową odpowiedzią skorelowaną z tym samym ID.
- Załączniki są faktycznie widoczne/przyjęte przez Gemini przed wysłaniem promptu.
- Obsługiwane formaty i limity są jawne; błędne/za duże pliki są odrzucane z konkretnym błędem.
- Wynik grafiki jest zapisany jako artefakt z prawidłowym MIME.
- Brak rozszerzenia, brak gotowej karty, wymagane logowanie, BUSY, timeout, disconnect i błędy Gemini mają jawne kody.
- Brak podwójnego wysłania po timeout/reconnect/ponowieniu.
- Dotychczasowy `/extension/run-tool` i pozostałe funkcje Browse Code działają bez regresji.

## Zatwierdzone decyzje

- Jedna aktywna karta Gemini w Chrome w pierwszej wersji.
- Stan zadań procesowy w pierwszej wersji z jawnym błędem po restarcie.
- Rozbudowujemy wyłącznie istniejące rozszerzenie Chrome; nie tworzymy drugiego dodatku.
- CLI/API obsługują prompt tekstowy, załączniki plikowe oraz artefakty wynikowe (w tym grafikę).
- `BC` jest nazwą polecenia CLI; nie używać `bc`, ponieważ nazwa jest zajęta.
- CLI domyślnie czeka na wynik; `--no-wait` zwraca ID.
- Preferowany jest UI Gemini; niepubliczne mechanizmy są dopuszczalne tylko w razie braku wykonalnej alternatywy UI i muszą być odizolowane oraz jawnie udokumentowane.
