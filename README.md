# TubeAlerm

TubeAlerm は、指定した時刻に YouTube 動画を音ありでループ再生するブラウザ向けのアラームです。時刻の判定はブラウザで行い、再生には YouTube IFrame API を使います。設定時刻の3時間後に再生を停止します。

## ローカルで起動する

Node.js が入っている環境で、リポジトリのルートから次を実行します。アプリの起動に npm パッケージのインストールは不要です。

```powershell
node tests/server.cjs
```

ブラウザで [http://127.0.0.1:4173/](http://127.0.0.1:4173/) を開きます。サーバーを停止するには、起動したターミナルで `Ctrl+C` を押します。

## アラームを使う

1. YouTube の動画 URL または動画 ID と、24時間表記の再生時刻を入力します。半角の `0730`、`07:30` と全角の `０７３０`、`０７：３０` が使えます。
2. 「アラーム設定」を押します。ループするたびに音量を上げたい場合は、対応するチェックボックスをオンにします。
3. 「再生許可を有効化」を押し、「テスト再生」で音が出ることを確認します。
4. 指定時刻までページを開いたままにし、PC がスリープしないようにします。

ブラウザの自動再生制限により、事前にページを操作しても音あり再生がブロックされる場合があります。動画の再生とタイトル取得にはインターネット接続が必要です。

設定した動画と時刻はブラウザの `localStorage` に履歴として保存されます。履歴の動画を選んで再設定できます。URL の末尾に `?vid=VIDEO_ID&time=0730` を付けて、動画と時刻を指定して開くこともできます。

## ファイル構成

| ファイル | 役割 |
| --- | --- |
| [index.html](index.html) | 時計、設定フォーム、プレイヤー、履歴を配置する画面 |
| [app.js](app.js) | 入力の検証、時刻判定、プレイヤー制御、履歴の保存と表示 |
| [style.css](style.css) | 画面レイアウトと配色 |
| [favicon.ico](favicon.ico) | ブラウザのタブに表示するアイコン |
| [package.json](package.json)・[package-lock.json](package-lock.json) | テスト用コマンド、依存関係、インストールするバージョンの記録 |
| [playwright.config.js](playwright.config.js) | ローカルと公開サイト向けのテスト設定 |
| [tests/server.cjs](tests/server.cjs) | ローカルでアプリを配信する静的サーバー |
| [tests/history.spec.js](tests/history.spec.js) | 履歴の保存、復元、再選択、エラー時の挙動のテスト |
| [tests/readiness.spec.js](tests/readiness.spec.js) | YouTube プレイヤーの準備待ちと再生操作のテスト |
| [tests/public.spec.js](tests/public.spec.js) | 公開ファイルとローカルの一致、YouTube との実通信のテスト |
| [TESTING.md](TESTING.md) | テストの詳細と過去の実行結果 |
| [.gitignore](.gitignore) | 依存パッケージとテスト出力を Git の管理対象から除外する設定 |

## 自動テスト

初回は依存パッケージと Chromium をセットアップします。手動で起動したサーバーがある場合は、テスト前に停止してください。Playwright が同じポートでサーバーを起動します。

```powershell
npm.cmd ci
npx.cmd playwright install chromium
npm.cmd test
```

`npm.cmd run test:public` で公開サイトを検証し、`npm.cmd run test:report` で生成済みの HTML レポートを開けます。実通信を使うテストや出力ファイルの詳細は [TESTING.md](TESTING.md) を参照してください。
