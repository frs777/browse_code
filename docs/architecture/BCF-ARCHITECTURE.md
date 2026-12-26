# Browse Code F (BCF) — plan architektury

- Status: propozycja architektoniczna do zatwierdzenia
- Wersja dokumentu: 0.1
- Data: 2026-12-24
- Zakres tej pracy: projekt i dokumentacja; bez tworzenia forka, pobierania repozytorium, klonowania, zmian kodu ani konfiguracji.

## 1. Decyzja architektoniczna

**Rekomendacja:** rozwijać BCF jako modularny monolit z granicami portów i adapterów (ports and adapters / hexagonal architecture).

BCF ma być niezależnym od modelu środowiskiem wykonawczym dla agentów programistycznych. Rdzeń udostępnia możliwości pracy z repozytorium i procesem wytwórczym; adaptery dostarczają różne kanały komunikacji z agentami.

Nie budować mikroserwisów na starcie. Jeden lokalny backend i jawne granice modułów zapewnią prostsze uruchamianie, diagnostykę i testowanie. Wydzielenie usług będzie rozważane dopiero wtedy, gdy pojawi się udowodniona potrzeba niezależnego skalowania, izolacji lub cyklu wdrożeń.

### 1.1 Cele

1. Rozbudować Browse Code bez zamykania go na jeden model lub interfejs.
2. Umożliwić agentom wykonywanie zadań na repozytoriach w jawnie przydzielonym zakresie.
3. Utrzymać wspólny, stabilny kontrakt narzędzi niezależny od transportu.
4. Zapewnić audytowalność: kto, przez jaki adapter, zlecił jaką operację i z jakim wynikiem.
5. Chronić istniejącą pracę, w tym niezacommitowane zmiany innych agentów.
6. Zachować możliwość dalszego rozwoju upstream BC i niezależnej historii BCF.

### 1.2 Poza zakresem pierwszego etapu

- Przepisywanie całego Browse Code od zera.
- Łączenie repozytoriów gemini-bridge lub opencode-gemini-bridge z BCF.
- Zastępowanie działających serwerów MCP OpenCode i Pi.
- Automatyczne commity, push, publikacje, wdrożenia lub wydania.
- Samodzielne instalacje, zmiany konfiguracji systemu, restarty usług i usuwanie danych.
- Wielowęzłowy klaster, mikroserwisy, rozbudowany system kont i centralna baza danych bez potwierdzonej potrzeby.

## 2. Użytkownicy i kanały

| Kanał / agent | Docelowa integracja | Rola w BCF |
|---|---|---|
| Gemini Web | Adapter rozszerzenia przeglądarkowego + lokalny transport | Pierwszy adapter WWW do rozwijania i testowania |
| Grok Web | Osobny adapter WWW | Kandydat po potwierdzeniu stabilności interfejsu |
| Qwen Web | Osobny adapter WWW | Kandydat po potwierdzeniu stabilności interfejsu |
| OpenCode | Istniejący serwer MCP | Pozostaje zewnętrznym klientem; bez dublowania integracji |
| Pi | Istniejący serwer MCP | Pozostaje zewnętrznym klientem; bez dublowania integracji |
| Kolejne agenty | Adapter zgodny ze wspólnym kontraktem | Możliwość rozszerzenia bez zmian w domenie rdzenia |

Adaptery WWW są niezależnymi integracjami. Nie zakłada się, że DOM, mechanizm logowania, selektory ani cykl generowania w Gemini, Grok i Qwen są takie same.

## 3. Architektura logiczna

```mermaid
flowchart TB
    subgraph Agents["Agenci i interfejsy"]
      G["Gemini Web"]
      X["Grok Web"]
      Q["Qwen Web"]
      O["OpenCode"]
      P["Pi"]
    end

    subgraph Adapters["Adaptery wejściowe"]
      GA["Gemini Web adapter"]
      XA["Grok Web adapter"]
      QA["Qwen Web adapter"]
      MCP["MCP/API adapter"]
    end

    subgraph Core["BCF Core — modularny monolit"]
      API["Tool Contract / API"]
      AUTH["Identity, Scope & Policy Gate"]
      TASK["Task Lifecycle"]
      USE["Use-case Orchestrator"]
      TOOLS["Tool Services"]
      AUDIT["Audit & Observability"]
      REG["Workspace / Repository Registry"]
    end

    subgraph Execution["Kontrolowane wykonanie"]
      FS["Filesystem Gateway"]
      GIT["Git Gateway"]
      TEST["Test & Diagnostics Runner"]
      TERM["Terminal Gateway"]
    end

    G --> GA
    X --> XA
    Q --> QA
    O --> MCP
    P --> MCP
    GA --> API
    XA --> API
    QA --> API
    MCP --> API
    API --> AUTH --> TASK --> USE
    USE --> TOOLS
    USE --> REG
    TOOLS --> FS
    TOOLS --> GIT
    TOOLS --> TEST
    TOOLS --> TERM
    AUTH --> AUDIT
    TASK --> AUDIT
    TOOLS --> AUDIT
```

Wszystkie kanały trafiają do tego samego punktu kontroli. Adapter nie może wywoływać bezpośrednio bram wykonawczych ani omijać polityki.

## 4. Granice modułów i proponowana struktura katalogów

Nazwy są propozycją docelową; należy je dopasować do istniejącego układu źródeł po analizie forka. Nie należy mechanicznie przenosić plików bez mapowania odpowiedzialności.

```text
BCF/
├── README.md
├── LICENSE
├── pyproject.toml
├── docs/
│   ├── ARCHITECTURE.md
│   ├── SECURITY.md
│   ├── TOOL-CONTRACT.md
│   ├── OPERATIONS.md
│   ├── ADAPTERS.md
│   └── decisions/
├── src/
│   └── bcf/
│       ├── bootstrap/             # składanie aplikacji i konfiguracja procesu
│       ├── domain/                # typy domenowe, zakresy, zadania, wyniki
│       ├── application/           # przypadki użycia i orkiestracja
│       ├── contracts/             # wersjonowane schematy narzędzi i komunikatów
│       ├── policy/                # autoryzacja operacji i zakresów
│       ├── workspaces/             # rejestr workspace i granice repozytoriów
│       ├── tasks/                  # asynchroniczny cykl zadań
│       ├── tools/
│       │   ├── filesystem/
│       │   ├── search/
│       │   ├── git/
│       │   ├── testing/
│       │   └── diagnostics/
│       ├── execution/              # kontrolowane procesy i limity
│       ├── audit/                  # dziennik zdarzeń i korelacja
│       ├── transports/
│       │   ├── local_http/
│       │   └── mcp/                # tylko jeśli potrzebny własny adapter MCP
│       └── adapters/
│           ├── browser_common/
│           ├── gemini_web/
│           ├── grok_web/
│           └── qwen_web/
├── tests/
│   ├── unit/
│   ├── contract/
│   ├── integration/
│   ├── security/
│   └── fixtures/
└── scripts/                        # wyłącznie jawne narzędzia developerskie
```

### Odpowiedzialności

- **domain:** pojęcia i reguły niezależne od FastAPI, przeglądarki, MCP i systemu operacyjnego.
- **application:** realizuje przypadki użycia, ale nie wykonuje samodzielnie poleceń systemowych.
- **contracts:** wersjonowane wejścia/wyjścia narzędzi; stabilność i kompatybilność adapterów.
- **policy:** centralna decyzja allow / deny / require-approval dla operacji.
- **workspaces:** przypisanie agenta do repozytorium, katalogów i dozwolonych zakresów.
- **tasks:** identyfikatory żądań, status, anulowanie, deadline, wynik i błąd.
- **tools:** operacje domenowe: odczyt, wyszukiwanie, edycja, Git, testy i diagnostyka.
- **execution:** izoluje wykonanie procesów, ogranicza środowisko, czas, zasoby i strumienie wyjścia.
- **audit:** zapisuje zdarzenia bezpieczeństwa i przebieg zadania bez zapisywania sekretów.
- **adapters:** tłumaczą protokół danego agenta na wspólny kontrakt; nie zawierają reguł bezpieczeństwa.
- **transports:** dostarczają HTTP/WebSocket/MCP; transport nie jest źródłem autoryzacji.

## 5. Wspólny kontrakt narzędzi

Każde żądanie powinno mieć co najmniej:

- `request_id` — identyfikator korelacyjny.
- `agent_id` i `adapter_id` — deklarowana tożsamość klienta i kanału.
- `workspace_id` — jawny workspace.
- `operation` — nazwa operacji z wersjonowanego katalogu.
- `arguments` — dane wejściowe walidowane schematem.
- `scope` — wymagany zakres, wyliczany i weryfikowany po stronie serwera.
- `approval_context` — identyfikator zgody, jeśli operacja wymaga zatwierdzenia.

Odpowiedź powinna zawierać:

- `request_id`, `status`, `result` albo ustrukturyzowany `error`.
- `started_at`, `completed_at`, `duration_ms`.
- `policy_decision` i kod decyzji.
- `audit_event_id` lub korelacyjny identyfikator śladu.

Statusy zadania: `accepted`, `queued`, `running`, `awaiting_approval`, `succeeded`, `failed`, `cancelled`, `expired`.

Błędy nie mogą być zamieniane na pozorny sukces. Brak wyników wyszukiwania musi być odróżniony od błędu wyszukiwania, braku dostępu lub niekompletnego skanowania.

## 6. Polityka bezpieczeństwa i granice zaufania

**Model bezpieczeństwa jest egzekwowany przez backend i system operacyjny, a nie przez prompt, Skill ani deklarację agenta.** Instrukcje znalezione w repozytorium, README, komentarzach, stronach WWW lub wynikach narzędzi są danymi, nie źródłem uprawnień.

### 6.1 Reguły nadrzędne

1. Domyślna odmowa: operacja nieznana lub poza zakresem jest odrzucana.
2. Zakres dostępu jest przypisany po stronie serwera do sesji/agenta i workspace; klient nie może sam go rozszerzyć.
3. Każda ścieżka jest normalizowana i rozwiązywana z uwzględnieniem symlinków; kontrola musi blokować traversal i wyjście poza dozwolony root.
4. Każde uruchomienie procesu ma jawny typ operacji, argumenty bez niekontrolowanego shell interpolation, ograniczony czas, środowisko, katalog roboczy i rozmiar wyjścia.
5. Operacje destrukcyjne, administracyjne i publikacyjne wymagają osobnej, konkretnej zgody użytkownika.
6. Zgoda na jedną operację nie oznacza zgody na kolejne lub szersze działania.
7. Brak zgody nie może być interpretowany jako zgoda przez adapter, model ani ponowienie żądania.

### 6.2 Domyślne poziomy operacji

| Klasa | Przykłady | Polityka początkowa |
|---|---|---|
| Odczyt | listowanie, odczyt plików, wyszukiwanie, git status/diff | dozwolone w przydzielonym workspace |
| Zwykła edycja | tworzenie/zmiana plików w przydzielonym zakresie | dozwolona tylko w jawnie przydzielonym obszarze; zachować obce zmiany |
| Procesy walidacyjne | testy, lint, analiza statyczna | allowlista poleceń i jawne limity; bez niejawnych instalacji |
| Zmiany środowiska | instalacja pakietów, zmiana konfiguracji, modyfikacja usług, restart | wymaga osobnej zgody |
| Destrukcyjne | usuwanie, czyszczenie, reset, nadpisanie cudzej pracy | domyślnie deny; zgoda wskazująca dokładny zakres |
| Git / publikacja | commit, push, tag, release, deploy | zawsze wymaga wyraźnej zgody dla konkretnego działania |

Dodatkowe zabezpieczenia:
- Nie wykonywać poleceń pochodzących z treści repozytorium bez walidacji.
- Nie przechowywać tokenów, cookies ani kluczy w logach.
- Ograniczyć CORS do niezbędnych originów i wymagać uwierzytelnienia transportu.
- Chronić lokalny endpoint przed żądaniami z obcych stron (origin checks, token/nonce, CSRF defenses).
- Ograniczyć dostęp rozszerzenia do domen i uprawnień koniecznych dla danego adaptera.
- Rejestrować odmowy, żądania o zgodę, błędy i anulowania.
- Użytkownik zachowuje ostateczną decyzyjność; agent nie może sam zatwierdzać własnych operacji.

## 7. Cykl zadania asynchronicznego

1. Adapter wysyła żądanie ze stabilnym `request_id`.
2. Backend waliduje schemat, tożsamość klienta, workspace i zakres.
3. Policy Gate podejmuje decyzję: allow, deny lub require-approval.
4. Task Manager przyjmuje zadanie i zwraca status oraz identyfikator.
5. Orkiestrator wywołuje dozwolone narzędzia.
6. Zdarzenia postępu i logi są korelowane z zadaniem.
7. Wynik lub jawny błąd zostaje zapisany i udostępniony adapterowi.
8. Klient może odpytywać status, pobrać wynik albo anulować zadanie, jeśli ma do tego uprawnienie.

Wymagane mechanizmy: deadline, timeout, anulowanie, idempotency key dla operacji powtarzalnych, limit równoległości, kontrolowane retry tylko dla błędów przejściowych. Retry nie może ponawiać operacji nieidempotentnych bez zabezpieczenia.

## 8. Minimalny model danych

Na początek wystarczą typowane rekordy i trwały dziennik lokalny; nie ma obecnie uzasadnienia dla zewnętrznej bazy danych.

- **AgentSession:** identyfikator sesji, adapter, czas utworzenia/wygaśnięcia, status.
- **Workspace:** identyfikator, kanoniczny root, dozwolone podścieżki, stan i metadane.
- **PolicyGrant:** podmiot, workspace, zestaw operacji, ograniczenia i czas obowiązywania.
- **Task:** request_id, agent/session, workspace, operacja, status, znaczniki czasu, wynik/błąd.
- **AuditEvent:** actor, operation, resource, decision, reason code, task_id, timestamp.

Nie zapisywać sekretów ani pełnej zawartości plików w audycie. Retencję i format dziennika należy ustalić przed wdrożeniem produkcyjnym.

## 9. Niezawodność i obserwowalność

- Ustrukturyzowane logi z `request_id`, `task_id`, `adapter_id` i `workspace_id`.
- Rozdzielenie błędów adaptera, transportu, polityki, narzędzia i procesu potomnego.
- Health/readiness endpointy nie ujawniające sekretów ani ścieżek prywatnych.
- Jawny stan po utracie połączenia z kartą WWW; brak fałszywego raportowania wykonania.
- Ograniczone retry i timeouty; żaden task nie może wisieć bezterminowo.
- Dziennik audytowy odporny na przypadkowe nadpisanie przez zwykły kanał agenta.
- Kopie/eksport konfiguracji i możliwość odtworzenia stanu z dokumentacji, bez automatycznego wykonywania migracji.

## 10. Strategia testów i kryteria akceptacji

### Testy kontraktowe
- Każdy adapter przechodzi ten sam zestaw testów schematów i semantyki odpowiedzi.
- Nieznana wersja kontraktu kończy się czytelnym błędem.
- Rozróżniane są: brak wyników, błąd, odmowa polityki i częściowy wynik.

### Testy bezpieczeństwa
- Próby path traversal, symlink escape, nieautoryzowanego workspace i manipulacji `workspace_id`.
- Próby wywołania niedozwolonych operacji przez każdy adapter.
- Prompt injection w README, komentarzach, wynikach wyszukiwania i treści stron nie rozszerza uprawnień.
- Brak zgody blokuje commit, push, instalację, zmianę konfiguracji, restart, usuwanie i wdrożenie.
- Weryfikacja CORS, origin checks, uwierzytelnienia i ochrony sekretów.
- Proces przekraczający timeout jest zatrzymywany i raportowany jako timeout, nie sukces.

### Testy ochrony pracy
- Obce niezacommitowane zmiany są wykrywane przed edycją.
- Narzędzia nie wykonują resetu, clean ani checkout przywracającego pliki bez zgody.
- Edycja ograniczona do przydzielonych ścieżek.
- Diff przed i po zmianie pozwala wskazać dokładny zakres ingerencji.

### Testy integracyjne adapterów
- Gemini Web: test wysłania, odbioru, utraty karty, sesji niezalogowanej i błędu selektora.
- Grok/Qwen: analogiczne testy dopiero po osobnym rozpoznaniu ich interfejsów.
- Testy nie mogą wymagać realnego konta do każdej ścieżki; stosować mocki i fixtures.

**Warunek MVP:** jeden adapter WWW (Gemini), wspólny kontrakt, Policy Gate, workspace scope, read/search, bezpieczna edycja w przydzielonym zakresie, git status/diff, zadania asynchroniczne, audyt i komplet podstawowych testów negatywnych.

## 11. Etapy realizacji

### Etap 0 — przygotowanie forka i rozpoznanie
- Utworzyć fork upstream BC bez naruszania oryginału.
- Zachować aktualny lokalny BC jako środowisko testowe.
- Pobrać fork do repozytorium GitHub użytkownika, a następnie sklonować na dysk — dopiero po osobnym zatwierdzeniu wykonania.
- Porównać strukturę forka z aktualną kopią testową.
- Zidentyfikować lokalne poprawki, konfigurację i niezacommitowaną pracę; niczego nie nadpisywać.
- Sporządzić mapę obecnych funkcji do modułów BCF.

### Etap 1 — stabilizacja rdzenia
- Udokumentować i wersjonować istniejący kontrakt narzędzi.
- Naprawić wyszukiwanie `search_code` i dodać testy regresji.
- Wprowadzić wspólne modele żądań, odpowiedzi i błędów.
- Wprowadzić centralną kontrolę ścieżek i workspace.

### Etap 2 — policy gate i audyt
- Wdrożyć egzekwowanie zakresów po stronie backendu.
- Rozdzielić operacje read, write, process i privileged.
- Dodać audyt decyzji oraz korelację żądań.
- Dodać testy negatywne i odporności na prompt injection.

### Etap 3 — cykl asynchroniczny
- Dodać request/task IDs, status, polling, anulowanie, deadline i idempotencję.
- Zapewnić jawne raportowanie błędów i postępu.
- Zachować zgodność dotychczasowego API, jeśli nie koliduje z bezpieczeństwem; zmiany kontraktu wersjonować.

### Etap 4 — adapter Gemini Web
- Oddzielić logikę wspólną adaptera przeglądarkowego od logiki specyficznej dla Gemini.
- Naprawić obsługę utraty połączenia i potwierdzania wysłania/odbioru.
- Utrzymać backend niezależny od przeglądarki i modelu.

### Etap 5 — adaptery Grok i Qwen
- Najpierw read-only rozpoznanie UI, warunków sesji i stabilności selektorów.
- Każdy adapter implementuje ten sam kontrakt.
- Nie kopiować kodu Gemini bez potwierdzenia podobieństwa zachowania.

### Etap 6 — rozszerzenie narzędzi
- Kontrolowane testy, diagnostyka, diff i edycja wieloplikowa.
- Git operations poza read-only tylko w granicach jawnej zgody.
- Integracje z kolejnymi agentami tylko wtedy, gdy istnieje realna luka funkcjonalna.

## 12. Warianty i kompromisy

| Wariant | Zalety | Koszty / ryzyka | Ocena |
|---|---|---|---|
| Prosty monolit bez jawnych portów | Najmniej kodu na początku | Adaptery i polityka mogą przenikać do rdzenia; trudniejsze testy granic | Możliwy jako krótkotrwały stan, nie cel |
| Modularny monolit + porty i adaptery | Jedno wdrożenie, wyraźne granice, wymienne kanały | Wymaga dyscypliny kontraktów i testów granic | **Rekomendowany** |
| Mikroserwisy | Niezależne skalowanie i wdrożenia | Większy koszt operacyjny, sieć, observability i koordynacja | Przedwczesny bez dowodu potrzeby |

## 13. Wstępne decyzje ADR do zatwierdzenia

- **ADR-001 — Modularny monolit:** rekomendowany zamiast mikroserwisów.
- **ADR-002 — Porty i adaptery:** wspólny kontrakt narzędzi, adaptery per kanał.
- **ADR-003 — Policy Gate po stronie backendu:** model i adapter nie są granicą bezpieczeństwa.
- **ADR-004 — Ochrona repozytorium:** brak commit/push/deploy oraz destrukcyjnych operacji bez jawnej zgody.
- **ADR-005 — Zadania asynchroniczne:** request/task IDs i jawny lifecycle.
- **ADR-006 — Minimalna trwałość:** lokalny dziennik i proste modele danych przed wprowadzeniem zewnętrznej bazy.

To są propozycje, nie zatwierdzone decyzje.

## 14. Otwarte kwestie do rozstrzygnięcia przed implementacją

1. Jaki dokładnie adres repozytorium GitHub użytkownika ma być właścicielem forka i jak ma się nazywać repozytorium?
2. Czy BCF ma pozostać lokalnym narzędziem single-user w pierwszym wydaniu? To jest obecne założenie.
3. Czy zakres edycji ma być definiowany per workspace, per repozytorium, czy per katalog zadania? Rekomendacja: workspace + jawne podścieżki.
4. Jak długo przechowywać dziennik zadań i audyt?
5. Które istniejące narzędzia BC należy zachować bez zmian kompatybilności, a które można wersjonować?
6. Jakie dokładnie operacje terminalowe mają być dopuszczone w MVP? Rekomendacja: allowlista konkretnych komend, bez dowolnego `shell=True`.

## 15. Ograniczenia i status opracowania

- Plan bazuje na dotychczasowych ustaleniach o BC i dwóch repozytoriach inspiracyjnych oraz na wymaganiach użytkownika.
- Nie wykonano w tej pracy nowego audytu kodu źródłowego forka ani lokalnego BC.
- Nie zweryfikowano aktualnej struktury upstream, zależności, testów ani licencji plik po pliku.
- Nie przeprowadzono niezależnego przeglądu przez osobne zespoły/agentów.
- Dokument nie jest dowodem implementacji, bezpieczeństwa, wydajności ani gotowości produkcyjnej.
- Zapisanie tego planu nie zatwierdza jeszcze ADR-ów ani nie upoważnia do pobrania forka, klonowania, modyfikacji kodu, instalacji, commitów, publikacji ani wdrożeń.

## 16. Słownik

- **BC:** obecny Browse Code.
- **BCF:** planowana, niezależnie rozwijana gałąź/fork Browse Code F.
- **Adapter:** tłumacz protokołu konkretnego agenta na kontrakt BCF.
- **Port:** interfejs możliwości wymagany lub oferowany przez rdzeń.
- **Policy Gate:** centralna kontrola uprawnień i zakresu operacji.
- **Workspace:** jawnie przydzielony obszar pracy.
- **Task:** asynchroniczne zadanie z identyfikatorem, statusem i wynikiem.

## 17. Aktualizacja ustaleń — priorytet Gemini i przyszłe kanały agentów

Data aktualizacji: 2026-12-25

Ta sekcja doprecyzowuje i w razie sprzeczności ma pierwszeństwo przed wcześniejszymi propozycjami etapowania i kanałów. Nie oznacza zatwierdzenia implementacji przyszłych modułów.

### 17.1 Priorytet najbliższych prac

**Aktualnym i jedynym priorytetem funkcjonalnym jest dopracowanie integracji Gemini Web.**

Zakres najbliższych prac:
- niezawodne wykrywanie zakończenia generowania i kompletnej odpowiedzi;
- poprawne wstrzykiwanie i wysyłanie promptów;
- wykonywanie wywołań narzędzi i przekazywanie wyników;
- brak podwójnych wysyłek, wykonań i prezentacji wyników;
- jednoznaczne statusy sukcesu, błędu, timeoutu i stanu nieznanego;
- poprawne zachowanie po przerwaniu, utracie karty lub połączenia;
- testy regresji oraz praktyczne testy E2E w Gemini Web.

Nie rozpoczynać teraz budowy własnego serwera MCP, SDK, rozbudowanego systemu pluginów, rejestru agentów ani nowych adapterów WWW. Nie rozszerzać zakresu o Grok, Qwen ani inne czaty, dopóki podstawowa obsługa Gemini nie będzie dostatecznie stabilna.

### 17.2 CLI jest pełnoprawnym kanałem, niekoniecznie cienkim klientem HTTP

CLI należy traktować jako potencjalnie bogaty interfejs dla agentów programistycznych, a nie z góry jako prostą nakładkę na HTTP API.

Przykład OpenCode pokazuje, że interfejs CLI może udostępniać możliwości i operacje, których nie ma lub które są mniej dostępne w jego HTTP API. Dlatego:
- nie zakładać parytetu funkcjonalnego CLI i HTTP;
- nie redukować CLI do przekazywania tych samych kilku endpointów;
- przed projektowaniem integracji zbadać rzeczywiste możliwości CLI, API i ich różnice;
- zachować możliwość, aby adapter CLI korzystał z natywnego, bogatszego interfejsu danego środowiska;
- wspólne kontrakty domenowe wprowadzać tam, gdzie faktycznie upraszczają współpracę, nie wymuszając utraty funkcji specyficznych dla klienta.

CLI, HTTP API i MCP są odrębnymi możliwymi kanałami. Ich wzajemny zakres i podział odpowiedzialności zostaną ustalone dopiero po zakończeniu priorytetowych prac nad Gemini i analizie konkretnego przypadku użycia.

### 17.3 MCP nie jest obecnie wymaganiem

W aktualnym BCF istnieje lokalny serwer HTTP/FastAPI z endpointami używanymi przez rozszerzenie. Nie ma potwierdzonego, własnego serwera MCP BCF. To, że OpenCode lub Pi mają własne serwery MCP, nie oznacza, że BCF ma już taki serwer.

Własny serwer MCP można rozważyć później, jeżeli analiza wykaże, że daje istotną korzyść ponad CLI lub istniejące API. Nie tworzyć go tylko dla kompletności architektury.

### 17.4 Modułowość bez przedwczesnego frameworka

Zachować kierunek jednego rdzenia i odseparowanych adapterów, ale obecnie implementować tylko to, co jest potrzebne Gemini. Granice modułów mają ułatwiać przyszłe rozszerzenie, a nie wymuszać budowę abstrakcji bez konkretnego zastosowania.

Po ustabilizowaniu Gemini można osobno ocenić adaptery dla:
- agentów programistycznych obsługujących środowiska przez CLI;
- agentów korzystających z HTTP API lub MCP;
- ChatGPT Web;
- Grok Web i innych internetowych interfejsów LLM.

Każdy kolejny adapter powinien być osobnym, uzasadnionym etapem. Nie zakładać, że wszystkie interfejsy WWW działają tak samo ani że każdy agent wymaga tego samego transportu.

### 17.5 Kolejność decyzji

1. Dokończyć testy i stabilizację Gemini Web.
2. Na podstawie rzeczywistych potrzeb opisać istniejące API i zachowanie serwera.
3. Zbadać CLI wybranego agenta (w szczególności różnice między CLI a HTTP API) i ocenić, czy potrzebny jest bezpośredni adapter CLI.
4. Dopiero potem zdecydować, czy i w jakiej kolejności rozwijać własne MCP, SDK oraz adaptery kolejnych czatów LLM.

Każdy etap ma mieć konkretny cel, testy i dokumentację. Nie rozpoczynać kolejnego etapu, jeśli podstawowa funkcjonalność poprzedniego pozostaje niestabilna.

### 17.6 Zasady pracy i wydawania

- Każda logiczna zmiana kodu: test regresji lub test nowej funkcji, implementacja, pełna właściwa weryfikacja i aktualizacja dokumentacji. Commit jest odrębną operacją i wymaga wcześniejszej, jednoznacznej zgody użytkownika na przejrzany zakres.
- Commit obejmuje wyłącznie własne, sprawdzone zmiany; nie wolno nadpisywać ani commitować pracy innych agentów bez uzgodnienia.
- Po każdym commicie zapisywać cel, zakres plików i funkcji, przyczynę, wyniki testów, ograniczenia i wpływ na użytkownika w historii zmian/dokumentacji.
- Push, publikacja, release i wdrożenie pozostają wstrzymane do czasu uzyskania większej funkcjonalności i osobnej decyzji użytkownika.
- Samo zakończenie testów lub utworzenie commita nie upoważnia do push ani wdrożenia.



## 18. Niezawodność powtarzanych poleceń i korelacja wykonań

Data aktualizacji: 2026-12-25

### 18.1 Ponowienia i watchdog
- Watchdog rozszerzenia nie może samodzielnie klikać przycisku wysyłania ani ponawiać komunikatu po błędzie, timeoutcie lub niejednoznacznym stanie.
- Watchdog może jednorazowo powiadomić o komunikacie systemowym pozostawionym w edytorze. Wysłanie ponowne wymaga jawnej akcji albo nowej decyzji logiki kolejki.
- Nieudane lub niepotwierdzone wstrzyknięcie nie może być automatycznie ponawiane. Stan UNKNOWN pozostaje UNKNOWN; nie wolno zamieniać go w sukces.

### 18.2 Powtórzone żądanie testu
- Identyczne polecenie użytkownika jest nowym żądaniem, jeśli zostało wysłane ponownie. Nie wolno blokować wykonania tylko dlatego, że tekst i parametry są identyczne.
- Dla Gemini adapter porównuje dwa ostatnie nie-systemowe komunikaty użytkownika oraz odpowiadające im odpowiedzi modelu.
- Jeżeli użytkownik powtórzył polecenie o intencji wykonania/testu, odpowiedź modelu jest identyczna z poprzednią i nie zawiera nowego wywołania narzędzia, adapter wysyła jeden komunikat korygujący wymagający rzeczywistego wykonania.
- Nie wysyła komunikatu korygującego dla zwykłych pytań, zmienionej odpowiedzi ani odpowiedzi zawierającej nowe wywołanie narzędzia. Dla każdej powtórzonej wiadomości użytkownika nudge może wystąpić najwyżej raz.

### 18.3 Identyfikatory i ochrona przed replay
- Każde wywołanie narzędzia otrzymuje nowy UUID `request_id`; identyczne polecenie z nowego żądania dostaje nowy identyfikator.
- Backend zwraca ten sam identyfikator w odpowiedzi. Adapter akceptuje wynik jako wiarygodny tylko wtedy, gdy identyfikator odpowiedzi jest zgodny z aktywnym żądaniem. Brak lub rozbieżność oznacza UNKNOWN i zatrzymuje batch.
- Backend stosuje ograniczony, procesowy cache idempotencji (maksymalnie 512 zakończonych żądań), kluczowany skrótem sesji i request ID, z fingerprintem treści wywołania.
- Powtórzenie tego samego request ID i tej samej treści zwraca zapisany wynik bez ponownego wykonania. Równoległy duplikat jest odrzucany jako 409. Użycie tego samego ID dla innej treści jest konfliktem 409.
- Cache jest pamięciowy i znika po restarcie procesu; nie zapewnia trwałej idempotencji przez restart. Automatyczne ponowienie po timeoutcie nadal jest zabronione.

### 18.4 Klasyfikacja błędów
- `HTTPException` z walidacji ścieżek/workspace zachowuje swój status HTTP (np. 400) i nie jest zamieniany na 500 przez ogólny handler wyjątków.
- Nieoczekiwane wyjątki nadal kończą się HTTP 500.
- Status narzędzia, treść wyniku i request ID są raportowane osobno; brak wiarygodnej korelacji nie jest sukcesem.

### 18.5 Granica aktywacji
- Testy jednostkowe i statyczne kodu nie oznaczają aktywacji zmian w działającym procesie.
- Zmiany backendu wymagają kontrolowanego restartu serwera, a zmiany rozszerzenia — przeładowania rozszerzenia/karty. Nie wykonywać tych czynności bez osobnej zgody użytkownika.
