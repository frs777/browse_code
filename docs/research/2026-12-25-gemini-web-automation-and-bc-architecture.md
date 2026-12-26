# Browse Code: architektura automatyzacji Gemini Web i porównanie rozwiązań

> **Typ dokumentu:** raport techniczno-badawczy i podstawa decyzji architektonicznej\
> **Data opracowania:** 2026-12-25\
> **Repozytorium:** `/home/frs/Projekty/BC-F/engine`\
> **Gałąź:** `feature/command-api-gemini`\
> **Zakres:** istniejący BC/BCS, rozszerzenia przeglądarkowe obsługujące Gemini Web, możliwe kanały komunikacji i kierunki napraw\
> **Status:** analiza dokumentacji, kodu i źródeł publicznych; bez zmian w kodzie, konfiguracji, usługach i aktywnym rozszerzeniu

## 1. Streszczenie decyzyjne

BC ma już znaczną część architektury potrzebnej do zdalnego sterowania Gemini Web. W repozytorium znajdują się: serwer FastAPI, menedżer zadań, HTTP API, WebSocket, klient WebSocket w istniejącym rozszerzeniu Chrome, adapter interfejsu Gemini, transfer załączników, odbiór tekstu i artefaktów oraz CLI `BC`.

Nie rekomenduje się zastępowania tego rozwiązania innym projektem ani przepisywania transportu. Najpierw należy ustabilizować istniejącą implementację i doprowadzić do wiarygodnego testu E2E.

**Najważniejsze rozróżnienie:** `BC send --no-wait` zwracające `Accepted task` oznacza, że backend przyjął zadanie do kolejki HTTP. Nie oznacza, że rozszerzenie odebrało polecenie, umieściło prompt w edytorze, kliknęło właściwy przycisk Gemini ani uzyskało odpowiedź.

W obecnym kodzie istnieją już częściowe potwierdzenia tych etapów, lecz nie wszystkie są osobnymi stanami protokołu. Przykładowo rozszerzenie emituje `event.command_accepted` przed transferem plików i przed wysłaniem promptu. Dopiero później, po `injectAndSend`, emituje `event.generation_started`. To oznacza, że stan `accepted` nie powinien być interpretowany jako potwierdzenie wysłania wiadomości do Gemini.

### Rekomendowany kierunek

1. Zachować obecny backend, kolejkę, HTTP API, WebSocket i istniejące rozszerzenie Chrome.
2. Zweryfikować oraz zsynchronizować aktywną kopię rozszerzenia ze źródłem, z zachowaniem kopii bezpieczeństwa i lokalnych danych.
3. Dodać jednoznaczne potwierdzenia etapów wysyłania i diagnostykę połączenia.
4. Utwardzić adapter Gemini: edytor, host przycisku wysyłania, wykrywanie nowej tury użytkownika i korelację odpowiedzi.
5. Przeprowadzić kontrolowane testy E2E, w tym testy kart w tle, rozłączenia, opóźnionych artefaktów i niejednoznacznego wyniku.
6. Dopiero po ustabilizowaniu Gemini wydzielić wspólny interfejs adapterów dla ChatGPT, Claude i Hugging Face.

Nie rekomenduje się teraz nieoficjalnych endpointów Gemini ani CDP jako domyślnego kanału. CDP można rozważyć później jako osobny, opcjonalny mechanizm awaryjny w izolowanym profilu.

## 2. Zakres, metoda i poziom pewności

Raport łączy trzy rodzaje materiału:

- **Kod BC:** odczyt aktualnych plików repozytorium, manifestów, dokumentacji API, testów i historii commitów.
- **Źródła pierwotne projektów zewnętrznych:** publiczne repozytoria GitHub i ich dokumentacja.
- **Dokumentacja platform:** Chrome Extensions, Gemini API oraz Chrome DevTools Protocol.

Nie instalowano, nie uruchamiano i nie testowano zewnętrznych rozszerzeń. Nie wykonywano testu E2E na żywej karcie Gemini w ramach opracowania raportu. Wnioski o tych projektach są więc oceną ich publicznej dokumentacji i kodu, a nie niezależnym certyfikatem działania.

### Oznaczenia dowodowe

| Oznaczenie | Znaczenie |
|---|---|
| Potwierdzone w kodzie BC | Wynika z odczytanych plików repozytorium |
| Potwierdzone w źródle zewnętrznym | Opisane w README, dokumentacji lub kodzie publicznego projektu |
| Wniosek techniczny | Interpretacja architektury i ryzyka |
| Do weryfikacji E2E | Wymaga testu z rzeczywistą kartą i kontem Gemini |
| Niepotwierdzone | Nie należy traktować jako faktu ani podstawy implementacji |

## 3. Aktualny stan BC/BCS

### 3.1 Elementy istniejące

| Warstwa | Obecna implementacja | Ocena |
|---|---|---|
| Serwer | FastAPI, domyślnie `127.0.0.1:5505` | Istnieje |
| Menedżer poleceń | `browse_code/command_manager.py`, kolejka, statusy, timeout, historia | Istnieje |
| HTTP API | Tworzenie, odczyt, anulowanie poleceń; upload i pobieranie artefaktów | Istnieje |
| Transport serwer–karta | WebSocket `/extension/ws` | Istnieje |
| Klient przeglądarkowy | `command_protocol.js` i obsługa w `content.js` | Istnieje |
| Adapter Gemini | Selektory edytora, wysyłania, stopu i odpowiedzi | Istnieje |
| Wstawianie promptu | Wydarzenie wklejenia, fallback `execCommand`, weryfikacja tekstu w edytorze | Istnieje |
| Załączniki | Transfer plików przez API i `DataTransfer`, kontrola widocznych podglądów | Istnieje |
| Odbiór odpowiedzi | Obserwacja DOM, stabilność tekstu, stan generowania | Istnieje |
| Artefakty | Zapis obrazów, korelacja Command ID/Request ID, indeks i pobieranie | Istnieje |
| CLI | `BC send/status/wait/cancel/artifacts` | Istnieje |
| Wiele platform | Manifest obejmuje ChatGPT, Gemini, Claude i Hugging Face | Adaptery istnieją, routing poleceń nie jest uogólniony |
| Wielu wykonawców/kart | Backend ma jeden globalny `ACTIVE_COMMAND_SOCKET` | Ograniczenie architektury |
| Firefox | Oddzielny manifest i skrypty | Nie jest wykonawcą obecnego kanału WebSocket Gemini |

### 3.2 Historia wykonanych zmian

Historia repozytorium obejmuje m.in. następujące etapy:

- `fix: make browser tool execution reliable`;
- `feat: add ChatGPT web prompt injection`;
- `fix: prevent stale tool execution replay`;
- `feat: add command lifecycle manager`;
- `feat: expose Gemini command API and websocket`;
- `feat: connect Chrome Gemini command channel`;
- `feat: add BC command line client`;
- obsługę załączników Gemini;
- przechwytywanie wygenerowanych grafik jako artefaktów;
- dokumentację CLI.

To są elementy istniejącego projektu, nie propozycje zewnętrznych repozytoriów. Raport nie przypisuje BC rozwiązań, które należą wyłącznie do innych projektów.

### 3.3 Stan testów — czego dowodzą, a czego nie

W dokumentacji weryfikacyjnej z 25.12.2026 zapisano wcześniejszy wynik `59 passed`. Po dodaniu wrapperów BC/BCS w rozmowie odnotowano wynik `65 passed`. Są to wyniki historyczne, nie świeżo uruchomione w ramach tego raportu.

Testy jednostkowe i API obejmują m.in.:
- tworzenie i odczyt poleceń;
- idempotencję i konflikty identyfikatorów;
- anulowanie zadań;
- dispatch przez WebSocket;
- zdarzenia zakończenia i korelację;
- uwierzytelnianie i walidację Origin;
- uploady i ograniczenia plików;
- rejestrację artefaktów;
- protokół poleceń i wrappery CLI.

**Brakujący dowód:** pełny przepływ z żywą kartą `BC send → aktywne rozszerzenie → rzeczywisty prompt w Gemini → nowa odpowiedź → wynik CLI`. W dokumentacji `POST-RESTART-VERIFICATION-2026-12-25.md` test E2E był oznaczony jako niewykonany. Nie należy oznaczać go jako zaliczonego bez nowego testu.

### 3.4 Rozbieżność źródło–aktywna instalacja

W poprzedniej diagnostyce porównano katalog źródłowy rozszerzenia z katalogiem aktywnym:

- źródło: `/home/frs/Projekty/BC-F/engine/browse_code/extension_chrome`;
- aktywna kopia: `/home/frs/.browse_code/extension_chrome`.

W tamtym pomiarze:
- `command_protocol.js` istniał w źródle, a brakowało go w aktywnej kopii;
- `manifest.json` i `content.js` miały różne SHA-256;
- `background.js` i `tool_protocol.js` miały zgodne hashe.

To jest konkretna, wcześniej potwierdzona rozbieżność. Nie dowodzi jednak, że obecnie stan aktywnej kopii jest nadal identyczny — przed synchronizacją należy ponownie wykonać odczyt i porównanie. Samo przeładowanie rozszerzenia nie kopiuje nowych plików z repozytorium do katalogu aktywnego.

### 3.5 Niezacommitowane prace i ochrona repozytorium

Podczas przygotowywania raportu repozytorium miało zmiany w katalogu roboczym, m.in. w `API.md`, `CHANGELOG.md`, `README.md`, `browse_code/cli.py`, `browse_code/server.py`, `docs/BC-CLI.md` i `tests/test_command_api.py`, a także nowe pliki `scripts/`, `tests/test_command_wrappers.py` i `docs/POST-RESTART-VERIFICATION-2026-12-25.md`.

Nie wolno traktować tych zmian jako zbędnych ani je nadpisywać. Nowa dokumentacja i plan powinny być odrębnymi plikami. Nie wykonano commitów, push, synchronizacji aktywnego rozszerzenia, restartów ani wdrożenia.

## 4. Architektura obecnego kanału poleceń BC

### 4.1 Schemat przepływu

```text
CLI BC / klient HTTP
        |
        | POST /api/v1/commands
        v
FastAPI — serwer BCS
        |
        v
CommandManager
  kolejka + statusy + timeout + wynik
        |
        | WebSocket /extension/ws
        v
Chrome content script (Gemini)
        |
        +--> adapter DOM Gemini
        |      +--> composer / edytor
        |      +--> przycisk Send
        |      +--> załączniki
        |      +--> obserwacja odpowiedzi
        |
        +--> eventy statusowe / wynik / artefakty
        |
        v
FastAPI — CommandManager
        |
        v
BC status / wait / wynik / artifacts download
```

To jest osobny przepływ od dotychczasowego mechanizmu narzędziowego, w którym odpowiedź modelu zawiera znacznik `<tool=...>`, a rozszerzenie wywołuje `POST /extension/run-tool`. Nowy kanał nie zastępuje starego mechanizmu narzędzi.

### 4.2 Backend i kolejka

`CommandManager` utrzymuje kolejkę w pamięci procesu, ogranicza liczbę zadań oczekujących, nadaje identyfikatory i przechowuje historię. Istniejące statusy pośrednie to:

- `queued`;
- `dispatched`;
- `accepted`;
- `uploading_attachments`;
- `generating`;
- `collecting_artifacts`.

Stany końcowe:
- `completed`;
- `failed`;
- `timeout`;
- `cancelled`.

Dane zadań są przechowywane w pamięci procesu. Restart BCS usuwa bieżącą kolejkę, aktywne tokeny sesji i historię poleceń. Jest to ograniczenie obecnej implementacji, a nie powód do automatycznego restartowania usługi.

### 4.3 WebSocket i rejestracja rozszerzenia

Endpoint: `ws://127.0.0.1:5505/extension/ws`.

Serwer wymaga:
- Origin dokładnie `https://gemini.google.com`;
- pierwszej wiadomości `extension.hello`;
- zgodnej wersji protokołu;
- aktywnego tokenu sesji;
- platformy `Gemini`;
- braku innego aktywnego gniazda.

Serwer zwraca `extension.ready`, po czym wysyła `command.send`. Druga karta/instancja jest odrzucana kodem 4409. To oznacza, że aktualna implementacja jest świadomie jedno-kartowa i nie stanowi jeszcze rejestru wielu agentów.

### 4.4 Ważne znaczenie statusów

Obecny przepływ emituje `event.command_accepted` po rozpoczęciu obsługi zadania przez content script, ale przed transferem załączników i przed `injectAndSend`. Dopiero po pozytywnym wyniku `injectAndSend` rozszerzenie emituje `event.generation_started`.

Dlatego:
- HTTP 202 / `Accepted task` = backend przyjął zadanie;
- `dispatched` = backend wysłał zadanie do zarejestrowanej karty;
- `accepted` = content script przyjął zadanie do obsługi;
- `generation_started` = funkcja wysyłania uznała próbę wysłania za udaną i zgłosiła rozpoczęcie generowania;
- `completed` = rozszerzenie wysłało wynik końcowy po rozpoznaniu zakończenia odpowiedzi i odczekaniu okna na artefakty.

W obecnym protokole nie ma osobnych eventów `prompt_inserted` i `prompt_submitted`. Ich dodanie jest jedną z proponowanych napraw.

### 4.5 Reconnect, heartbeat i żywotność połączenia

WebSocket kanału poleceń jest tworzony w `content.js`, czyli w kontekście karty Gemini. Rozszerzenie stosuje ograniczoną próbę ponownego łączenia z rosnącym opóźnieniem i kończy automatyczne próby po ośmiu niepowodzeniach; kody zamknięcia związane z błędnym Origin/tokenem/protokołem/duplikatem nie są automatycznie ponawiane.

Równolegle heartbeat `GET /extension/ping` jest wysyłany co pięć sekund. Endpoint heartbeat nie jest dowodem poprawnego WebSocket handshake. Odpowiedź `{"status":"ok"}` może być zwrócona również wtedy, gdy token nie jest aktywny i serwer nie aktualizuje właściwego czasu połączenia.

**Istotna korekta architektoniczna:** dokumentacja Chrome o utrzymywaniu aktywności service workera przy WebSocket dotyczy połączenia utrzymywanego przez service workera MV3. W BC kanał poleceń znajduje się w content scriptcie strony, a `background.js` obsługuje głównie proxy fetch dla Firefoksa. Nie należy automatycznie dodawać mechanizmu keepalive service workera do BC bez uprzedniej zmiany miejsca utrzymywania WebSocketu i uzasadnienia testami.

## 5. Specyfikacja adaptera Gemini Web w BC

Poniższa tabela opisuje **selektory i zachowanie zapisane w aktualnym kodzie BC**, a nie oficjalne, gwarantowane API Google. Struktura DOM Gemini może się zmieniać bez zachowania kompatybilności.

| Element | Obecny selektor / mechanizm | Znaczenie |
|---|---|---|
| Domena | `gemini.google.com` | Warunek uruchomienia kanału poleceń |
| Edytor | `rich-textarea div.ql-editor[contenteditable="true"][role="textbox"]` | Pole tekstowe rozmowy |
| Wysyłanie | `button[aria-label="Wyślij wiadomość"]`, `Send message`, `Send`, `mattooltip` | Zestaw selektorów przycisku |
| Zatrzymanie generowania | `aria-label` / `mattooltip` dla Stop/Zatrzymaj/Przerwij | Wykrywanie aktywnego generowania |
| Odpowiedź | `message-content, model-response, .model-response-text` | Kontenery tekstu odpowiedzi |
| Tury użytkownika | `user-query`, w tym `.query-text-line` | Odczyt widocznych promptów |
| Tura modelu | `model-response`, `message-content` | Odczyt treści odpowiedzi |
| Załączniki | `input[type="file"]`, `mat-chip`, elementy preview/attachment i obrazy blob/data | Transfer i potwierdzanie plików |
| Anulowanie | `command.cancel`, AbortController i przycisk Stop | Próba zatrzymania aktywnego zadania |

### 5.1 Wstawianie promptu

Obecny kod:
1. czeka na pojawienie się edytora;
2. ustawia fokus;
3. wysyła zdarzenie `ClipboardEvent("paste")` z tekstem;
4. w razie potrzeby używa `document.execCommand("insertText")`;
5. emituje zdarzenia `input` i `change`;
6. sprawdza, czy znormalizowany tekst promptu jest widoczny w edytorze;
7. próbuje kliknąć przycisk Send;
8. gdy przycisk nie jest dostępny, wykonuje pojedynczą próbę Enter;
9. w ścieżce awaryjnej sprawdza wyczyszczenie edytora lub aktywność generowania.

To jest już zabezpieczone przed wysłaniem pustego lub częściowego tekstu. Nie jest jednak równoważne z pełnym potwierdzeniem, że nowa tura użytkownika została dodana do rozmowy. Kliknięcie selektora zwraca sukces natychmiast; ścieżka Enter opiera się na heurystyce wyczyszczenia pola lub pojawienia się wskaźnika generowania.

### 5.2 Odbiór i koniec odpowiedzi

Kod monitoruje widoczne kontenery odpowiedzi, porównuje tekst i korzysta z kolektora stabilności:
- stabilność tekstu: 2500 ms;
- timeout kolektora: 180000 ms;
- polling obserwacji: 500 ms;
- generowanie uznaje się za aktywne na podstawie przycisków Stop/Zatrzymaj.

Po zakończeniu odpowiedzi tekstowej BC odczekuje dodatkowe pięć sekund na asynchroniczne artefakty. Jeżeli zapis artefaktu trwa, finalizacja czeka na jego zakończenie.

To jest lepsze niż uznanie dowolnej zmiany DOM za gotową odpowiedź, ale nadal zależy od aktualności selektorów i poprawnego powiązania ostatniego kontenera odpowiedzi z aktywnym poleceniem.

### 5.3 Najważniejsze luki do sprawdzenia

1. Potwierdzenie nowej tury użytkownika po kliknięciu Send.
2. Rozróżnienie kliknięcia przycisku od faktycznego przyjęcia promptu.
3. Powiązanie odpowiedzi z dokładnym promptem/Command ID, a nie tylko z ostatnim widocznym kontenerem.
4. Zachowanie, gdy selektor Stop przestaje pasować do nowego UI.
5. Zachowanie w karcie ukrytej, uśpionej lub długo nieaktywnej.
6. Rozpoznanie błędu strony, limitu, logowania, CAPTCHA, błędu sieci i odpowiedzi pustej.
7. Ochrona przed automatycznym powtórzeniem polecenia, gdy wynik wysłania jest nieznany.
8. Jawna diagnostyka wersji content scriptu i protokołu.

## 6. Pozostałe platformy w rozszerzeniu

Manifest Chrome zawiera reguły dla ChatGPT, Gemini, Claude i Hugging Face. Obecność domeny w manifeście oznacza, że content script może zostać wstrzyknięty. **Nie oznacza, że backend potrafi kierować tam zdalne polecenia.** Obecny serwer akceptuje wyłącznie platformę Gemini i ma jeden globalny WebSocket.

| Platforma | Domena w manifeście | Obecny selektor edytora | Send | Kontener odpowiedzi | Zdalny kanał BC |
|---|---|---|---|---|---|
| Gemini | `gemini.google.com` | `rich-textarea .ql-editor[contenteditable=true][role=textbox]` | lokalizowane aria-label/mattooltip | `message-content, model-response, .model-response-text` | Tak, jedyny aktywny |
| ChatGPT | `*.chatgpt.com` | `.ProseMirror`, `[data-composer-markdown]`, `#prompt-textarea` | `data-testid=send-button`, aria-label | `data-message-author-role=assistant`, turn/message selectors | Nie |
| Claude | `*.claude.ai` | `.ProseMirror[contenteditable=true]` | aria-label Send Message | `.font-claude-response, .font-claude-message` | Nie |
| Hugging Face | `*.huggingface.co` | `input[name=prompt]`, `textarea[name=prompt]` | `button[type=submit]` | `.prose, .markdown, .break-words, [class*=message]` | Nie |

Selektory należy traktować jako stan implementacji z 25.12.2026. Nie są to deklaracje stabilności tych serwisów. W szczególności szeroki zestaw selektorów odpowiedzi dla Hugging Face może dopasować elementy inne niż odpowiedź modelu, a fallback platformy w kodzie jest obecnie ChatGPT.

### 6.1 Zalecany interfejs adaptera

Docelowy adapter powinien dostarczać wspólny kontrakt, np.:

- `detectPlatform(location)`;
- `getHealth()` — obecność kompozytora, send, response root i stan logowania;
- `isBusy()`;
- `readComposer()`;
- `insertPrompt(prompt)`;
- `submitPrompt()`;
- `confirmUserTurn(prompt, baseline)`;
- `waitForResponse(commandContext)`;
- `cancelGeneration()`;
- `attachFiles(files)`, jeśli platforma obsługuje UI upload.

Adapter nie powinien sam zarządzać kolejką globalną, uwierzytelnianiem BC ani identyfikatorami Command ID. To pozostaje w warstwie wspólnej. Gemini powinien być pierwszym adapterem wydzielonym bez zmiany dotychczasowego zachowania.

## 7. Porównanie rozwiązań zewnętrznych

### 7.1 Zaltapar — gemini-web-bridge-mcp

Link: https://github.com/Zaltapar/gemini-web-bridge-mcp

**Architektura potwierdzona w README:**
- lokalny serwer MCP/Node.js nasłuchujący na loopback;
- WebSocket pomiędzy serwerem i rozszerzeniem Chrome;
- content script automatyzuje Gemini DOM;
- transfer plików i odbiór odpowiedzi/załączników;
- tryb owner/proxy dla wielu workspace'ów korzystających z jednego procesu;
- automatyczne wstrzykiwanie content scriptu w określonych scenariuszach.

**Rozwiązania szczególnie wartościowe dla BC:**
- odczyt instancji Quill z `rich-textarea.__quill`;
- czyszczenie kompozytora przez API Quill;
- wklejanie promptu ścieżką schowka obsługiwaną przez Quill;
- kliknięcie hosta `gem-icon-button.send-button`, a nie przypadkowego wewnętrznego elementu;
- potwierdzenie nowej tury użytkownika;
- przypisanie odpowiedzi do tury zawierającej konkretny prompt;
- stabilność odpowiedzi liczona dopiero po wykryciu aktywności lub zmiany tekstu tej tury;
- jawne uwzględnienie faktu, że Gemini może ignorować przycisk Send w ukrytej karcie.

**Mocne strony:** bliski odpowiednik obecnego BC, opisuje szczegółowo problemy edytora i przycisku Send, posiada przemyślane powiązanie prompt–odpowiedź.

**Słabe strony:** projekt nie jest oficjalnym API Google; wymaga otwartej przeglądarki i karty; DOM może się zmieniać; README ostrzega o ryzyku zgodności z warunkami usługi; własny transport i architektura nie powinny być kopiowane w całości.

**Ocena:** najlepsze źródło do porównania i testów adaptera Gemini, nie kandydat do zastąpienia BC.

### 7.2 Walkoud — gemini-browser-mcp

Link: https://github.com/Walkoud/gemini-browser-mcp

**Architektura potwierdzona w README:**
- serwer MCP;
- lokalny serwer WebSocket;
- rozszerzenie Chrome;
- content script wpisujący prompt do Gemini i oczekujący na stabilizację odpowiedzi;
- użycie zalogowanej sesji przeglądarki, bez klucza Gemini API.

**Mocne strony:** mały, łatwy do zrozumienia przykład minimalnego mostu; użyteczny do porównania podstawowego cyklu request/response.

**Słabe strony:** mniejszy zakres funkcjonalny niż BC i Zaltapar; README nie dowodzi obsługi wszystkich stanów awaryjnych; nie jest to podstawa do zastąpienia istniejącego menedżera zadań i API.

**Ocena:** materiał porównawczy dla najprostszego kanału Chrome–WebSocket–Gemini.

### 7.3 OpenTeam

Link: https://github.com/afumu/openteam\
Dokument projektowy: https://github.com/afumu/openteam/blob/main/docs/DESIGN.md

**Architektura potwierdzona w README i DESIGN:**
- rozszerzenie Chrome Manifest V3;
- strona robocza zespołu;
- background service worker;
- strony AI osadzane w iframe;
- content scripts i adaptery dla poszczególnych serwisów;
- lokalne przechowywanie rozmów;
- opcjonalny CLI/daemon do sterowania przestrzenią zespołu.

**Mocne strony:** dobry wzorzec przyszłego wieloagentowego orkiestratora; oddziela rolę strony zespołu, transportu i adapterów platform; obsługuje wiele serwisów.

**Słabe strony:** cięższa architektura i większa powierzchnia uprawnień, w tym `tabs`, `declarativeNetRequest`, clipboard i host permissions; iframe i zmiany nagłówków mogą komplikować integrację; README wskazuje zależność adapterów od DOM i ryzyko zmian stron; nie jest prostym adapterem do wpięcia w BC.

**Ocena:** wartościowy wzorzec na późniejszy etap wieloplatformowy, ale nie na obecną naprawę Gemini.

### 7.4 GemSide MCP

Link: https://github.com/TCYDev/gem-side-mcp

**Zakres potwierdzony w README:** rozszerzenie Chrome i serwer MCP do współpracy Gemini Web z lokalnymi plikami, poleceniami i aplikacjami webowymi. Projekt pokazuje, że ten sam ogólny model — przeglądarka jako interfejs modelu plus lokalny most — jest używany także do bardziej rozbudowanych operacji.

**Mocne strony:** dodatkowy punkt odniesienia dla zakresu funkcji i integracji lokalnej.

**Słabe strony:** zakres produktu jest inny niż wąski kanał poleceń BC; nie należy przypisywać mu konkretnych mechanizmów reiniekcji czy wersjonowania, jeśli nie zostaną osobno potwierdzone w kodzie.

**Ocena:** źródło uzupełniające, nie podstawa głównej rekomendacji.

### 7.5 Voyager

Link: https://github.com/voyager-crew/voyager\
Dokumentacja: https://voyager.nagi.fun/

**Architektura potwierdzona w repozytorium:**
- rozszerzenie wspierające Gemini, AI Studio, ChatGPT, Claude i inne strony;
- osobne definicje witryn i selektorów;
- wspólne prymitywy;
- deklaratywne pluginy opisujące zmiany DOM/CSS;
- adaptery i mechanizmy walidacji.

**Mocne strony:** dobry przykład oddzielenia danych o konkretnej stronie od wspólnych funkcji; przydatny wzorzec rejestru platform i utrzymania selektorów; dokumentacja podkreśla wybór semantycznych selektorów i testowanie ich w DevTools.

**Słabe strony:** główny produkt jest rozszerzeniem funkcjonalnym UI, a nie serwerem poleceń z kolejką, Command ID i API. Deklaratywne pluginy Voyagera nie są bezpośrednim zamiennikiem adaptera wykonującego prompt.

**Ocena:** bardzo dobry wzorzec dla przyszłej organizacji adapterów i selektorów, nie dla transportu zadań.

### 7.6 Projekty niepotwierdzone lub niezakwalifikowane

W poprzedniej, wstępnej odpowiedzi pojawił się `gemini-web-cdp` oraz szczegółowe twierdzenia o mechanizmach reiniekcji i znacznikach wersji w GemSide. Weryfikacja pierwotnych źródeł nie dała wystarczających podstaw, by włączyć te szczegóły do rekomendacji. Nie są traktowane jako potwierdzone ustalenia.

Podobnie nie opieram raportu na niezweryfikowanym opisie pojedynczego PR, którego nie udało się odczytać z publicznego źródła. Nie należy traktować wcześniejszego streszczenia takich zgłoszeń jako dowodu.

## 8. Fora, dyskusje i społeczności

### 8.1 Co udało się ustalić

- Repozytoria projektów mostów Gemini są bardziej użytecznym źródłem szczegółów technicznych niż ogólne dyskusje.
- OpenTeam ma sekcję społeczności i deklaruje grupę WeChat; to społeczność konkretnego projektu, nie neutralne forum standardów Gemini.
- Forum Google AI Developers zawiera pytania o używanie MCP i automatyzacji wokół produktów Google. Wątek o granicach automatyzacji Antigravity podkreśla różnicę między ręcznie inicjowaną sesją użytkownika a zewnętrznym agentem orkiestrującym pracę. Nie wolno przenosić tej odpowiedzi automatycznie na wszystkie sposoby używania Gemini Web.
- W wynikach Reddit nie znaleziono wystarczająco mocnego, powtarzalnego materiału, aby uznać określony selektor lub sposób automatyzacji za standard społeczności.
- Nie znaleziono aktywnej, wiarygodnej listy mailingowej poświęconej wyłącznie automatyzacji Gemini Web.

### 8.2 Źródła społecznościowe do dalszego śledzenia

- Google AI Developers Forum: https://discuss.ai.google.dev/
- Chromium Extensions Google Group: https://groups.google.com/a/chromium.org/g/chromium-extensions
- Reddit r/chrome_extensions: https://www.reddit.com/r/chrome_extensions/
- Reddit r/GoogleGemini: https://www.reddit.com/r/GoogleGemini/
- GitHub Discussions/Issues projektów Zaltapar, OpenTeam, GemSide i Voyager.

Dyskusje użytkowników są sygnałem o problemach, nie źródłem gwarancji technicznej. Każda proponowana poprawka powinna być zweryfikowana w kodzie i testem.

## 9. Porównanie głównych wariantów architektury

| Wariant | Stabilność kontraktu | Korzysta z sesji webowej | Koszt/uwierzytelnianie | Zależność od DOM | Ocena dla BC |
|---|---|---|---|---|---|
| Obecne rozszerzenie + WebSocket | Średnia; nasz własny kontrakt | Tak | Istniejąca sesja | Wysoka | Najlepszy wariant do utwardzenia |
| Oficjalne Gemini API | Wysoka, publiczny kontrakt | Nie | Klucz API/projekt i limity API | Brak | Osobny adapter, gdy ważniejsza jest stabilność niż sesja webowa |
| Nieoficjalne endpointy Gemini Web | Niska/niegwarantowana | Zależnie od projektu | Zwykle zależność od sesji/cookies | Mniejsza w DOM, większa w niepublicznym protokole | Nie rekomendować |
| Chrome DevTools Protocol | Protokół narzędziowy, ale bez gwarancji stabilności API Chrome dla zewnętrznych klientów | Tak, przez profil przeglądarki | Dostęp do procesu Chrome | Może sterować DOM bez rozszerzenia | Opcjonalny tryb awaryjny, później |
| WebDriver/Playwright | Zależna od frameworka i UI | Tak | Profil przeglądarki | Wysoka | Przydatne do testów i automatyzacji izolowanej |
| Osadzenie stron AI w iframe (OpenTeam) | Zależna od polityk stron i adapterów | Tak | Istniejące sesje | Wysoka + ograniczenia iframe/CSP | Nie przenosić do BC bez osobnego uzasadnienia |

### 9.1 Oficjalne Gemini API

Dokumentacja Google wskazuje obecnie Interactions API jako zunifikowany interfejs do modeli i agentów, z obsługą stanu konwersacji i długotrwałych zadań. GenerateContent API pozostaje wspierane.

Zalety:
- oficjalny kontrakt;
- brak selektorów DOM i problemów z przyciskiem Send;
- jawne uwierzytelnienie i limity;
- łatwiejsze testowanie automatyczne.

Ograniczenia:
- to nie jest ta sama sesja Gemini Web ani ten sam interfejs subskrypcyjny;
- wymaga klucza API/projektu i podlega zasadom oraz limitom API;
- nie zapewnia automatycznie dostępu do stanu bieżącej rozmowy w przeglądarce.

Wniosek: warto przewidzieć osobny adapter `Gemini API`, ale nie zastępować nim kanału Gemini Web, jeśli wymaganiem jest używanie istniejącej sesji użytkownika.

### 9.2 Nieoficjalne endpointy

Odtwarzanie wewnętrznego protokołu aplikacji webowej może ograniczyć zależność od DOM, ale wprowadza zależność od niepublicznego kontraktu, tokenów i zmian backendu. Zwiększa też ryzyko bezpieczeństwa.

Wniosek: nie używać jako głównego rozwiązania. Nie przechwytywać ani nie utrwalać cookies/tokenów poza obecnym, jawnie ograniczonym mechanizmem sesji. Zbadać dokładnie w przyszłości.

### 9.3 CDP

Chrome DevTools Protocol umożliwia inspekcję i sterowanie przeglądarką, ale dokumentacja protokołu stwierdza, że bezpośrednie użycie CDP przez aplikacje trzecie nie jest wspieranym, stabilnym API Chrome i nie gwarantuje kompatybilności wstecznej.

Zalety:
- szeroka kontrola nad kartami i kontekstem przeglądarki;
- przydatne do diagnostyki i testów;
- może pomóc, gdy content script nie działa.

Wady:
- szerokie uprawnienia;
- ryzyko dostępu do codziennego profilu i danych;
- dodatkowy proces i zarządzanie profilem;
- brak gwarancji kompatybilności protokołu.

Wniosek: jeżeli powstanie tryb awaryjny CDP, powinien korzystać z osobnego profilu, działać po jawnym uruchomieniu i nie przejmować domyślnej przeglądarki użytkownika.

## 10. Mocne i słabe strony obecnego BC

### Mocne strony

1. Istniejący produkt i rozszerzenie — bez potrzeby utrzymywania drugiej instalacji.
2. Rozdzielenie API HTTP, menedżera poleceń i transportu WebSocket.
3. Identyfikatory Command ID i Request ID oraz ochrona przed duplikatami po stronie API.
4. Ograniczona kolejka, timeout i jawne stany terminalne.
5. Kontrola uwierzytelnienia serwera, sesji i Origin WebSocket.
6. Transfer plików z walidacją typu, MIME i limitów.
7. Weryfikacja tekstu promptu przed wysłaniem.
8. Ochrona przed automatycznym powtórzeniem w niejednoznacznych przypadkach wykonywania narzędzi.
9. Zbieranie odpowiedzi i obsługa asynchronicznych artefaktów.
10. CLI umożliwiające wysłanie zadania, sprawdzenie statusu, anulowanie i pobranie artefaktu.

### Słabe strony i ryzyka

1. Jeden globalny WebSocket i jedna aktywna karta Gemini.
2. Brak trwałego magazynu zadań; restart usuwa kolejkę i tokeny.
3. Status `accepted` nie oznacza jeszcze wysłania promptu.
4. Brak osobnego eventu potwierdzającego pojawienie się nowej tury użytkownika.
5. Adapter Gemini opiera się na selektorach DOM, które nie są oficjalnym API.
6. Kliknięcie Send może być uznane za sukces bez osobnego potwierdzenia nowej wiadomości.
7. Wykrywanie generowania zależy od rozpoznania przycisku Stop.
8. Odbiór odpowiedzi musi jeszcze zostać zweryfikowany na żywej karcie w scenariuszu E2E.
9. Heartbeat nie jest równoważny zarejestrowanemu WebSocketowi.
10. Rozbieżność między katalogiem źródłowym a aktywną kopią rozszerzenia może powodować uruchamianie nieaktualnego kodu.
11. Inne platformy mają selektory, lecz nie mają wspólnego routingu poleceń.
12. Nie ma jeszcze rejestru wielu kart/agentów i routingu według platformy.

## 11. Propozycje wdrożenia — ranking

### Wariant 1 — utwardzenie istniejącego BC (rekomendowany)

**Zakres:**
- kontrola zgodności źródła i aktywnej kopii;
- backup przed synchronizacją;
- wersja protokołu i content scriptu raportowana do serwera;
- osobne eventy wstawienia promptu i potwierdzenia wysłania;
- kontrola nowej tury użytkownika;
- korelacja odpowiedzi z aktywnym poleceniem;
- diagnostyka połączenia WebSocket odrębna od heartbeat;
- testy E2E i scenariusze awaryjne.

**Zalety:** najmniejszy zakres zmian, zachowanie istniejącej architektury, małe ryzyko regresji, szybka możliwość ustalenia faktycznej przyczyny.

**Wady:** nadal pozostaje zależność od DOM Gemini i ograniczenie do jednej aktywnej karty.

**Ocena:** najlepszy pierwszy etap.

### Wariant 2 — wspólny rdzeń + adaptery platform

**Zakres:**
- wydzielenie kontraktu `PlatformAdapter`;
- przeniesienie selektorów i logiki specyficznej dla Gemini do adaptera;
- adaptery ChatGPT, Claude i Hugging Face;
- rejestr kart/agentów i routing zadań według platformy;
- niezależne testy kontraktowe adapterów.

**Zalety:** rozszerzalność na kolejne domeny, mniej warunków platformowych w jednym pliku, prostsze utrzymanie.

**Wady:** większa refaktoryzacja, konieczność rozstrzygnięcia wielu aktywnych kart, sesji i kolejności zadań; ryzyko naruszenia działającego mechanizmu narzędzi.

**Ocena:** drugi etap po ustabilizowaniu Gemini.

### Wariant 3 — rozszerzenie o kontrolowany kanał CDP

**Zakres:**
- osobny, opcjonalny proces Chrome;
- dedykowany profil;
- kontrola kart przez CDP;
- ten sam model Command ID i wyników, ale odrębny adapter transportowy.

**Zalety:** alternatywny sposób diagnostyki i sterowania, niezależny od aktywności content scriptu.

**Wady:** szersze uprawnienia, dodatkowy profil i proces, większa złożoność oraz brak gwarancji stabilności CDP dla zewnętrznych klientów.

**Ocena:** dopiero gdy testy wykażą, że nie da się wiarygodnie utrzymać rozszerzenia.

### Wariant 4 — osobny adapter oficjalnego Gemini API

**Zakres:** niezależny backendowy adapter API dla zadań, które nie wymagają bieżącej sesji Gemini Web.

**Zalety:** stabilny kontrakt i łatwiejsze testy; nie zależy od DOM.

**Wady:** osobne uwierzytelnienie i limity, inny model rozliczeń, brak automatycznego dostępu do bieżącej rozmowy webowej.

**Ocena:** wartościowy wariant równoległy, nie zamiennik sesji przeglądarkowej.

### Wariant 5 — nieoficjalny protokół webowy

**Zalety:** potencjalnie mniejsza zależność od DOM.

**Wady:** zależność od niepublicznego API, ryzyko zmian i problemów z sesją oraz zgodnością.

**Ocena:** nie rekomenduję.

## 12. Zalecana specyfikacja napraw

### 12.1 Protokół potwierdzeń

Docelowe etapy powinny być odróżnialne:

| Etap | Znaczenie |
|---|---|
| `queued` | Backend przyjął zadanie |
| `dispatched` | Zadanie wysłano do rozszerzenia |
| `accepted` | Content script przyjął je do obsługi |
| `composer_ready` | Edytor jest dostępny i bez niespodziewanego tekstu |
| `prompt_inserted` | Cały prompt znajduje się w edytorze |
| `prompt_submitted` | Nowa tura użytkownika została potwierdzona w DOM |
| `generating` | Wykryto rozpoczęcie generowania |
| `collecting_artifacts` | Odpowiedź tekstowa jest gotowa, trwa okno na artefakty |
| `completed` | Odpowiedź i artefakty zostały zebrane |
| `submission_unknown` | Nie wiadomo, czy Gemini przyjął prompt; bez automatycznego ponowienia |
| `failed` / `timeout` / `cancelled` | Jawny stan końcowy |

Nie należy traktować `prompt_submitted` jako potwierdzenia jakości odpowiedzi. To tylko dowód, że Gemini utworzył nową turę użytkownika.

### 12.2 Diagnostyka połączenia

Serwer powinien rozróżniać:
- ostatni heartbeat;
- aktywny WebSocket;
- wynik ostatniego handshake;
- wersję protokołu;
- wersję content scriptu;
- platformę i identyfikator karty;
- ostatni błąd połączenia.

CLI powinno pokazywać, czy backend widzi aktywny kanał poleceń, a nie tylko to, czy endpoint heartbeat odpowiada.

### 12.3 Adapter Gemini

Adapter powinien:
- mieć uporządkowaną listę selektorów zapasowych;
- sprawdzać widoczność i aktywność przycisku;
- preferować semantyczne atrybuty i stabilne elementy hosta;
- nie klikać losowego elementu na podstawie podobnej etykiety;
- potwierdzać tekst w edytorze;
- potwierdzać nową turę użytkownika;
- zapisywać baseline liczby i identyfikatorów tur przed wysłaniem;
- wiązać odpowiedź z aktualnym poleceniem;
- rozpoznawać brak logowania, limit, błąd sieci i brak elementów DOM;
- nigdy nie ponawiać automatycznie polecenia, gdy status wysłania jest nieznany.

### 12.4 Diagnostyka wersji rozszerzenia

- manifest powinien zawierać spójną wersję rozszerzenia;
- content script powinien zgłaszać własną wersję i wersję protokołu;
- serwer powinien odrzucać lub oznaczać niezgodną wersję;
- procedura synchronizacji aktywnego katalogu powinna najpierw wykonać backup;
- po synchronizacji powinny być porównane hashe wymaganych plików;
- reiniekcja/odświeżenie karty powinny być jawnie uruchamiane, a nie wykonywane bez wiedzy użytkownika.

## 13. Plan testów akceptacyjnych

| ID | Scenariusz | Oczekiwany rezultat |
|---|---|---|
| E2E-01 | Prawidłowa sesja, zwykły prompt | Nowa tura użytkownika, odpowiedź, status completed |
| E2E-02 | Brak aktywnego WebSocketu, ale heartbeat działa | CLI pokazuje brak kanału, nie fałszywy sukces |
| E2E-03 | Brak tokenu sesji | Jawny błąd rejestracji, bez kolejki pozornie działającej |
| E2E-04 | Stary content script | Wersja niezgodna jest wykryta i opisana |
| E2E-05 | Prompt już wpisany przez użytkownika | BC nie nadpisuje go i nie wysyła polecenia |
| E2E-06 | Gemini jest zajęty | Zadanie czeka lub kończy się kontrolowanym timeoutem |
| E2E-07 | Kliknięcie Send nie tworzy nowej tury | Brak statusu submitted/generating; błąd lub submission_unknown |
| E2E-08 | Enter fallback | Jedna próba, bez podwójnego wysłania |
| E2E-09 | Odpowiedź strumieniowana | Nie kończy się przed ustabilizowaniem i zatrzymaniem generowania |
| E2E-10 | Brak selektora Stop | Diagnostyka nie oznacza odpowiedzi jako ukończonej bez innych dowodów |
| E2E-11 | Obraz pojawia się po tekście | Artefakt zostaje przypisany do właściwego Command ID |
| E2E-12 | Rozłączenie w trakcie | Zadanie kończy się jawnie, bez automatycznego powtórzenia |
| E2E-13 | Anulowanie zadania | Gemini otrzymuje cancel/stop, a status końcowy jest spójny |
| E2E-14 | Karta w tle | Zachowanie jest zmierzone i jawnie raportowane |
| E2E-15 | Dwie karty Gemini | Druga jest odrzucana w sposób jawny zgodnie z obecnym ograniczeniem |
| E2E-16 | Długi prompt i załącznik | Cały tekst i plik są potwierdzone przed wysłaniem |

Testy należy wykonywać na koncie i sesji użytkownika, bez ujawniania kluczy i tokenów w logach. Każdy test powinien zapisać Command ID, Request ID, wersję rozszerzenia, stan pośredni, wynik i ewentualny błąd.

## 14. Bezpieczeństwo, prywatność i zgodność

1. Most przeglądarkowy może wysyłać polecenia jako zalogowany użytkownik. Dostęp do lokalnego portu musi pozostać ograniczony do loopback.
2. Nie umieszczać kluczy serwera ani tokenów sesji w URL, dokumentacji, logach i raportach publicznych.
3. Nie dodawać uprawnienia `cookies` ani nie eksportować ciasteczek Google.
4. Nie otwierać portu WebSocket na interfejsach publicznych bez odrębnego projektu bezpieczeństwa.
5. CDP wymaga odrębnej oceny, bo zapewnia szeroki dostęp do przeglądarki.
6. Oficjalne API i webowa sesja konsumencka to dwa różne sposoby korzystania z usługi.

## 15. Źródła i dokumentacja

### Projekty referencyjne

1. Zaltapar — Gemini Web Bridge MCP: https://github.com/Zaltapar/gemini-web-bridge-mcp\
   Najważniejsze części README: architektura WebSocket, Quill composer, host przycisku Send, korelacja tury i odpowiedzi, zachowanie ukrytych kart, bezpieczeństwo i ograniczenia DOM.

2. Walkoud — Gemini Browser MCP: https://github.com/Walkoud/gemini-browser-mcp\
   Minimalny wzorzec: MCP server → WebSocket → Chrome extension → Gemini DOM.

3. OpenTeam: https://github.com/afumu/openteam\
   Dokument architektury: https://github.com/afumu/openteam/blob/main/docs/DESIGN.md\
   Wzorzec orkiestracji wielu serwisów AI, iframe, service worker i adapterów.

4. GemSide MCP: https://github.com/TCYDev/gem-side-mcp\
   Dodatkowy przykład mostu MCP i rozszerzenia Chrome dla Gemini Web.

5. Voyager: https://github.com/voyager-crew/voyager\
   Dokumentacja: https://voyager.nagi.fun/\
   Wzorzec rozdzielenia danych o witrynie, wspólnych prymitywów i deklaratywnych pluginów.

### Dokumentacja platform

6. Gemini API — Getting Started: https://ai.google.dev/gemini-api/docs/get-started\
7. Gemini Interactions API: https://docs.cloud.google.com/gemini/platform/models/capabilities/interactions\
8. Chrome Extensions — service worker lifecycle: https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle\
9. Chrome Extensions — WebSockets in service workers: https://developer.chrome.com/docs/extensions/how-to/web-platform/websockets\
10. Chrome DevTools Protocol Viewer: https://chromedevtools.github.io/devtools-protocol/\
11. Chrome Extensions — service worker migration: https://developer.chrome.com/docs/extensions/develop/migrate/to-service-workers

### Fora i społeczności

12. Google AI Developers Forum: https://discuss.ai.google.dev/\
13. Chromium Extensions Google Group: https://groups.google.com/a/chromium.org/g/chromium-extensions\
14. Reddit r/chrome_extensions: https://www.reddit.com/r/chrome_extensions/\
15. Reddit r/GoogleGemini: https://www.reddit.com/r/GoogleGemini/

### Dokumentacja lokalna BC

16. `API.md` — aktualny kontrakt HTTP i WebSocket.\
17. `docs/BC-CLI.md` — obsługa CLI.\
18. `docs/POST-RESTART-VERIFICATION-2026-12-25.md` — wcześniejszy wynik kontroli i status E2E.\
19. `docs/superpowers/plans/2026-12-25-cli-api-gemini-command-channel.md` — pierwotny plan kanału poleceń.

## 16. Konkluzja

Najlepszą decyzją jest dalsze rozwijanie obecnego BC. Projekt ma już transport, kolejkę, API, CLI i znaczną część adaptera Gemini. Problem nie polega na braku całej architektury, lecz na potrzebie potwierdzenia, że aktywna kopia rozszerzenia ma właściwy kod i że każdy etap polecenia jest rzeczywiście wykonany, a nie tylko przyjęty przez poprzednią warstwę.

Pierwszy etap powinien zakończyć się wiarygodnym testem E2E na aktywnej karcie Gemini. Dopiero potem należy rozpocząć uogólnianie adapterów i routing wieloplatformowy.

**Decyzja proponowana:** zatwierdzić wariant 1 — utwardzenie istniejącego BC — jako pierwszy zakres wdrożenia. Wariant 2 pozostawić jako kolejny etap. Nie uruchamiać CDP ani nieoficjalnych endpointów w pierwszej iteracji.
