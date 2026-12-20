# FLIPRADAR — Fase 3 (importazione annunci)

Base applicativa Next.js / React / TypeScript per lo scouting e il reselling.

## Stato reale

Implementato in questo pacchetto:
- Interfaccia responsive dark-mode.
- Login Supabase tramite magic link email.
- Caricamento delle ricerche personali da `public.searches`.
- Creazione, filtro, attivazione/disattivazione, duplicazione ed eliminazione delle ricerche.
- Caricamento degli annunci reali da `public.listings` (massimo 100, più recenti).
- Visualizzazione prezzo, fonte, condizione, utile netto stimato e score quando presenti nel database.
- Conteggio delle fonti abilitate in `public.marketplace_sources`.
- Aggiornamento manuale dell'archivio annunci.
- Importazione singola di annunci con titolo, URL, prezzo, condizione e località.
- Importazione CSV fino a 100 righe per invio, con validazione dei campi obbligatori.
- Invio alla Edge Function autenticata, con CORS per l'uso dal browser.
- Nessun dato dimostrativo o prezzo inventato.

Predisposto nel progetto Supabase:
- Tabelle per ricerche, fonti, scansioni, annunci, osservazioni prezzo, magazzino e notifiche.
- Funzione Edge `flipradar-ingest-listings`, che accetta annunci da fonti/importazioni autorizzate e applica analisi solo quando sono disponibili almeno tre osservazioni di vendita confermate comparabili.

Ancora da completare:
- Connettore effettivo verso Vinted o altri marketplace: non è attivo alcuno scanner live.
- Modifica avanzata di tutti i filtri di ricerca.
- Gestione completa magazzino e storico grafico.
- Test di build e test end-to-end: in questo ambiente l'installazione delle dipendenze non è terminata, quindi non dichiaro la build verificata.

## Requisiti

- Node.js 20.9+
- npm
- Un progetto Supabase (per autenticazione e persistenza).

## Avvio locale

```bash
npm install
cp .env.example .env.local
npm run dev
```

Apri http://localhost:3000.

Senza variabili Supabase l'app si avvia in modalità locale: le ricerche sono temporanee e si perdono al refresh.

## Configurazione Supabase

1. Il pacchetto contiene `.env.local` con Project URL e chiave pubblica anon/publishable del progetto già collegato. Non contiene chiavi `service_role`; non condividere comunque il file.
2. Non condividere né pubblicare il file `.env.local`; è già escluso da Git.

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
```

3. Il database del progetto collegato è già stato predisposto; `supabase/schema.sql` è incluso come riferimento per ambienti nuovi.
4. In Authentication → URL Configuration, imposta Site URL e Redirect URLs sul dominio locale/deploy.
5. Abilita Email OTP / Magic Link.
6. Riavvia `npm run dev`.

Non inserire mai `service_role` o segreti server-side in variabili `NEXT_PUBLIC_*`.

## Note su Vinted

Il modulo di importazione manuale è incluso, ma non è un connettore automatico Vinted. Prima di attivarlo occorre una fonte e una modalità di accesso autorizzate da Vinted o un provider che consenta esplicitamente l'uso richiesto. Non sono presenti scraper, bypass CAPTCHA, automazioni di login o annunci inventati.

## Prossimi passi

Fase successiva: collegare un adapter per ogni fonte annunci autorizzata, normalizzare gli annunci, deduplicare e registrare lo storico. Solo dopo l'attivazione di una fonte reale il pulsante di scansione potrà avviare una ricerca effettiva.


## Importazione annunci (Fase 3)

La dashboard consente di importare annunci singoli o CSV dopo l'accesso. L'importazione usa la Edge Function autenticata `flipradar-ingest-listings` e rispetta le policy RLS. Nessuno scraping viene eseguito: per ogni annuncio vanno forniti titolo, URL e prezzo. Il CSV richiede `title,url,price`; supporta inoltre `source_code,external_id,condition,location,image_url,published_at,product_label,description`. Massimo 100 righe per invio.

`source_code` è un'etichetta della provenienza e non abilita un connettore automatico. Vinted e gli altri marketplace non vengono interrogati automaticamente.


## Collegamento Telegram (aggiornamento incluso)

Dalla voce **Telegram** della dashboard, dopo aver effettuato l'accesso con il proprio account Supabase, premi **Genera codice di collegamento**. Apri `@FlipraderBot` e invia `/start CODICE` entro 15 minuti. Il codice è monouso e viene generato dalla Edge Function autenticata `flipradar-telegram-link`.

Prerequisiti backend già predisposti nel progetto Supabase associato:
- `flipradar-telegram-link` attiva e con verifica JWT;
- `flipradar-telegram-bot` attiva e webhook Telegram configurato;
- `flipradar-telegram-setup` attiva.

Il bot può importare annunci Vinted inoltrati se il testo contiene un URL `vinted.it/items/...`, il titolo e il prezzo in euro. Non effettua scansioni autonome del marketplace Vinted. L'integrazione non è considerata collaudata end-to-end finché non viene generato un codice da una sessione autenticata e completato il collegamento Telegram.
