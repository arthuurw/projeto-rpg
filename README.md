# Projeto RPG

RPG multiplayer 3D low-poly no navegador, com conteúdo original. "Projeto RPG" é um codinome.

## Rodar

Precisa do Node.js 22.21 ou mais novo.

```bash
npm install
npm run dev      # página em http://localhost:5173, servidor em http://127.0.0.1:3000
```

| Comando                                   | Para quê                                                                                     |
| ----------------------------------------- | -------------------------------------------------------------------------------------------- |
| `npm run check`                           | formato, tipos e testes; é o que a integração contínua roda                                  |
| `npm run format`                          | corrige o formato                                                                            |
| `npm run e2e`                             | gera o cliente e testa no navegador; na primeira vez, rode `npx playwright install chromium` |
| `npm run load -- --bots 100 --seconds 60` | põe bots no mundo e confere os alvos de desempenho; `--crowd` junta todos na praça           |
| `npm start`                               | gera o cliente e serve tudo em `http://127.0.0.1:3000`                                       |

O servidor lê `HOST`, `PORT` e `ALLOWED_ORIGINS` (origens extras aceitas em `/ws`, separadas por vírgula).

## Organização

| Pasta               | O que tem                                                |
| ------------------- | -------------------------------------------------------- |
| `packages/protocol` | formato e versão das mensagens entre cliente e servidor  |
| `packages/content`  | mapa e textos, em JSON                                   |
| `packages/rules`    | regras do jogo, sem rede nem relógio                     |
| `apps/server`       | processo do servidor: HTTP, WebSocket e o tick de 600 ms |
| `apps/client`       | página do jogo                                           |
| `tools`             | servidor de teste, bots e teste de carga                 |
| `e2e`               | testes no navegador                                      |
| `.specs`            | plano de cada funcionalidade e decisões técnicas         |

## Jogar

Clique no chão para andar. Gire a câmera com as setas ou arrastando com o botão do meio; aproxime com a roda.
Com `?debug` no endereço, a página mostra quadros por segundo, chamadas de desenho e triângulos.

## Licença

Código sob [AGPL-3.0](LICENSE). A arte é CC0, com as fontes em [CREDITS.md](CREDITS.md).
