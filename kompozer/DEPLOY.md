 

# Deploy di KompozeR su un server

Lo stack di produzione è [docker-compose.prod.yml](docker-compose.prod.yml):

```
Internet ──► Caddy :80/:443 (HTTPS Let's Encrypt)
               └─► frontend (nginx: SPA + proxy /api, WebSocket)
                      └─► api-gateway ──► 8 servizi Node ──► MongoDB Atlas
                                              └─► Redis (solo rete interna)
```

Sul server girano solo Caddy, Redis, il frontend e i 9 servizi Node (~1 GB di RAM).
I database sono su MongoDB Atlas. Le immagini vengono da GHCR, pubblicate dal workflow
[release.yml](../.github/workflows/release.yml) a ogni push su `main`.

File necessari sul server: `docker-compose.prod.yml`, `Caddyfile`, `.env`.

---

## 1. MongoDB Atlas

1. Crea un cluster **M0 (Free)** in una regione europea (es. AWS Frankfurt `eu-central-1`).
2. **Database Access** → crea un utente con password (ruolo *Read and write to any database*).
3. **Network Access** → aggiungi l'IP pubblico del server (lo ottieni al punto 2).
   Per una prova veloce puoi usare temporaneamente `0.0.0.0/0`, poi restringilo.
4. **Connect → Drivers** → copia l'host del cluster (`cluster0.xxxxx.mongodb.net`).

Non serve creare i database: vengono creati alla prima scrittura (authdb, caddb, cartdb, …).

## 2. Server (Google Cloud, esempio)

Qualsiasi VM Linux con Docker va bene (OVH, Hetzner, …). Con Google Cloud:

1. Attiva la prova gratuita (credito di 300 $ per 90 giorni).
2. **Compute Engine → VM instances → Create**:

   - Regione `europe-west8` (Milano), tipo **e2-small** (2 GB) o e2-medium.
   - Disco di avvio: Debian 12, 20 GB.
   - Firewall: spunta **Allow HTTP** e **Allow HTTPS**.
3. **VPC network → IP addresses**: promuovi l'IP esterno della VM a **statico**, così
   dominio e allowlist di Atlas non cambiano a ogni riavvio.
4. Collegati in SSH (pulsante *SSH* nella console) e installa Docker:

   ```bash
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER   # poi esci e rientra
   ```
5. Solo per VM da 1 GB (es. e2-micro): aggiungi 2 GB di swap.

   ```bash
   sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
   sudo mkswap /swapfile && sudo swapon /swapfile
   echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   ```

## 3. Dominio

Caddy richiede un nome a dominio che punti all'IP del server:

- **Gratis, senza configurazione:** `<IP-con-trattini>.sslip.io`, es. per `34.56.78.90`
  usa `34-56-78-90.sslip.io`.
- **Dominio proprio:** crea un record `A` verso l'IP del server.

## 4. Immagini GHCR

Le immagini vengono pubblicate a ogni push su `main` (o lanciando il workflow a mano da
*Actions → Build & push images → Run workflow*).

Se i pacchetti sono **privati**, fai il login sul server con un Personal Access Token
(classic) con il solo permesso `read:packages`:

```bash
echo <TOKEN> | docker login ghcr.io -u <utente-github> --password-stdin
```

In alternativa, rendi pubblici i pacchetti da GitHub → organizzazione → *Packages* →
pacchetto → *Package settings* → *Change visibility*.

## 5. Avvio

```bash
mkdir -p ~/kompozer && cd ~/kompozer
# copia qui docker-compose.prod.yml e Caddyfile (es. con `git clone` del repo,
# oppure con il pulsante "Upload file" della finestra SSH di Google Cloud)
cp .env.prod.example .env      # oppure crea .env da zero
nano .env                      # DOMAIN, JWT_SECRET, URI di Atlas
```

Valori da compilare nel `.env` (vedi [.env.prod.example](.env.prod.example)):

- `DOMAIN`: il dominio del punto 3.
- `JWT_SECRET`: genera un valore con `openssl rand -hex 32`.
- `*_MONGO_URI`: sostituisci `<user>`, `<password>` e `<cluster-host>`.

Poi:

```bash
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml ps
```

Apri `https://<DOMAIN>`. Il primo avvio può richiedere qualche secondo, il tempo che
Caddy ottenga il certificato.

## Operazioni comuni

```bash
# Log (tutti o di un servizio)
docker compose -f docker-compose.prod.yml logs -f --tail=100
docker compose -f docker-compose.prod.yml logs -f cad-service

# Aggiornare all'ultima versione pubblicata su main
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
docker image prune -f

# Consumo di memoria
docker stats --no-stream

# Fermare tutto
docker compose -f docker-compose.prod.yml down
```

## Problemi frequenti

- **Certificato non emesso:** le porte 80 e 443 devono essere aperte nel firewall e
  `DOMAIN` deve risolvere all'IP del server. Controlla `logs caddy`.
- **Servizi che si riavviano con errori Mongo:** l'IP del server non è nella Network Access
  di Atlas, oppure user/password negli URI sono sbagliati. Se la password contiene caratteri
  speciali (`@`, `:`, `/`, …) va codificata come URL.
- **`denied` durante il `pull`:** pacchetti GHCR privati e manca il `docker login`.
