# Projeto RPG

RPG multiplayer 3D low-poly no navegador, com conteúdo original. "Projeto RPG" é um codinome.

## Rodar

Precisa do Node.js 22.21 ou mais novo e de um PostgreSQL 16. Com Docker:

```bash
docker run -d --name rpg-db -p 127.0.0.1:5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16
npm install
npm run dev      # página em http://localhost:5173
```

Sem credenciais, `npm run dev` sobe um provedor de login falso: o botão entra direto.
Os testes e a carga criam e apagam bancos próprios no servidor de `TEST_DATABASE_URL`
(padrão `postgres://postgres:postgres@127.0.0.1:5432/postgres`); nunca o aponte para um banco com dados reais.

| Comando                                   | Para quê                                                                                     |
| ----------------------------------------- | -------------------------------------------------------------------------------------------- |
| `npm run check`                           | formato, tipos e testes; é o que a integração contínua roda                                  |
| `npm run format`                          | corrige o formato                                                                            |
| `npm run e2e`                             | gera o cliente e testa no navegador; na primeira vez, rode `npx playwright install chromium` |
| `npm run load -- --bots 100 --seconds 60` | põe bots no mundo e confere os alvos de desempenho; `--crowd` junta todos na praça           |
| `npm start`                               | gera o cliente e serve tudo em `http://127.0.0.1:3000`                                       |

### Configuração do servidor

| Variável                                                  | Para quê                                                                       |
| --------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `DATABASE_URL`                                            | PostgreSQL do jogo; obrigatória. O esquema é aplicado na subida                |
| `PUBLIC_URL`                                              | endereço que as pessoas digitam; HTTPS, ou a própria máquina (padrão)          |
| `HOST`, `PORT`                                            | onde o servidor escuta (`127.0.0.1:3000`)                                      |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`              | aplicativo do Discord                                                          |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`                | GitHub App, sem nenhuma permissão                                              |
| `INVITES`                                                 | quem pode criar conta: `github:<id>,discord:<id>`, ou `*`. Vazio: ninguém novo |
| `ALLOWED_ORIGINS`                                         | origens extras aceitas em `/ws` e nos `POST`, separadas por vírgula            |
| `OPS_PORT`                                                | porta do painel, só nesta máquina; sem ela, não há painel                      |
| `ALERT_WEBHOOK_URL`                                       | webhook do Discord para os avisos; sem ele, ficam nos registros                |
| `BACKUP_DIR`                                              | onde ficam as cópias do banco; com ela, o servidor avisa se a última for velha |
| `GAME_TIME_ZONE`                                          | onde o dia começa e termina, para os números (`America/Sao_Paulo`)             |
| `MAX_CONNECTIONS_PER_ADDRESS`, `AUTH_REQUESTS_PER_MINUTE` | limites por endereço (8 e 30)                                                  |

No Discord e no GitHub, o endereço de retorno é `<PUBLIC_URL>/auth/discord/callback` e
`<PUBLIC_URL>/auth/github/callback`. Com `PUBLIC_URL` em HTTPS, o servidor espera um proxy na frente
e usa o último endereço de `X-Forwarded-For`.

Excluir uma conta a pedido: `npm run operator -- delete-account "Nome"` (ou `--account github:<id>`),
com `DATABASE_URL` definida.

Conferir se tudo que existe tem origem registrada: `npm run operator -- audit`. Pode rodar com o jogo no
ar; sai com 1 e lista as diferenças se houver alguma.

## Organização

| Pasta               | O que tem                                                |
| ------------------- | -------------------------------------------------------- |
| `packages/protocol` | formato e versão das mensagens entre cliente e servidor  |
| `packages/content`  | mapa, itens, lojas, recursos, receitas e textos, em JSON |
| `packages/rules`    | regras do jogo, sem rede nem relógio                     |
| `apps/server`       | processo do servidor: HTTP, WebSocket e o tick de 600 ms |
| `apps/client`       | página do jogo                                           |
| `tools`             | servidor de teste, provedor falso, bots e carga          |
| `e2e`               | testes no navegador                                      |
| `.specs`            | plano de cada funcionalidade e decisões técnicas         |

## Jogar

Clique no chão para andar, em algo caído para pegar e em um balcão para abrir o banco ou a loja. Um clique em um
veio, cardume ou punhado de algas começa a coletar, e segue sozinho até você andar ou a mochila encher; na bigorna e
no forno, escolha o que fazer. A aba Habilidades mostra os níveis.
Clique em um monstro para lutar e em comida para recuperar vida; os botões Ataque, Força e Defesa escolhem o que a
luta treina. **Enter** fala com quem está por perto; o botão direito sobre alguém, ou um clique no nome dele na conversa, abre a troca
de itens e a denúncia. Quem cai acorda na cidade com 3 itens e tem 15 minutos para buscar o resto no próprio túmulo. Na mochila,
o clique faz o óbvio (vestir, depositar, vender) e o botão direito mostra o resto, como largar; arraste para
trocar de lugar. Gire a câmera com as setas ou arrastando com o botão do meio; aproxime com a roda.
Com `?debug` no endereço, a página mostra quadros por segundo, chamadas de desenho e triângulos.

Para começar, fale com Quitéria, na praça: a missão dela, "A Última Candeia", passa por coletar, forjar, cozinhar e lutar,
e a aba Diário mostra o próximo passo.

## Operar

Não há rota pública: quem opera usa comandos no servidor, com `DATABASE_URL` definido, e um painel que só escuta na
própria máquina (`OPS_PORT`). As ordens valem em até 15 s, sem reiniciar. Publicar, voltar atrás, copiar e restaurar:
[`docs/operacao.md`](docs/operacao.md).

```sh
npm run operator -- close entrance                 # e open; também trades
npm run operator -- audit                          # o que cada um tem confere com o livro-razão?
npm run operator -- feedback --days 30             # opiniões dos jogadores, sem nome nem conta, em Markdown
npm run operator -- reports --days 7               # denúncias, com o que o denunciado disse em volta
npm run operator -- mute "Nome" --hours 24         # sem --hours, não tem fim
npm run operator -- ban "Nome"
npm run operator -- unmute "Nome"                  # e unban
npm run operator -- delete-account "Nome"
```

## Licença

Código sob [AGPL-3.0](LICENSE). A arte é CC0, com as fontes em [CREDITS.md](CREDITS.md).
As skills em `.claude/skills` são do [Tech Leads Club](https://github.com/tech-leads-club/agent-skills), sob
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Achou uma falha de segurança? Veja [SECURITY.md](SECURITY.md).
