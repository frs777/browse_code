<p align="center">
  <img src="logo.svg" alt="Browse Code F (BCF)" width="200">
</p>

# Browse Code F (BCF)

[English](README.md) | **Polski**

[![BCF Source Version](https://img.shields.io/badge/BCF-v0.2.57%2Bf-blue)](https://github.com/frs777/browse_code)
[![PyPI](https://img.shields.io/pypi/v/bcf-bridge)](https://pypi.org/project/bcf-bridge/)
[![Upstream PyPI Version](https://img.shields.io/badge/upstream-pypi%20v0.2.83-lightgrey)](https://pypi.org/project/browse-code/)
[![Upstream Downloads](https://static.pepy.tech/badge/browse-code)](https://pepy.tech/project/browse-code)
[![Python Version](https://img.shields.io/badge/python-3.8%2B-blue)](https://www.python.org/downloads/)
[![License](https://img.shields.io/badge/license-MIT-green)](https://opensource.org/licenses/MIT)

**Browse Code F (BCF)** to niezależny fork projektu [Browse Code](https://github.com/Dedeep007/browse_code), łączący lokalny serwer Python, klienta wiersza poleceń oraz rozszerzenia przeglądarki. Integruje internetowych asystentów AI z wybranym lokalnym katalogiem roboczym, umożliwiając im analizowanie i modyfikowanie plików projektu oraz uruchamianie poleceń terminala za pomocą narzędzi Browse Code.

Koniec z kopiowaniem kodu między oknami. Browse Code łączy przeglądarkę z lokalnym terminalem, umożliwiając asystentowi AI odczytywanie plików, wyszukiwanie w kodzie źródłowym, wprowadzanie ukierunkowanych zmian oraz uruchamianie poleceń w katalogu roboczym.

---

## Dlaczego Browse Code?

* **Lokalne wykonywanie operacji**: serwer działa na Twoim komputerze i udostępnia skonfigurowany katalog roboczy poprzez lokalne API.
* **Integracja z internetowymi interfejsami AI**: rozszerzenie dodaje narzędzia Browse Code do obsługiwanych czatów internetowych.
* **Ukierunkowane operacje na projekcie**: przeglądanie katalogów, odczyt wybranych zakresów plików, wyszukiwanie kodu, zapisywanie plików i stosowanie poprawek.
* **Orkiestracja z wiersza poleceń**: klient BC pozwala wysyłać zadania do Gemini, dołączać pliki, śledzić wykonanie, anulować zadania i pobierać wygenerowane artefakty.
* **Obsługa procesów w tle**: uruchamianie i monitorowanie długotrwałych procesów terminalowych.

## Obsługiwane platformy i aktualne ograniczenia

Rozszerzenie przeglądarki zawiera adaptery i deklaracje skryptów treści dla ChatGPT, Gemini, Claude oraz Hugging Face Chat. **Osobny kanał poleceń wykorzystywany przez BC send jest obecnie zaimplementowany wyłącznie dla Gemini Web.** Obecność innych domen na liście rozszerzenia nie oznacza, że BC send potrafi już kierować do nich polecenia.

Aktualny kanał poleceń korzysta z jednej aktywnej karty Gemini i jednego połączenia WebSocket. Po instalacji lub aktualizacji rozszerzenia może być jeszcze konieczne przeprowadzenie testu end-to-end w aktywnej sesji przeglądarki.

---

## Jak to działa?

Browse Code składa się z dwóch głównych elementów:

1. **Browse Code Server (BCS)** — lokalna usługa Python/FastAPI, która udostępnia skonfigurowany katalog roboczy i operacje terminalowe poprzez uwierzytelnione lokalne API.
2. **Rozszerzenie przeglądarki Browse Code** — dodaje narzędzia agenta do obsługiwanych stron czatów AI. Kanał poleceń Gemini łączy również aktywną kartę Gemini z serwerem za pośrednictwem WebSocket.

Klient wiersza poleceń, **BC**, komunikuje się z tym samym lokalnym API. Nie tworzy drugiego rozszerzenia przeglądarki ani osobnej sesji Gemini.

## Czym różni się od agentów programistycznych opartych na API?

Wiele agentów programistycznych komunikuje się z API dostawców modeli i wymaga osobnych kluczy API oraz rozliczania użycia. Browse Code zamiast tego łączy sesję AI działającą w przeglądarce z lokalną usługą wykonawczą. Do działania mostu Browse Code nie potrzebujesz osobnego klucza API dostawcy modelu, ale nadal musisz mieć dostęp do odpowiedniej aplikacji AI i przestrzegać wymagań jej konta oraz subskrypcji.

---

## Szybka konfiguracja

### Krok 1: Pobierz projekt

Sklonuj to repozytorium i przejdź do katalogu projektu:

~~~bash
git clone https://github.com/frs777/browse_code.git
cd browse_code
~~~

### Krok 2: Zainstaluj projekt

Zainstaluj opublikowany pakiet BCF z PyPI:

~~~bash
pip install bcf-bridge
~~~

Do prac programistycznych zainstaluj pobrane źródła w trybie edytowalnym:

~~~bash
pip install -e .
~~~

Pakiet `bcf-bridge` jest niezależną dystrybucją tego forka w PyPI. Odznaka upstream `browse-code` odnosi się do osobnego projektu bazowego.

### Krok 3: Uruchom serwer

Uruchom CLI:

~~~bash
BC
~~~

Jeśli polecenie BC nie jest dostępne, upewnij się, że katalog Python Scripts znajduje się w zmiennej PATH, albo uruchom:

~~~bash
python -m browse_code.cli
~~~

Domyślnie lokalny serwer nasłuchuje pod adresem 127.0.0.1:5505.

### Krok 4: Załaduj rozszerzenie przeglądarki

Przy pierwszym uruchomieniu BC przygotowuje pliki rozszerzenia w katalogu ~/.browse_code/ i prowadzi użytkownika przez proces ich załadowania.

**Chrome / Edge / Brave / Chromium:**

1. Otwórz chrome://extensions/.
2. Włącz **Tryb dewelopera** (Developer mode).
3. Wybierz **Załaduj rozpakowane** (Load unpacked).
4. Wskaż katalog ~/.browse_code/extension_chrome/.

**Firefox / LibreWolf / Waterfox:**

1. Otwórz about:debugging.
2. Wybierz **Ten Firefox** (This Firefox).
3. Kliknij **Wczytaj tymczasowy dodatek...** (Load Temporary Add-on...).
4. Wskaż plik manifest.json w katalogu ~/.browse_code/extension_firefox/.

### Krok 5: Połącz rozszerzenie

1. Otwórz Gemini Web — jest ono wymagane przez aktualny kanał poleceń BC send.
2. Kliknij ikonę rozszerzenia **Browse Code Bridge** na pasku narzędzi przeglądarki.
3. Wprowadź **Authentication Key** wyświetlony przez BC.
4. Ustaw katalog roboczy w oknie rozszerzenia.
5. Zapisz ustawienia i wybierz **Initialize Agent** lub **Resume Session**.
6. Pozostaw kartę Gemini otwartą podczas korzystania z kanału poleceń.

Rozszerzenie deklaruje również obsługę skryptów treści dla innych domen AI, ale przepływ orkiestracji BC send jest obecnie ograniczony do Gemini.

---

## Wysyłanie poleceń z terminala

Po uruchomieniu BC i zainicjalizowaniu rozszerzenia w Gemini Web możesz wysłać polecenie z drugiego terminala:

~~~bash
BC send "Summarize the current Gemini conversation"
BC send --file ./report.pdf "Analyze this document"
BC send --file ./one.pdf --file ./two.txt "Compare these files"
BC send --file ./diagram.png "Describe this image"
BC send --new-chat "Start a new analysis"
BC send --no-wait "Run a longer task"
BC status <task-id>
BC wait <task-id>
BC cancel <task-id>
BC artifacts list
BC artifacts list --task <task-id>
BC artifacts download <artifact-id>
~~~

Domyślnie BC send czeka na wynik. Opcja --no-wait zwraca identyfikator zadania po jego przyjęciu. Powtarzalna opcja --file przesyła istniejące dokumenty lub obrazy, które Gemini ma dołączyć do rozmowy. Polecenie proszące Gemini o wygenerowanie obrazu może zwrócić artefakty powiązane z zadaniem; użyj BC artifacts list i BC artifacts download ID, aby je sprawdzić i pobrać.

Przydatne grupy poleceń:

* **BC send** — wysyłanie promptu, opcjonalnie z plikami lub w nowym czacie.
* **BC status**, **BC wait**, **BC cancel** — sprawdzanie stanu, oczekiwanie na wynik lub anulowanie zadania.
* **BC artifacts list**, **BC artifacts download** — wyświetlanie listy i pobieranie wygenerowanych artefaktów.
* **BC --help** — wyświetlanie pomocy CLI.

Pełne przykłady i opcje opisano w [przewodniku BC CLI](docs/BC-CLI.md), [indeksie dokumentacji](docs/README.md) oraz [dokumentacji API](API.md).

## Zarządzanie lokalnym serwerem

Zarządzanie cyklem życia serwera jest oddzielone od klienta API BC. Użyj BCS, aby zarządzać usługą systemd użytkownika:

~~~bash
BCS start
BCS stop
BCS restart
BCS status
~~~

BC pozostaje klientem do operacji agenta/API; BCS steruje lokalną usługą.

## Podstawowe narzędzia

* **Przeglądanie katalogów (view_dir)**: wyświetlanie struktury katalogu roboczego.
* **Odczyt plików (read, read_lines)**: odczytywanie plików tekstowych lub wybranych zakresów linii.
* **Wyszukiwanie w kodzie (search_code)**: wyszukiwanie dosłownego tekstu w plikach projektu. Aktualna implementacja nie obsługuje wyrażeń regularnych.
* **Zapisywanie i poprawianie plików (write, patch)**: tworzenie lub nadpisywanie plików oraz stosowanie ukierunkowanych zamian tekstu.
* **Wykonywanie poleceń terminala (terminal_run)**: uruchamianie poleceń powłoki i przechwytywanie wyników.
* **Procesy w tle (terminal_bg, terminal_logs, terminal_kill, cron_monitor)**: uruchamianie i monitorowanie długotrwałych procesów.

Narzędzia terminalowe mogą wykonywać polecenia z uprawnieniami lokalnego użytkownika. Korzystaj z wydzielonego katalogu roboczego i dokładnie sprawdzaj polecenia.

---

## Dla programistów

Aby pracować nad tym forkiem:

1. Sklonuj repozytorium:
   ~~~bash
   git clone https://github.com/frs777/browse_code.git
   cd browse_code
   ~~~
2. Zainstaluj projekt w trybie edytowalnym:
   ~~~bash
   pip install -e .
   ~~~
3. Uruchom testy automatyczne z katalogu głównego repozytorium:
   ~~~bash
   node --test tests/*.test.cjs
   PYTHONPATH=. pytest -q
   ~~~

Wkład społeczności jest mile widziany. Przed zgłoszeniem Pull Request zapoznaj się z dokumentacją projektu i przygotuj zmianę o jasno określonym zakresie.

## Dokumentacja

* [Obsługa BC CLI](docs/BC-CLI.md)
* [Dokumentacja API](API.md)
* [Indeks dokumentacji](docs/README.md)
* [Historia zmian](CHANGELOG.md)
* [Polityka bezpieczeństwa](SECURITY.md)
* [Zasady współtworzenia](CONTRIBUTING.md)
* [Kodeks postępowania](CODE_OF_CONDUCT.md)

## Licencja

Projekt jest udostępniany na licencji MIT. Zobacz plik [LICENSE](LICENSE).
