# GiraNota

Leggio digitale per tablet in verticale. La biblioteca locale conserva PDF, MIDI/KAR, MusicXML e MXL, tonalità, note di esecuzione e scalette ordinate, con backup e ripristino in un file ZIP. Il lettore PDF gira pagina con tocco, tastiera, pedale in modalità tastiera o timer. Il lettore MusicXML mostra righe di spartito con cursore e audio sincronizzato, segue il pedale di risonanza e permette di regolare i BPM di ogni brano.

Per i PDF puoi salvare un tempo uniforme o durate diverse per ogni pagina. I tempi restano disponibili offline e sono inclusi nel backup.

## Avvio

Richiede Node.js 22.13+ della serie 22 oppure Node.js 24 o successivo, e npm.

```bash
npm ci
npm run build
npm run preview
```

Per provare installazione e lettura offline, usa la build con il service worker: `npm run preview` la serve su `http://127.0.0.1:4173`. Il service worker richiede HTTPS oppure un indirizzo locale. Per usare una porta fissa imposta `GIRANOTA_PORT`. Per un nome host dietro un proxy, imposta `GIRANOTA_ALLOWED_HOSTS` con uno o più nomi separati da virgole.

Per sviluppare, usa `npm run dev`. Per i test, chiudi l'anteprima, installa Chromium con `npx playwright install chromium` ed esegui `npm run build` e `npm test`.

Puoi aggiungere collegamenti YouTube e Spotify alla biblioteca e alle scalette. La riproduzione dei player esterni richiede connessione.

## Uso

[Guida all'uso](docs/USO.md)

I MIDI/KAR con testo possono essere letti con righe sincronizzate. La riproduzione audio usa un banco GeneralUser GS locale. È disponibile anche la modalità solo testo.

Archivi di backup con [fflate](https://github.com/101arrowz/fflate), licenza MIT. Sintesi con [SpessaSynth](https://github.com/spessasus/spessasynth_lib), banco [GeneralUser GS](https://github.com/mrbumpy409/GeneralUser-GS). Licenze distribuite in public/audio.

Spartiti MXL con [OpenSheetMusicDisplay](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay), BSD-3-Clause, e VexFlow. Attribuzioni in public/licenses.

## Google Drive opzionale

Per attivare i trasferimenti configura un client OAuth web con Drive API abilitata e origine JavaScript autorizzata uguale all'indirizzo da cui apri l'app, per esempio `http://localhost:4173`. Inserisci solo l’ID pubblico in `.env.local` come `VITE_GOOGLE_CLIENT_ID=…`, ricostruisci e apri l’origine autorizzata. Non aggiungere segreti al frontend. La libreria Google viene caricata su richiesta. Il permesso [drive.appdata](https://developers.google.com/workspace/drive/api/guides/appdata) limita i backup allo spazio dell’app. Senza configurazione restano disponibili biblioteca e backup ZIP locali.

## Licenza

GiraNota è distribuito con licenza GPL-3.0-or-later: vedi [LICENSE](LICENSE). Le licenze dei componenti di terze parti sono in `public/audio` e `public/licenses`.
