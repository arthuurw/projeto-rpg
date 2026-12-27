# Operação

Como pôr o jogo no ar, mantê-lo e voltar atrás. Nada aqui foi executado em produção: a hospedagem, o domínio e
os aplicativos de login são contratados e criados pelo dono. Os comandos foram ensaiados em uma máquina de
desenvolvimento, sem `systemd` nem Caddy.

## 1. O que contratar e criar

| O quê                                               | Para quê                         | Cuidado                                                                       |
| --------------------------------------------------- | -------------------------------- | ----------------------------------------------------------------------------- |
| Máquina Linux com `systemd`, 2 CPUs e 4 GB          | jogo e banco                     | Node 22.21 ou mais novo, Caddy, e PostgreSQL 16 com o cliente da mesma versão |
| Domínio apontando para ela                          | `PUBLIC_URL`                     | abra só as portas 80, 443 e a do SSH                                          |
| Aplicativo no Discord, com o escopo `identify`      | login                            | retorno: `<PUBLIC_URL>/auth/discord/callback`                                 |
| GitHub App sem permissões                           | login                            | retorno: `<PUBLIC_URL>/auth/github/callback`                                  |
| Webhook em um canal **privado** do Discord          | avisos                           | o endereço é um segredo                                                       |
| Armazenamento fora da máquina, aceito pelo `rclone` | cópias do banco                  | sem ele, o aviso "nenhum backup feito" não para                               |
| Verificador externo de disponibilidade              | avisar se a máquina inteira cair | aponte para `<PUBLIC_URL>/health`; o esperado é `200`                         |

## 2. Preparar a máquina, uma vez

```bash
sudo apt install age rclone
sudo useradd --system --home /opt/rpg rpg
sudo mkdir -p /opt/rpg/releases /etc/rpg /var/backups/rpg
sudo chmod 711 /var/backups/rpg
sudo -u postgres createuser --pwprompt rpg
sudo -u postgres createdb --owner rpg rpg
sudo -u postgres createdb --owner rpg rpg_rehearsal
```

**Chave das cópias.** Gere-a no seu computador, e não na máquina do jogo: `age-keygen -o chave.txt`. Guarde
`chave.txt` em dois lugares seus, como um gerenciador de senhas e um pendrive. Na máquina vai só a linha
`public key`, em `BACKUP_RECIPIENT`. **Sem essa chave, nenhuma cópia enviada abre, e não há como recuperá-la.**

**Envio das cópias.** Configure o armazenamento com `sudo rclone config`, como root, que é quem envia. O nome que você
der ao destino entra em `BACKUP_UPLOAD` e `BACKUP_PRUNE`. Confira com `sudo rclone lsd <destino>:`.

**Configuração.** Copie `ops/rpg.env.example` para `/etc/rpg/rpg.env`, preencha e proteja com
`sudo chmod 600 /etc/rpg/rpg.env`. Troque os segredos a cada 90 dias, ou na hora em que suspeitar de algum.

**Registros.** Em `/etc/systemd/journald.conf`, defina `MaxRetentionSec=30day`.

**Serviços.** Copie os arquivos de `ops/systemd/` para `/etc/systemd/system/` e `ops/Caddyfile`, com o seu domínio,
para `/etc/caddy/Caddyfile`. Depois:

```bash
sudo systemctl daemon-reload
sudo systemctl enable rpg rpg-backup.timer
sudo systemctl reload caddy
```

## 3. Publicar

No computador onde está o repositório, com tudo gravado no git e um PostgreSQL de teste em `TEST_DATABASE_URL`:

```bash
node ops/package.ts                          # gera releases/rpg-<versão>.tar.gz
node ops/stage.ts releases/rpg-<versão>.tar.gz   # 15 min com bots; deixa um .passed ao lado
scp releases/rpg-<versão>.tar.gz* maquina:
```

Na máquina, da segunda vez em diante:

```bash
sudo node --env-file=/etc/rpg/rpg.env /opt/rpg/current/ops/deploy.ts ~/rpg-<versão>.tar.gz
```

Na **primeira vez** ainda não há `/opt/rpg/current`. Abra o pacote em uma pasta qualquer e use o comando de lá:

```bash
mkdir ~/primeira && tar -xzf ~/rpg-<versão>.tar.gz -C ~/primeira --strip-components=1
sudo node --env-file=/etc/rpg/rpg.env ~/primeira/ops/deploy.ts ~/rpg-<versão>.tar.gz
sudo systemctl start rpg-backup.timer rpg-backup.service
```

O comando avisa os jogadores 5 minutos antes (`--notice`), para o jogo, copia o banco, troca a versão e confere
`/health`. Se algo falhar, a versão anterior volta sozinha. O banco só volta junto se a versão nova parou no meio
de uma migração; se ela chegou a entrar no ar, o que as pessoas fizeram fica. A versão nova tem 60 s para responder,
migrações incluídas.

Ctrl+C durante a contagem desiste da publicação e tira o aviso da tela. Depois que o jogo para, ela vai até o fim.

| Situação                                           | Comando, com `sudo node --env-file=/etc/rpg/rpg.env /opt/rpg/current/` na frente |
| -------------------------------------------------- | -------------------------------------------------------------------------------- |
| voltar à versão anterior                           | `ops/deploy.ts --rollback`                                                       |
| publicação interrompida, como por queda da máquina | `ops/deploy.ts --recover`                                                        |

## 4. Cópias do banco

Saem a cada 6 horas e antes de cada publicação, cifradas, e valem por 14 dias. **Ensaie antes de abrir o alfa e
uma vez por mês:**

```bash
sudo node --env-file=/etc/rpg/rpg.env /opt/rpg/current/ops/rehearse.ts
```

Ensaie também, **no seu computador**, uma cópia baixada do armazenamento, que é o caso de perder a máquina:

```bash
REHEARSAL_DATABASE_URL=postgres://.../banco_vazio node ops/rehearse.ts copia.dump.age --identity chave.txt
```

**Restaurar** apaga tudo que aconteceu depois da cópia. É o último recurso, e só com comunicação aos jogadores:

```bash
sudo systemctl stop rpg
sudo node --env-file=/etc/rpg/rpg.env /opt/rpg/current/ops/restore.ts /var/backups/rpg/<cópia>.dump --replace rpg
sudo systemctl start rpg
```

Antes de apagar, o comando guarda uma cópia do que havia. Exclusões de conta e punições dadas depois da cópia são
refeitas, todos entram de novo com login, e a entrada fica fechada até você abri-la. Quem foi banido depois da
cópia continua banido, mesmo que a conta tenha nascido depois dela. Em banco vazio, como em uma máquina nova, não há de onde refazê-las: repita-as à mão.

## 5. Acompanhar

O painel só existe na própria máquina. Abra um túnel e visite `http://localhost:3001`:

```bash
ssh -L 3001:localhost:3001 maquina
```

| Aviso             | O que fazer                                                                                                                        |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `ledger`          | feche a entrada e as trocas, rode `operator audit` e investigue antes de qualquer reversão; o servidor confere de novo a cada hora |
| `writes`, `queue` | veja o banco: `systemctl status postgresql` e o disco                                                                              |
| `tick`, `missed`  | veja o que mais usa a máquina; se começou com uma versão nova, volte à anterior                                                    |
| `players`         | confira `/health` e a rede; pode ser queda do provedor                                                                             |
| `backup`          | `journalctl -u rpg-backup`                                                                                                         |
| `memory`, `disk`  | veja o que cresceu, antes que o banco pare                                                                                         |
| `queda`           | o `systemd` já reiniciou; o motivo está em `journalctl -u rpg`                                                                     |

**Opiniões.** Quem está jogando responde pelo botão "Dar opinião". Quem parou responde em `<PUBLIC_URL>/opiniao`, só com o
login: mande esse endereço a todos os convidados no fim da 2ª semana.

Comandos do operador, com `cd /opt/rpg/current && sudo node --env-file=/etc/rpg/rpg.env apps/server/src/operator.ts`
na frente:

| Comando                                             | Efeito em até 15 s                                                                                |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `close entrance`, `open entrance`                   | ninguém entra; quem está no mundo continua e pode reconectar, e o prazo dos túmulos para          |
| `close trades`, `open trades`                       | trocas entre jogadores                                                                            |
| `announce --minutes 10`, `cancel-announce`          | contagem na tela de todos; não para o jogo                                                        |
| `feedback --days 30`                                | relatório das opiniões, em Markdown. Leia antes de publicar: o texto pode revelar quem o escreveu |
| `audit`, `reports`, `mute`, `ban`, `delete-account` | ver o `README.md`                                                                                 |
