# Push nativo Android (FCM) — ativação

O código já está pronto (plugin `@capacitor/push-notifications`, canal
`flow_finance_alerts`, token salvo em `users.profile.fcmToken`, cron enviando
via FCM HTTP v1 além do Web Push). Sem os passos abaixo ele fica dormente:
o app funciona normal e o cron pula o FCM com log. Faltam só as credenciais
do Firebase, que só o dono do projeto pode gerar.

## 1. Criar o projeto Firebase e o app Android

1. Acesse o [Console do Firebase](https://console.firebase.google.com) e
   crie um projeto (ex.: `flow-finance`) — pode desativar o Google Analytics.
2. No projeto, clique em **Adicionar app > Android**.
3. **Nome do pacote Android:** `com.nearn.flowfinance` (exatamente esse).
4. Baixe o **`google-services.json`** e coloque em `android/app/google-services.json`.
   - Esse arquivo **pode ir pro repositório** (não é segredo; ele só identifica
     o app). O `.gitignore` já permite.
   - Com ele presente, o build Android aplica o plugin google-services
     automaticamente (já está condicional no `android/app/build.gradle`);
     sem ele, o build também passa, só sem push.

## 2. Chave da service account (pro servidor enviar)

1. No Console do Firebase: **Configurações do projeto (engrenagem) >
   Contas de serviço > Gerar nova chave privada**. Baixa um JSON.
2. **Esse JSON é segredo de verdade: nunca commite, nunca cole no repo/chat.**
   Dele você vai usar três campos: `project_id`, `client_email`, `private_key`.

## 3. Env vars na Vercel

No projeto da Vercel (ambiente **Production**), crie:

| Variável | Valor |
|---|---|
| `FIREBASE_PROJECT_ID` | `project_id` do JSON da service account |
| `FIREBASE_CLIENT_EMAIL` | `client_email` do JSON |
| `FIREBASE_PRIVATE_KEY` | `private_key` do JSON (cole como está, com os `\n`; o código trata o escape) |

Depois faça um redeploy pra função `api/cron-push` enxergar as variáveis.
Sem elas, o cron loga "FCM não configurado" e só envia Web Push, como hoje.

## 4. Gerar o AAB novo e instalar

Push nativo só existe em build novo do app (o já instalado não ganha FCM
por atualização web). Gere pelo workflow **Build Android AAB** (Actions >
workflow_dispatch, ou tag `v*`) já com o `google-services.json` no repo,
publique/instale e abra o app logado: ele pede a permissão de notificações
(Android 13+) e registra o token sozinho. O banner "Ative as Notificações"
some quando o token está salvo; o sino > rodapé mostra o estado e permite
revogar.

## 5. Testar

- **Teste rápido:** com uma conta vencendo hoje (não paga) no seu usuário,
  feche o app por completo e dispare o cron em modo teste:
  `GET /api/cron-push?test=true` na URL de produção. Deve chegar
  "Ping Test (Flow Finance)" na status bar. A resposta traz `fcmSent`
  (entregas FCM) além do `sent` (Web Push).
- **Teste real:** deixe uma conta vencer hoje e espere o cron diário
  (10h UTC no `vercel.json`) com o app fechado.
- Toque na notificação: abre o app já no modal de notificações.
- Com o app aberto, não aparece notificação do sistema duplicada — o aviso
  entra na lista interna (sino), como já era.

## Como funciona (resumo)

- App Android pede permissão, cria o canal `flow_finance_alerts`
  (importância alta) e salva o token FCM em `users.profile.fcmToken`
  (sem migration). Logout limpa o token da conta que sai.
- `api/cron-push.js` busca quem tem Web Push e/ou token FCM, envia pelos
  dois canais (concorrência 5) e grava a notificação interna uma vez.
- Token FCM morto (`UNREGISTERED`/`INVALID_ARGUMENT`) é removido do
  profile automaticamente no cron.
- Web/PWA continua só com Web Push (VAPID), intocado.
