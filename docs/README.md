# Browse Code F — dokumentacja

Ten katalog zawiera dokumentację kodu repozytorium forkowanego z
[Dedeep007/browse_code](https://github.com/Dedeep007/browse_code).
Wersja źródłowa BCF: **0.2.57+f**. Publiczna dystrybucja PyPI: **`bcf-bridge` 0.2.57**. Wersja bazowego projektu (upstream): **0.2.83**.
BCF rozwija tę bazę, zachowując odrębną historię zmian.

## Punkt wejścia

- [README projektu](../README.md) — opis i szybki start.
- [API i CLI](../API.md) — kontrakty backendu, HTTP API i klienta BC.
- [BC CLI](BC-CLI.md) — praktyczne użycie komend.
- [TODO / roadmapa](TODO.md) — zadania otwarte i ich rzeczywisty status.
- [CHANGELOG](../CHANGELOG.md) — historia zmian.
- [SECURITY](../SECURITY.md) — polityka bezpieczeństwa.
- [CONTRIBUTING](../CONTRIBUTING.md) — zasady wkładu.
- [CODE OF CONDUCT](../CODE_OF_CONDUCT.md) — standard współpracy.

## Dokumentacja tematyczna

- [Architektura](architecture/README.md) — założenia i granice modułów.
- [Bezpieczeństwo](security/README.md) — model bezpieczeństwa i obszary audytu.
- [Badania](research/README.md) — rozpoznanie techniczne i wyniki badań.
- [Plany](plans/README.md) — plany realizacji; plan nie jest zgodą na wykonanie.
- [Raporty](reports/README.md) — wyniki testów, weryfikacji i wykonanych prac.
- [Plany szczegółowe](superpowers/plans/) — rozpisane plany implementacyjne.

## Dokumenty główne

- [Architektura BCF](architecture/BCF-ARCHITECTURE.md)
- [Gemini Web automation and BC architecture](research/2026-12-25-gemini-web-automation-and-bc-architecture.md)
- [CLI/API Gemini command channel](superpowers/plans/2026-12-25-cli-api-gemini-command-channel.md)
- [Gemini channel hardening](superpowers/plans/2026-12-25-gemini-channel-hardening.md)
- [Gemini composer and settings — implementation plan](superpowers/plans/2026-12-26-gemini-composer-and-settings.md)
- [Post-restart verification — 2026-12-25](POST-RESTART-VERIFICATION-2026-12-25.md)
- [Gemini composer and settings — test report](reports/2026-12-26-gemini-composer-and-settings.md)

## Granice repozytorium

Dokumenty operacyjne i polityka pracy nad nadrzędnym katalogiem BCF, które nie
opisują publicznego silnika, pozostają poza tym repozytorium. Dokumentacja
projektów źródłowych w katalogu nadrzędnym (np. osobne mosty i integracje)
pozostaje przy swoich projektach i nie jest częścią tej dokumentacji.

## Utrzymanie

1. Aktualizuj indeks po dodaniu, przeniesieniu lub zmianie nazwy dokumentu.
2. Odróżniaj stan planowany, zaimplementowany, przetestowany i zweryfikowany.
3. Nie traktuj wpisu w TODO ani planie jako dowodu wykonania.
4. Nie umieszczaj w dokumentacji kluczy, tokenów, haseł ani prywatnych danych.
