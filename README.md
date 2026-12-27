# Projeto RPG

RPG multiplayer 3D low-poly no navegador, com conteúdo original. "Projeto RPG" é um codinome.

## Rodar

Precisa do Node.js 22.21 ou mais novo.

```bash
npm install
npm run dev      # página em http://localhost:5173, servidor em http://127.0.0.1:3000
```

| Comando          | Para quê                                                                                     |
| ---------------- | -------------------------------------------------------------------------------------------- |
| `npm run check`  | formato, tipos e testes; é o que a integração contínua roda                                  |
| `npm run format` | corrige o formato                                                                            |
| `npm run e2e`    | gera o cliente e testa no navegador; na primeira vez, rode `npx playwright install chromium` |
| `npm start`      | gera o cliente e serve tudo em `http://127.0.0.1:3000`                                       |

O servidor lê `HOST`, `PORT` e `ALLOWED_ORIGINS` (origens extras aceitas em `/ws`, separadas por vírgula).

## Organização

| Pasta               | O que tem                                                |
| ------------------- | -------------------------------------------------------- |
| `packages/protocol` | formato e versão das mensagens entre cliente e servidor  |
| `apps/server`       | processo do servidor: HTTP, WebSocket e o tick de 600 ms |
| `apps/client`       | página do jogo                                           |
| `e2e`               | testes no navegador                                      |
| `.specs`            | plano de cada funcionalidade e decisões técnicas         |

## Licença

Código sob [AGPL-3.0](LICENSE).
