# distance-cartogram

距離カルトグラム。1つの起点からの値（所要時間、コストなど）が地図上の距離になるように、日本地図を歪める可視化ツールです。方角は元の地図のまま保ちます。データの道具箱（dataviz.jp）向け。

## Identity

- `appName` / `chartType`：`distance-cartogram`、scope：`viz`
- 公開先：https://distance-cartogram.dataviz.jp/ （GitHub Pages。紹介ページやツール一覧にはまだ載せていません）
- 地図の範囲：日本（47都道府県）。保存形式では `meta.mapScope: "japan"` として記録する予定
- 静的HTML。ビルド不要。CSV / TSV の読み取りは d3-dsv 3.0.1（jsDelivr から読み込み）。ほかの外部ライブラリはありません
- 共通ライブラリ（認証ヘッダー、ツールヘッダー、設定サイドバー、エディタシェル、設定の互換処理、ロケール）は `https://id.data-viz-lectures.com/lib/*.v1.*` から読み込みます

## 現在の状態

2026-12-15 に公開しました。編集画面・公開ページ・公開シェア・catalog・紹介ページ・ツール一覧まで揃っています。

| 機能 | 状態 |
|---|---|
| 変形の計算、都道府県の照合、表の読み取り（`js/core.js`） | 実装済み、テストあり |
| 地図の描画、閲覧者向けの操作（`#dvz-controls`）：起点、元の地図／変形後、値の列、なめらかさ（再生ボタンとスライダー）、地点・地名・県境・元の海岸線の表示 | 実装済み |
| 設定サイドバー（5タブ）と `SIDEBAR_SPEC` / `SETTINGS_SPEC` v1 | タブの枠と、単位・注釈の設定まで。なめらかさと表示の切り替えは閲覧者にも使わせるので `#dvz-controls` にあり、サイドバーには置きません（スタイルタブは変形の精度の表示だけ） |
| データのアップロード（CSV / TSV）、起点・行き先の列の割り当て | 実装済み |
| `?data_url=`、catalog のサンプル、ヘッダーの「サンプルデータ」 | 実装済み。2026-12-15 に本番ホストで、catalog のサンプルが自動で読み込まれること、`?lang=en` で英語版になること、ヘッダーの「サンプルデータ」に出ることを確認 |
| プロジェクトの保存・読込、`?projectId=` | 実装済み。APIレジストリには登録済み。2026-12-15 に本番ホストで保存と `?projectId=` の復元を確認 |
| SVG / PNG / CSV / JSON の書き出し、凡例 | 実装済み |
| 公開シェア（`share.html`、`distance_cartogram_shares`、`publish-distance-cartogram-share`） | 実装済み。本番のテーブルと関数は 2026-12-15 に適用し、同日に本番ホストで保存 → シェア → 公開ページの表示まで確認（下の「公開シェア」） |
| catalog | 登録済み（dataviz-app の `public/catalog.json`、id `distance-cartogram-jp-prefecture-travel-time-2015`。ファイルは `public/data/distance-cartogram/` の日本語版と英語版） |
| 紹介ページ、ツール一覧 | 登録済み（`dataviz-jp` と `tools-data-viz-lectures` の `content/post/distance-cartogram/`、「使い分け」「機能紹介」のカード、更新情報）。2026-12-15 に `www.dataviz.jp`・`app.dataviz.jp`・`tools.data-viz-lectures.com` の3つで掲載を確認 |

設計と残りの手順は `docs/HANDOFF.md` にあります。試作は `prototype/` に残しています。

## ローカル確認

```sh
python3 -m http.server 8732 --bind 127.0.0.1
```

`http://127.0.0.1:8732/?auth_debug&lang=ja` を開きます。英語は `lang=en`。`auth_debug` を付けると、未ログインでもログイン画面へ移動しません。共通ライブラリを読み込むので、ネットワーク接続が必要です。

## 検証

```sh
node --test tests/*.test.cjs
```

```sh
node --check js/app.js
```

## 構成

- `index.html`：編集画面
- `share.html`：公開ページ（`?id=<シェアのid>`、埋め込みは `&embed=1`）
- `js/core.js`：DOMに触れない計算部分（ブラウザとnodeの両方で動く）。`SETTINGS_SPEC` もここ
- `js/app.js`：描画、`#dvz-controls`、設定サイドバー（`SIDEBAR_SPEC`）、ツールアダプター（`window.DistanceCartogram` の `getSettings` / `applySettings` / `render`）。`index.html` と `share.html` の両方が読みます。ページに `#dvz-sidebar` があれば編集画面、無ければ公開ページとして動きます
- `css/dvz-common.css`：共通シェルの見た目（weighted-directed-flow-map からのコピー）。`css/chart.css`：地図・`#dvz-controls`・ツールチップ（編集画面と公開ページで共用）。`css/style.css`：編集画面だけ。`css/share.css`：公開ページだけ
- `data/japan.json`：地図。`node scripts/build-map.cjs` で `data/source/gm-jpn-bnd_u_2_1.zip` から作り直せます
- `data/sample.csv`：catalog を読めないときに使うサンプル。catalog の日本語版と同じ内容で、作り直したら dataviz-app 側のファイルも更新します。`python3 scripts/build-sample.py` で `data/source/2015DW_050SL_TM.xlsx` から作り直せます
- `supabase/migrations/`：シェア用テーブルの SQL

## データの読み込み順

1. `?projectId=`（保存したプロジェクト。指定があるあいだは 2〜4 を実行しません）
2. `?data_url=`（読めないときはサンプルに切り替えます）
3. `https://app.dataviz.jp/catalog.json` のうち `compatibleTools` に `distance-cartogram` があるエントリ
4. `data/sample.csv`

## 保存形式

`{ version: 1, chartType: "distance-cartogram", meta: { mapScope: "japan" }, chartData }`。`chartData` は `DVZSettingsCompat.build()` の結果に次を足したものです。

- `data.rows`：読み込んだ表そのまま（1行目が見出し、文字列の配列の配列）
- `dataName`、`meta.mapScope`
- 注釈（`annotateTitle`、`annotateSource`、`annotateSourceUrl`、`legendPosition`）は `settings` とトップレベルの両方に書きます。読むときは、空でない方を採ります

復元は `window.DistanceCartogram.loadChartData()` の1か所です。JSON の書き出しは `chartData` と同じ内容です。

## 公開シェア

保存済みプロジェクト → Edge Function `publish-distance-cartogram-share` → テーブル `distance_cartogram_shares` → `share.html?id=<id>` の順です。

- ヘッダーの「シェア」は、未保存なら保存を促して保存の画面を開きます。保存済みなら関数を呼び、公開URLと埋め込みコードを出します。同じプロジェクトをもう一度シェアすると、同じ行を更新します（URLは変わりません）
- 関数の定義は `dataviz-core`（`_app_core/supabase/functions/publish-distance-cartogram-share/`）にあります。このリポジトリには置きません。デプロイの手順は `_app_core/supabase/README.md`
- テーブルの SQL は `supabase/migrations/20261215_create_distance_cartogram_shares.sql`。誰でも読めて、ブラウザからは書けません（書くのは関数だけ）
- 公開ページは、保存データに入っている表と設定を `loadChartData()` で復元します。プロジェクトの復元と同じ経路です
- 閲覧者が使える操作は、編集画面と同じ `#dvz-controls`（起点、表示、値の列、なめらかさの再生、表示する要素）です。保存したときの状態が、公開ページの最初の表示になります
- OG 画像は作っていません

本番（Supabase `dataviz-jp`）には 2026-12-15 に適用しました。テーブルは上の SQL で作成、関数は `dataviz-core` の `f0ce108` から version 1 をデプロイしています。テーブルや関数を変えるときは本番の変更なので、対象・コマンド・戻し方を示してオーナーの承認を得てから行います。

## データ形式

- 縦長：`起点, 行き先, 値…`。値の列は複数置けます。起点と行き先の列は、都道府県が入っている列から自動で選び、マッピングタブで替えられます
- 行列：1行目と1列目に都道府県、行が起点
- 都道府県は、名前（東京、東京都、Tokyo）、JIS都道府県コード（13）、全国地方公共団体コード（130001、検査数字を省いた13000）のどれでも書けます
- 見出しを「コスト（円）」と書くと、かっこの中を単位として読み取ります
- 空欄、`-`、`－` は値なし。0以下の値は行き先として描きません

## コミット

骨組みから公開までの変更は、ブランチを切ってPRにします（設計の確認を挟むため）。公開後の小さな修正は `main` に直接コミットします。

## デプロイ

GitHub Pages（`main` ブランチのルート）で配信します。`main` に入った変更は、そのまま反映されます。ビルドはありません（`.nojekyll` で Jekyll の処理を止めています）。

- カスタムドメインは、リポジトリ直下の `CNAME`（`distance-cartogram.dataviz.jp`）です
- DNS は Squarespace の `dataviz.jp` のカスタムレコードで、ホスト `distance-cartogram` の CNAME を `data-visualization-lectures.github.io` に向けます。レコードの編集は矢崎さんが行います
- `data-visualization-lectures.github.io/distance-cartogram/` では `.dataviz.jp` の認証 cookie が共有されません。ログイン、保存・読込の確認は `distance-cartogram.dataviz.jp` で行います
- 戻すときは、`main` を前のコミットへ revert します。配信そのものを止めるときは、リポジトリの Pages を無効にして DNS の CNAME を消します

## 出典

- 地図：「地球地図日本」（国土地理院）を加工して作成。地図の右下に同じ表記を描きます
- サンプル：国土交通省「第6回（2015年）全国幹線旅客純流動調査」を加工して作成
- 都道府県コード：総務省「全国地方公共団体コード」

詳細は `THIRD_PARTY.md` と `data/provenance/README.md`。
