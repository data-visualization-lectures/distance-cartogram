# distance-cartogram

距離カルトグラム。1つの起点からの値（所要時間、コストなど）が地図上の距離になるように、日本地図を歪める可視化ツールです。データの道具箱（dataviz.jp）向け。

- 公開先（予定）：https://distance-cartogram.dataviz.jp/
- appName：`distance-cartogram`、scope：`viz`

## 現在の状態

試作の段階です。製品版（共通ヘッダー、設定サイドバー、プロジェクト保存、公開シェア）は未着手です。

- `prototype/index.html`：試作（単一HTML。ブラウザで直接開けます）
- `prototype/src/`：試作のソースとビルドスクリプト
- `docs/HANDOFF.md`：仕様、決定事項、未確認の点、製品化の手順

## 出典

- サンプルの所要時間：国土交通省「第4回（2005年）全国幹線旅客純流動調査」
- 地図：地球地図日本（国土地理院）を jpn-atlas 経由で加工
- 都道府県コード：総務省「全国地方公共団体コード」

利用条件の確認は `docs/HANDOFF.md` の6章を参照してください。
