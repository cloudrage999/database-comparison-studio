"""File compare: two text files side by side with the lines aligned, the cursor's line / column / byte, and Alt + drag for a
column block.
    python3 testkit/e2e/file_compare_ui.py"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))
from ui import Session, URL
OUT = '/tmp/e2e/file-compare'; os.makedirs(OUT, exist_ok=True)
open(f'{OUT}/a.txt', 'w').write('line one\nline two\nSAME 000123 END\nonly left\ncommon tail\nZZZ\n')
open(f'{OUT}/b.txt', 'w').write('line one\nline 2wo\nSAME 000123 END\ncommon tail\nadded right\nZZZ\n')
fails = []
def ok(c, m):
    print(('PASS ' if c else 'FAIL ') + m); fails.append(m) if not c else None
with Session() as s:
    pg = s.login()
    pg.goto(URL + '?tab=dbcompare'); pg.wait_for_timeout(3000); pg.mouse.move(900, 20)
    P = pg.locator('#panel-dbcompare')
    P.get_by_role('tab', name='File compare').click(); pg.wait_for_timeout(1500)
    ok(P.get_by_label('Open the left file').count() == 1, 'File compare opens without a project')
    P.get_by_label('Open the left file').set_input_files(f'{OUT}/a.txt'); P.get_by_label('Open the right file').set_input_files(f'{OUT}/b.txt'); pg.wait_for_timeout(1200)
    txt = P.inner_text()
    ok('1 changed' in txt and '1 only left' in txt and '1 only right' in txt, 'lines aligned: 1 changed, 1 only left, 1 only right')
    grid = P.get_by_role('grid')
    cell = grid.locator('[data-pane-text="l"]').nth(2)
    bb = cell.bounding_box()
    cw = pg.evaluate("(() => { const c = document.createElement('canvas').getContext('2d'); c.font = '12px \"JetBrains Mono Variable\", ui-monospace, monospace'; return c.measureText('0'.repeat(100)).width / 100 })()")
    pg.mouse.click(bb['x'] + 6 + cw * 5 + 1, bb['y'] + 10); pg.wait_for_timeout(300)
    st = P.locator('[data-tour="cmp-file-status"]').inner_text()
    ok('line 3, column 6' in st and 'byte 24' in st, f'cursor: line 3, column 6, byte 24 ({st})')
    c1 = grid.locator('[data-pane-text="l"]').nth(0).bounding_box()
    pg.keyboard.down('Alt'); pg.mouse.move(c1['x'] + 6 + 1, c1['y'] + 10); pg.mouse.down()
    pg.mouse.move(c1['x'] + 6 + cw * 4 + 1, c1['y'] + 10 + 40, steps=5); pg.mouse.up(); pg.keyboard.up('Alt'); pg.wait_for_timeout(300)
    st = P.locator('[data-tour="cmp-file-status"]').inner_text()
    ok('column block' in st and 'selection 12 bytes' in st, f'Alt + drag selects a 3 x 4 column block ({st})')
    pg.screenshot(path=f'{OUT}/file.png')
    P.get_by_role('tab', name='Overview').click(); pg.wait_for_timeout(1200)
    ok(P.get_by_role('tab', name='Quick compare').count() >= 1, 'the other sections are still there')
    ok(not s.errors, f'no console errors ({s.errors[:3]})')
print('file compare UI: all checks passed' if not fails else f'file compare UI: {len(fails)} failed')
sys.exit(1 if fails else 0)
