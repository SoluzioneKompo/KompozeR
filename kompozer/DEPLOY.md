# Deploy di KompozeR su un server

Lo stack di produzione è [docker-compose.prod.yml](docker-compose.prod.yml):

```
Internet ──► Caddy :80/:443 (HTTPS Let's Encrypt)
               └─► frontend (nginx: SPA + proxy /api, WebSocket)
                      └─► api-gateway ──► 8 servizi Node ──► MongoDB Atlas
                                              └─► Redis (solo rete interna)
```

Sul server girano solo Caddy, Redis, il frontend e i 9 servizi Node (~1 GB di RAM).
I database sono su MongoDB Atlas.

**Release:** si rilascia da `main`. A ogni push su `main` il workflow
[release.yml](../.github/workflows/release.yml) pubblica le immagini `:latest` su GHCR, e il
server usa sempre i file (`docker-compose.prod.yml`, `Caddyfile`) di `main`.

La guida usa la configurazione a costo zero: una VM **e2-micro** del free tier di Google Cloud
con MongoDB Atlas **M0**. Va bene per un uso leggero, con pochi utenti.

---

## 1. Google Cloud: account e avviso di budget

1. Attiva Google Cloud (prova gratuita con 300 $ di credito per 90 giorni).
2. **Billing → Budgets & alerts → Create budget**: imposta un budget di 1 € con avvisi
   via email. Serve ad accorgersi subito di eventuali costi imprevisti (es. l'IP esterno).
3. Alla fine della prova passa l'account a pagamento, altrimenti viene chiuso e la VM
   cancellata. La e2-micro del free tier continua comunque a non costare niente.

## 2. VM e2-micro

**Compute Engine → VM instances → Create instance**:

| Campo | Valore |
| --- | --- |
| Regione | `us-central1` (Iowa). La e2-micro gratuita esiste solo in alcune regioni USA |
| Tipo di macchina | **e2-micro** (2 vCPU condivise, 1 GB) |
| Modello di provisioning | **Standard**, non Spot (la Spot non è nel free tier e può essere spenta in qualsiasi momento) |
| Disco di avvio | Debian 12, **Standard persistent disk**, 30 GB (il "Balanced" si paga) |
| Firewall | spunta **Allow HTTP traffic** e **Allow HTTPS traffic** |

### IP esterno statico

Senza IP statico l'indirizzo può cambiare a ogni riavvio, e smettono di funzionare dominio e
allowlist di Atlas.

1. VM instances → clic sulla VM → **Edit** (Modifica).
2. Sezione **Network interfaces** → apri l'interfaccia.
3. **Indirizzo IPv4 esterno** (non quello interno) → **Prenota indirizzo IP esterno statico**
   → nome `kompozer-ip` → **Prenota**.
4. **Salva** in fondo alla pagina.
5. Annota l'IP esterno che compare nella lista delle VM. Potrebbe essere diverso da quello
   temporaneo di prima.

> Un IP statico riservato ma non collegato a una VM accesa si paga. Se cancelli la VM,
> rilascia anche l'IP (VPC network → IP addresses).

### Docker e swap

Collegati con il pulsante **SSH** nella console, poi:

```bash
# Docker
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
exit   # e ricollegati, così il gruppo docker è attivo

# 2 GB di swap: obbligatori su una VM da 1 GB
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h   # deve mostrare la riga Swap da 2.0Gi
```

## 3. MongoDB Atlas

1. Crea un cluster **M0 (Free)** in una regione **USA vicina alla VM** (es. GCP Iowa, oppure
   AWS us-east-1). Conta più della latenza verso gli utenti: ogni richiesta fa diverse query,
   e con VM e database su continenti diversi ognuna aggiungerebbe circa 100 ms.
2. **Database Access** → crea un utente con ruolo *Read and write to any database*. Usa
   **Autogenerate Secure Password**: è lunga e alfanumerica, quindi non va codificata
   nell'URI.
3. **Network Access → Add IP Address** → l'IP statico della VM (Atlas aggiunge `/32`).
   Attendi lo stato "Active".
4. **Database → Connect → Drivers** (JavaScript / Node.js Driver): copia l'host del cluster
   dalla connection string, es. `cluster0.xxxxx.mongodb.net`.

### Test della connessione dalla VM

```bash
docker run --rm mongo:7 mongosh 'mongodb+srv://UTENTE:PASSWORD@cluster0.xxxxx.mongodb.net/' --eval 'db.runCommand({ping:1})'
docker rmi mongo:7   # libera spazio
```

- `{ ok: 1 }` (o il prompt `Atlas ... [primary]`): connessione riuscita.
- Timeout: l'IP in Network Access è sbagliato o non ancora attivo.
- `bad auth`: utente o password errati.

## 4. Dominio

Caddy richiede un nome a dominio che punti all'IP della VM:

- **Gratis, senza configurazione:** `<IP-con-trattini>.sslip.io`, es. per `34.56.78.90`
  usa `34-56-78-90.sslip.io`.
- **Dominio proprio:** crea un record `A` verso l'IP della VM.

## 5. Immagini GHCR

Le immagini vengono pubblicate a ogni push su `main`, oppure a mano da
*Actions → Build & push images → Run workflow* (scegliendo il branch `main`).

Se i pacchetti sono **privati**, fai il login sulla VM con un Personal Access Token (classic)
con il solo permesso `read:packages`:

```bash
echo <TOKEN> | docker login ghcr.io -u <utente-github> --password-stdin
```

In alternativa, rendi pubblici i pacchetti da GitHub → organizzazione → *Packages* →
pacchetto → *Package settings* → *Change visibility*.

## 6. Primo avvio

```bash
# File di deploy da main
git clone -b main --depth 1 https://github.com/SoluzioneKompo/KompozeR.git
cd KompozeR/kompozer
cp .env.prod.example .env

# Segreto JWT: copia l'output
openssl rand -hex 32

nano .env   # salva con Ctrl+O e Invio, esci con Ctrl+X
```

Nel `.env` (vedi [.env.prod.example](.env.prod.example)) compila:

- `DOMAIN`: il dominio del punto 4, es. `34-56-78-90.sslip.io`.
- `JWT_SECRET`: il valore generato con `openssl`.
- le 8 righe `*_MONGO_URI`: sostituisci `<user>`, `<password>` e `<cluster-host>`. Il nome del
  database dopo `.mongodb.net/` (authdb, caddb, …) resta diverso per ogni riga.

Non serve creare i database su Atlas: vengono creati alla prima scrittura.

```bash
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml ps
```

Su una e2-micro il primo avvio richiede qualche minuto. Poi apri `https://<DOMAIN>`.

## 7. Aggiornare a una nuova release

Dopo un merge su `main`, quando il workflow *Build & push images* è terminato:

```bash
cd ~/KompozeR/kompozer
git pull                                          # compose/Caddyfile aggiornati
docker compose -f docker-compose.prod.yml pull    # nuove immagini :latest
docker compose -f docker-compose.prod.yml up -d
docker image prune -f                             # rimuove le immagini vecchie
```

Il `.env` non è versionato, quindi `git pull` non lo tocca. Se una release aggiunge nuove
variabili, confrontalo con `.env.prod.example`.

## Operazioni comuni

```bash
# Log (tutti o di un servizio)
docker compose -f docker-compose.prod.yml logs -f --tail=100
docker compose -f docker-compose.prod.yml logs -f cad-service

# Consumo di memoria
docker stats --no-stream

# Fermare tutto
docker compose -f docker-compose.prod.yml down
```

## Problemi frequenti

- **Certificato non emesso:** le porte 80 e 443 devono essere aperte (firewall della VM) e
  `DOMAIN` deve risolvere all'IP della VM. Controlla `logs caddy`.
- **Servizi che si riavviano con errori Mongo:** l'IP della VM non è nella Network Access di
  Atlas, oppure user/password negli URI sono sbagliati. Se la password contiene caratteri
  speciali (`@`, `:`, `/`, …) va codificata come URL.
- **`denied` durante il `pull`:** pacchetti GHCR privati e manca il `docker login`.
- **`git clone` chiede le credenziali:** il repo è privato. Usa come password un Personal
  Access Token con accesso in lettura al repo.
- **VM lenta o servizi uccisi (`OOMKilled` in `docker inspect`):** controlla che lo swap sia
  attivo (`free -h`).
