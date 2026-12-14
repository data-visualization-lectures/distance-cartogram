# 地図とサンプルデータの出所

## 地図（`data/japan.json`）

- 元データ：Natural Earth 1:10m Admin 1 – States, Provinces 5.1.1 の日本47都道府県。パブリックドメインで、商用利用・加工・再配布ができ、出典表記は必須ではありません。
  - https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-1-states-provinces/
  - 規約：https://www.naturalearthdata.com/about/terms-of-use/
- `data/source/japan.topojson` は、`_app_dataviz/shape-cartogram/data/japan.topojson` と同じファイルです（SHA-256 `74c3921769f0071d02848c31ed42c25aa86cae52d85ec9d354c054fa11171866`）。公式ZIPからこのファイルを作る手順は shape-cartogram の `data/provenance/README.md` にあります。
- 変換：`node scripts/build-map.cjs`。入力のSHA-256を確かめてから `data/japan.json` を書き出します。出力は入力から一意に決まります。

変換の内容：

1. 47都道府県の輪郭の辺を調べ、2つの県が共有する辺を県境、1つの県だけにある辺を海岸線に分ける。
2. 海岸線の辺をつないで島ごとの閉じた輪郭にする（`rings`）。面積の大きい順に並べる。
3. 面積が20 km²未満の島は描かない（南鳥島など）。1,000 km²以上の5つ（本州、北海道、九州、四国、沖縄島）を主要な島とし、`coreCount` に数を記録する。画面の表示範囲は主要な島と行き先の点がすべて入るように決める。
4. 県境の辺をつないで折れ線にする（`borders`）。
5. 座標は経度・緯度の順で、小数第4位（約11 m）に丸める。簡略化はしない。

制限：Natural Earth は1:10mの一般化した地図で、測量成果や法的な境界ではありません。北方領土などの表現は日本の公的な地図と同じではありません。

## サンプルデータ（`data/sample.csv`）

- 出典：国土交通省「第4回（2005年）全国幹線旅客純流動調査」代表交通機関別都道府県間OD別所要時間（`h17_50time.xls`）を加工して作成。
  - https://www.mlit.go.jp/sogoseisaku/soukou/sogoseisaku_soukou_fr_000018.html
- 利用条件：国土交通省ウェブサイトは公共データ利用規約（第1.0版）に準拠しています。商用利用ができ、出典の記載と、加工した場合はその旨の記載が必要です（2026-12-15 確認）。
  - https://www.mlit.go.jp/link.html
  - https://www.digital.go.jp/resources/open_data/public_data_license_v1.0
- 値の性質：調査の実測ではなく、総合交通分析システム（NITAS、2006年3月末時点）で求めた、所要時間が最小になる経路の値です。ゾーンの中心地は都道府県庁です。
- 加工の内容：
  - 北海道は4ゾーン（道央・道北・道東・道南）のうち道央の値を使用。
  - 「鉄道か航空の速い方」は、鉄道と航空の小さい方を取って作った列。
  - 首都圏（東京・神奈川・千葉・埼玉）、中京圏（愛知・岐阜・三重）、近畿圏（大阪・京都・兵庫・奈良）の中どうしは調査の対象外で、値がありません。
- 抽出に使ったスクリプトは `prototype/scripts/od.py` です（入力ファイルのパスは作成時の環境のもの）。

このファイルはローカル確認用です。公開時のサンプルは `catalog.json` から配ります。

## 代表点

各都道府県の代表点は県庁所在地で、緯度経度は `js/core.js` の `PREFECTURES` にあります。この値は試作から引き継いだもので、公的なデータとの照合はまだ終わっていません。2026-12-15 に国土地理院の「都道府県庁間の距離」のページで照合しようとしましたが、同院のサイトが一部のページを公開していない状態で、読めませんでした。公開前に照合します。
