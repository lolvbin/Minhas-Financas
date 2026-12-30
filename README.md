# Minhas Finanças

<p align="center">
  <img src="icon-192.png" width="96" alt="Ícone Minhas Finanças">
</p>

App pessoal de controle financeiro (**PWA + APK Android**) com arquitetura **offline-first**, **zero dependências externas de runtime** e suporte opcional a **Open Finance (Pluggy Passport)** — funcionando tanto **100% no celular (sem servidor)** quanto sincronizado entre celular e PC via **servidor próprio (Docker + SQLite)**.

<p align="center">
  <img src="docs/inicio-dark.png" width="18%" alt="Início (Modo Escuro)">
  <img src="docs/inicio-light.png" width="18%" alt="Início (Modo Claro)">
  <img src="docs/extrato-dark.png" width="18%" alt="Extrato com Busca">
  <img src="docs/cartoes-dark.png" width="18%" alt="Cartões Visuais">
  <img src="docs/contas-dark.png" width="18%" alt="Contas e Metas">
</p>

> Todas as capturas e o vídeo de demonstração (`docs/demo.mp4`) usam exclusivamente os dados fictícios de [`demo.js`](demo.js).

---

## 3 Modos de Uso

Você escolhe o nível de automação direto em **⚙ → Ajustes**:

| Modo | Infraestrutura | O que faz |
| --- | --- | --- |
| **1. Somente manual (100% offline)** | Nenhuma | Tudo salvo localmente no aparelho (`localStorage` + backup automático JSON no Android). |
| **2. Open Finance direto no aparelho *(sem servidor)*** | Apenas conta gratuita no [Pluggy Passport](https://passport.pluggy.ai) | O próprio app consulta `api.pluggy.ai` em modo somente leitura usando suas chaves locais (salvas apenas no seu aparelho), com auto-sync diário a cada 24h. |
| **3. Servidor próprio (Homelab / Docker)** | Docker + SQLite (ex.: via Tailscale) | Sincronização automática em segundo plano, espelhamento entre **PC e celular** e mesclagem offline sem duplicar lançamentos manuais. |

---

## Funcionalidades

- **Início:** saldo disponível em conta, grid 2×2 (*Receitas*, *Despesas*, *Contas a pagar*, *Sobra prevista*), gastos por categoria com percentual e alertas de faturas/contas.
- **Extrato:** busca ao vivo por descrição/categoria/cartão, filtros em pílula (*Todos*, *Entradas*, *Saídas*, *Cartão*, *Conta / Pix*, *Período*), ícones SVG por categoria e saldo diário.
- **Cartões de crédito:** cartões visuais com cor personalizável, fatura atual + previsão da próxima fatura, limite utilizado/disponível, parcelas, estornos, pagamento parcial/total e prévia das últimas compras.
- **Contas a pagar & Limite extra:** contas recorrentes (manual, débito automático ou cartão) e suporte automático a saldo negativo de cheque especial/limite extra em conta como conta a pagar (sem distorcer o saldo disponível em conta).
- **Orçamentos, metas e relatórios:** limites mensais por categoria, metas de economia e relatório mensal exportável em **PDF** e **CSV**.
- **Tema claro e escuro:** alternância rápida no topo + suporte a preferência do sistema.
- **Open Finance inteligente (Pluggy API v2):**
  - **Deduplicação em 3 camadas:** por `externalId`, por *fingerprint* determinístico (evita duplicatas quando parcelas `PENDING` mudam de UUID ao virar `POSTED`) e por reconciliação com lançamentos manuais (mesmo valor, conta/cartão e janela de ±2 dias).
  - **Mês oficial da fatura (`billId`):** fixa parcelas e encargos de fechamento no mês exato da fatura do banco sem vazar para o mês seguinte.
  - **Transferências internas:** detecta e ignora transferências pareadas entre suas próprias contas conectadas.
  - **Calibração de saldo e recuperação offline:** calibra o saldo inicial com a soma real das contas positivas e mescla lançamentos feitos offline quando o servidor volta sem duplicar.

---

## Arquitetura (Zero Dependências + Adapter Pattern)

Toda a regra de negócio e o motor de sincronização Open Finance são módulos ES puros (sem frameworks nem `node_modules`), compartilhados entre o cliente e o servidor através de adaptadores de persistência com a mesma interface:

```text
core.js           regras de negócio puras (centavos inteiros, faturas, parcelas, extrato, CSV, backup)
pluggy.js         cliente Pluggy API v2 compartilhado (navegador/APK e Node.js)
sync-engine.js    motor compartilhado de categorização, billId, deduplicação, reconciliação e calibração
local-store.js    adaptador localStorage (executa o sync-engine.js 100% no aparelho sem servidor)
app.js            interface, telas, busca ao vivo, temas e sincronização offline-first
index.html        estrutura da aplicação (PWA)
style.css         design system responsivo claro/escuro
sw.js             Service Worker para funcionamento offline
demo.js           gerador de dados fictícios para demonstração
tests.html        testes das regras de core.js no navegador
server/
  server.js       servidor HTTP + API REST + agendador em segundo plano (Node 22+ nativo)
  db.js           adaptador SQLite usando node:sqlite nativo (mesma interface de local-store.js)
  sync.test.js    suíte automatizada (node:test) cobrindo adaptador SQLite e adaptador localStorage
android/          casca Android leve em WebView + notificações + backup em pasta (build sem Gradle)
```

### Decisões de projeto
- **Dinheiro sempre em centavos inteiros**, evitando erros de ponto flutuante (sobras de divisão ficam na primeira parcela).
- **Zero `node_modules` em produção:** o container Docker usa `node:22-alpine` com `http`, `fetch`, `node:sqlite` e `node:test` nativos (~14 MB de RAM em execução).
- **Privacidade por padrão:** no modo offline nenhum dado sai do aparelho; no modo servidor as credenciais da Pluggy ficam apenas no `.env` do seu host privado (ex.: via Tailscale); no modo direto ficam salvas apenas no aparelho do usuário (acesso somente leitura).

---

## Como rodar

### 1. No navegador (offline ou modo direto no aparelho)

Qualquer servidor estático serve o app (por usar módulos ES):

```bash
python3 -m http.server 8000
```

Abra `http://localhost:8000`. Para usar o **Open Finance sem servidor**, vá em **⚙ → Ajustes → Modo de uso → Open Finance direto no aparelho** e informe suas credenciais do [Pluggy Passport](https://passport.pluggy.ai).

### 2. Com servidor próprio (Docker + SQLite)

```bash
cp .env.example .env
# Preencha PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET e PLUGGY_ITEMS no .env
docker compose up -d --build
```

Acesse `http://localhost:3003` (ou pelo IP do seu servidor/Tailscale). O banco SQLite fica persistido no volume `/data/financas.db`.

### 3. Testes automatizados

- **Motor Open Finance, reconciliação e adaptadores (SQLite + localStorage):**
  ```bash
  node --test server/sync.test.js
  ```
- **Regras de negócio (`core.js`):** com o app rodando, abra `/tests.html` no navegador.

### 4. Gerar o APK Android

Não precisa de Gradle nem Android Studio — apenas as ferramentas leves do `android-sdk` (Ubuntu 24.04 ou container `ubuntu:24.04`):

```bash
sudo apt install openjdk-21-jdk-headless aapt apksigner zipalign dalvik-exchange android-sdk-platform-23
bash android/build.sh          # gera Financas.apk (público, sem URL fixa)
bash android/build.sh demo     # gera FinancasDemo.apk com dados fictícios

# Opcional: gerar APK pessoal já pré-apontado para seu servidor privado
DEFAULT_SERVER_URL=http://seu-servidor:3003 bash android/build.sh
```

> Na primeira execução o script cria `android/chave.keystore` e `android/senha.txt` (ambos fora do Git). Guarde-os para que novas versões instalem por cima da antiga.

---

## Licença

[MIT](LICENSE)
