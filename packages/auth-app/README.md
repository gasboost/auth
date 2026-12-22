# @gasboost/auth-app

## JWT RPC

発行側で `AppsScriptAuth` に `jwt` を設定し、認証用 RPC は認証 middleware より前に登録します。`handlers(auth)` は JWT 有効時に `refreshToken({ refreshToken })` を公開し、`signOut` も Refresh Token を受け取ります。`getSession` は JWT モードでは `null` を返します。

```ts
const authApp = new AppsScript()
  .calls(handlers(auth))
  .use(jwtAuthentication(auth.jwt))
  .use(authorization(policy))
  .call("privateMethod", handler);
```

検証専用サービスでは `new JwtVerifier({ secret, issuer, audience }, Utilities)` を `jwtAuthentication(verifier)` に渡します。検証は同期処理で、`principal.userId` に検証済み `sub` を設定するため、既存の `authorization` を利用できます。Refresh Token と PAT は JWT middleware で受理されません。

`@gasboost/auth` と `@gasboost/app` を接続する authentication middleware adapter です。

RPC input とは独立した metadata に session token を含め、RPC 実行前に既存の `auth.session.get(token)` を利用して session を検証します。

有効な session は `AppsScript` の state に保存されます。

```text
RPC metadata["@gasboost/auth"]
   ↓
token
   ↓
@gasboost/auth-app
   ↓
auth.session.get(token)
   ↓
Session
   ↓
AppsScript state
```

`@gasboost/app` 自体は `@gasboost/auth` を認識しません。

```text
@gasboost/auth
      ↑
@gasboost/auth-app  →  @gasboost/app
```

## Install

```bash
pnpm add @gasboost/auth-app @gasboost/auth @gasboost/app
```

npm:

```bash
npm install @gasboost/auth-app @gasboost/auth @gasboost/app
```

## Auth metadata

`@gasboost/app@^5.2.0` の RPC metadata を利用します。
key / schema / validator は frontend と backend で共通の
`@gasboost/auth-client/metadata` が提供します。

```ts
import {
  AUTH_METADATA_KEY,
  type AuthMetadata,
} from "@gasboost/auth-client/metadata";

const metadata = {
  [AUTH_METADATA_KEY]: { token } satisfies AuthMetadata,
};

await app.dispatch("updateProfile", { name: "Taro" }, metadata);
```

handler input は業務入力だけを定義します。
`AuthenticatedInput<T>` は 0.4.0 で削除しました。
input の `token` は認証には使いません。旧方式との後方互換性はありません。

`@gasboost/client` では metadata provider を登録することで、
RPC ごとに token を渡さずに利用できます。
frontend では `pnpm add @gasboost/client @gasboost/auth-client` で依存を追加します。

```ts
import { appsScriptClient } from "@gasboost/client";
import { AUTH_METADATA_KEY } from "@gasboost/auth-client/metadata";

const { client } = appsScriptClient<AppType>({
  metadataProviders: [
    () => {
      const token = getCurrentToken();
      return token ? { [AUTH_METADATA_KEY]: { token } } : undefined;
    },
  ],
});

await client.updateProfile({ name: "Taro" });
```

session lifecycle 管理には `@gasboost/auth-client/appsscript` の
`appsScriptAuth({ client, storage })` と `authMetadataProvider(storage)` を利用できます。
詳細は [auth-client README](../auth-client/README.md) を参照してください。

## Authentication middleware

既存の `AppsScriptAuth` instance を `authentication()` に渡します。

session storage や repository を middleware 側で再定義する必要はありません。

```ts
import { AppsScript } from "@gasboost/app";
import { AppsScriptAuth } from "@gasboost/auth";
import { authentication } from "@gasboost/auth-app";

const auth = new AppsScriptAuth({
  repository,

  runtime: {
    utilities: Utilities,
    session: Session,
    cacheService: CacheService,
    propertiesService: PropertiesService,
  },

  session: {
    storageType: "cache",
  },
});

const app = new AppsScript().use(authentication(auth));
```

`authentication()` は `AppsScriptAuth` の既存 session API を利用します。

```ts
const session = auth.session.get(token);
```

有効な session が取得できた場合、middleware はその session を `AppsScript` state に設定します。

`@gasboost/app` v5.2 以降では `authentication()` の適用後、後続 handler の `context.state` から session が non-nullable として取得できます。

## Auth handlers

`handlers(auth)` は `AppsScriptAuth` の公開 API を `@gasboost/app` の RPC handler として登録できる形へ変換します。

```ts
import { AppsScript } from "@gasboost/app";
import { AppsScriptAuth } from "@gasboost/auth";
import { authentication, handlers } from "@gasboost/auth-app";

const auth = new AppsScriptAuth({
  repository,
  runtime,
  session: {
    storageType: "cache",
  },
});

const app = new AppsScript().calls(handlers(auth)).use(authentication(auth));
```

以下の RPC が公開されます。

- `signInEmail`
- `signInAppsScript`
- `signUpEmail`
- `signUpAppsScript`
- `getSession`
- `signOut`

Password Reset が有効な場合は、さらに以下も公開されます。

- `forgotPassword`
- `resetPassword`

`signIn` / `signUp` / Password Reset の input と result の型は `@gasboost/auth` の既存 API から推論されます。

`@gasboost/auth@^0.7.0` で `afterSignIn` を設定すると、Sign In / Sign Up の
email / Apps Script 全 RPC に `hooks` の戻り値型が伝播します。
`@gasboost/auth-client` の Consumer Hook も、その RPC 型から結果を推論します。
Firebase の接続例は [auth-client README](../auth-client/README.md#consumer-hookfirebase-の例) を参照してください。

`getSession` と `signOut` は、RPC の単一 object input contract に合わせて以下の形式になります。

```ts
client.getSession({
  sessionId: "session-id",
});

client.signOut({
  sessionId: "session-id",
});
```

`signOut` / `forgotPassword` / `resetPassword` の RPC 成功時の result は
JSON として扱える `null` です（0.5.0 以降）。
`@gasboost/auth` 側の API 自体は変更されません。

```ts
auth.session.get("session-id");
auth.signOut.execute("session-id");
```

## Authorization Middleware

`authorization()` は、`authentication(auth)` が state に保存した `session.userId` を使って `AppsScriptAuthorization.can()` に委譲します。token の再検証、Session Storage へのアクセス、Repository への直接アクセスは行いません。

```ts
import {
  authentication,
  authorization as requireAuthorization,
} from "@gasboost/auth-app";

const app = new AppsScript()
  .use(authentication(auth))
  .use(
    requireAuthorization(authorization, {
      project: ["update"],
    }),
  )
  .call("updateProject", updateProject);
```

許可されない場合は `Forbidden` を throw します。認証に失敗した場合の `Unauthorized` とは区別されます。

`authorizationHandlers(authorization)` は role / permission assignment 用の handler を生成します。

```ts
const handlers = authorizationHandlers(authorization);

app.call("assignRole", handlers.role.assign);
app.call("allowPermission", handlers.permission.allow);
```

これらの handler は強い権限を持つ master operation です。自動登録や暗黙の管理権限付与は行わないため、公開する RPC 名と保護用 middleware は application 側で明示してください。

## Authenticated RPC

認証が必要な RPC は `authentication(auth)` より後に登録します。

```ts
import { AppsScript } from "@gasboost/app";
import { authentication } from "@gasboost/auth-app";

const app = new AppsScript()
  .use(authentication(auth))
  .call("getProfile", (_input, context) => {
    const session = context.state.get("session");

    return getProfile(session.userId);
  });
```

`authentication(auth)` の通過後は session が state に存在することが型として保証されるため、`undefined` check は不要です。

クライアント側では metadata provider が token を供給します。

```ts
client.getProfile();
```

追加 input が必要な場合:

```ts
const app = new AppsScript().use(authentication(auth)).call(
  "updateProfile",
  (
    input: {
      name: string;
    },
    context,
  ) => {
    const session = context.state.get("session");

    return updateProfile({
      userId: session.userId,
      name: input.name,
    });
  },
);
```

クライアント:

```ts
client.updateProfile({
  name: "Taro",
});
```

## Public RPC

middleware はすべての RPC に認証を要求するわけではありません。

公開 RPC は `authentication(auth)` より前に登録します。middleware より後の RPC は input の有無にかかわらず認証必須です。

```ts
const app = new AppsScript()
  .call("signIn", (input: { email: string; password: string }) => {
    return auth.signIn.email(input);
  })
  .use(authentication(auth));
```

クライアント側でも token は不要です。

```ts
client.signIn({
  email: "user@example.com",
  password: "password",
});
```

input 自体を持たない公開 RPC も利用できます。

```ts
const app = new AppsScript()
  .call("health", () => ({ ok: true }))
  .use(authentication(auth));
```

## Session state

認証に成功すると middleware は取得した session を `AppsScript` state に設定します。

```ts
context.state.set("session", session);
```

`authentication(auth)` より後の application handler では、`context.state` から取得できます。

```ts
const app = new AppsScript()
  .use(authentication(auth))
  .call("getProfile", (_input, context) => {
    const session = context.state.get("session");

    session.id;
    session.userId;
    session.createdAt;
    session.expiresAt;

    return getProfile(session.userId);
  });
```

RPC では `authentication(auth)` が検証済みの session を state に設定します。

application user が必要な場合は `session.userId` を利用して application 側で取得します。

```ts
const app = new AppsScript()
  .use(authentication(auth))
  .call("getProfile", (_input, context) => {
    const session = context.state.get("session");
    const user = userRepository.find(session.userId);

    return user;
  });
```

`@gasboost/auth-app` は application User の取得までは担当しません。

## AuthState の移行（0.11）

`AuthState` は `context.state.get("principal")` で共通の認証主体を提供します。`session` が必要な RPC Handler の Context 型には `SessionAuthState`、PAT のメタデータが必要な HTTP Handler には `PatAuthState` を指定してください。`authentication(auth)` は RPC で `session` と `principal` を設定します。

既存のカスタム認証 Middleware は、認証に成功した後に `context.state.set("principal", { userId: session.userId, permissions: null })` を追加してください。Session が必要な後続 Handler には、引き続き `session` も渡します。

## GET / POST の PAT 認証

```ts
import { AppsScript } from "@gasboost/app";
import { patAuthentication, authorization } from "@gasboost/auth-app";

// auth は PAT を有効化した AppsScriptAuth。access は AppsScriptAuthorization。
const middleware = [
  patAuthentication(auth),
  authorization(access, { project: ["read"] }),
] as const;

const app = new AppsScript().post((_request, context) => {
  const { userId } = context.state.get("principal");
  return ContentService.createTextOutput(
    JSON.stringify(readProjects(userId)),
  ).setMimeType(ContentService.MimeType.JSON);
}, middleware);

function doPost(event: GoogleAppsScript.Events.DoPost) {
  return app.callPost(event);
}
```

GET にも同じ Middleware を登録できます。接続先では `/exec?path=mcp&pat=gasboost_pat_…` の形で指定します。Middleware は `request.queries("pat")` で GAS の統合リクエストパラメーターを取得します。URL クエリとフォーム本文を通じて `pat` は 1 件だけ指定してください。[GAS のイベントパラメーター](https://developers.google.com/apps-script/guides/web#request_parameters)

`authorization` は HTTP と RPC の両方で State の `principal` を要求し、主体がなければ `UNAUTHORIZED`、権限がなければ `FORBIDDEN` を投げます。スコープ付き PAT を許可するには `AppsScriptAuthorization` を使用してください。

`patAuthentication` の認証エラーは `AuthError` です。HTTP や JSON-RPC のレスポンス形式への変換はアプリケーション側で行います。GAS の `TextOutput` では任意の HTTP ステータスコードを設定できません。Repository の障害はサーバーエラーとして扱います。

クエリに含めた PAT は、URL のログ・履歴・接続設定の共有などを通じて漏れる可能性があります。URL 全体・トークン・ハッシュをログや例外に含めず、監査には PAT ID を使ってください。

## PAT 管理 RPC

```ts
import {
  authErrorHandler,
  authentication,
  patHandlers,
} from "@gasboost/auth-app";

const rpcApp = new AppsScript()
  .use(authErrorHandler())
  .use(authentication(auth))
  .calls(patHandlers(auth));
```

ブラウザでは既存の Session metadata を注入した RPC クライアントから呼び出します。`expiresAt` は ISO 形式の文字列または `null` です。

```ts
const { pat, token } = await client.createPat({
  name: "MCP",
  expiresAt: null,
  permissions: ["project:read"],
});
showTokenOnce(token);
const history = await client.listPats();
await client.revokePat({ patId: pat.id });
```

発行時にだけ平文を表示し、ログ・ブラウザストレージ等への自動保存を避けてください。管理対象は Session の認証済み User 自身です。未知または他人の PAT ID を失効要求に渡しても、トークンは変更されません。

## Unauthorized

middleware より後に登録されたすべての RPC で auth metadata を検証します。

以下の場合は `Unauthorized` error になります。

- auth metadata が存在しない、または object ではない
- `token` が存在しない、string ではない、空文字、空白のみ
- `auth.session.get(token)` が session を返さない
- session が期限切れ

```ts
throw new Error("Unauthorized");
```

期限切れ session の判定と削除は `@gasboost/auth` の既存 `session.get()` が担当します。

middleware 側で session storage を直接操作することはありません。

## Apps Script identity

`Session.getActiveUser().getEmail()` と application session は別の概念です。

```text
Session.getActiveUser().getEmail()
            ≠
application session
```

この middleware では application の認証状態を RPC metadata の session token から確認します。

```text
token
  ↓
auth.session.get(token)
  ↓
application Session
```

Apps Script Active User を application session の代替として扱いません。

## Custom state

`@gasboost/app` v5.2 以降では middleware が追加する state は `.use()` によって型へ反映されます。

```ts
const app = new AppsScript().use(authentication(auth));
```

`authentication(auth)` より後の handler では session state が保証されます。

```ts
const app = new AppsScript()
  .calls(handlers(auth))
  .call("health", () => ({
    ok: true,
  }))
  .use(authentication(auth))
  .call("getProfile", (_input, context) => {
    const session = context.state.get("session");

    return getProfile(session.userId);
  });
```

application 独自の state を追加する場合も、対応する middleware を `.use()` で組み合わせます。

## Responsibility

`@gasboost/auth-app` が担当するもの:

- 共有 auth metadata contract の解釈
- RPC metadata から token の取得
- `auth.session.get(token)` による session 検証
- session の AppsScript state への設定
- invalid token の拒否

担当しないもの:

- session storage の構築
- repository の構築
- User の取得
- `Session.getActiveUser()` による identity 解決

これらはそれぞれ `@gasboost/auth` または application の責務です。

## 拡張ユーザーの RPC（0.7.0）

`AppsScriptAuth` の `user.data` を設定すると、`handlers(auth)` の4種の
SignIn / SignUp と `getSession` に戻り値の型が自動伝播します。追加設定は不要です。

```ts
const app = new AppsScript().calls(handlers(auth));
const restored = handlers(auth).getSession({ sessionId });
restored?.user.data.permissions; // consumer が user.data で定義した型
```

`getSession` は `auth.session.getWithUser(id)` を呼び、従来の
`id`, `userId`, `createdAt`, `expiresAt` を維持したまま `user` を追加します。
User の取得・拡張・エラー処理は auth 本体が担当します。
`authentication(auth)` は引き続き `session.get` によるセッション検証を行います。

## 共通の認証エラー処理

`authErrorHandler()` は **対象 RPC を `.calls()` / `.call()` で登録する前に
`.use()` で登録**してください。`@gasboost/app@^5.5.0` が必要です。

```ts
import { AppsScript } from "@gasboost/app";
import { authErrorHandler, authentication, handlers } from "@gasboost/auth-app";

const app = new AppsScript()
  .use(authErrorHandler())
  .calls(handlers(auth))
  .use(authentication(auth))
  .call(
    "someProtectedRpc",
    (_input, context) => context.state.get("session").userId,
  );
```

`handlers(auth)`、認証・認可 middleware、Consumer RPC 内で直接呼び出した
Auth API の `AuthError` を、同じ `code` と `message` の `AppsScriptError`
に変換します。その他の例外はそのまま再 throw し、RPC 境界で
`INTERNAL_ERROR` と安全な共通メッセージに正規化されます。

フロントエンドでは `@gasboost/client@^0.6.0` が復元したエラーを判定します。
`@gasboost/auth/errors` はブラウザでも安全に import できます。

```ts
import { AppsScriptRpcError } from "@gasboost/client";
import { AUTH_ERROR_CODES } from "@gasboost/auth/errors";

try {
  await client.signInEmail({ email, password });
} catch (error) {
  if (
    error instanceof AppsScriptRpcError &&
    error.code === AUTH_ERROR_CODES.INVALID_CREDENTIALS
  ) {
    // 認証情報の再入力など、アプリ側の表示処理
  }
}
```

`@gasboost/auth-client` はエラーコードを複製せず、RPC エラーも復元しません。

## 0.9.0: 公開レスポンスのDTO化（破壊的変更）

`@gasboost/auth@^0.12.0` と `@gasboost/auth-client@^0.8.0` に対応します。
`handlers(auth)` の SignIn / SignUp / getSession はサービスが返す DTO をそのまま公開します。
User は `id`, `name`, 設定した `data`、Session は `id`, `userId`, `createdAt`, `expiresAt` のみです。
`user.accounts` / `account.identity` / Domain のメソッドは公開レスポンスに含まれません。
`authentication(auth)` が state に保存する Session も同じ公開フィールドを持ちます。
`user.data` と `hooks` の公開内容は Consumer が管理します。ハンドラー側のフィルタ設定は不要です。

## GAS 間で認証済みユーザーを引き継ぐ

同じ業務システム内で、呼び出し元が認証したユーザーを受信側でも信頼するときに使います。
サービス API には受信側の `@gasboost/app` 5.7.0 以上（5.x）と
呼び出し側の `@gasboost/client` 0.8.0 以上（0.8.x）が必要です。
従来のセッション認証用の peerDependencies は旧版も許容するため、サービス間通信を使う場合は
次のように最低バージョンを明示して導入してください。

```sh
# Expense
pnpm add @gasboost/app@5.7.0 @gasboost/auth@^0.16.0 @gasboost/auth-app@^0.12.0 zod
# Workflow
pnpm add @gasboost/client@0.8.0 @gasboost/auth-client@^0.9.0
```

### クライアント認可を導入する場合

既存の認証だけを使うルートは移行不要です。`clientAuthorization` を登録したルートだけが
クライアント権限を確認します。導入時は受信側の `trustedClients` に必要な `permissions` を
明示してください。省略時の権限は空です。空の要求 `{}` は認証済みの全クライアントが満たすため、
制限したい操作には具体的な権限を指定してください。

以下の例ではサービス自身が呼ぶ `identify` と、ユーザーを代理する `createExpense` を分けています。
前者はクライアントの認証・認可だけで実行でき、送信側は `clientMetadataProvider` だけを使います。
`metadata.auth` は不要で、ユーザーの principal は作りません。後者はクライアントとユーザーの
双方が独立に許可された場合だけ実行します。一方の権限で他方の不足を補うことはできません。

### 受信側（Expense）

`config` は既存の AppsScriptAuth 設定、`service` は Expense の
AppsScriptAuthorization です。初期化時に DB を読み込まないようにします。
公開する操作だけを Router に登録します。

```ts
import {
  AppsScript,
  AppsScriptRouter,
  type AppsScriptPostRequest,
} from "@gasboost/app";
import { AppsScriptAuth } from "@gasboost/auth";
import { AuthorizationPolicy } from "@gasboost/auth/authorization";
import {
  authErrorHandler,
  clientAuthentication,
  clientAuthorization,
  trustedUserAuthentication,
  authorization,
} from "@gasboost/auth-app";
import { z } from "zod";

const policy = new AuthorizationPolicy({
  service: ["identify"],
  expense: ["create"],
});
const auth = new AppsScriptAuth({
  ...config,
  trustedClients: [
    {
      id: "workflow",
      tokenHash: WORKFLOW_TOKEN_HASH,
      permissions: ["service:identify", "expense:create"],
    },
  ],
});

const router = new AppsScriptRouter<AppsScriptPostRequest>()
  .route(
    "identify",
    {
      input: z.object({}),
      handle(_, context) {
        return context.state.get("trustedClientId");
      },
    },
    [
      authErrorHandler(),
      clientAuthentication(auth),
      clientAuthorization(auth, policy, { service: ["identify"] }),
    ],
  )
  .route(
    "createExpense",
    {
      input: z.object({ amount: z.number().int().positive() }),
      handle({ amount }, context) {
        const principal = context.state.get("principal");
        const db = createDbForPrincipal(principal);
        return saveExpense(db, { amount, ownerId: principal.userId });
      },
    },
    [
      authErrorHandler(),
      clientAuthentication(auth),
      clientAuthorization(auth, policy, { expense: ["create"] }),
      trustedUserAuthentication(),
      authorization(service, { expense: ["create"] }),
    ],
  );
export type ExpenseRouter = typeof router;

new AppsScript().post((request, context) =>
  router.dispatch(request.query("rpc"), request, context),
);
```

`authErrorHandler()` をルート内の先頭に置くと、Router は認証失敗を一律
`UNAUTHORIZED`、認可失敗を `FORBIDDEN` として返します。
`clientAuthentication` は POST の JSON 本文から `metadata.client` を検証し、
`trustedClientId` を state に設定します。`clientAuthorization` はこの ID と受信側の静的設定だけを使い、
業務入力や metadata の権限を採用しません。未認証なら `UNAUTHORIZED`、要求した権限が一つでも
不足すれば `FORBIDDEN` で停止し、後続の middleware や handler は呼びません。
`trustedUserAuthentication` はその検証を必須とし、
同じ本文の `metadata.auth.userId` から `{ userId, permissions: null }` を設定します。
ユーザーの存在確認は行いません。現在の権限を既存の認可で確認し、
業務側の `createDbForPrincipal` で SheetDB に principal と RLS ポリシーを渡してから
`saveExpense` で保存します。認証前のグローバル middleware で DB アクセスや preload を行わないでください。

### 呼び出し元（Workflow）

```ts
import { MicroServiceClient } from "@gasboost/client/service";
import {
  clientMetadataProvider,
  trustedUserMetadataProvider,
} from "@gasboost/auth-client/service";
import type { ExpenseRouter } from "@example/expense";

// 認証済みリクエストの handler 内で生成
const expenses = new MicroServiceClient<ExpenseRouter>({
  url: EXPENSE_URL,
  queryPath: "rpc",
  metadataProviders: [
    clientMetadataProvider({ id: "workflow", token: EXPENSE_TOKEN }),
    trustedUserMetadataProvider(() => context.state.get("principal").userId),
  ],
});
const expense = expenses.call("createExpense", { amount: 5000 });
```

- 送信先は固定の HTTPS URL に限定します。クライアントをリクエスト間で共有せず、
  認証済み Context だけから userId を取得します。入力、クエリ、転送元の metadata を信用しないでください。
- `trustedUserMetadataProvider` はコールバックが返す文字列の出所を検証できません。
  別リクエストの principal をキャッシュしたり、外部入力から userId を作ったりしないでください。
- Provider は後勝ちです。認証用の 2 つを最後に置き、任意の Provider や per-call metadata を受け付けないでください。
  業務入力には認証情報を含めません。既存のセッション用 `metadata["@gasboost/auth"].token` とは別経路です。
- 引き継ぐのは userId だけです。PAT のスコープは伝播しません。権限が拡大しないよう、
  スコープ付き PAT の処理をそのまま委譲しないでください。

### 信頼境界と制約

- POST 本文全体の上限は 65,536 UTF-16 コード単位（JavaScript の `string.length`）です。
  JSON のオブジェクトと配列はルートを含めて最大 32 階層です。超過時は JSON 解析前に
  `UNAUTHORIZED` で拒否します。GAS が本文を受信するコストは残ります。
- `client` は `{ id, token }`、`auth` は `{ userId }` のみを受け付けます。
  id は英数字と `._-` の ASCII 1〜128 文字、token は空白を除く表示可能な ASCII 32〜512 文字、
  userId は空白・制御文字を除く 1〜256 文字です。
- 呼び出し元ごとに十分な乱数（例 32 バイトの乱数の hex 表現）を注入し、
  受信側にはその文字列の SHA-256（64 桁の hex）だけを注入します。
  秘密情報や本文、metadata をログに残さず、フロントエンドの成果物に含めないでください。
- トークンを入手した者や侵害されたクライアントは、任意ユーザーを偽装し、リクエストを再利用できます。
  クライアント認可を導入しても、そのクライアントに許可した操作では偽装のリスクが残ります。
  漏洩時は該当ハッシュを削除・交換してください。有効期限、リプレイ防止、レート制限はありません。
  公開 GAS への大量リクエストによる DoS や実行枠の消費は防げません。
