import sys,xlrd
b=xlrd.open_workbook(sys.argv[1])
P="北海道:道央:43.064:141.347 青森:青森:40.824:140.740 岩手:岩手:39.704:141.153 宮城:宮城:38.269:140.872 秋田:秋田:39.719:140.102 山形:山形:38.240:140.364 福島:福島:37.750:140.468 茨城:茨城:36.342:140.447 栃木:栃木:36.566:139.884 群馬:群馬:36.391:139.061 埼玉:埼玉:35.857:139.649 千葉:千葉:35.605:140.123 東京:東京:35.690:139.692 神奈川:神奈川:35.448:139.642 新潟:新潟:37.902:139.023 富山:富山:36.695:137.211 石川:石川:36.594:136.626 福井:福井:36.065:136.222 山梨:山梨:35.664:138.568 長野:長野:36.651:138.181 岐阜:岐阜:35.391:136.722 静岡:静岡:34.977:138.383 愛知:愛知:35.180:136.907 三重:三重:34.730:136.509 滋賀:滋賀:35.005:135.869 京都:京都:35.021:135.756 大阪:大阪:34.686:135.520 兵庫:兵庫:34.691:135.183 奈良:奈良:34.685:135.833 和歌山:和歌山:34.226:135.168 鳥取:鳥取:35.504:134.238 島根:島根:35.472:133.051 岡山:岡山:34.662:133.935 広島:広島:34.397:132.460 山口:山口:34.186:131.471 徳島:徳島:34.066:134.559 香川:香川:34.340:134.043 愛媛:愛媛:33.842:132.766 高知:高知:33.560:133.531 福岡:福岡:33.607:130.418 佐賀:佐賀:33.249:130.299 長崎:長崎:32.745:129.874 熊本:熊本:32.790:130.742 大分:大分:33.238:131.613 宮崎:宮崎:31.911:131.424 鹿児島:鹿児島:31.560:130.558 沖縄:沖縄:26.212:127.681"
P=[x.split(':') for x in P.split()]
T={}
for nm in ['鉄道','航空','乗用車等']:
    s=b.sheet_by_name(nm);names=[str(x).strip() for x in s.row_values(8)[2:]]
    for r in range(9,s.nrows):
        row=s.row_values(r);o=str(row[1]).strip()
        if o in names:
            for d,v in zip(names,row[2:]): T[(nm,o,d)]=v if isinstance(v,float) else None
zs=[p[1] for p in P]; assert all(('鉄道',z,z2) in T for z in zs for z2 in zs)
open('/home/claude/tdm/places.csv','w').write('名前,緯度,経度\n'+'\n'.join(f'{n},{la},{lo}' for n,z,la,lo in P))
f=lambda v:'' if v is None else str(int(v))
L=['起点,行き先,鉄道か航空の速い方,鉄道,航空,乗用車等'];asym=0
for n,z,_,_ in P:
    for n2,z2,_,_ in P:
        if n==n2: continue
        r,a,c=(T[(m,z,z2)] for m in ['鉄道','航空','乗用車等'])
        if r is None and a is None and c is None: continue
        m=min([x for x in (r,a) if x is not None],default=None)
        L.append(f'{n},{n2},{f(m)},{f(r)},{f(a)},{f(c)}')
        if T[('鉄道',z2,z)]!=r: asym+=1
open('/home/claude/tdm/od.csv','w').write('\n'.join(L))
print(len(L),asym,L[1],[l for l in L if l.startswith('東京,沖縄') or l.startswith('沖縄,東京') or l.startswith('大阪,京都')])
