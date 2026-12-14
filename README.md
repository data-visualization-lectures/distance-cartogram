# distance-cartogram

距離カルトグラム。1つの起点からの値（所要時間、コストなど）が地図上の距離になるように、日本地図を歪める可視化ツールです。方角は元の地図のまま保ちます。データの道具箱（dataviz.jp）向け。

## Identity

- `appName` / `chartType`：`distance-cartogram`、scope：`viz`
- 公開先：https://distance-cartogram.dataviz.jp/ （GitHub Pages。紹介ページやツール一覧にはまだ載せていません）
- 地図の範囲：日本（47都道府県）。保存形式では `meta.mapScope: "japan"` として記録する予定
- 静的HTML。ビルド不要。CSV / TSV の読み取りは d3-dsv 3.0.1（jsDelivr から読み込み）。ほかの外部ライブラリはありません
- 共通ライブラリ（認証ヘッダー、ツールヘッダー、設定サイドバー、エディタシェル、設定の互換処理、ロケール）は `https://id.data-viz-lectures.com/lib/*.v1.*` から読み込みます

## 現在の状態

骨組みの段階です。

| 機能 | 状態 |
|---|---|
| 変形の計算、都道府県の照合、表の読み取り（`js/core.js`） | 実装済み、テストあり |
| 地図の描画、起点・表示・値の列の切り替え（`#dvz-controls`） | 実装済み |
| 設定サイドバー（5タブ）と `SIDEBAR_SPEC` / `SETTINGS_SPEC` v1 | タブの枠と、単位・なめらかさ・表示・注釈の設定まで |
| データのアップロード（CSV / TSV）、起点・行き先の列の割り当て | 実装済み |
| `?data_url=`、catalog のサンプル、ヘッダーの「サンプルデータ」 | 実装済み。catalog には未登録なので、いまは `data/sample.csv` に落ちる |
| プロジェクトの保存・読込、`?projectId=` | 実装済み。APIレジストリに未登録なので、実際の保存は未確認 |
| SVG / PNG / CSV / JSON の書き出し、凡例 | 実装済み |
| 公開シェア（`share.html`、`distance_cartogram_shares`、`publish-distance-cartogram-share`） | 未実装 |
| APIレジストリ、catalog、紹介ページ | 未登録 |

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
- `js/core.js`：DOMに触れない計算部分（ブラウザとnodeの両方で動く）。`SETTINGS_SPEC` もここ
- `js/app.js`：描画、`#dvz-controls`、設定サイドバー（`SIDEBAR_SPEC`）、ツールアダプター（`window.DistanceCartogram` の `getSettings` / `applySettings` / `render`）
- `css/dvz-common.css`：共通シェルの見た目（weighted-directed-flow-map からのコピー）。`css/style.css`：このツール固有
- `data/japan.json`：地図。`node scripts/build-map.cjs` で `data/source/gm-jpn-bnd_u_2_1.zip` から作り直せます
- `data/sample.csv`：ローカル確認用のサンプル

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
- サンプル：国土交通省「第4回（2005年）全国幹線旅客純流動調査」を加工して作成
- 都道府県コード：総務省「全国地方公共団体コード」

詳細は `THIRD_PARTY.md` と `data/provenance/README.md`。
