# @gasboost/auth

## JWT と Refresh Token（opt-in）

JWT を有効にすると従来のサインイン・サインアップ結果に `accessToken` と `refreshToken` が加わります。Access Token は HS256 JWT（`sub` は User ID）です。通常の RPC で検証する際に Session Storage や User Repository を参照しません。

```ts
import { AppsScriptAuth, JwtVerifier } from "@gasboost/auth";

// 32 バイト以上の暗号学的乱数を base64url にした秘密鍵を、サーバーの設定から読む。
// 生成例: node -e 'console.log(require("crypto").randomBytes(32).toString("base64url"))'
const jwtConfig = {
  secret: PropertiesService.getScriptProperties().getProperty("JWT_SECRET")!,
  issuer: "https://auth.example.com",
  audience: "example-api",
  expiresIn: 15 * 60 * 1000,
};
const auth = new AppsScriptAuth({
  repository,
  runtime: {
    utilities: Utilities,
    session: Session,
    cacheService: CacheService,
    propertiesService: PropertiesService,
    lockService: LockService,
  },
  session: { storageType: "properties", expiresIn: 30 * 24 * 60 * 60 * 1000 },
  jwt: jwtConfig,
  emailPassword: { enabled: true },
});

// 別の GAS サービスでは Repository / Session Storage を用意せず検証できる。
const verifier = new JwtVerifier(jwtConfig, Utilities);
const claims = verifier.verify(accessToken);
```

`session.expiresIn` は Refresh Token の有効期間でもあり、更新時に現在時刻から同じ期間へ延長します。`CacheService` は最大 6 時間で、早期消失もあり得ます。30 日などの長期設定には `PropertiesService` または同等のカスタム同期 Storage を使います。カスタム Storage は `Session.refreshHash` と `Session.rotatedAt` を保存・復元してください。旧 Storage のインターフェースはそのまま利用できます。JWT モードの更新は `LockService` の script lock を使用します。

カスタム Storage の `save` は現在の Session レコードを原子的に置き換える必要があります。複数の発行プロジェクトで一つの Storage を共有する場合、GAS の script lock はプロジェクトをまたいで排他できないため、Storage 側で同じ Session に対する排他制御が必要です。

Refresh Token はセッション ID・乱数・MAC からなる不透明な値で、Storage には現在値の SHA-256 のみを保存します。更新時には毎回ローテーションします。旧トークンの同時送信は更新直後 10 秒間だけ `REFRESH_CONFLICT` となり、その後の再利用は Session 全体を失効させます。応答喪失や保存失敗で新しいトークンが得られない場合は再ログインが必要です。履歴一覧は保存しません。署名済みの旧トークンを再利用検知に使います。

JWT モードでは `getSession` RPC は復元に使わず、`refreshToken` RPC を使います。`signOut` は Refresh Token に対応する Session を削除します。発行済み Access Token は `exp` まで有効で、即時失効しません。ユーザーの削除や `user.data` の拒否は次回更新で反映されます。共有鍵を持つサービスは JWT を発行できるため、鍵は信頼する GAS サービスだけに配布し、ブラウザには渡さないでください。

Google Apps Script 向けの認証ライブラリです。

`@gasboost/auth` は、GAS Web App の公開設定とは独立して、アプリケーション上の User / Account / Identity / Session を扱います。

初期実装では以下の認証方式を提供します。

- Email / Password
- Apps Script Active User

また、Session の保存先として以下を利用できます。

- `CacheService`
- `PropertiesService`

## Install

```bash
pnpm add @gasboost/auth
```

npm:

```bash
npm install @gasboost/auth
```

## 0.14 への移行

GAS バックエンドの認証・登録・セッション・アカウント・パスワードリセット・認可 API は、結果を直接返し、失敗時は同期的に例外を投げます。呼び出し側で `await` / `.then()` を外し、失敗は `try/catch` で扱います。

```ts
try {
  const result = auth.signIn.email({ email, password });
  const session = auth.session.getWithUser(result.session.id);
  return renderSession(session);
} catch (error) {
  return renderAuthError(error);
}
```

カスタム Repository、Session Storage、`hooks.afterSignIn`、`user.data`、パスワードリセットの `delivery.send` を同期処理に変更してください。書き込みや配送のコールバックが結果を返さない場合、戻り値の型は `undefined` です。`async` を外し、必要に応じて `return undefined` を記述してください。

```ts
passwordReset: {
  delivery: {
    send: ({ email, token, expiresAt }) => {
      sendResetEmail(email, token, expiresAt);
      return undefined;
    },
  },
},
```

利用中のサーバーパッケージは `@gasboost/auth-app@^0.10.0`、`@gasboost/auth-sheetorm@^0.6.0`、`@gasboost/auth-realtime-firebase@^0.5.0` に合わせて更新してください。`@gasboost/auth-client` の呼び出しとブラウザの Firebase SDK は引き続き `await` を使用します。

## Concepts

### 認証方式の動的な有効設定

`emailPassword` と `appsScript` の `enabled` / `isSignupEnabled` には同期関数を渡せます。

```ts
const auth = new AppsScriptAuth({
  ...config,
  appsScript: {
    enabled: () => configRepository.find().appsScriptEnabled,
    isSignupEnabled: false,
  },
  emailPassword: {
    enabled: () => configRepository.find().emailPasswordEnabled,
    isSignupEnabled: false,
  },
});
```

関数は `AppsScriptAuth` の構築時には呼ばれず、サインイン、サインアップ、登録、アカウント追加などで設定が必要になったときに評価されます。`registration.methods` の読み取りでも現在の設定を評価します。操作間の結果はキャッシュしません。`enabled` が false のときは、サインアップ判定で `isSignupEnabled` を読みません。関数は boolean を返す必要があり、例外や不正な戻り値はそのまま失敗になります。

設定 DB の初期化順序と初期値は利用側で管理してください。DB アクセスを減らす場合は、リクエスト単位の preload などを利用側で行います。非同期関数は利用できません。

認証 Identity と Application User は直接同一視しません。

```text
ProviderIdentity
      ↓
Account
      ↓
User
      ↓
Session
```

1つの User に複数の Account を紐付けることができます。

```text
User
├─ Account(emailPassword)
└─ Account(appsScript)
```

Identity は `(provider, accountId)` の組み合わせで識別します。

そのため、同じメールアドレスでも認証方式が異なれば別の Identity として扱えます。

```text
(emailPassword, user@example.com)
(appsScript, user@example.com)
```

## Repository

`@gasboost/auth` は特定の Database / ORM に依存しません。

利用側で `AppsScriptAuthRepository` を実装して注入します。

```ts
import type { AppsScriptAuthRepository } from "@gasboost/auth";

const repository: AppsScriptAuthRepository = {
  account: {
    findByIdentity(provider, identifier) {
      // Account を検索
      return null;
    },
  },

  user: {
    find(id) {
      // User を検索
      return null;
    },

    create(user) {
      // User + Account を保存
      return user;
    },
  },
};
```

将来的に SheetORM 向け adapter は auth-core とは別 package として提供する想定です。

## Authorization

アプリケーション内部の認可には、GAS runtime に依存しない `AuthorizationPolicy` と、Backend service の `AppsScriptAuthorization` を利用できます。

```ts
import {
  AppsScriptAuthorization,
  createAuthorizationTables,
} from "@gasboost/auth";
import { AuthorizationPolicy } from "@gasboost/auth/authorization";

export const authorizationPolicy = new AuthorizationPolicy({
  project: ["read", "create", "update", "delete"],
  authorization: ["manage"],
} as const)
  .linkRole("admin", {
    project: ["read", "create", "update", "delete"],
    authorization: ["manage"],
  })
  .linkRole("member", {
    project: ["read"],
  });

const authorizationTables = createAuthorizationTables();

const authorization = new AppsScriptAuthorization({
  policy: authorizationPolicy,
  repository: authorizationRepository,
});
```

`@gasboost/auth/authorization` は pure な subpath export です。Frontend / shared code では `AuthorizationPolicy` だけを import し、Backend で取得した effective permissions の表示制御に同じ `can()` を使えます。

```ts
const permissions = authorization.resolve(session.userId);

authorizationPolicy.can(permissions, {
  project: ["update"],
});
```

Role definition と permission vocabulary は application code が source of truth です。Repository には assignment だけを保存し、未知の role / permission は grant せず fail closed になります。

## Initialize

`AppsScriptAuth` に Repository、GAS runtime、Session 設定、認証方式の設定を渡します。

```ts
import { AppsScriptAuth } from "@gasboost/auth";

const pepper =
  PropertiesService.getScriptProperties().getProperty("AUTH_PEPPER") ?? "";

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
    expiresIn: 60 * 20 * 1000,
  },

  emailPassword: {
    enabled: true,
    isSignupEnabled: true,
    pepper,
  },

  appsScript: {
    enabled: true,
    isSignupEnabled: true,
  },
});
```

`runtime` を constructor injection するため、auth-core 内部では GAS global を直接参照しません。

これにより、テスト環境では `@gasboost/fake-core` / `@gasboost/fake-node` などの fake implementation を注入できます。

## Session Storage

`session.expiresIn` の単位はミリ秒（ms）で、省略時は20分（1,200,000ms）です。CacheService に保存する際は、TTLを秒に変換します。

### CacheService

```ts
session: {
  storageType: "cache",
  expiresIn: 60 * 20 * 1000,
}
```

CacheService の TTL を利用して Session を保持します。

低レイテンシな Session Storage として利用できます。

### PropertiesService

```ts
session: {
  storageType: "properties",
  expiresIn: 60 * 20 * 1000,
}
```

PropertiesService では Session を以下の key 形式で保存します。

```text
session:<sessionId>
```

そのため、同じ Properties に保存された `API_KEY` などの別データとは分離されます。

期限切れ Session は `cleanup()` で削除できます。

## Email / Password Sign Up

```ts
const { user, session } = auth.signUp.email({
  name: "Taro",
  email: "user@example.com",
  password: "password",
});
```

処理フロー:

```text
email identity の重複確認
        ↓
password hash
        ↓
EmailPasswordIdentity
        ↓
Account
        ↓
User
        ↓
Session 発行
```

## Email / Password Sign In

```ts
const { user, session } = auth.signIn.email({
  email: "user@example.com",
  password: "password",
});
```

処理フロー:

```text
email
  ↓
Account 検索
  ↓
password verify
  ↓
User 検索
  ↓
Session 発行
```

## Registration (without Session)

`auth.registration` は、Session を発行せずに
User と Account を登録するサーバー内部APIです。

管理者によるユーザー登録など、
登録対象ユーザーとしてサインインする必要がない場合に使用します。

### Email / Password

```ts
const user = auth.registration.email({
  name: "Taro",
  email: "taro@example.com",
  password: temporaryPassword,
});
```

### Apps Script

```ts
const user = auth.registration.appsScript({
  name: "Taro",
  email: "taro@example.com",
});
```

Registration は指定された対象者の新規 User と最初の Account を作成します。
Session は参照しません。同じ provider / email の重複は拒否し、
別方式の User とメールが一致しても自動統合しません。

### Sign Upとの違い

| API                              | User + Account | Session発行 |
| -------------------------------- | -------------- | ----------- |
| `auth.registration.email()`      | 作成           | なし        |
| `auth.registration.appsScript()` | 作成           | なし        |
| `auth.signUp.email()`            | 作成           | あり        |
| `auth.signUp.appsScript()`       | 作成           | あり        |

`isSignupEnabled: false` でも、
認証方式自体が `enabled: true` ならRegistrationは利用できます。

Registrationはメール送信やRole付与を行いません。
呼び出し元で認証・認可を実施してください。

## Apps Script Sign Up

Apps Script 認証では `Session.getActiveUser().getEmail()` を Identity として利用します。

```ts
const { user, session } = auth.signUp.appsScript({
  name: "Taro",
});
```

Active User の email を取得できない場合は登録できません。

## Apps Script Sign In

```ts
const { user, session } = auth.signIn.appsScript({});
```

処理フロー:

```text
Session.getActiveUser().getEmail()
        ↓
AppsScriptIdentity
        ↓
Account 検索
        ↓
User 検索
        ↓
Session 発行
```

## Authentication Hooks

`@gasboost/auth` は、認証成功後に外部処理を実行するための lifecycle hook を提供します。

現在は `afterSignIn` を利用できます。Sign In と、Session を自動発行する Sign Up の
email / Apps Script 両経路で、Session 保存後に同じ Hook を 1 回実行します。

```ts
import { AppsScriptAuth, type EmailPasswordAuthOptions } from "@gasboost/auth";

type HookResult = {
  readonly customToken: string;
};

const auth = new AppsScriptAuth<EmailPasswordAuthOptions, HookResult>({
  repository,
  runtime,

  session: {
    storageType: "cache",
  },

  emailPassword: {
    enabled: true,
    pepper,
  },

  hooks: {
    afterSignIn: ({ user, session }) => ({
      customToken: `${user.id}:${session.id}`,
    }),
  },
});
```

`afterSignIn` には、認証された `User` と発行済みの `Session` が渡されます。

```ts
hooks: {
  afterSignIn: ({ user, session }) => {
    user.id;
    session.id;

    return {
      customToken: "...",
    };
  },
},
```

hook の戻り値は Sign In / Sign Up result の `hooks` から取得できます。

```ts
const result = auth.signIn.email({
  email: "user@example.com",
  password: "password",
});

result.user;
result.session;
result.hooks.customToken;
```

hook result の型は `AppsScriptAuth` の第2型引数として指定できます。

```ts
type HookResult = {
  readonly customToken: string;
};

const auth = new AppsScriptAuth<EmailPasswordAuthOptions, HookResult>({
  // ...
});
```

hook を設定しない場合、従来どおり Sign In / Sign Up result は `user` と `session` のみを返します。

```ts
const auth = new AppsScriptAuth({
  repository,
  runtime,

  session: {
    storageType: "cache",
  },
});

const result = auth.signIn.appsScript({});

result.user;
result.session;
```

### Hook Failure

`afterSignIn` は Sign In / Sign Up 処理の一部として扱われます。

処理順序は以下です。

```text
authentication
      ↓
User
      ↓
Session 発行
      ↓
Session 保存
      ↓
afterSignIn
      ↓
Sign In result
```

`afterSignIn` で例外が発生した場合、Sign In / Sign Up 全体が失敗します。

その際、すでに保存された Session は SessionStorage から削除されます。
削除が失敗しても元の Hook エラーを返します。Sign Up で作成済みの User / Account は削除しません。
登録は完了しているため、再認証には Sign In を使い、Sign Up を自動再試行しないでください。

```text
afterSignIn error
      ↓
Session 削除
      ↓
error を呼び出し元へ伝播
```

これにより、外部認証情報などの生成に失敗したにもかかわらず、Gasboost 側の Session だけが有効な状態になることを防ぎます。

### Package Boundary

hooks API 自体は Firebase やその他の外部サービスを認識しません。

```text
@gasboost/auth
  ↓
afterSignIn
  ↓
external integration
```

例えば Firebase Custom Token を発行する場合でも、Firebase 固有の token generation は `@gasboost/auth` の責務には含めません。

```text
@gasboost/auth
      ↓
afterSignIn
      ↓
Firebase integration package
      ↓
Firebase Custom Token
```

`@gasboost/auth` は認証 lifecycle と拡張ポイントのみを提供し、外部サービス固有の処理は別 package から hook として接続します。

## Session

### Get Session

```ts
const session = auth.session.get(sessionId);

if (!session) {
  // Session が存在しない、または期限切れ
}
```

Session は以下の情報を持ちます。

```ts
session.id;
session.userId;
session.createdAt;
session.expiresAt;
```

### Cleanup Expired Sessions

```ts
auth.session.cleanup();
```

`PropertiesService` 使用時は期限切れ Session を削除します。

`CacheService` は自身で expiration を管理するため、cleanup は no-op です。

## Sign Out

```ts
auth.signOut.execute(sessionId);
```

対象 Session を SessionStorage から削除します。

## Configuration

### Email / Password

```ts
emailPassword: {
  enabled: true,
  isSignupEnabled: true,
  pepper: "...",
}
```

`pepper` は任意です。省略または空文字では Argon2id の secret を使いません。指定した非空の値は加工せず secret として使用します。

`isSignupEnabled` を `false` にすると Sign In は許可したまま Sign Up だけを無効化できます。

```ts
emailPassword: {
  enabled: true,
  isSignupEnabled: false,
  pepper: "...",
}
```

### Apps Script

```ts
appsScript: {
  enabled: true,
  isSignupEnabled: true,
}
```

こちらも Sign In と Sign Up を個別に制御できます。

## Password

### Argon2id の導入

GAS の V8 ランタイムを使い、サーバー側のバンドルに `@gasboost/auth` を含めてください。バンドラーで `es2019` など GAS が解釈できる出力ターゲットを指定します。通常版（非 SIMD）の `argon2-browser@1.18.0` の WASM を JavaScript に埋め込んで配布するため、WASM ファイルの別配置や外部サービスの設定は不要です。WASM は 25,725 バイトで、Base64 部分は 34,300 バイトで、`@gasboost/auth@0.13.0` の npm tarball は約 55 KB です。ライセンスはパッケージ内の `LICENSE.argon2-browser`（MIT）と `LICENSE.argon2` を参照してください。

```bash
pnpm add @gasboost/auth@^0.13.0
```

```ts
const pepper =
  PropertiesService.getScriptProperties().getProperty("AUTH_PEPPER") ?? "";

const auth = new AppsScriptAuth({
  // repository、runtime、session など
  emailPassword: {
    enabled: true,
    pepper,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  },
});
```

登録、アカウント追加、リセット時に 16 バイトの salt を生成し、Argon2id v19 のコスト、salt、32 バイトのハッシュを PHC 形式で保存します。GAS の `Utilities.getUuid()` は暗号学的に強い乱数を使う Java の `UUID.randomUUID()` と同等と文書化されており、呼び出しごとに生成する 2 つの UUID を SHA-256 で 16 バイトに縮約して salt にします。照合時には保存済みの PHC の形式とコストを検証し、その値を使います。新規生成の設定を変更しても、範囲内の既存 PHC を照合できます。[Google Apps Script の Utilities](https://developers.google.com/apps-script/reference/utilities/utilities#getuuid) · [Java の UUID.randomUUID()](<https://docs.oracle.com/en/java/javase/26/docs/api/java.base/java/util/UUID.html#randomUUID()>)

`pepper` は Argon2id の任意の secret 入力で、ハッシュと別の場所で管理する追加防御策です。省略または空文字なら secret なしでハッシュ生成・照合を行います。既存の pepper 付きハッシュの照合には、作成時と同じ pepper が必要です。設定を削除・変更するだけでは既存ハッシュを移行できません。

| 設定          |               既定値 | 許容範囲              |
| ------------- | -------------------: | --------------------- |
| `memoryCost`  | 19,456 KiB（19 MiB） | 19,456〜65,536 KiB    |
| `timeCost`    |                    2 | 2〜3                  |
| `parallelism` |                    1 | 1（シングルスレッド） |

既定値の 19 MiB / t=2 / p=1 は OWASP の推奨下限を満たし、64 MiB / t=3 より GAS での 1 回あたりの負荷を抑えます。WASM の線形メモリには 1 処理あたり 80 MiB の上限があり、GAS のスクリプト全体のメモリ消費量や同時実行可能数は実行環境に依存します。[OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#argon2id)

非公開の GAS V8 プロジェクトでは、19 MiB / t=2 と 64 MiB / t=3 の両方でハッシュを作成し、別の GAS 実行から Script Properties の PHC を再読込して、正しいパスワードの受理と誤ったパスワードの拒否を確認しました。計測例では生成にそれぞれ 251 ms と 1,165 ms かかり、WASM の線形メモリは約 24.1 MiB と 69.1 MiB でした。各条件で 3 件の照合リクエストを並行送信し、全件が完了しました。

### 0.13 への更新

旧 HMAC-SHA256 形式のデータは破棄し、対象の Email / Password アカウントを再作成してください。設定から `iterations` を削除します。低レベル API を直接利用する場合は、`Password` の第 4 引数にコスト設定オブジェクトを渡します。`Password.hash()`、`HashedPassword.verify(password)`、`EmailPasswordIdentity.verify(password)` から従来の salt 引数を外してください。

## Testing

GAS API を利用するテストでは `gasboost/fake` を使用できます。

```bash
pnpm add -D \
  @gasboost/fake-core \
  @gasboost/fake-node
```

例:

```ts
import {
  InMemoryCacheService,
  InMemoryPropertiesService,
  InMemorySession,
} from "@gasboost/fake-core";

import { NodeUtilities } from "@gasboost/fake-node";
```

`AppsScriptAuth` の runtime に fake implementation をそのまま注入できます。

```ts
const auth = new AppsScriptAuth({
  repository,

  runtime: {
    utilities: new NodeUtilities(),
    session: fakeSession,
    cacheService: new InMemoryCacheService(),
    propertiesService: new InMemoryPropertiesService(),
  },

  session: {
    storageType: "cache",
  },
});
```

## Scope

現在の auth-core が提供するもの:

- User / Account / Session
- ProviderIdentity
- Email / Password authentication
- Apps Script Active User authentication
- Sign In
- Sign Up
- Sign Out
- Authentication lifecycle hooks (`afterSignIn`)
- Session management
- CacheService SessionStorage
- PropertiesService SessionStorage
- GAS runtime dependency injection

以下は auth-core の責務外として後続 package / Issue で扱います。

- Schema / modelName / field mapping
- database session storage
- plugin system
- admin plugin
- Google OAuth
- organization / multi-tenant
- permission model
- MCP OAuth
- frontend UI
- `@gasboost/app` middleware integration

## License

MIT

## 既存 User への Account 追加（0.9.0）

`registration.methods` は設定の `enabled` を返します。
`auth.account.add(userId, input)` は明示した既存 User に Account を追加して返します。
新規 User や Session は作成せず、`isSignupEnabled` に依存しません。
同一 Identity の重複、他 User の Identity、同じ User の同一方式の追加は拒否します。
対象の認証方式は `enabled: true` が必要です。

```ts
// 呼び出し元で初期化権限・実行主体を検証した後に実行
const email = Session.getEffectiveUser().getEmail();
const user = auth.registration.methods.appsScript
  ? auth.registration.appsScript({ name: "システム管理者", email })
  : auth.registration.email({
      name: "システム管理者",
      email,
      password: temporaryPassword,
    });

if (
  auth.registration.methods.appsScript &&
  auth.registration.methods.emailPassword
) {
  auth.account.add(user.id, {
    provider: "emailPassword",
    email,
    password: temporaryPassword,
  });
}
// Apps Script Account を既存 User に追加する場合:
// auth.account.add(userId, { provider: "appsScript", email });
```

メールとパスワードの Account は新しい Account ID を salt としてパスワードをハッシュ化します。
既存 Account や User 名は変更しません。
呼び出し元で対象 User への追加権限を検証してください。
`@gasboost/auth-app` の `handlers(auth)` はこの管理用 API を RPC に公開しません。
公開 `signUp.appsScript({ name })` は引き続き ActiveUser を登録し、Session を発行します。

### Repository と移行

0.9.0 では `registration.appsScript({ name })` を `{ name, email }` に変更しました。
0.8.0 の `registration.ensure()` と任意の `repository.user.save()` は削除しました。
旧 PR の EffectiveUser 専用登録経路も提供しません。
通常の `registration.email()` と公開 SignUp の契約は維持します。

Account 追加には任意の Repository メソッド `account.create(account): Account` が必要です。
未対応の Repository は既存 API を継続利用でき、`account.add` 呼び出し時にエラーになります。
実装は存在する User への追加だけを許可し、Account ID・Identity・User ごとの同一方式の重複を
保存と同じ transaction 内で再検証してください。`@gasboost/auth-sheetorm >=0.4.1` が対応します。
複数 API にまたがる初期化の排他制御、途中失敗時の保存済み User ID の復旧や
再開処理は呼び出し元（Bootstrap 等）の責務です。

## 認証済みユーザーの拡張（0.10.0）

`user.data` に同期の読み取り処理を指定すると、戻り値の型が推論されます。
認可、従業員、組織、プロフィールなど consumer 固有のサービスを利用できます。

```ts
const auth = new AppsScriptAuth({
  repository,
  runtime,
  session: { storageType: "properties" },
  appsScript: { enabled: true, isSignupEnabled: true },
  user: {
    data: ({ user }) => ({
      permissions: authorization.resolve(user.id),
    }),
  },
});

const result = auth.signIn.appsScript({});
result.user.data.permissions; // authorization.resolve の戻り値型
const restored = auth.session.getWithUser(result.session.id);
restored?.user.data.permissions;
```

4種の SignIn / SignUp と `session.getWithUser(id)` は同じ拡張ユーザー型を返します。
拡張処理は毎回実行し、User / Session の保存スキーマを変更しません。
`user.data` 未指定なら User の型・ログイン応答は従来どおりです。
`session.get(id)` は `SessionDTO | null` を返し、拡張処理を実行しません。
`getWithUser(id)` は Session の既存フィールドに `user` を加えた応答を返します。
無効・期限切れのセッションや取得できない User は `null` になります。

拡張取得エラーは呼び出し元へ伝播し、無効な認証を示す `null` と区別します。
SignIn / SignUp はデータ取得後に Session を保存し、`hooks.afterSignIn` を実行します。
取得失敗時に Session は発行しません。SignUp で作成済みの User は残るため、復旧後は SignIn してください。
復元時の取得失敗では既存 Session は保持し、`afterSignIn` は実行しません。
既存の hook 戻り値（Firebase customToken 等）は `result.hooks` に維持されます。
実際の RPC の認可はバックエンドで毎回検証してください。

## Auth errors

ブラウザとサーバーで共通のコードを使う場合は、GAS・Node API・認証実装に
依存しない `@gasboost/auth/errors` を import してください。
フロントエンドで `@gasboost/auth` のルートを import する必要はありません。

```ts
import {
  AuthError,
  AUTH_ERROR_CODES,
  type AuthErrorCode,
} from "@gasboost/auth/errors";

const code: AuthErrorCode = AUTH_ERROR_CODES.FORBIDDEN;
throw new AuthError({ code, message: "Forbidden" });
```

`AuthError` の `message` には、クライアントに公開してよい内容だけを渡します。

| Code                     | 既知の失敗                                                                    | Message                        |
| ------------------------ | ----------------------------------------------------------------------------- | ------------------------------ |
| `INVALID_CREDENTIALS`    | メールの未登録、パスワード不一致、Apps Script の active user / アカウントなし | `Invalid credentials`          |
| `UNAUTHORIZED`           | auth-app の metadata 不正、session なし・期限切れ                             | `Unauthorized`                 |
| `FORBIDDEN`              | auth-app の権限不足                                                           | `Forbidden`                    |
| `INVALID_PASSWORD_RESET` | パスワードリセットトークンの不正・期限切れ・使用済み                          | `Invalid password reset token` |
| `REGISTRATION_FAILED`    | 登録の重複                                                                    | `Registration failed`          |

認証失敗のコード・メッセージではアカウントの存在有無を区別しません。
設定不備、identity の不整合、参照先 user の欠落、storage 障害などは通常の
例外のままです。管理用の account API も内部エラーを公開用コードに変換しません。
RPC での共通変換は [auth-app の authErrorHandler](../auth-app/README.md#共通の認証エラー処理)
を利用できます。

## 0.12.0: 公開APIのDTO化（破壊的変更）

SignIn / SignUp は `{ user: UserDTO<TData>, session: SessionDTO, hooks? }` を返します。
`session.get()` は `SessionDTO | null`、`getWithUser()` は公開セッションフィールドと
`user: UserDTO<TData>`、または `null` を返します。
`registration.email()` / `appsScript()` は `UserDTO`、`account.add()` は `AccountDTO` を返します。
DTO クラスは `@gasboost/auth` から import できます。

- `UserDTO`: `id`, `name` と、設定した場合のみ `data`。`accounts` や `account()` は公開しません。
- `AccountDTO`: `id`, `userId`, `providerName`, `accountId`。`identity` やパスワードハッシュは公開しません。
- `SessionDTO`: `id`, `userId`, `createdAt`, `expiresAt`。`isExpired()` は公開しません。

`user.accounts` / `account.identity` を使うサーバー処理は、認可した上で Repository から
Domain を取得してください。`afterSignIn` と `user.data` callback には従来どおり Domain が渡ります。
永続化・認証・有効期限判定は内部の Domain で実行します。
`user.data` と `hooks` の内容は Consumer が公開可能な値だけを返す契約です。
Consumer 側のフィルタ処理は不要です。

### bootstrap Consumer の移行

`@gasboost/bootstrap@0.4.0` は登録結果の `user.accounts` と追加結果の
`account.identity` に依存するため、そのままでは互換性がありません。
**bootstrap 側の対応が完了するまでは、新しい auth と組み合わせてリリース・導入しないでください。**
bootstrap 側で次のように移行してから組み合わせてください（別リポジトリでの対応）。

1. `registration.email/appsScript()` の返却型を `{ id: string }` として受け取ります。
2. 登録後に同じ `authRepository.user.find(registered.id)` から Domain を取得し、
   既存の Account 整合性検証に使います。取得できなければ処理を失敗させます。
3. `account.add()` 後も、同じ Repository の `account.findByIdentity(provider, email)` で
   保存済み Domain を取得して所有者・Identity を検証します。
4. bootstrap 側の peerDependency を対応した auth バージョンへ更新します。

DTO に `accounts` / `identity` を復活させる回避策は使わず、登録と Account 追加の
途中で停止した場合の再試行・所有者検証も維持してください。

## Personal Access Token（PAT）

PAT を利用するには `new AppsScriptAuth({ ...config, pat: { enabled: true } })` を指定し、`repository.pat` を設定します。SheetORM での設定例は [auth-sheetorm の README](../auth-sheetorm/README.md) を参照してください。

```ts
const { pat, token } = auth.pat.create(userId, {
  name: "MCP",
  expiresAt: new Date("2027-01-01T00:00:00Z"),
  permissions: ["project:read"],
});

const history = auth.pat.list(userId);
const verified = auth.pat.verify(token);
auth.pat.revoke(pat.id);
```

これらの API は同期実行です。管理操作の呼び出し元は操作主体と対象 User を認可してください。User の存在は発行時と検証時に確認されます。現在の User モデルに停止フラグはありません。ログアウト、Account の削除、パスワード変更やリセットとは独立して扱われます。

`expiresAt: null` で無期限になります。期限を設定する場合は発行時点より後の `Date` が必要です。同じ名前で複数発行できます。一覧には期限切れ・失効済みの履歴も含まれ、失効日時は最初の失効時に確定します。期限切れ・失効・不明なトークンの検証結果は `null` です。

`permissions: null` は PAT による追加制限なし、`[]` は許可する Permission が空、配列は許可リストです。`authorization.can(userId, requirement, permissions)` は、評価時点の User の実効権限と許可リストの積集合を既存 Policy で評価します。

平文は発行結果の `token` だけに含まれます。Repository が保存する秘密情報はトークン全体の SHA-256 ダイジェストです。発行には GAS の `Utilities.getUuid()` を 1 回使い、UUID v4 相当の乱数を前提にします。ローテーション時は新規発行、接続設定の更新、動作確認、旧 PAT の失効の順に行います。漏洩が疑われる場合は旧 PAT を先に失効してください。監査では PAT ID を使ってください。

## 信頼済み GAS クライアント

`new AppsScriptAuth({ ...config, trustedClients: [{ id, tokenHash }] })` で、
クライアントごとに一意の ID と高エントロピーなトークン文字列の SHA-256（64 桁の hex）を渡します。
`auth.trustedClient.verify(id, token)` は外部ストレージを参照せず同期的に真偽値を返します。
未設定時は全クライアントを拒否します。検証だけを使う場合は
`new TrustedClientVerifier(trustedClients, Utilities)` でも生成できます。
[ユーザーの引き継ぎと制約](https://github.com/gasboost/auth/tree/main/packages/auth-app#gas-間で認証済みユーザーを引き継ぐ)

### クライアントの静的権限（0.16.0 以降）

```ts
import { TrustedClientVerifier } from "@gasboost/auth";
import { AuthorizationPolicy } from "@gasboost/auth/authorization";

const policy = new AuthorizationPolicy({ inventory: ["read", "reserve"] });
const trustedClients = [
  {
    id: "sales",
    tokenHash: SALES_TOKEN_HASH,
    permissions: ["inventory:read", "inventory:reserve"],
  },
];
const verifier = new TrustedClientVerifier(trustedClients, Utilities);
const requirement = { inventory: ["read", "reserve"] } as const;
const allowed =
  verifier.verify(id, token) && verifier.can(id, policy, requirement);
```

同じ配列を `new AppsScriptAuth({ ...config, trustedClients })` に渡すと
`auth.trustedClient` からも利用できます。設定は構築時にコピーします。
`permissions` を省略した場合は空配列です。配列以外の値、文字列以外の要素、空文字や空白だけの要素は構築時に拒否します。

`resolve(id, policy)` は Policy に定義された明示的な権限だけを返します。未知の ID は `null` です。
`can(id, policy, requirement)` は要求したすべての権限がある場合だけ許可します。
未知の ID や未知の権限は拒否します。空の要求 `{}` は登録済みの全クライアントが満たします。
どちらも ID の所有者を認証する機能はないため、必ず先に `verify` を実行してください。
権限取得に DB や外部サービスは使いません。Role、ワイルドカード、ユーザーの権限は適用しません。
