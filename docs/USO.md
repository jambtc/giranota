# Guida all'uso

Al primo accesso puoi vedere le pagine del PDF, la battuta evidenziata nello spartito MXL e il testo KAR che scorre. Le anteprime sono silenziose. Tocca **PDF**, **MXL** o **KAR** per cambiare scena e usa il pulsante di pausa per fermarla. Se il dispositivo richiede movimento ridotto, le anteprime partono ferme.

**Prova lo spartito demo** apre *Marea di vetro*, un notturno per pianoforte in Re minore di 48 battute su tre pagine. **Scarica MXL demo** salva la versione MusicXML compressa da importare per la riproduzione sincronizzata.

1. Scegli **Importa il tuo primo brano** (in seguito **Importa musica**), poi **File** o **Cartella**. Un solo file viene aperto subito. Più file, o una cartella, vengono aggiunti alla biblioteca senza aprirli. Vengono letti PDF, MIDI, KAR, MXL e MusicXML. Al termine un messaggio indica i brani importati e i file ignorati. Quando importi il primo brano, GiraNota rimuove la demo originale. La conserva se hai modificato titolo, tonalità, note o tempi oppure se fa parte di una scaletta.
2. Dopo la prima importazione riuscita o il ripristino di una biblioteca, questo browser apre direttamente la dashboard anche se in seguito rimuovi tutti i brani. La sola prova del PDF lascia disponibile la presentazione. Tocca nome o icona **GiraNota** in alto a sinistra per tornare alla dashboard. Apri **Brani** per vedere la biblioteca, oppure usa la ricerca in alto nella dashboard. Ogni PDF importato viene conservato sul dispositivo. Puoi cercare i brani per titolo, tonalità o note.
3. Nella scheda del brano scegli **Modifica dettagli**. Imposta titolo, **Tonalità di esecuzione** e **Note di esecuzione**, per esempio strumenti, banco e programma da selezionare sulla tastiera. Premi **Salva**. La tonalità è un promemoria dell'esecuzione. Le note si aprono nel lettore tramite **Note di esecuzione**.
4. Tocca il titolo del brano per aprirlo. Tieni il tablet in verticale. Tocca a destra per avanzare o a sinistra per tornare indietro. Puoi usare le frecce, Pagina su e Pagina giù, oppure un pedale Bluetooth che emula questi tasti.
5. Per il cambio automatico, apri **Tempi pagina**, scegli un tempo uniforme o durate diverse per pagina e premi **Salva**. Poi premi **Avvia timer**. Il timer parte dopo 3 secondi. Premi **Pausa timer** per fermarlo. Durante il timer, un cambio manuale avvia subito la durata della nuova pagina, senza altro conto alla rovescia. Un nuovo avvio dopo una pausa ricomincia dalla pagina corrente. Tornare alla Home ferma il timer.
6. Quando compare **Pronto offline**, app e PDF sono disponibili nel browser. Riapri l'app in modalità aereo per verificare. Anche la biblioteca, la tonalità e le note rimangono disponibili. Dopo la prima importazione, la riapertura mostra la dashboard. Apri **Brani** e scegli cosa leggere o suonare, anche offline.
7. Per rimuovere un PDF dalla biblioteca del dispositivo, scegli **Rimuovi dal dispositivo** e poi **Conferma rimozione**.
8. Per installare la PWA, usa la voce del browser per aggiungerla alla schermata Home, dove disponibile.

## PDF e scansioni

Usa un PDF standard, fino a 50 MB e 300 pagine. Per documenti creati al computer, esporta direttamente in PDF mantenendo il testo. Per scansioni di testi o spartiti, usa A4 a **300 dpi in scala di grigi**; bianco e nero va bene quando i caratteri restano nitidi. Non serve un formato speciale né il riconoscimento OCR.

Prima del salvataggio, GiraNota cerca almeno una pagina con contenuto visualizzabile. Se non la trova, blocca l'importazione e mostra indicazioni per esportare o scansionare nuovamente. Una copertina bianca è ammessa quando una pagina successiva contiene testo o immagini. Nelle importazioni multiple, i PDF non visualizzabili vengono ignorati con un messaggio; gli altri file vengono importati.

## Tempi pagina

Nel lettore PDF, **Tempi pagina** apre le impostazioni del brano. Scegli **Stesso tempo per ogni pagina**, oppure **Tempi diversi per pagina**. Ogni durata accetta secondi interi da 2 a 600. Premi **Salva** per conservarli sul dispositivo; **Annulla** lascia i tempi precedenti.

Le durate indicano quanto aspettare sulla pagina corrente prima di passare alla successiva. Per esempio, con pagina 1 a 42 secondi e pagina 2 a 36 secondi, il primo cambio avviene dopo 42 secondi e il secondo dopo altri 36. Il conto alla rovescia iniziale di 3 secondi si aggiunge prima dell'attesa. L'ultima pagina resta sullo schermo e ferma il timer.

Durante il timer, tocco, frecce e pedale cambiano pagina e fanno partire subito l'intera durata della nuova pagina. Vale anche tornando indietro; non si ripete il conto alla rovescia. Un comando che non cambia pagina perché sei già al limite lascia l'attesa invariata. Se il timer è fermo, un cambio manuale lo lascia fermo. L'ultima pagina ferma sempre il timer.

**Pausa timer**, ritorno alla Home o app nascosta fermano il timer. Premere di nuovo **Avvia timer** ripete il conto alla rovescia e l'intera durata della pagina corrente. Ferma il timer prima di modificare i tempi.

I tempi appartengono al singolo PDF: restano alla riapertura, offline, dopo rinomina e reimportazione dello stesso file. Sono inclusi nel backup. **Unisci** mantiene quelli dei brani già presenti; **Sostituisci** ripristina quelli del backup. I vecchi backup senza tempi usano il valore iniziale di 30 secondi per pagina per i brani nuovi. Per ripristinare anche i tempi, usa una versione aggiornata di GiraNota.

## Testo MIDI e karaoke

Scegli **Importa musica** e poi **File** per aprire un file .mid, .midi o .kar.

Il lettore mostra le righe contenute nel file. Premi **Avvia brano** per riprodurre la base con il testo sincronizzato, **Pausa brano** per fermarla. Trascina **Posizione nel brano** avanti o indietro. Al rilascio, la riproduzione riparte dal punto scelto. Se il brano era in pausa, resta in pausa. A fine brano puoi riavviare dall'inizio. Nascondere l'app o tornare alla Home ferma l'avanzamento.

Sono supportati MIDI standard tipo 0 e 1 con tempi in battiti, fino a 2 MB. Gli eventi di testo karaoke compatibili diventano righe. Quando il file contiene più tracce vocali, il prototipo sceglie quella con più eventi di testo. I file senza testo mostrano un messaggio dedicato.

Anche MIDI, tonalità e note restano nella biblioteca offline. **Riproduci audio** è attivo inizialmente. Puoi regolare il **Volume** oppure disattivare l'audio per usare il solo testo a tempo. Anche un MIDI senza testo può essere riprodotto.

Al primo avvio viene preparato il banco suoni GeneralUser GS, da circa 31 MB. Aspetta **Pronto offline** prima di provare senza connessione. Su tablet verifica anche il volume del dispositivo e l'uscita audio selezionata.

Durante l'introduzione il numero grande indica i secondi prima dell'ingresso del testo. Testo e conto alla rovescia seguono l'orologio della riproduzione audio.

## Regolare la velocità di MIDI, KAR, MXL e MusicXML

In **BPM iniziali** inserisci un numero intero da metà al doppio del tempo originale. Puoi farlo anche mentre suoni. GiraNota salva automaticamente l'ultimo valore valido per quel brano, anche offline. Alla riapertura ritrovi il valore salvato. Tocca **↺** accanto al tempo originale per ripristinarlo ed eliminare la personalizzazione. Il backup include i BPM personalizzati.

Se passi da 100 a 75 BPM, un tratto successivo scritto a 120 BPM viene eseguito a 90. Tonalità e posizione musicale restano invariate. Durata, indicatore di posizione e conto alla rovescia si adattano alla velocità scelta anche con audio disattivato.

## Spartiti MXL e MusicXML

Importa uno spartito **.mxl**, **.musicxml** o **.xml** in formato MusicXML partwise. GiraNota conserva sul dispositivo gli spartiti in formato MXL, racchiudendo i file XML originali in un archivio. Disegna lo spartito e prepara l'audio senza richiedere un MIDI separato.

Il pianoforte segue automaticamente le indicazioni del pedale di risonanza. Puoi iniziare a metà brano e spostarti avanti o indietro. Il pedale torna nella posizione prevista per le note successive. Con il banco sonoro integrato, i valori di mezzo pedale dal 50% in su mantengono le note, quelli inferiori le rilasciano.

Il selettore sopra lo spartito parte da 4 sistemi. Scegli 5 per una vista più compatta. Il numero effettivo dipende da densità e dimensioni dello schermo. Su pianoforte ogni riga mantiene insieme entrambi i pentagrammi. L'impaginazione si adatta allo schermo; puoi scorrere manualmente. Durante l'esecuzione il cursore indica la battuta corrente e la vista avanza quando necessario. Il numero di battuta resta visibile sopra lo spartito.

**Avvia brano**, **Pausa brano**, **Volume** e **Posizione nel brano** funzionano come per i MIDI. Spostando il cursore durante la riproduzione, il brano riparte dalla nuova battuta al rilascio. Puoi disattivare **Riproduci audio** per seguire lo spartito in silenzio. Riapertura, spartito e suoni funzionano offline dopo **Pronto offline**. Tornare alla Home o nascondere l'app mette in pausa.

La riproduzione interpreta note, pause, accordi, legature di durata, programmi degli strumenti, ritornelli e cambi di tempo. È un riferimento per lo studio: ornamenti, dinamiche e articolazioni possono essere semplificati rispetto all'esecuzione originale. I limiti sono 10 MB per archivio, 8 MB decompressi, 64 voci nell'archivio, 8 parti, 1.000 battute complessive e 20.000 note. Non sono supportati file con immagini, risorse esterne o percussioni senza altezza definita; esportali in PDF per leggerli.

MXL ha categoria propria nella dashboard e può entrare nelle scalette e nei backup. Il backup aggiornato è versione 3: legge anche archivi versione 1 e 2; per ripristinare quelli nuovi serve un'app aggiornata.

## Scalette

Dalla dashboard apri **Scalette**. Qui ogni scheda mostra soltanto titolo e numero di brani. **View** apre la pagina di gestione con contenuto e comandi. Per creare una nuova scaletta, premi **Nuova scaletta**. Assegna un nome e spunta i brani da includere. I brani compaiono dieci per pagina. Usa **Cerca brani** per filtrare per titolo, tonalità o note. Con **Brani da** puoi mostrare solo i brani di un'altra scaletta. Il conteggio indica quanti brani hai selezionato. I brani spuntati si aggiungono in coda nell'ordine di selezione. Togliere la spunta rimuove il brano dalla scaletta. Premi **Salva scaletta** per conservare le modifiche.

**Modifica scaletta** riapre la selezione. **Modifica ordine** mostra la sequenza con le frecce **Sposta su** e **Sposta giù**. Ogni spostamento viene salvato subito. **Torna alla scaletta** chiude la pagina di ordinamento.

**Inizia scaletta** apre il primo brano. Nel lettore trovi **Brano precedente** e **Brano successivo**. Puoi anche aprire una voce direttamente dalla scaletta. Ogni MIDI attende il comando **Avvia brano**. Il passaggio al brano seguente è manuale.

Scalette, PDF, MIDI/KAR e MXL rimangono disponibili offline con i loro dettagli. Se rimuovi un brano dalla biblioteca, viene tolto da tutte le scalette. **Elimina scaletta**, seguito da conferma, elimina la sequenza. I brani restano nella biblioteca.

## Backup

Brani, dettagli e scalette restano solo nel browser del dispositivo. Esporta un backup per non perderli e per spostarli su un altro dispositivo.

La presentazione iniziale non contiene collegamenti a Brani o Backup. Se vuoi ripristinare la biblioteca su un dispositivo nuovo prima di importare musica, apri direttamente `/backup` sullo stesso sito di GiraNota. Dalla dashboard, da Brani o da Scalette premi l’icona **Backup** in alto a destra. La pagina mostra due sezioni separate per ZIP e Google Drive. Per creare un file ZIP premi **Esporta backup**. GiraNota mostra numero di brani e scalette e dimensione stimata. Premi **Scarica backup** per salvare un file ZIP con data nel nome. Puoi annullare durante la preparazione. La sezione indica la data dell'ultimo backup esportato da quel dispositivo. Il file non è cifrato: conservalo in un posto sicuro.

Una biblioteca grande viene divisa in più file, ciascuno con al massimo 5.000 brani o circa 400 MB. Il nome indica la parte, per esempio `giranota-backup-2026-12-25-parte-1-di-3.zip`. La parte 1 contiene tutte le scalette con i loro brani. Il browser scarica i file uno dopo l'altro: se chiede di consentire download multipli, accetta. Conserva insieme tutte le parti.

Per ripristinare premi **Ripristina backup** e scegli il file, oppure seleziona insieme tutte le parti dello stesso backup. GiraNota verifica tutto il file prima di modificare la biblioteca e mostra quanti brani e scalette sono nuovi.

- **Unisci** aggiunge brani e scalette mancanti. I brani già presenti mantengono i dettagli del dispositivo. Nulla viene cancellato.
- **Sostituisci**, seguito da **Conferma sostituzione**, elimina brani e scalette del dispositivo e li ricostruisce dal backup.

Con un backup in più parti GiraNota indica quante ne hai scelte. Se ne manca qualcuna puoi solo unire i brani presenti; per sostituire la biblioteca servono tutte. Parti di backup diversi vengono rifiutate.

Se il file è danneggiato, modificato o creato da una versione più recente, il ripristino viene rifiutato e la biblioteca resta com'era.

La sezione indica anche se il browser garantisce la conservazione dei dati. Su iPad installa GiraNota nella schermata Home: Safari può cancellare i dati dei siti non installati dopo un periodo senza utilizzo.

## Musica da YouTube e Spotify

Apri **Importa musica**, scegli **Link YouTube / Spotify**, incolla il collegamento. GiraNota prova a recuperare il titolo ufficiale, che puoi modificare prima di aggiungere il brano. Se il titolo non è disponibile o sei offline, inseriscilo manualmente. **Aggiungi alla biblioteca** apre il player ufficiale. Il recupero del titolo contatta il servizio del link, senza usare il tuo account. I titoli che scrivi o correggi manualmente vengono mantenuti. Puoi poi assegnare tonalità e note dalla scheda del brano e aggiungerlo alle scalette.

Sono accettati i link dei video YouTube, anche youtu.be, shorts e live. Per Spotify usa i collegamenti open.spotify.com di brani, album, playlist, artisti, episodi e show.

I player richiedono connessione e si avviano dai propri controlli. Per ingrandire un video usa il comando schermo intero del player YouTube. Il pulsante schermo intero di GiraNota resta disponibile per PDF e MIDI/KAR. Alcuni contenuti possono avere restrizioni di incorporamento. Spotify può proporre un'anteprima. **Apri su YouTube** e **Apri su Spotify** aprono il contenuto sul servizio originale.

Offline rimangono titolo, tonalità, note e posizione nelle scalette. Il backup include anche i collegamenti. Il formato di backup aggiornato è versione 3 e continua a leggere gli archivi versione 1 e 2.


## Dashboard e tonalità automatica

**Importa musica** è disponibile soltanto nella dashboard Home. Dal lettore o dalle altre schermate, tocca nome o icona **GiraNota** in alto a sinistra per tornare alla Home e importare.

La ricerca è in alto. Dalla dashboard trova i brani per titolo, tonalità o note e le scalette per nome. I pulsanti **Brani** e **Scalette** aprono schermate dedicate. I piccoli grafici mostrano il numero di PDF, MID, KAR, MXL e altri elementi sul totale. I collegamenti online sono conteggiati in **Altro**. Il formato originale resta riconosciuto quando rinomini un brano.

Tocca un grafico per aprire i brani del formato scelto. Combina PDF, MID, KAR e MXL con la ricerca. **Altro** raccoglie i collegamenti quando presenti. Se disattivi tutti i formati la lista si svuota. Ogni pagina mostra fino a 50 brani. Il badge indica il formato anche dopo una rinomina. La freccia accanto al titolo riporta alla ricerca, alla pagina o alla scaletta precedente. Il logo torna alla dashboard.

Apri **Analisi tonalità** nel lettore MIDI, KAR o MXL per confrontare armatura, dichiarazione iniziale e stima dalle note. La stima tiene conto di durate, registro basso e conclusione del brano. Se incerta, al primo import viene usata la dichiarazione disponibile. Le tonalità già salvate restano invariate. Correggile con **Modifica dettagli**. La correzione non traspone il suono.

Nel lettore MIDI, KAR, MXL o MusicXML apri **Strumenti** e togli la spunta agli strumenti da escludere. Nei MIDI e KAR ogni canale mostra famiglia sonora e numero di programma General MIDI. Negli spartiti MXL e MusicXML compare il nome della parte scritto nello spartito. Parti sullo stesso canale vengono silenziate insieme. Testo, cursore, posizione, BPM e file restano invariati. GiraNota salva subito la scelta per quel brano, anche offline: riaprendolo ritrovi gli stessi strumenti spenti. Rimetti la spunta a tutti per tornare alla situazione iniziale. Il backup include gli strumenti esclusi.

## Google Drive opzionale

Con Drive configurato, apri **Backup → Google Drive → Scegli account Google**. Controlla l’indirizzo dell’account prima di trasferire musica. **Salva una copia su Drive** crea un nuovo archivio privato e consuma spazio su Drive. L’elenco mostra fino a 30 copie recenti. Una biblioteca grande viene salvata in più parti, che l’elenco mostra come una sola copia con il numero di parti; **Ripristina da Drive** le scarica tutte. Una copia rimasta incompleta per un caricamento interrotto non compare. Per liberare spazio scegli una copia che non ti serve più e premi **Elimina backup**, poi **Conferma eliminazione**: la copia viene cancellata da Drive con tutte le sue parti e non si può recuperare.

Sul secondo dispositivo scegli lo stesso account e premi **Sincronizza con Drive**. GiraNota importa gli elementi mancanti dall’ultima copia e aggiunge quelli presenti solo sul dispositivo creando una nuova copia quando serve. Ripeti il comando sugli altri dispositivi dopo le modifiche. Non avviene alcuna sincronizzazione in background. Le eliminazioni non si propagano.

Se lo stesso brano o la stessa scaletta differiscono, la sincronizzazione si ferma. **Ripristina da Drive** permette di scegliere una copia, controllarla e usare **Unisci** per mantenere le versioni locali oppure **Sostituisci** per allineare l’intera biblioteca alla copia scelta. Prima di sostituire, conserva una copia delle modifiche locali. Non occorre gestire manualmente file ZIP.

Dopo Ctrl+R o il ritorno dal lettore, apri **Backup → Google Drive** nella stessa scheda. GiraNota recupera la sessione ancora valida e aggiorna l’elenco delle copie senza richiedere un nuovo accesso. Se la sessione è scaduta, scegli nuovamente l’account. **Scollega Google Drive** richiede la revoca dell’accesso. La biblioteca locale resta sul dispositivo anche quando cambi account. I collegamenti richiedono comunque Internet.
