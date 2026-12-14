# Third-party assets

- Japan map: `data/source/gm-jpn-bnd_u_2_1.zip` and the derived `data/japan.json`. **Global Map Japan version 2.1, boundary layer** (Geospatial Information Authority of Japan, published 2015-07-31), used under the GSI Content Terms of Use (Public Data License 1.0). Credit and a note that the data was processed are required; the tool draws the credit on the map. Source: https://www.gsi.go.jp/kankyochiri/gm_jpn.html Terms: https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html
- Sample table: `data/source/2015DW_050SL_TM.xlsx` and the derived `data/sample.csv`. Made by processing 「第6回（2015年）全国幹線旅客純流動調査」代表交通機関別都道府県間ＯＤ別所要時間 (Ministry of Land, Infrastructure, Transport and Tourism, Japan), used under the Public Data License 1.0. https://www.mlit.go.jp/sogoseisaku/soukou/sogoseisaku_soukou_fr_000018.html
- `css/dvz-common.css`: copied from `_app_dataviz/weighted-directed-flow-map/css/dvz-common.css` in this workspace (first-party).
- Shared libraries are loaded from `https://id.data-viz-lectures.com/lib/` (first-party) and are not copied into this repository.

- d3-dsv 3.0.1 (ISC License, Mike Bostock), loaded from jsDelivr for CSV/TSV parsing; not copied into this repository. https://github.com/d3/d3-dsv

No third-party JavaScript library is bundled. Details and conversion steps: `data/provenance/README.md`.
