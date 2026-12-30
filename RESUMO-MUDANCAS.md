# Resumo das Mudanças — Minhas Finanças (v2.0)

Resumo simples de tudo o que foi implementado desde a versão `1.0` original (somente manual/offline):

---

## 1. Integração Open Finance (Pluggy Passport — API v2)
- **Cliente Pluggy API v2 (`pluggy.js`):** autenticação automática (`POST /auth` com cache de token), consulta de conexões (`/items`), contas e cartões (`/accounts`) e paginação por cursor em `/v2/transactions`.
- **Motor compartilhado de sincronização e reconciliação (`sync-engine.js`):**
  - **Categorização automática** mapeando categorias da Pluggy e palavras-chave em português para as categorias do app.
  - **Atualização automática de cartões e limites** vinculados via `pluggyAccountId`.
  - **Trava pelo mês oficial da fatura (`billId`):** impede que parcelas e juros lançados no dia do fechamento vazem para o mês seguinte.
  - **Deduplicação em 3 camadas:** por `externalId`, por *fingerprint* de parcelas futuras `PENDING` (mesmo que o UUID mude ao virar `POSTED`) e por detecção de duplicata contra lançamentos manuais (mesmo valor, conta/cartão e janela de ±2 dias).
  - **Tratamento financeiro real:** ignora transferências internas pareadas entre contas próprias, separa pagamentos de fatura de estornos, dá baixa em contas fixas e cria conta a pagar automática para saldo negativo de conta (cheque especial / limite extra) sem distorcer o saldo positivo disponível.
  - **Calibração de saldo e reset limpo:** ajuste automático do saldo inicial com base nos saldos reais positivos dos bancos e opção de recomeçar limpo a partir de uma data de corte preservando cartões, contas fixas, orçamentos e metas.

## 2. Arquitetura Dupla: Servidor Próprio + Modo Sem Servidor (Direto no Aparelho)
- **Adapter Pattern sem duplicação de código:** o mesmo motor (`pluggy.js` + `sync-engine.js`) roda tanto no backend quanto no cliente:
  - **Modo Servidor Próprio (`server/` + `Dockerfile` + `docker-compose.yml`):** Node.js 22 puro + SQLite nativo (`node:sqlite`, zero `node_modules`, ~14 MB RAM), API REST, agendador automático em segundo plano e mesclagem offline-first (`POST /api/sync/merge`) que evita duplicidades quando o servidor fica fora do ar.
  - **Modo Open Finance Direto no Aparelho (`local-store.js`):** executa todo o motor Open Finance 100% localmente no celular/navegador usando `localStorage`, com auto-sync diário (24h) e sem precisar de servidor, Docker ou Tailscale.
  - **Modo Manual / Offline:** continua funcionando 100% local e offline sem nenhuma configuração extra.

## 3. Reformulação Completa da Interface (UI/UX) e Novo Ícone
- **Novo ícone do app:** carteira verde em destaque gerada em `512×512` (`icon-512.png`), `192×192` (`icon-192.png`) e ícone nativo do Android (`android/res/drawable/icon.png`).
- **Sistema visual Claro e Escuro (`style.css` + `index.html` + `app.js`):**
  - Alternador de tema claro/escuro direto no topo + saudação personalizável em **⚙ → Seu nome**.
  - Barra inferior moderna com o botão **`+` centralizado** e ícones vetoriais SVG em todas as abas.
  - **Início:** card de saldo em destaque, badge de status do Open Finance, grid 2×2 (*Receitas*, *Despesas*, *Contas a pagar*, *Sobra prevista*), alertas de revisão do Open Finance e barras de gastos por categoria com percentual.
  - **Extrato:** busca ao vivo (*descrição, categoria ou cartão*), filtros em pílula (*Todos*, *Entradas*, *Saídas*, *Cartão*, *Conta / Pix*, *Período*), cabeçalhos *Hoje/Ontem* e ícones SVG por categoria.
  - **Cartões:** cartões visuais com gradiente na cor do banco, chip EMV e NFC, resumo dividido (*Fatura atual* vs. *Limite disponível*), previsão da próxima fatura e prévia das últimas compras.
  - Destaque em verde para entradas/receitas e em vermelho para despesas, saídas, contas a pagar e faturas em aberto.

## 4. Android APK, Infraestrutura e Testes
- **Casca Android atualizada (`android/`):** suporte opcional à rede (`INTERNET`, `usesCleartextTraffic` e `MIXED_CONTENT_ALWAYS_ALLOW`) mantendo funcionamento offline, backup em pasta e notificações; `android/build.sh` aceita `DEFAULT_SERVER_URL` opcional para builds pessoais sem hardcodear IPs no repositório público.
- **Testes automatizados (`server/sync.test.js`):** 9/9 testes passando com `node:test`, cobrindo categorização, `billId`, deduplicação, recuperação offline, transferências internas, calibração de saldo e ambos os adaptadores (SQLite e `localStorage`).
- **Documentação e mídia (`README.md` + `docs/`):** README atualizado com os 3 modos de uso, arquitetura, prints novos (claro/escuro) e vídeo demonstrativo (`docs/demo.mp4`) gerados com dados fictícios.
