# BC — obsługa CLI

`BC` jest interfejsem CLI do grupy operacji Browse Code. Lokalny backend FastAPI nosi nazwę `BCS` (Browse Code Server). Umożliwia wysyłanie poleceń do aktywnej sesji agenta, przekazywanie plików, śledzenie zadań oraz pobieranie artefaktów.

> **Aktualny zakres:** zdalny kanał poleceń jest obecnie aktywny dla Gemini Web. Rozszerzenie ma już listę obsługiwanych domen (ChatGPT, Gemini, Claude i Hugging Face), ale routing poleceń przez WebSocket nie został jeszcze uogólniony na pozostałe platformy. Nie zakładaj, że sama obecność domeny na liście rozszerzenia oznacza obsługę BC send.

## 1. Uruchomienie

Uruchom serwer w osobnym terminalu:

~~~bash
BC
~~~

Po pierwszym uruchomieniu:
1. Zainstaluj istniejące rozszerzenie Browse Code w Chrome/Chromium.
2. Otwórz Gemini Web i kliknij ikonę rozszerzenia.
3. Ustaw klucz serwera oraz katalog workspace.
4. Wybierz **Save Settings**, a następnie **Initialize Agent** lub **Resume Session**.
5. Pozostaw aktywną kartę Gemini otwartą podczas korzystania z poleceń CLI.

Pomoc:

~~~bash
BC --help
BC send --help
BC artifacts --help
BC artifacts download --help
~~~

## 2. Wysyłanie poleceń

Wysyłanie tekstu (CLI czeka na wynik):

~~~bash
BC send "Przeanalizuj bieżący projekt i wskaż najważniejsze ryzyka"
~~~

Przesłanie pojedynczego pliku:

~~~bash
BC send --file ./raport.pdf "Podsumuj dokument i wskaż najważniejsze wnioski"
~~~

Wiele plików w jednym poleceniu:

~~~bash
BC send --file ./raport.pdf --file ./dane.csv "Porównaj oba pliki"
~~~

Przekazanie obrazu do analizy:

~~~bash
BC send --file ./schemat.png "Opisz schemat i wyjaśnij zależności"
~~~

Polecenie wygenerowania grafiki:

~~~bash
BC send "Wygeneruj ilustrację husarii w XVII wieku"
~~~

Rozpoczęcie nowej rozmowy:

~~~bash
BC send --new-chat "Rozpocznij nową rozmowę"
~~~

Zwrócenie identyfikatora zadania bez oczekiwania:

~~~bash
BC send --no-wait "Wykonaj długotrwałą analizę"
~~~

Opcje send:
- --file PATH — załącza plik; można powtarzać tę opcję.
- --new-chat — rozpoczyna nową rozmowę Gemini.
- --timeout SECONDS — limit czasu zadania (domyślnie 240 s).
- --wait-timeout SECONDS — limit oczekiwania CLI na wynik.
- --interval SECONDS — częstotliwość odpytywania statusu.
- --no-wait — kończy działanie CLI po przyjęciu zadania i zwraca jego ID.

## 3. Zarządzanie zadaniami

~~~bash
BC status <task-id>
BC wait <task-id>
BC wait <task-id> --timeout 900
BC cancel <task-id>
~~~

Status 202 Accepted oznacza przyjęcie zadania do kolejki, a nie jego wykonanie. Za zakończone uznawaj dopiero zadanie ze stanem terminalnym i odebranym wynikiem.

## 4. Grafiki i inne artefakty

Wyniki graficzne wykryte w odpowiedzi agenta są zapisywane jako artefakty powiązane z zadaniem i Request ID.

Lista:

~~~bash
BC artifacts list
BC artifacts list --task <task-id>
~~~

Pobranie:

~~~bash
BC artifacts download <artifact-id>
BC artifacts download <artifact-id> --output ./wynik.png
~~~

Istniejący plik lokalny nie jest nadpisywany domyślnie. Nadpisanie wymaga jawnego --overwrite:

~~~bash
BC artifacts download <artifact-id> --output ./wynik.png --overwrite
~~~

## 5. Obsługiwane pliki

Backend weryfikuje typ na podstawie zawartości, a nie tylko rozszerzenia. Aktualna lista obejmuje m.in. PDF, TXT, Markdown, CSV, JSON, XML, HTML, YAML, kod źródłowy, RTF, DOC/DOCX, ODT, XLS/XLSX, PPTX, PNG, JPEG, WebP, GIF i ZIP.

Limity:
- 25 MiB na plik;
- maksymalnie 10 plików na zadanie;
- 50 MiB łącznie na zadanie;
- pliki przesłane do backendu są tymczasowe i mają retencję 1 godziny.

Rzeczywista akceptacja załącznika zależy również od możliwości aktualnego interfejsu agenta. Rozszerzenie musi potwierdzić widoczny załącznik przed wysłaniem promptu.

## 6. Konfiguracja połączenia CLI/API

Domyślnie CLI łączy się z lokalnym API pod adresem http://127.0.0.1:5505.

Zmienne środowiskowe:
- BC_API_URL — alternatywny adres lokalnego API.
- BC_API_KEY — klucz serwera; jeśli nie jest ustawiony, CLI odczytuje ~/.browse_code_key.

Opcje --api-url i --api-key są dostępne w podkomendach komunikujących się z API. Nie umieszczaj klucza w skryptach ani publicznych logach.

Pełny kontrakt HTTP i WebSocket znajduje się w API.md. Automatyczna dokumentacja FastAPI jest dostępna pod /docs, a schemat OpenAPI pod /openapi.json.

## 7. Grupa narzędzi i obsługa kolejnych agentów

Podkomendy send, status, wait, cancel i artifacts są częścią jednej grupy narzędzi BC i korzystają ze wspólnego modelu zadań oraz API.

Docelowo BC ma obsługiwać i koordynować więcej niż jednego agenta. Do czasu uogólnienia routingu poleceń używaj kanału CLI tylko z aktywną sesją Gemini Web. Lista domen w istniejącym rozszerzeniu nie jest jeszcze równoznaczna z listą platform obsługiwanych przez kanał poleceń.

Zadania rozwoju wieloagentowego routingu, rejestru platform i Skill BC są śledzone w [TODO](TODO.md).

## 7. Zarządzanie lokalnym serwerem BCS

Zarządzanie usługą systemd jest oddzielone od klienta CLI. Używaj osobnego polecenia `BCS`:

```bash
BCS start
BCS stop
BCS restart
BCS status
```

Polecenia sterują wyłącznie jednostką użytkownika `bcs.service`. `BC` pozostaje klientem API do komunikacji z agentami i nie zarządza systemd.
