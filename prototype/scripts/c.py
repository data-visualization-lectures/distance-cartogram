import sys,openpyxl
wb=openpyxl.load_workbook(sys.argv[1],read_only=True)
ws=wb.worksheets[0];print(wb.sheetnames)
rows=[r for r in ws.iter_rows(values_only=True)]
print(rows[0]);pref=[r for r in rows[1:] if r[2] in (None,'')]
print(len(pref));print(','.join(f'{r[0]}:{r[1]}' for r in pref))
def cd(c5):
    s=sum(int(d)*w for d,w in zip(c5,[6,5,4,3,2]));r=11-s%11;return r%10 if r>=10 else r
bad=[r[0] for r in rows[1:] if r[0] and str(cd(str(r[0])[:5]))!=str(r[0])[5]]
print('rows',len(rows)-1,'checkdigit mismatches',len(bad),bad[:5])
