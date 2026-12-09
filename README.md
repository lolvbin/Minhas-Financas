# Minhas Finanças

App Android de controle financeiro pessoal, feito para resolver um problema meu: acompanhar o saldo da conta, as faturas de cartão de crédito (com parcelas e limite) e as contas do mês num só lugar, **sem depender de internet e sem enviar nenhum dado para fora do celular**.

<p>
  <img src="docs/inicio.jpg" width="23%" alt="Tela Início">
  <img src="docs/extrato.jpg" width="23%" alt="Tela Extrato">
  <img src="docs/cartoes.jpg" width="23%" alt="Tela Cartões">
  <img src="docs/contas.jpg" width="23%" alt="Tela Contas">
</p>

> As capturas usam os dados fictícios da versão de demonstração (`demo.js`).

## Funcionalidades

- **Saldo e extrato por dia**, com o saldo antes e depois de cada movimento, filtro por receitas e despesas e por período. Mostra os últimos 5 dias, com "Mostrar mais".
- **Cartões de crédito**: fatura de cada mês, compras parceladas, limite com aviso de "perto do limite", pagamento total ou parcial, cor própria por cartão e uma tela com os lançamentos de cada fatura.
- **Estorno no cartão** como tipo de lançamento, abatendo a fatura e a categoria (e não contando como receita).
- **Contas a pagar** recorrentes, com forma de cobrança (manual, débito automático ou crédito em um cartão). No dia, o app avisa para confirmar; se o pagamento foi feito de outro jeito, pede uma justificativa.
- **Avisos de vencimento de fatura** por notificação: 2 dias antes, no dia e no dia seguinte.
- **Orçamento por categoria** e **metas** de economia.
- **Relatório do mês** por categoria, exportável em **PDF** e **CSV** (planilha).
- **Backup automático** em uma pasta escolhida pelo usuário (um arquivo por dia), com restauração.
- Datas em dia/mês/ano, tema claro e escuro, funciona offline.

## Decisões de projeto

- **Dinheiro em centavos inteiros**, para não acumular erros de ponto flutuante. Parcelas que não dividem exato deixam os centavos que sobram na primeira.
- **Compra no cartão** aparece no extrato no dia da compra e só mexe no saldo quando a fatura é paga. Nos totais do mês, conta no mês em que a fatura vence.
- **Limite usado** = tudo o que ainda não foi pago, inclusive faturas vencidas e parcelas futuras (como o banco calcula).
- **Faturas anteriores ao uso do app** podem ser marcadas como "já estava paga", sem descontar do saldo.
- **Toda a regra de negócio fica em [`core.js`](core.js)**, sem tocar na tela, para poder ser testada isoladamente.
- **Sem permissão de internet**: o APK só pede notificações e reagendamento dos avisos depois de reiniciar o celular.

## Como rodar

### No navegador (mais rápido)

Precisa de qualquer servidor estático, porque o app usa módulos ES:

```bash
python3 -m http.server 8000
```

Abra `http://localhost:8000`. Os dados ficam no `localStorage` do navegador.

### Testes

Com o servidor acima, abra `http://localhost:8000/tests.html`. A página roda os testes das regras de [`core.js`](core.js) (valores, datas, faturas, parcelas, limite, extrato, estorno, CSV, backup) e mostra quantos passaram.

### Gerar o APK

O build não usa Gradle nem Android Studio: é um script com as ferramentas do pacote `android-sdk` do Ubuntu. Testado no Zorin OS 18 (base Ubuntu 24.04), com Android 8 ou mais novo no celular:

```bash
sudo apt install openjdk-21-jdk-headless aapt apksigner zipalign dalvik-exchange android-sdk-platform-23
bash android/build.sh          # gera Financas.apk
bash android/build.sh demo     # gera FinancasDemo.apk, app separado com dados fictícios
```

Na primeira execução o script cria a chave de assinatura (`android/chave.keystore`). Ela fica fora do repositório e precisa ser guardada: sem ela, uma versão nova não instala por cima da antiga.

O app Android é só uma casca (`MainActivity.java`) com um `WebView` que carrega as telas HTML de dentro do APK. O código Java cuida do que o navegador não faz sozinho: escolher a pasta de backup, salvar arquivos, imprimir em PDF e agendar notificações.

## Estrutura

```
index.html, style.css, app.js   telas e interação
core.js                         regras de negócio (sem tela)
tests.html                      testes das regras
demo.js                         dados fictícios da versão demo
sw.js, manifest.webmanifest     uso offline no navegador
android/                        casca Android e script de build
docs/                           capturas de tela
```

## Como foi o uso de IA

O app foi construído em conversa com o **Claude** (Claude Code, da Anthropic). A IA escreveu a maior parte do código; o que eu fiz foi decidir o que o app precisa fazer, usá-lo no dia a dia com dados reais e conferir se estava certo.

| Eu | A IA |
| --- | --- |
| Defini o problema e o escopo: só celular, lançamento manual, APK instalado direto, backup automático. | Propôs a arquitetura (app web em `WebView`, dinheiro em centavos, regras separadas da tela) e escreveu o código. |
| Usei o app com meus lançamentos reais e fui pedindo melhorias: limite por cartão, extrato por dia, pagamento parcial, contas ligadas a cartão, estorno, relatório, cor por cartão. | Implementou cada pedido e apontou onde havia decisão a tomar (por exemplo, onde mostrar uma compra no cartão no extrato). |
| Decidi as regras de negócio, como "fatura vencida continua em aberto" e "mostrar só os últimos 5 dias". | Escreveu os testes e rodou o app no navegador em tamanho de celular. |
| Conferi os números contra os extratos reais do Mercado Pago, do Nubank e do Itaú. | Comparou os extratos em PDF com o meu backup e achou o que não batia: um Uber que faltava e um parcelamento com a data errada. Depois disso o saldo e as faturas bateram até o centavo. |

O que **não** foi automatizado: não há testes automáticos da parte Java (`MainActivity` e `Reminders`); ela foi validada usando o app no celular. Os testes de `tests.html` cobrem só as regras de `core.js`.

## Limitações

- Não calcula juros nem rotativo: se o banco joga parte da fatura para o mês seguinte, isso é lançado à mão.
- Sem sincronização entre aparelhos; o backup é um arquivo.
- A importação de extrato em PDF ainda não foi feita (só a exportação).
- Os avisos dependem de o fabricante do celular não bloquear alarmes em segundo plano.
- Interface só em português do Brasil.

## Licença

[MIT](LICENSE)
